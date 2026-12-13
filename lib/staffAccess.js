// Quién puede actuar sobre un socio desde las rutas del servidor.
//
// Las rutas usan la clave de servicio, que se salta las reglas de acceso de
// la base de datos; por eso la comprobación "este socio es de este
// entrenador" hay que repetirla aquí. El admin puede con todos; el
// entrenador, solo con los socios que tiene asignados en trainer_members.

export const NOT_YOUR_MEMBER = 'Este socio no es tuyo'

export async function isOwnMember(supabase, trainerId, memberId) {
  if (!trainerId || !memberId) return false
  const { data } = await supabase
    .from('trainer_members')
    .select('id')
    .eq('trainer_id', trainerId)
    .eq('member_id', memberId)
    .maybeSingle()
  return !!data
}

// callerRole ya viene comprobado por la ruta (admin o trainer).
export async function canManageMember(supabase, { callerId, callerRole, memberId }) {
  if (callerRole === 'admin') return true
  if (callerRole !== 'trainer') return false
  return isOwnMember(supabase, callerId, memberId)
}

// Una dieta es "del entrenador" si la creó él o si la tiene asignada uno de
// sus socios. El admin puede con todas.
export async function canUseDietTemplate(supabase, { callerId, callerRole, dietTemplateId }) {
  if (callerRole === 'admin') return true
  if (callerRole !== 'trainer' || !dietTemplateId) return false
  const { data: diet } = await supabase
    .from('diet_templates')
    .select('trainer_id')
    .eq('id', dietTemplateId)
    .maybeSingle()
  if (!diet) return false
  if (diet.trainer_id === callerId) return true
  const { data: assigned } = await supabase
    .from('member_diets')
    .select('member_id')
    .eq('diet_template_id', dietTemplateId)
  const memberIds = (assigned || []).map(r => r.member_id)
  if (memberIds.length === 0) return false
  const { data: mine } = await supabase
    .from('trainer_members')
    .select('member_id')
    .eq('trainer_id', callerId)
    .in('member_id', memberIds)
    .limit(1)
  return (mine || []).length > 0
}
