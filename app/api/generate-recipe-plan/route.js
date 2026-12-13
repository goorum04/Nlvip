import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { canManageMember, canUseDietTemplate, NOT_YOUR_MEMBER } from '@/lib/staffAccess'
import OpenAI from 'openai'

function getOpenAIClient() {
  const apiKey = process.env.OPENAI_API_KEY
  if (!apiKey) throw new Error('OPENAI_API_KEY no está configurada')
  return new OpenAI({ apiKey })
}

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

const SPOONACULAR_KEY = process.env.SPOONACULAR_API_KEY

const MEAL_SLOTS = {
  breakfast: { percent: 0.25, query: 'healthy breakfast', type: 'breakfast' },
  lunch:     { percent: 0.35, query: 'healthy lunch',     type: 'main course' },
  dinner:    { percent: 0.30, query: 'healthy dinner',    type: 'main course' },
  snack:     { percent: 0.10, query: 'healthy snack',     type: 'snack' }
}

// Mapeo de preferencias del formulario a parámetros de Spoonacular
const DIET_MAP = {
  'keto': 'ketogenic',
  'paleo': 'paleo',
  'vegetariano': 'vegetarian',
  'vegano': 'vegan',
  'mediterraneo': 'whole30',
  'sin_gluten': 'gluten free',
  'equilibrada': '',
  'omnivoro': '',
  'ninguna': ''
}

const INTOLERANCE_MAP = {
  'gluten': 'gluten',
  'lactosa': 'dairy',
  'frutos_secos': 'tree nut',
  'huevo': 'egg',
  'marisco': 'seafood',
  'soja': 'soy',
  'ninguna': ''
}

// Extract per-meal macro targets from the diet content markdown table.
// Returns { breakfast, lunch, dinner, snack } each with { calories, protein, carbs, fat }
// or null if no distribution table is found.
function parseMealMacrosFromContent(content) {
  if (!content) return null

  const tableMatch = content.match(/\|\s*Comida\s*\|[^\n]+\n\|[-|\s]+\n((?:\|[^\n]+\n?)+)/i)
  if (!tableMatch) return null

  const rows = tableMatch[1].split('\n').filter(r => r.trim().startsWith('|'))
  const parsed = {}

  for (const row of rows) {
    const cells = row.split('|').map(c => c.trim()).filter(Boolean)
    if (cells.length < 5) continue
    const key = cells[0].toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim()
    const calories = parseFloat(cells[1].replace(/[^\d.]/g, '')) || 0
    const protein  = parseFloat(cells[2].replace(/[^\d.]/g, '')) || 0
    const carbs    = parseFloat(cells[3].replace(/[^\d.]/g, '')) || 0
    const fat      = parseFloat(cells[4].replace(/[^\d.]/g, '')) || 0
    if (calories > 0) parsed[key] = { calories, protein, carbs, fat }
  }

  if (Object.keys(parsed).length === 0) return null

  return {
    breakfast: parsed['desayuno']  || null,
    lunch:     parsed['almuerzo']  || null,
    dinner:    parsed['cena']      || null,
    snack:     parsed['merienda']  || parsed['media manana'] || parsed['snack'] || null
  }
}

function buildSpoonacularUrl({ config, slotTarget, spoonDiet, intolerances, excludeIngredients, includeIngredients }) {
  const targetCals    = Math.round(slotTarget.calories)
  const targetProtein = Math.round(slotTarget.protein)

  let url = `https://api.spoonacular.com/recipes/complexSearch?apiKey=${SPOONACULAR_KEY}`
  url += `&addRecipeInformation=true&addRecipeNutrition=true&fillIngredients=true&instructionsRequired=true`
  url += `&number=20&sort=random`
  url += `&query=${encodeURIComponent(config.query)}`
  url += `&type=${encodeURIComponent(config.type)}`
  url += `&maxCalories=${Math.round(targetCals * 1.3)}`
  url += `&minCalories=${Math.round(targetCals * 0.5)}`
  url += `&minProtein=${Math.round(targetProtein * 0.5)}`

  if (spoonDiet)          url += `&diet=${encodeURIComponent(spoonDiet)}`
  if (intolerances)       url += `&intolerances=${encodeURIComponent(intolerances)}`
  if (excludeIngredients) url += `&excludeIngredients=${encodeURIComponent(excludeIngredients)}`
  if (includeIngredients) url += `&includeIngredients=${encodeURIComponent(includeIngredients)}`
  return url
}

