// Datos de la dieta que guarda el asistente del admin (save_ai_diet).
//
// Cuando el admin confirma una dieta en un mensaje POSTERIOR al que la generó
// o ajustó (lo normal: «súbele 230 kcal» → la ve → «asígnala»), el modelo ya
// no tiene el objeto diet_data: solo ve el texto de la dieta en el contexto
// interno. Entonces rearma el objeto a mano y no siempre con las mismas
// claves («content» en vez de «fullDietContent», macros sueltos en vez de
// «macros») y, además, vuelve a teclear la dieta entera, con el riesgo de
// comerse líneas por el camino.
//
// Estas funciones (sin dependencias, para poder probarlas solas) hacen dos
// cosas:
//  · aceptar cualquiera de esas formas, y
//  · siempre que se pueda, guardar el texto EXACTO que vio el admin en vez de
//    la copia que haya tecleado el modelo.

const TEXT_KEYS = ['fullDietContent', 'full_diet_content', 'content', 'diet_content', 'dietContent', 'current_diet_content', 'text', 'mealsText']

// "3.440" / "3,440" → 3440 · "176" → 176 · "92,5" → 92.5
function parseAmount(raw) {
  const s = String(raw).trim()
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''))
  return Number(s.replace(',', '.'))
}

function firstNumber(...vals) {
  for (const v of vals) {
    if (v == null || v === '') continue
    const n = typeof v === 'number' ? v : parseAmount(v)
    if (Number.isFinite(n) && n > 0) return Math.round(n)
  }
  return null
}

// Macros escritos en la cabecera de la propia dieta («🔥 Calorías: 3.440 kcal»).
export function macrosFromDietText(text) {
  const head = String(text || '').slice(0, 2500)
  const grab = (re) => { const m = head.match(re); return m ? firstNumber(m[1]) : null }
  return {
    calories: grab(/calor[ií]as[^\n\d]{0,12}([\d.,]+)\s*kcal/i),
    protein_g: grab(/prote[ií]nas?[^\n\d]{0,12}([\d.,]+)\s*g\b/i),
    carbs_g: grab(/(?:hidratos(?: de carbono)?|carbohidratos)[^\n\d]{0,12}([\d.,]+)\s*g\b/i),
    fat_g: grab(/grasas?[^\n\d]{0,12}([\d.,]+)\s*g\b/i),
  }
}

