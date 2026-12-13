import { createClient } from '@supabase/supabase-js'

// Sesión opcional para rutas que la versión instalada de la app (1.81) llama
// sin identificarse (analizar comida, receta desde foto).
//
// La app nueva manda siempre la sesión y aquí se valida. Las ya instaladas
// no la mandan, así que de momento se las deja pasar; cuando la versión
// nueva esté extendida, poner AI_REQUIRE_SESSION=1 en Vercel y la ruta deja
// de aceptar llamadas sin sesión (que hoy puede hacer cualquiera desde fuera).
//
// Devuelve { user, role } con sesión válida, { user: null } sin sesión, o
// { error, status } si hay que rechazar la petición.
export async function readOptionalSession(request) {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
  if (!token) {
    if (process.env.AI_REQUIRE_SESSION === '1') {
      return { error: 'Actualiza la app a la última versión para usar esta función.', status: 401 }
    }
    return { user: null, role: null }
  }

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
  const { data: { user }, error } = await supabase.auth.getUser(token)
  if (error || !user) return { error: 'Sesión caducada. Vuelve a entrar en la app.', status: 401 }

  const { data: profile } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
  return { user, role: profile?.role || null }
}
