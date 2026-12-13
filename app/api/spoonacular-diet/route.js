import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { generateSpoonacularDietPlan } from '@/lib/spoonacularDiet'

// Genera un plan con Spoonacular (gasta créditos). Ninguna pantalla la llama
// ya directamente —el asistente usa la función de lib/spoonacularDiet—, así
// que queda solo para el admin: antes cualquiera podía llamarla sin cuenta.
export async function POST(request) {
  try {
    const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
    if (!token) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )
    const { data: { user }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !user) return NextResponse.json({ error: 'Token inválido' }, { status: 401 })
    const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
    if (profile?.role !== 'admin') return NextResponse.json({ error: 'Sin permisos' }, { status: 403 })

    const body = await request.json()
    const result = await generateSpoonacularDietPlan(body)
    return NextResponse.json(result)
  } catch (error) {
    console.error('Spoonacular Diet Error:', error)
    return NextResponse.json({ error: error.message || 'Error generando la dieta' }, { status: 500 })
  }
}