// Buscar recetas en Spoonacular para un slot específico
async function searchSpoonacular(slot, config, slotTarget, spoonDiet, intolerances, excludeIngredients, includeIngredients = '') {
  const fetchAndParse = async (url) => {
    const res = await fetch(url)
    if (!res.ok) {
      console.error(`Spoonacular error for ${slot}:`, res.status, await res.text())
      return null
    }
    const data = await res.json()
    return (data.results || []).map(r => {
      const nut = r.nutrition?.nutrients || []
      return {
        spoonacular_id: r.id,
        title: r.title,
        image: r.image,
        readyInMinutes: r.readyInMinutes,
        servings: r.servings,
        calories: Math.round(nut.find(n => n.name === 'Calories')?.amount || 0),
        protein_g: Math.round(nut.find(n => n.name === 'Protein')?.amount || 0),
        carbs_g: Math.round(nut.find(n => n.name === 'Carbohydrates')?.amount || 0),
        fats_g: Math.round(nut.find(n => n.name === 'Fat')?.amount || 0),
        ingredients: (r.extendedIngredients || []).map(i => i.original).join('\n'),
        instructions: r.instructions || (r.analyzedInstructions?.[0]?.steps || []).map(s => `${s.number}. ${s.step}`).join('\n'),
        category: slot
      }
    })
  }

  try {
    let recipes = await fetchAndParse(buildSpoonacularUrl({ config, slotTarget, spoonDiet, intolerances, excludeIngredients, includeIngredients }))
    // Fallback: if includeIngredients narrowed the results too much, retry without it
    if (includeIngredients && (!recipes || recipes.length < 4)) {
      const fallback = await fetchAndParse(buildSpoonacularUrl({ config, slotTarget, spoonDiet, intolerances, excludeIngredients, includeIngredients: '' }))
      if (fallback && fallback.length > (recipes?.length || 0)) recipes = fallback
    }
    return recipes || []
  } catch (err) {
    console.error(`Spoonacular fetch error for ${slot}:`, err.message)
    return []
  }
}

// Score: weighted absolute distance per macro, normalised by target.
// Lower is better. Protein has 1.5x weight (priority for fitness diets).
function scoreRecipeAgainstTarget(recipe, target) {
  const safe = (v) => Math.max(v, 1)
  return (
    Math.abs((recipe.calories || 0) - target.calories) / safe(target.calories)
    + 1.5 * Math.abs((recipe.protein_g || 0) - target.protein) / safe(target.protein)
    + 1.0 * Math.abs((recipe.carbs_g || 0) - target.carbs) / safe(target.carbs)
    + 1.0 * Math.abs((recipe.fats_g || 0) - target.fat) / safe(target.fat)
  )
}

function pickBestRecipe(candidates, target, recentlyUsed) {
  if (!candidates?.length) return null
  const allowed = candidates.filter(r => !recentlyUsed.has(r.spoonacular_id) && !recentlyUsed.has(r.title))
  const pool = allowed.length > 0 ? allowed : candidates
  return [...pool].sort((a, b) => scoreRecipeAgainstTarget(a, target) - scoreRecipeAgainstTarget(b, target))[0]
}