// Devuelve siempre la misma forma: { fullDietContent, macros, member_name?, tipo_dieta? }
// o null si no hay texto de dieta que guardar.
export function normalizeDietData(raw) {
  if (raw == null) return null
  let d = raw
  if (typeof d === 'string') {
    const s = d.trim()
    if (!s) return null
    if (s.startsWith('{')) {
      try { d = JSON.parse(s) } catch { d = { fullDietContent: s } }
    } else {
      d = { fullDietContent: s }
    }
  }
  if (typeof d !== 'object' || Array.isArray(d)) return null

  const hasText = (o) => TEXT_KEYS.some(k => typeof o[k] === 'string' && o[k].trim())
  // a veces llega anidado: { diet_data: { ... } }
  if (!hasText(d) && d.diet_data && typeof d.diet_data === 'object' && !Array.isArray(d.diet_data)) d = d.diet_data

  let text = null
  for (const k of TEXT_KEYS) {
    if (typeof d[k] === 'string' && d[k].trim()) { text = d[k]; break }
  }
  if (!text) return null

  // Si el modelo separó el título del texto, se vuelve a poner delante.
  const title = typeof d.title === 'string' ? d.title.trim() : ''
  if (title && !/^\s*#\s/.test(text) && !text.includes(title)) text = `# ${title}\n\n${text}`

  const m = d.macros && typeof d.macros === 'object' ? d.macros : {}
  const fromText = macrosFromDietText(text)
  const out = {
    fullDietContent: text,
    macros: {
      calories: firstNumber(m.calories, m.kcal, d.calories, d.kcal, d.current_calories, fromText.calories),
      protein_g: firstNumber(m.protein_g, m.protein, d.protein_g, d.current_protein_g, fromText.protein_g),
      carbs_g: firstNumber(m.carbs_g, m.carbs, d.carbs_g, d.current_carbs_g, fromText.carbs_g),
      fat_g: firstNumber(m.fat_g, m.fats_g, m.fat, d.fat_g, d.fats_g, d.current_fat_g, fromText.fat_g),
    },
  }
  if (typeof d.member_name === 'string' && d.member_name.trim()) out.member_name = d.member_name.trim()
  if (typeof d.tipo_dieta === 'string' && d.tipo_dieta.trim()) out.tipo_dieta = d.tipo_dieta.trim()
  return out
}

const lineSet = (t) => new Set(
  String(t || '').split('\n').map(l => l.replace(/\s+/g, ' ').trim().toLowerCase()).filter(l => l.length > 12)
)

// Parecido entre dos textos de dieta: qué parte de las líneas del primero
// están tal cual en el segundo (0 a 1).
export function dietTextSimilarity(a, b) {
  const A = lineSet(a), B = lineSet(b)
  if (A.size === 0 || B.size === 0) return 0
  let hit = 0
  for (const l of A) if (B.has(l)) hit++
  return hit / A.size
}

const wantsContextDiet = (d) => !!(d && typeof d === 'object' && (d.from_context === true || d.from_context === 'true'))

// Decide qué dieta se guarda.
//  · modelData: lo que el modelo puso en diet_data al llamar a save_ai_diet.
//  · exactData: la dieta tal cual la devolvió una herramienta (en este turno)
//    o la que el cliente tiene en pantalla, para ESE socio. Puede no haberla.
// Si existe la exacta y lo que propone el modelo es esa misma dieta (o no
// manda texto, o indica from_context), se guarda la exacta: lo que se asigna
// es lo que vio el admin, sin líneas perdidas ni retoques de la copia.
// Si el modelo manda una dieta claramente distinta, se respeta la suya.
export function resolveDietForSave(modelData, exactData) {
  const model = normalizeDietData(modelData)
  const exact = normalizeDietData(exactData)
  if (!exact) return model
  const useExact = !model || wantsContextDiet(modelData) || dietTextSimilarity(model.fullDietContent, exact.fullDietContent) >= 0.6
  if (!useExact) return model
  const pick = (k) => exact.macros[k] ?? model?.macros?.[k] ?? null
  const out = {
    fullDietContent: exact.fullDietContent,
    macros: { calories: pick('calories'), protein_g: pick('protein_g'), carbs_g: pick('carbs_g'), fat_g: pick('fat_g') },
  }
  const name = exact.member_name || model?.member_name
  const tipo = exact.tipo_dieta || model?.tipo_dieta
  if (name) out.member_name = name
  if (tipo) out.tipo_dieta = tipo
  return out
}

// Busca, para un socio, la dieta exacta disponible en este turno: primero la
// que haya devuelto una herramienta ahora mismo (la más reciente) y, si no,
// la última que el cliente tiene en pantalla (lastDietContext).
export function findExactDiet({ memberId, toolResults, lastDietContext }) {
  const sameMember = (id) => !id || !memberId || id === memberId
  const fromTurn = Object.values(toolResults || {})
    .filter(r => r && r.diet_generated && r.diet_data && sameMember(r.member_id))
    .map(r => r.diet_data)
    .filter(d => normalizeDietData(d))
  if (fromTurn.length > 0) return fromTurn[fromTurn.length - 1]
  if (lastDietContext && sameMember(lastDietContext.member_id) && normalizeDietData(lastDietContext)) {
    return {
      fullDietContent: lastDietContext.fullDietContent,
      macros: lastDietContext.macros,
      member_name: lastDietContext.member_name,
    }
  }
  return null
}
