import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { sendNativePush } from '@/lib/push'
import { sendPushToUser } from '@/lib/webpush'
import { canManageMember, NOT_YOUR_MEMBER } from '@/lib/staffAccess'

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )
}

// POST /api/diet-onboarding/complete
// Called when admin/trainer CONFIRMS and assigns the reviewed draft.
// Auth: Authorization: Bearer <supabase_jwt> — only admin or trainer can call.
export async function POST(req) {
  const supabase = getSupabase()
  try {
    // Require an admin/trainer session to prevent arbitrary clients from
    // overwriting members' diets or spamming push notifications.
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
    if (!token) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    const { data: { user }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !user) return NextResponse.json({ error: 'Token inválido' }, { status: 401 })

    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .maybeSingle()

    if (!callerProfile || !['admin', 'trainer'].includes(callerProfile.role)) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 })
    }

    const body = await req.json()
    const { requestId, memberId, macros, fullDietContent } = body
    const responses = body.responses ?? {}

    if (!requestId || !memberId || !macros || !fullDietContent) {
      return NextResponse.json({ error: 'Datos incompletos para completar asignación' }, { status: 400 })
    }

    if (!(await canManageMember(supabase, { callerId: user.id, callerRole: callerProfile.role, memberId }))) {
      return NextResponse.json({ error: NOT_YOUR_MEMBER }, { status: 403 })
    }

    // El cuestionario que se da por completado tiene que ser de ese socio.
    const { data: ownRequest } = await supabase
      .from('diet_onboarding_requests')
      .select('id')
      .eq('id', requestId)
      .eq('member_id', memberId)
      .maybeSingle()
    if (!ownRequest) {
      return NextResponse.json({ error: 'Ese cuestionario no es de este socio' }, { status: 404 })
    }

    // 1. Get member profile for diet name
    const { data: profile } = await supabase
      .from('profiles')
      .select('name, email')
      .eq('id', memberId)
      .single()

    const rawName = (profile?.name && profile.name.trim() !== '') 
      ? profile.name.trim()
      : (profile?.email ? profile.email.split('@')[0] : 'Socio')
    const name = rawName.charAt(0).toUpperCase() + rawName.slice(1).toLowerCase()
    
    // 2. We skip OpenAI since the admin already passed the manipulated `fullDietContent`.

    // 3. Get admin for created_by — excluye cuentas de prueba
    // (@nlvipnutrition.internal); ver checkin/submit/route.js para el bug
    // real que motivó este filtro en toda la app.
    const { data: adminProfile } = await supabase
      .from('profiles')
      .select('id')
      .eq('role', 'admin')
      .not('email', 'like', '%@nlvipnutrition.internal')
      .limit(1)
      .single()

    // 4. Save as diet_template and assign to member using RPC (SECURITY DEFINER)
    const dietName = `Dieta personalizada (${name})`
    
    // Ejecuta el procedimiento que guarda y asigna oficialmente al usuario
    const { data: generatedDietId, error: rpcError } = await supabase.rpc('complete_diet_onboarding', {
      p_member_id: memberId,
      p_request_id: requestId,
      p_diet_name: dietName,
      p_calories: macros.calories,
      p_protein_g: macros.protein_g,
      p_carbs_g: macros.carbs_g,
      p_fat_g: macros.fat_g,
      p_content: fullDietContent,
      // Si la asigna un entrenador, la dieta es suya (así puede seguir
      // editándola); si la asigna el admin, del admin del gimnasio.
      p_admin_id: callerProfile.role === 'trainer' ? user.id : adminProfile?.id,
      p_responses: responses
    })

    if (rpcError) throw new Error('Error en el proceso de guardado: ' + rpcError.message)

    const newDietId = generatedDietId

    // 5. Get requester info for generate-recipe-plan
    const { data: reqData } = await supabase
      .from('diet_onboarding_requests')
      .select('requested_by')
      .eq('id', requestId)
      .single()

    // 6. Notify the member that their diet plan is ready
    try {
      const payload = {
        title: '¡Tu plan nutricional está listo!',
        body: `${dietName} ha sido asignado a tu cuenta. ¡Échale un vistazo!`,
        url: '/nutrition',
        icon: '/icons/icon-192x192.png',
      }
      await sendNativePush(supabase, memberId, payload)
      await sendPushToUser(supabase, memberId, payload)
    } catch (e) {
      console.warn('Could not send push notification:', e.message)
    }

    // 7. Also generate recipe plan
    try {
      await fetch(new URL('/api/generate-recipe-plan', req.url).toString(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          memberId,
          dietId: newDietId,
          trainerId: reqData?.requested_by
        })
      })
    } catch (e) {
      console.warn('Could not generate recipe plan:', e.message)
    }

    return NextResponse.json({
      success: true,
      message: '¡Tu plan nutricional modificado ha sido guardado y asignado!',
      dietName,
      macros
    })

  } catch (error) {
    console.error('diet-onboarding/complete error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