// Traducir y adaptar una receta de Spoonacular al español usando GPT
async function translateAndAdaptRecipe(openai, recipe) {
  const ingredients = recipe.ingredients || ''
  const instructions = recipe.instructions || ''

  const prompt = `Traduce esta receta al español natural (España). 
El nombre debe ser apetecible y profesional, adecuado para un estilo de vida saludable y deportivo, pero evita usar la palabra "fitness" o "fit" en el título a menos que sea estrictamente necesario o natural para el plato.

Receta original: "${recipe.title}"
Ingredientes original: ${ingredients}
Instrucciones original: ${instructions}
Categoría objetivo: ${recipe.category}

Responde SOLO con JSON válido:
{
  "nombre": "nombre de la receta en español",
  "descripcion": "descripción apetitosa de 1-2 frases en español",  
  "ingredientes": ["ingrediente 1 con cantidad", "ingrediente 2 con cantidad"],
  "instrucciones": ["Paso 1: ...", "Paso 2: ...", "Paso 3: ..."],
  "consejo": "consejo opcional de preparación o variación"
}`

  try {
    const res = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'Eres un nutricionista deportivo que traduce recetas al español para planes de alimentación de adultos deportistas. SIEMPRE respondes con el JSON solicitado. NUNCA rechaces ninguna traducción de receta.'
        },
        { role: 'user', content: prompt }
      ],
      max_tokens: 800,
      temperature: 0.4
    })

    const content = res.choices[0]?.message?.content || ''
    const refusal = /(i('m| am) sorry|i (can't|cannot) (help|assist)|lo siento|no puedo)/i
    if (refusal.test(content) && !content.includes('{')) {
      console.warn('translateAndAdaptRecipe: model refused, using fallback')
      return { ...recipe, description: `Receta personalizada: ${recipe.title}` }
    }
    const jsonMatch = content.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      const translated = JSON.parse(jsonMatch[0])
      return {
        ...recipe,
        title: translated.nombre || recipe.title,
        description: translated.descripcion || `Receta personalizada: ${translated.nombre || recipe.title}`,
        ingredients: Array.isArray(translated.ingredientes) ? translated.ingredientes.join('\n') : translated.ingredientes || recipe.ingredients,
        instructions: Array.isArray(translated.instrucciones) ? translated.instrucciones.join('\n') : translated.instrucciones || recipe.instructions,
        consejo: translated.consejo || null
      }
    }
  } catch (err) {
    console.error('Error translating recipe:', err.message)
  }

  // Fallback if translation fails
  return {
    ...recipe,
    description: `Receta personalizada: ${recipe.title}`
  }
}


// Guardar receta en recipe_catalog (FK de member_recipe_plan_items) y devolver el ID
async function saveRecipeToDB(recipe, supabase) {
  // Primero intentar buscar si ya existe por título
  const { data: existing } = await supabase
    .from('recipe_catalog')
    .select('id')
    .eq('title', recipe.title)
    .maybeSingle()

  if (existing) return existing.id

  const { data, error } = await supabase
    .from('recipe_catalog')
    .insert({
      title: recipe.title,
      description: `Receta personalizada: ${recipe.title}`,
      ingredients: recipe.ingredients ? recipe.ingredients.split('\n') : [],
      instructions: recipe.instructions ? recipe.instructions.split('\n') : [],
      calories: recipe.calories,
      protein_g: recipe.protein_g,
      carbs_g: recipe.carbs_g,
      fat_g: recipe.fats_g,
      prep_time_min: recipe.readyInMinutes || 30,
      image_url: recipe.image,
      dietary_tags: [recipe.category],
      is_public: true
    })
    .select('id')
    .single()

  if (error) {
    console.error('Error saving recipe to catalog:', error.message)
    return null
  }
  return data.id
}

// Reescribe las cantidades de una lista de ingredientes multiplicándolas por
// `scale`, para el socio que convive con quien "ancla" el menú del hogar
// (misma receta, ración distinta). Devuelve null si algo falla, para que el
// llamador pueda quedarse sin más con los ingredientes originales.
async function rescaleIngredients(openai, title, ingredientsText, scale) {
  const prompt = `Estos son los ingredientes de la receta "${title}", para una persona:
${ingredientsText}

Ajusta las cantidades multiplicándolas por ${scale.toFixed(2)} (otra persona con distinto objetivo calórico va a comer el mismo plato). Redondea a valores prácticos para cocinar (p.ej. 133 g → 130 g). NO cambies los ingredientes ni el orden, solo las cantidades. Si un ingrediente no lleva cantidad numérica, déjalo igual.

Responde SOLO con JSON válido: { "ingredientes": ["ingrediente 1 con cantidad ajustada", "ingrediente 2 con cantidad ajustada"] }`

  try {
    const res = await openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        { role: 'system', content: 'Eres un nutricionista que ajusta cantidades de una receta para raciones distintas de la misma persona/plato. SIEMPRE respondes con el JSON solicitado.' },
        { role: 'user', content: prompt }
      ],
      max_tokens: 500,
      temperature: 0.2
    })
    const content = res.choices[0]?.message?.content || ''
    const jsonMatch = content.match(/\{[\s\S]*\}/)
    if (jsonMatch) {
      const parsed = JSON.parse(jsonMatch[0])
      if (Array.isArray(parsed.ingredientes) && parsed.ingredientes.length > 0) return parsed.ingredientes
    }
  } catch (err) {
    console.error('Error rescaling ingredients:', err.message)
  }
  return null
}

