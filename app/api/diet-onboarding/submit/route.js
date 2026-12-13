import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { canManageMember, getAssignedTrainer, NOT_YOUR_MEMBER } from '@/lib/staffAccess'
import { sendNativePush } from '@/lib/push'
import { sendPushToUser } from '@/lib/webpush'

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

// POST /api/diet-onboarding/submit
// Called when member submits the questionnaire (approvance pending)
export async function POST(req) {
  const supabaseAdmin = getSupabase()
  try {
    // Verificar autenticación
    const token = req.headers.get('Authorization')?.slice(7) || null
    if (!token) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token)
    if (authError || !user) return NextResponse.json({ error: 'Token inválido' }, { status: 401 })

    const { requestId, memberId, responses } = await req.json()

    if (!requestId || !memberId || !responses) {
      return NextResponse.json({ error: 'Datos incompletos' }, { status: 400 })
    }

    // Verificar que el usuario es el propio miembro o admin/trainer
    if (user.id !== memberId) {
      const { data: profile } = await supabaseAdmin.from('profiles').select('role').eq('id', user.id).single()
      if (profile?.role !== 'admin' && profile?.role !== 'trainer') {
        return NextResponse.json({ error: 'Acceso denegado' }, { status: 403 })
      }
      if (!(await canManageMember(supabaseAdmin, { callerId: user.id, callerRole: profile.role, memberId }))) {
        return NextResponse.json({ error: NOT_YOUR_MEMBER }, { status: 403 })
      }
    }

    // El cuestionario tiene que ser de ese socio: antes bastaba con conocer el
    // id de un cuestionario ajeno para sobrescribir sus respuestas.
    const { data: ownRequest } = await supabaseAdmin
      .from('diet_onboarding_requests')
      .select('id')
      .eq('id', requestId)
      .eq('member_id', memberId)
      .maybeSingle()
    if (!ownRequest) {
      return NextResponse.json({ error: 'No encuentro ese cuestionario. Cierra la app, vuelve a abrirla e inténtalo otra vez.' }, { status: 404 })
    }

    // Update the request with answers and set status to 'submitted'
    // Status 'submitted' means it's waiting for Admin review
    // Fotos obligatorias: el socio debe haber subido sus fotos iniciales
    // justo antes de enviar (la app las sube primero). Solo se exige cuando
    // lo envía el propio socio; el staff puede rellenarlo por él.
    if (user.id === memberId) {
      const since = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString()
      const { count: photoCount } = await supabaseAdmin
        .from('progress_photos')
        .select('id', { count: 'exact', head: true })
        .eq('member_id', memberId)
        .eq('notes', 'Foto inicial cuestionario nutricional')
        .gte('created_at', since)
      if ((photoCount || 0) < 3) {
        return NextResponse.json({
          error: 'Faltan tus fotos. Sube las fotos de frente, de lado y de espalda para poder enviar el cuestionario.',
        }, { status: 400 })
      }
    }

    const { error } = await supabaseAdmin
      .from('diet_onboarding_requests')
      .update({
        responses,
        status: 'submitted',
        completed_at: new Date().toISOString()
      })
      .eq('id', requestId)
      .eq('member_id', memberId)

    if (error) throw error

    // Persist health & measurement data to member profile so the AI always has it
    const weightKg = parseFloat(responses['Medida - Peso']) || null
    const heightCm = parseFloat(responses['Medida - Altura']) || null
    const ageYears = parseInt(responses['Medida - Edad']) || null
    const allergies = responses.restricciones || null
    const medicalConditions = responses.condicion_medica || null

    const profileUpdate = {}
    if (weightKg) profileUpdate.weight_kg = weightKg
    if (heightCm) profileUpdate.height_cm = heightCm
    // No guardamos día/mes reales (el cuestionario solo pide la edad en años),
    // pero un birth_date aproximado (1 de enero) ya permite calcular la edad
    // en el resto de la app (asistente admin, generación de dietas/rutinas)
    // en vez de quedarse con el default fijo de 30 años.
    if (ageYears && ageYears > 0 && ageYears < 120) {
      profileUpdate.birth_date = `${new Date().getFullYear() - ageYears}-01-01`
    }
    if (allergies && allergies !== 'ninguna') profileUpdate.allergies = allergies
    if (medicalConditions && medicalConditions !== 'ninguna') profileUpdate.medical_conditions = medicalConditions

    if (Object.keys(profileUpdate).length > 0) {
      await supabaseAdmin.from('profiles').update(profileUpdate).eq('id', memberId)
    }

    // 2. NEW: Create initial progress record for charts/history
    try {
      await supabaseAdmin.from('progress_records').insert({
        member_id: memberId,
        date: new Date().toISOString(),
        weight_kg: weightKg,
        chest_cm: parseFloat(responses['Medida - Pecho']) || null,
        waist_cm: parseFloat(responses['Medida - Cintura']) || null,
        hips_cm: parseFloat(responses['Medida - Cadera']) || null,
        arms_cm: parseFloat(responses['Medida - Bíceps']) || null,
        legs_cm: parseFloat(responses['Medida - Muslo']) || null,
        glutes_cm: parseFloat(responses['Medida - Glúteo']) || null,
        calves_cm: parseFloat(responses['Medida - Gemelo']) || null,
        notes: 'Medidas iniciales (desde cuestionario)'
      })
    } catch (err) {
      console.warn('Failed to insert initial progress record:', err)
      // Non-blocking
    }

    // Notify admin + trainer: socio ha completado el cuestionario
    try {
      // Nombre del socio
      const { data: memberProfile } = await supabaseAdmin
        .from('profiles')
        .select('name, email')
        .eq('id', memberId)
        .single()
      const memberName = memberProfile?.name || memberProfile?.email?.split('@')[0] || 'Un socio'

      // Cuentas reales de admin — excluye las de prueba (@nlvipnutrition.internal,
      // usadas para QA). Ver checkin/submit/route.js para el bug real que
      // motivó este filtro (notificaba solo a la cuenta de pruebas).
      const { data: realAdmins } = await supabaseAdmin
        .from('profiles')
        .select('id')
        .eq('role', 'admin')
        .not('email', 'like', '%@nlvipnutrition.internal')

      // Trainer que asignó el cuestionario
      const { data: requestData } = await supabaseAdmin
        .from('diet_onboarding_requests')
        .select('requested_by')
        .eq('id', requestId)
        .single()

      // Si el socio es de un entrenador (no del admin), el aviso es solo para
      // su entrenador: al admin del gimnasio no le llegan los socios de otros.
      const assigned = await getAssignedTrainer(supabaseAdmin, memberId)
      const adminProfiles = assigned.isTrainerAccount ? [] : (realAdmins || [])
      const trainerId = assigned.isTrainerAccount ? assigned.trainerId : requestData?.requested_by

      const adminPayload = {
        title: '📋 Cuestionario completado',
        body: `${memberName} ha rellenado el formulario nutricional. ¡Ya puedes preparar su plan!`,
        url: '/admin/nutrition',
      }

      const notifiedIds = new Set()

      // Push a los admins
      for (const admin of (adminProfiles || [])) {
        await sendNativePush(supabaseAdmin, admin.id, adminPayload)
        await sendPushToUser(supabaseAdmin, admin.id, { ...adminPayload, icon: '/icons/icon-192x192.png' })
        notifiedIds.add(admin.id)
      }

      // Push al trainer (si es distinto de los admins ya notificados)
      if (trainerId && !notifiedIds.has(trainerId)) {
        const trainerPayload = { ...adminPayload, url: '/diets' }
        await sendNativePush(supabaseAdmin, trainerId, trainerPayload)
        await sendPushToUser(supabaseAdmin, trainerId, { ...trainerPayload, icon: '/icons/icon-192x192.png' })
      }

      // Registros in-app persistentes
      const notifRows = []
      for (const admin of (adminProfiles || [])) {
        notifRows.push({
          user_id: admin.id,
          title: adminPayload.title,
          body: adminPayload.body,
          type: 'diet_submission',
          reference_id: requestId,
          url: adminPayload.url,
        })
      }
      if (trainerId && !notifiedIds.has(trainerId)) {
        notifRows.push({
          user_id: trainerId,
          title: adminPayload.title,
          body: adminPayload.body,
          type: 'diet_submission',
          reference_id: requestId,
          url: '/diets',
        })
      }
      if (notifRows.length > 0) {
        await supabaseAdmin.from('notifications').insert(notifRows)
      }
    } catch (notifErr) {
      console.warn('[Push] Error notificando admin/trainer:', notifErr.message)
    }

    return NextResponse.json({
      success: true,
      message: 'Tu cuestionario ha sido enviado al administrador. Te avisaremos cuando tu plan esté listo.'
    })

  } catch (error) {
    console.error('diet-onboarding/submit error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