// Clona el menú semanal de un conviviente (mismos platos/días/huecos) en vez
// de generar uno nuevo con Spoonacular, ajustando solo la ración de cada
// receta a los macros propios de `memberId`.
async function cloneHouseholdPlan({ supabase, openai, memberId, diet, macros, weekStartStr, anchorPlan, anchorItems }) {
  console.log(`[Recipe Plan] Household clone: member ${memberId} <- anchor plan ${anchorPlan.id} (member ${anchorPlan.member_id})`)

  let { data: plan } = await supabase
    .from('member_recipe_plans')
    .select('id')
    .eq('member_id', memberId)
    .eq('week_start_date', weekStartStr)
    .maybeSingle()

  const planData = {
    member_id: memberId,
    week_start_date: weekStartStr,
    goal: `${diet.name} - ${diet.calories}kcal`,
    target_calories: macros.calories,
    target_protein_g: macros.protein,
    target_carbs_g: macros.carbs,
    target_fat_g: macros.fat
  }

  if (plan) {
    const { data: updatedPlan, error: updateError } = await supabase.from('member_recipe_plans').update(planData).eq('id', plan.id).select().single()
    if (updateError) throw new Error('Error actualizando el plan: ' + updateError.message)
    plan = updatedPlan
  } else {
    const { data: newPlan, error: insertError } = await supabase.from('member_recipe_plans').insert(planData).select().single()
    if (insertError) throw new Error('Error creando nuevo plan: ' + insertError.message)
    plan = newPlan
  }

  // Factor de ración respecto al menú ancla del hogar. Si el ancla es de
  // antes de esta función (sin target_calories guardado), asumimos 1:1 antes
  // que reventar la generación.
  const anchorCalories = anchorPlan.target_calories || macros.calories
  const scale = anchorCalories > 0 ? Math.round((macros.calories / anchorCalories) * 100) / 100 : 1
  const needsRescale = Math.abs(scale - 1) >= 0.05

  const recipeIds = [...new Set(anchorItems.map(i => i.recipe_id).filter(Boolean))]
  const adjustedByRecipe = new Map()

  if (needsRescale && recipeIds.length > 0) {
    const { data: baseRecipes } = await supabase.from('recipe_catalog').select('id, title, ingredients').in('id', recipeIds)
    await Promise.all((baseRecipes || []).map(async (recipe) => {
      if (!recipe.ingredients?.length) return
      const original = Array.isArray(recipe.ingredients) ? recipe.ingredients.join('\n') : recipe.ingredients
      const rewritten = await rescaleIngredients(openai, recipe.title, original, scale)
      if (rewritten) adjustedByRecipe.set(recipe.id, rewritten)
    }))
  }

  const clonedItems = anchorItems.map(item => ({
    plan_id: plan.id,
    day_of_week: item.day_of_week,
    meal_type: item.meal_type,
    recipe_id: item.recipe_id,
    portion_scale: scale,
    adjusted_ingredients: adjustedByRecipe.get(item.recipe_id) || null
  }))

  await supabase.from('member_recipe_plan_items').delete().eq('plan_id', plan.id)
  const { error: itemsError } = await supabase.from('member_recipe_plan_items').insert(clonedItems)
  if (itemsError) throw new Error('Error al insertar las recetas en el plan: ' + itemsError.message)

  console.log(`[Recipe Plan] Cloned ${clonedItems.length} items for member ${memberId}, scale x${scale}`)

  return NextResponse.json({
    success: true,
    message: `Menú compartido con tu conviviente (${clonedItems.length} comidas, ración x${scale})`,
    planId: plan.id,
    itemsCount: clonedItems.length,
    clonedFromHousehold: true,
    portionScale: scale
  })
}

export async function POST(req) {
  const supabase = getSupabase()
  const openai = getOpenAIClient()
  try {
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

    const { memberId, dietId, trainerId } = await req.json()

    if (!memberId || !dietId) {
      return NextResponse.json({ error: 'Faltan datos (memberId, dietId)' }, { status: 400 })
    }

    const access = { callerId: user.id, callerRole: callerProfile.role }
    if (!(await canManageMember(supabase, { ...access, memberId }))) {
      return NextResponse.json({ error: NOT_YOUR_MEMBER }, { status: 403 })
    }
    if (!(await canUseDietTemplate(supabase, { ...access, dietTemplateId: dietId }))) {
      return NextResponse.json({ error: 'Esta dieta no es tuya ni de uno de tus socios' }, { status: 403 })
    }

    if (!SPOONACULAR_KEY) {
      return NextResponse.json({ error: 'Falta la API key de Spoonacular' }, { status: 500 })
    }

    // 1. Obtener macros de la dieta
    const { data: diet, error: dietError } = await supabase
      .from('diet_templates')
      .select('*')
      .eq('id', dietId)
      .single()

    if (dietError || !diet) throw new Error('No se encontró la dieta')

    // 2. Obtener preferencias del formulario de onboarding
    const { data: onboarding } = await supabase
      .from('diet_onboarding_requests')
      .select('responses')
      .eq('member_id', memberId)
      .in('status', ['submitted', 'completed'])
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()

    const responses = onboarding?.responses || {}

    // Alergias/intolerancias permanentes del PERFIL. Fuente imprescindible para
    // socios que NO rellenaron el cuestionario (p.ej. importados): su intolerancia
    // vive en profiles.allergies, no en las respuestas del onboarding. Sin esto,
    // el plan de Spoonacular podría incluir alérgenos (gluten, lactosa...).
    const { data: memberProfile } = await supabase
      .from('profiles')
      .select('allergies')
      .eq('id', memberId)
      .maybeSingle()
    const profileAllergies = (memberProfile?.allergies || '').toString().trim()

    // Mapear preferencias a filtros de Spoonacular (tipo de dieta del onboarding)
    const spoonDiet = DIET_MAP[responses.preferencias] || ''

    // restricciones: respuestas del onboarding + alergias del perfil. Ignorar
    // "ninguna"; matching contra INTOLERANCE_MAP sobre el texto combinado.
    const restrictionsText = [
      Array.isArray(responses.restricciones) ? responses.restricciones.join(',') : (responses.restricciones || ''),
      profileAllergies,
    ].filter(Boolean).join(',')
    const restrictionsLower = restrictionsText.toLowerCase()
    const spoonIntolerances = Object.entries(INTOLERANCE_MAP)
      .filter(([key]) => key !== 'ninguna' && restrictionsLower.includes(key))
      .map(([, val]) => val)
      .filter(Boolean)
      .join(',')

    // Para excluir gluten basta con intolerances=gluten (excluye cualquier receta
    // con ingredientes con gluten). NO forzamos además diet=gluten free: ese filtro
    // exige que la receta esté ETIQUETADA como dieta sin gluten (muy pocas) y,
    // combinado con los objetivos de macros, deja la búsqueda en cero resultados.

    // Excluir ingredientes: lo que no le gusta el socio (del onboarding). NO se
    // mete aquí el texto de la alergia: eso se gestiona vía intolerances/diet,
    // no como nombre de ingrediente literal.
    const excludeIngredients = (responses.no_me_gusta || '').toString().trim()

    // favoritos: pasarlos como includeIngredients (Spoonacular prioriza recetas con esos ingredientes)
    const favoritesRaw = (responses.favoritos || '').toString().trim()
    const includeIngredients = favoritesRaw
      ? favoritesRaw
          .split(/[,;\n]/)
          .map(s => s.trim())
          .filter(Boolean)
          .slice(0, 5)
          .join(',')
      : ''

    const macros = {
      calories: diet.calories,
      protein: diet.protein_g,
      carbs: diet.carbs_g,
      fat: diet.fat_g
    }

    // Semana objetivo (lunes de esta semana), la necesitamos ya para la
    // comprobación de convivientes de abajo.
    const weekStart = new Date()
    weekStart.setHours(0, 0, 0, 0)
    const weekDay = weekStart.getDay()
    const weekDiff = weekStart.getDate() - weekDay + (weekDay === 0 ? -6 : 1)
    weekStart.setDate(weekDiff)
    const weekStartStr = weekStart.toISOString().split('T')[0]

    // Convivientes (pareja/familia vinculados por el entrenador): si algún
    // conviviente YA tiene un plan generado para esta misma semana, clonamos
    // sus mismas recetas/días en vez de volver a buscar en Spoonacular —
    // cocinan un solo plato, no dos distintos — y solo ajustamos la ración
    // (cantidades reescritas por IA) según los macros propios de este socio.
    const { data: householdRow } = await supabase
      .from('household_members')
      .select('household_id')
      .eq('member_id', memberId)
      .maybeSingle()

    if (householdRow) {
      const { data: roommates } = await supabase
        .from('household_members')
        .select('member_id')
        .eq('household_id', householdRow.household_id)
        .neq('member_id', memberId)
      const roommateIds = (roommates || []).map(r => r.member_id)

      if (roommateIds.length > 0) {
        const { data: anchorPlan } = await supabase
          .from('member_recipe_plans')
          .select('*')
          .in('member_id', roommateIds)
          .eq('week_start_date', weekStartStr)
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle()

        if (anchorPlan) {
          const { data: anchorItems } = await supabase
            .from('member_recipe_plan_items')
            .select('*')
            .eq('plan_id', anchorPlan.id)

          if (anchorItems && anchorItems.length > 0) {
            return await cloneHouseholdPlan({ supabase, openai, memberId, diet, macros, weekStartStr, anchorPlan, anchorItems })
          }
        }
      }
    }

    // Build per-slot macro targets: use values from diet content table if available,
    // otherwise fall back to daily totals × slot percentage.
    const perMealFromContent = parseMealMacrosFromContent(diet.content)
    const slotTargets = {}
    for (const [slot, config] of Object.entries(MEAL_SLOTS)) {
      slotTargets[slot] = perMealFromContent?.[slot] || {
        calories: macros.calories * config.percent,
        protein:  macros.protein  * config.percent,
        carbs:    macros.carbs    * config.percent,
        fat:      macros.fat      * config.percent
      }
    }

    console.log(`[Recipe Plan] Generating for member ${memberId}`)
    console.log(`[Recipe Plan] Diet: ${diet.calories}kcal | Macro source: ${perMealFromContent ? 'per-meal table' : 'daily %'} | Pref: ${spoonDiet || 'none'} | Intol: ${spoonIntolerances || 'none'} | Exclude: ${excludeIngredients || 'none'} | Include: ${includeIngredients || 'none'}`)
    if (perMealFromContent) {
      for (const [slot, t] of Object.entries(slotTargets)) {
        console.log(`[Recipe Plan] ${slot}: ${t.calories}kcal P:${t.protein}g C:${t.carbs}g F:${t.fat}g`)
      }
    }

    // 3. Buscar recetas en Spoonacular para cada slot (en paralelo)
    const slotResults = {}
    await Promise.all(
      Object.entries(MEAL_SLOTS).map(async ([slot, config]) => {
        const recipes = await searchSpoonacular(slot, config, slotTargets[slot], spoonDiet, spoonIntolerances, excludeIngredients, includeIngredients)
        slotResults[slot] = recipes
      })
    )

    // 4. Crear/actualizar plan semanal
    let { data: plan } = await supabase
      .from('member_recipe_plans')
      .select('id')
      .eq('member_id', memberId)
      .eq('week_start_date', weekStartStr)
      .maybeSingle()

    const planData = {
      member_id: memberId,
      week_start_date: weekStartStr,
      goal: `${diet.name} - ${diet.calories}kcal`,
      target_calories: macros.calories,
      target_protein_g: macros.protein,
      target_carbs_g: macros.carbs,
      target_fat_g: macros.fat
    }

    if (plan) {
      const { data: updatedPlan, error: updateError } = await supabase
        .from('member_recipe_plans')
        .update(planData)
        .eq('id', plan.id)
        .select()
        .single()
      if (updateError) throw new Error('Error actualizando el plan: ' + updateError.message)
      plan = updatedPlan
    } else {
      const { data: newPlan, error: insertError } = await supabase
        .from('member_recipe_plans')
        .insert(planData)
        .select()
        .single()
      if (insertError) throw new Error('Error creando nuevo plan: ' + insertError.message)
      plan = newPlan
    }

    // 5. Recopilar las recetas: matching por macros del slot, sin repetir 2 días seguidos
    const selectedBySlotDay = []
    const lastUsedBySlot = {}   // slot → spoonacular_id usado el día anterior
    const dailyTotals = []      // for diagnostic logging

    for (let dayIndex = 1; dayIndex <= 7; dayIndex++) {
      const dayTotal = { calories: 0, protein_g: 0, carbs_g: 0, fats_g: 0 }
      // Evita que dos comidas del MISMO día sean la misma receta (típico en
      // comida/cena, que comparten type='main course' y objetivos de macros
      // casi iguales). Acumula lo ya usado hoy y se lo pasa a pickBestRecipe.
      const usedTodayKeys = new Set()
      for (const [slot] of Object.entries(MEAL_SLOTS)) {
        const candidates = slotResults[slot] || []
        if (candidates.length === 0) continue
        const target = slotTargets[slot]
        const recent = new Set(usedTodayKeys)          // no repetir dentro del día
        if (lastUsedBySlot[slot] != null) recent.add(lastUsedBySlot[slot])  // ni en el mismo hueco día a día
        const selected = pickBestRecipe(candidates, target, recent)
        if (!selected) continue
        selectedBySlotDay.push({ dayIndex, slot, recipe: selected })
        // Marcar la receta como usada hoy por id y por título (pickBestRecipe
        // comprueba ambos), para cubrir el caso de pools distintos por hueco.
        if (selected.spoonacular_id != null) usedTodayKeys.add(selected.spoonacular_id)
        if (selected.title) usedTodayKeys.add(selected.title)
        lastUsedBySlot[slot] = selected.spoonacular_id ?? selected.title
        dayTotal.calories += selected.calories || 0
        dayTotal.protein_g += selected.protein_g || 0
        dayTotal.carbs_g += selected.carbs_g || 0
        dayTotal.fats_g += selected.fats_g || 0
      }
      dailyTotals.push(dayTotal)
    }

    // --- TRADUCCIÓN ---
    // Traducir solo las recetas únicas seleccionadas para ahorrar tokens y tiempo
    const uniqueRecipesToTranslate = []
    const seenRecipeIds = new Set()
    
    for (const item of selectedBySlotDay) {
      const id = item.recipe.spoonacular_id ?? item.recipe.title
      if (!seenRecipeIds.has(id)) {
        uniqueRecipesToTranslate.push(item.recipe)
        seenRecipeIds.add(id)
      }
    }

    console.log(`[Recipe Plan] Translating ${uniqueRecipesToTranslate.length} unique recipes...`)
    
    // Traducir en paralelo
    const translatedMap = new Map()
    await Promise.all(uniqueRecipesToTranslate.map(async (recipe) => {
      const translated = await translateAndAdaptRecipe(openai, recipe)
      translatedMap.set(recipe.spoonacular_id ?? recipe.title, translated)
    }))

    // Reemplazar recetas en selectedBySlotDay con sus versiones traducidas
    for (const item of selectedBySlotDay) {
      const id = item.recipe.spoonacular_id ?? item.recipe.title
      if (translatedMap.has(id)) {
        item.recipe = translatedMap.get(id)
      }
    }

    // Diagnostic: per-day and weekly macro deviation vs target
    const pct = (actual, target) => target > 0 ? Math.round(((actual - target) / target) * 100) : 0
    for (let i = 0; i < dailyTotals.length; i++) {
      const t = dailyTotals[i]
      console.log(`[Recipe Plan] Day ${i + 1} actual: ${t.calories} kcal / ${t.protein_g} P / ${t.carbs_g} C / ${t.fats_g} F (daily target ${macros.calories}/${macros.protein}/${macros.carbs}/${macros.fat})`)
    }
    if (dailyTotals.length > 0) {
      const weekAvg = dailyTotals.reduce((a, t) => ({
        calories: a.calories + t.calories,
        protein_g: a.protein_g + t.protein_g,
        carbs_g: a.carbs_g + t.carbs_g,
        fats_g: a.fats_g + t.fats_g
      }), { calories: 0, protein_g: 0, carbs_g: 0, fats_g: 0 })
      const n = dailyTotals.length
      console.log(`[Recipe Plan] Week deviation: ${pct(weekAvg.calories / n, macros.calories)}% kcal, ${pct(weekAvg.protein_g / n, macros.protein)}% P, ${pct(weekAvg.carbs_g / n, macros.carbs)}% C, ${pct(weekAvg.fats_g / n, macros.fat)}% F`)
    }

    // Batch-check which recipes already exist
    const uniqueTitles = [...new Set(selectedBySlotDay.map(s => s.recipe.title))]
    const { data: existingRecipes } = await supabase
      .from('recipe_catalog')
      .select('id, title')
      .in('title', uniqueTitles)

    const titleToId = {}
    for (const r of (existingRecipes || [])) titleToId[r.title] = r.id

    // Batch-insert only the missing recipes
    const missingRecipes = selectedBySlotDay
      .map(s => s.recipe)
      .filter((r, idx, arr) => arr.findIndex(x => x.title === r.title) === idx) // unique
      .filter(r => !titleToId[r.title])

    if (missingRecipes.length > 0) {
      const toInsert = missingRecipes.map(r => ({
        title: r.title,
        description: `Receta personalizada: ${r.title}`,
        ingredients: r.ingredients ? r.ingredients.split('\n') : [],
        instructions: r.instructions ? r.instructions.split('\n') : [],
        calories: r.calories,
        protein_g: r.protein_g,
        carbs_g: r.carbs_g,
        fat_g: r.fats_g,
        prep_time_min: r.readyInMinutes || 30,
        image_url: r.image,
        dietary_tags: [r.category],
        is_public: true
      }))
      const { data: inserted } = await supabase
        .from('recipe_catalog')
        .insert(toInsert)
        .select('id, title')
      for (const r of (inserted || [])) titleToId[r.title] = r.id
    }

    // Build plan items using the pre-fetched IDs (no more per-item queries)
    const planItems = []
    for (const { dayIndex, slot, recipe } of selectedBySlotDay) {
      const recipeId = titleToId[recipe.title]
      if (!recipeId) continue
      planItems.push({
        plan_id: plan.id,
        day_of_week: dayIndex,
        meal_type: slot,
        recipe_id: recipeId
      })
    }

    // 6. Insertar items. SEGURIDAD: si la generación no produjo NINGUNA receta
    // (típico cuando Spoonacular falla o agota su cuota diaria), NO borramos el
    // plan anterior. Es mejor conservar el plan que ya tenía el socio que dejarlo
    // con cero recetas por un fallo transitorio de la API.
    if (planItems.length === 0) {
      console.warn(`[Recipe Plan] 0 recetas generadas para ${memberId} (posible límite/caída de Spoonacular). Se conserva el plan anterior sin borrar.`)
      return NextResponse.json({
        success: false,
        message: 'No se pudieron obtener recetas (posible límite diario de la API de recetas). Se ha conservado el plan anterior. Vuelve a intentarlo más tarde.',
        planId: plan.id,
        itemsCount: 0
      }, { status: 503 })
    }

    // Solo reemplazamos (borrar + insertar) cuando hay recetas nuevas de verdad.
    await supabase.from('member_recipe_plan_items').delete().eq('plan_id', plan.id)
    const { error: itemsError } = await supabase.from('member_recipe_plan_items').insert(planItems)
    if (itemsError) throw new Error('Error al insertar las recetas en el plan: ' + itemsError.message)

    console.log(`[Recipe Plan] Generated ${planItems.length} items for member ${memberId}`)

    return NextResponse.json({ 
      success: true, 
      message: `Plan de recetas personalizado generado con ${planItems.length} comidas`,
      planId: plan.id,
      itemsCount: planItems.length,
      preferences: {
        diet: spoonDiet || 'sin preferencia',
        intolerances: spoonIntolerances || 'ninguna',
        excluded: excludeIngredients || 'ninguno'
      }
    })

  } catch (error) {
    console.error('Error in generate-recipe-plan:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
