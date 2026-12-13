import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { sendNativePush } from '@/lib/push'
import { sendPushToUser } from '@/lib/webpush'
import { adaptExistingDiet } from '@/lib/dietGeneration'
import { compareProgressPhotos } from '@/lib/photoAnalysis'
import { generateRoutineForMember, GOAL_FROM_ONBOARDING } from '@/lib/routineGeneration'
import { gatherStepsCompliance } from '@/lib/activityContext'
import { getAssignedTrainer } from '@/lib/staffAccess'

// Analiza fotos + adapta dieta (con su propio análisis de fotos) + genera
// rutina (con su propio análisis de fotos) en paralelo — varias llamadas de
// IA encadenadas, alguna de visión. Margen amplio para no cortar a mitad.
export const maxDuration = 120

const schema = z.object({
  memberId: z.string().uuid(),
  groupId: z.string().uuid(),
  weight: z.number().positive(),
  measurements: z.object({
    neck: z.number().nullable().optional(),
    chest: z.number().nullable().optional(),
    waist: z.number().nullable().optional(),
    hips: z.number().nullable().optional(),
    // arms/legs (medida única) se mantienen para la app antigua de la App
    // Store, que sigue enviando solo estos. Los *Left/*Right los envía la
    // build nueva; ambos formatos conviven.
    arms: z.number().nullable().optional(),
    legs: z.number().nullable().optional(),
    armsLeft: z.number().nullable().optional(),
    armsRight: z.number().nullable().optional(),
    legsLeft: z.number().nullable().optional(),
    legsRight: z.number().nullable().optional(),
    glutes: z.number().nullable().optional(),
    calves: z.number().nullable().optional(),
    calvesLeft: z.number().nullable().optional(),
    calvesRight: z.number().nullable().optional(),
  }).optional().default({}),
  feeling: z.object({
    dietAdherence: z.boolean().nullable().optional(),
    activityAdherence: z.boolean().nullable().optional(),
    mood: z.string().nullable().optional(),
    digestion: z.string().nullable().optional(),
    stressLevel: z.string().nullable().optional(),
    appetite: z.string().nullable().optional(),
    sleepQuality: z.string().nullable().optional(),
  }).optional().default({}),
  notes: z.string().max(2000).optional().default(''),
  // 3 fotos (app antigua: frente/lado/espalda) o 4 (build nueva, que añade
  // el lado derecho). Aceptar ambos rangos evita romper la app ya instalada.
  photos: z.array(z.object({
    type: z.enum(['front', 'side', 'back', 'side_right']),
    path: z.string().min(1),
  })).min(3).max(4),
})

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

function buildFeelingNotes(feeling, notes) {
  const parts = []
  if (feeling.dietAdherence !== null && feeling.dietAdherence !== undefined) {
    parts.push(`Seguimiento dieta: ${feeling.dietAdherence ? 'Sí' : 'No'}`)
  }
  if (feeling.activityAdherence !== null && feeling.activityAdherence !== undefined) {
    parts.push(`Seguimiento pasos/actividad: ${feeling.activityAdherence ? 'Sí' : 'No'}`)
  }
  if (feeling.mood) parts.push(`Estado anímico: ${feeling.mood}`)
  if (feeling.digestion) parts.push(`Digestiones: ${feeling.digestion}`)
  if (feeling.stressLevel) parts.push(`Estrés semanal: ${feeling.stressLevel}`)
  if (feeling.appetite) parts.push(`Apetito: ${feeling.appetite}`)
  if (feeling.sleepQuality) parts.push(`Calidad del sueño: ${feeling.sleepQuality}`)
  if (notes) parts.push(`Observaciones: ${notes}`)
  return parts.join(' | ')
}

export async function POST(req) {
  const supabase = getSupabase()
  try {
    const token = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '')
    if (!token) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    const { data: { user }, error: authError } = await supabase.auth.getUser(token)
    if (authError || !user) return NextResponse.json({ error: 'Token inválido' }, { status: 401 })

    const parsed = schema.safeParse(await req.json())
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 })
    }
    const { memberId, groupId, weight, measurements, feeling, notes, photos } = parsed.data

    if (user.id !== memberId) {
      return NextResponse.json({ error: 'Solo puedes enviar tu propia revisión' }, { status: 403 })
    }

    // 0. Ciclo de revisión: cada socio tiene un ciclo asignado por su entrenador
    // (profiles.progress_reminder_days: 7/14/21/30 días). Sin este control el
    // socio podía mandar revisión cuando quisiera, disparando cada vez análisis
    // de fotos + regeneración de dieta/rutina con IA. Sin ciclo asignado (null)
    // no se restringe.
    const { data: memberProfile } = await supabase
      .from('profiles')
      .select('progress_reminder_days')
      .eq('id', memberId)
      .maybeSingle()

    // Doble envío (doble toque en "enviar", reintento tras un corte...): visto
    // en producción con dos revisiones a 3 y 20 minutos de distancia, que
    // generaban dos borradores casi idénticos y gastaban IA dos veces.
    const { data: recentCheckin } = await supabase
      .from('member_checkins')
      .select('id, created_at')
      .eq('member_id', memberId)
      .gte('created_at', new Date(Date.now() - 10 * 60 * 1000).toISOString())
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (recentCheckin) {
      return NextResponse.json({
        error: 'Tu revisión ya se ha enviado hace un momento y tu entrenador la tiene. No hace falta volver a enviarla.',
        checkinId: recentCheckin.id,
      }, { status: 409 })
    }

    if (memberProfile?.progress_reminder_days) {
      const { data: lastCheckin } = await supabase
        .from('member_checkins')
        .select('created_at')
        .eq('member_id', memberId)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()

      // Si todavía no ha enviado ninguna revisión, el primer ciclo cuenta
      // desde que completó el cuestionario inicial, no desde el alta de la
      // cuenta — si no, un socio recién registrado podía mandar su
      // "revisión periódica" el mismo día, sin que tocara aún.
      let cycleAnchor = lastCheckin?.created_at || null
      if (!cycleAnchor) {
        const { data: onboarding } = await supabase
          .from('diet_onboarding_requests')
          .select('completed_at')
          .eq('member_id', memberId)
          .neq('status', 'pending')
          .order('completed_at', { ascending: false })
          .limit(1)
          .maybeSingle()
        cycleAnchor = onboarding?.completed_at || null
      }

      if (cycleAnchor) {
        const cadenceMs = memberProfile.progress_reminder_days * 24 * 60 * 60 * 1000
        const nextAllowedAt = new Date(cycleAnchor).getTime() + cadenceMs
        if (Date.now() < nextAllowedAt) {
          const nextDate = new Date(nextAllowedAt).toLocaleDateString('es-ES', { day: '2-digit', month: 'long' })
          // Redactado para no sonar a "algo falló": el caso típico es que el
          // socio ya mandó su revisión hace poco (a veces en la app antigua,
          // que aún no oculta el botón) y este es un segundo envío. Sin
          // contexto, "todavía no toca" sonaba a rechazo de un primer intento
          // que sí se había guardado bien.
          return NextResponse.json({
            error: `Ya has enviado tu revisión de este ciclo. La próxima estará disponible el ${nextDate}.`,
          }, { status: 403 })
        }
      }
    }

    // 1. progress_records: peso + medidas + estado, mismo registro que alimenta
    // los gráficos de evolución del socio.
    const feelingNotes = buildFeelingNotes(feeling, notes)
    const { data: progressRecord, error: prError } = await supabase
      .from('progress_records')
      .insert({
        member_id: memberId,
        date: new Date().toISOString(),
        weight_kg: weight,
        neck_cm: measurements.neck ?? null,
        chest_cm: measurements.chest ?? null,
        waist_cm: measurements.waist ?? null,
        hips_cm: measurements.hips ?? null,
        // arms_cm/legs_cm siguen siendo la medida "de referencia" para el
        // histórico y los gráficos: si llegan las bilaterales, se guarda la
        // del lado derecho (o la izquierda si solo hay esa) para que la serie
        // temporal no se corte al cambiar de app.
        arms_cm: measurements.arms ?? measurements.armsRight ?? measurements.armsLeft ?? null,
        legs_cm: measurements.legs ?? measurements.legsRight ?? measurements.legsLeft ?? null,
        arms_left_cm: measurements.armsLeft ?? null,
        arms_right_cm: measurements.armsRight ?? null,
        legs_left_cm: measurements.legsLeft ?? null,
        legs_right_cm: measurements.legsRight ?? null,
        glutes_cm: measurements.glutes ?? null,
        calves_cm: measurements.calves ?? measurements.calvesRight ?? measurements.calvesLeft ?? null,
        calves_left_cm: measurements.calvesLeft ?? null,
        calves_right_cm: measurements.calvesRight ?? null,
        diet_adherence: feeling.dietAdherence ?? null,
        activity_adherence: feeling.activityAdherence ?? null,
        mood: feeling.mood || null,
        digestion: feeling.digestion || null,
        stress_level: feeling.stressLevel || null,
        appetite: feeling.appetite || null,
        sleep_quality: feeling.sleepQuality || null,
        notes: notes || null,
      })
      .select()
      .single()
    if (prError) throw new Error(`Error guardando medidas: ${prError.message}`)

    // Mantiene sincronizado profiles.weight_kg (usado en cálculo de macros),
    // igual que hace MemberDashboard.handleAddProgress.
    await supabase.from('profiles').update({ weight_kg: weight }).eq('id', memberId)

    // 2. Buscar el group_id de la sesión de fotos anterior (si la hay) ANTES
    // de insertar la nueva, para no compararla consigo misma.
    const { data: previousPhotoRow } = await supabase
      .from('progress_photos')
      .select('group_id, date')
      .eq('member_id', memberId)
      .not('group_id', 'is', null)
      .order('date', { ascending: false })
      .limit(1)
      .maybeSingle()
    const previousGroupId = previousPhotoRow?.group_id || null

    // 3. progress_photos: las 3 fotos ya subidas al bucket por el cliente.
    const { error: photosError } = await supabase.from('progress_photos').insert(
      photos.map(p => ({
        member_id: memberId,
        photo_url: p.path,
        photo_type: p.type,
        group_id: groupId,
        date: new Date().toISOString(),
      }))
    )
    if (photosError) throw new Error(`Error guardando fotos: ${photosError.message}`)

    // 4. Dieta y rutina actualmente asignadas.
    const [{ data: currentDiet }, { data: currentWorkout }] = await Promise.all([
      supabase
        .from('member_diets')
        .select('diet_template_id, diet_templates(id, content, calories, protein_g, carbs_g, fat_g, goal_tag)')
        .eq('member_id', memberId)
        .maybeSingle(),
      supabase
        .from('member_workouts')
        .select('workout_template_id, workout_templates(id, name)')
        .eq('member_id', memberId)
        .eq('routine_slot', 'principal')
        .maybeSingle(),
    ])

    // 5. Cumplimiento REAL de pasos del periodo que cubre esta revisión (desde
    // la revisión anterior hasta hoy). Se guarda como foto fija: el entrenador
    // puede revisar semanas después y sigue viendo el periodo correcto.
    // Si el socio no registra pasos, queda null y no se muestra nada.
    let stepsSummary = null
    try {
      const { data: prevCheckin } = await supabase
        .from('member_checkins')
        .select('created_at')
        .eq('member_id', memberId)
        .neq('status', 'failed')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      stepsSummary = await gatherStepsCompliance(supabase, memberId, {
        sinceDate: prevCheckin?.created_at
          ? new Date(prevCheckin.created_at).toISOString().split('T')[0]
          : null,
      })
    } catch (stepsErr) {
      console.warn('checkin/submit steps summary error:', stepsErr.message)
    }

    // 6. Crear la fila de la revisión ya con lo que sabemos; el resto (fotos
    // comparadas + borradores) se rellena a continuación.
    const { data: checkin, error: checkinError } = await supabase
      .from('member_checkins')
      .insert({
        member_id: memberId,
        progress_record_id: progressRecord.id,
        photo_group_id: groupId,
        previous_photo_group_id: previousGroupId,
        status: 'analyzing',
        current_diet_id: currentDiet?.diet_templates?.id || null,
        current_workout_template_id: currentWorkout?.workout_templates?.id || null,
        steps_summary: stepsSummary,
      })
      .select()
      .single()
    if (checkinError) throw new Error(`Error creando la revisión: ${checkinError.message}`)

    // 7. Análisis de fotos + adaptación de dieta y rutina. Si algo falla aquí,
    // se marca la revisión como 'failed' con el motivo, pero YA quedan
    // guardadas las medidas/fotos del socio (nada se pierde).
    try {
      const newSignedUrls = await supabase.storage
        .from('progress_photos')
        .createSignedUrls(photos.map(p => p.path), 600)
      const newPhotosForAI = (newSignedUrls.data || [])
        .map((s, i) => ({ type: photos[i].type, url: s?.signedUrl }))
        .filter(p => p.url)

      let previousPhotosForAI = []
      if (previousGroupId) {
        const { data: prevPhotoRows } = await supabase
          .from('progress_photos')
          .select('photo_url, photo_type')
          .eq('group_id', previousGroupId)
        if (Array.isArray(prevPhotoRows) && prevPhotoRows.length > 0) {
          const prevSigned = await supabase.storage
            .from('progress_photos')
            .createSignedUrls(prevPhotoRows.map(p => p.photo_url), 600)
          previousPhotosForAI = (prevSigned.data || [])
            .map((s, i) => ({ type: prevPhotoRows[i].photo_type, url: s?.signedUrl }))
            .filter(p => p.url)
        }
      }

      const photoAnalysis = await compareProgressPhotos({
        newPhotos: newPhotosForAI,
        previousPhotos: previousPhotosForAI,
      })

      const checkinNotes = feelingNotes || 'sin notas adicionales'

      // Dieta y rutina se adaptan en paralelo — son independientes.
      const dietPromise = currentDiet?.diet_templates
        ? adaptExistingDiet({
            supabase,
            memberId,
            currentDietContent: currentDiet.diet_templates.content,
            currentMacros: {
              calories: currentDiet.diet_templates.calories,
              protein_g: currentDiet.diet_templates.protein_g,
              carbs_g: currentDiet.diet_templates.carbs_g,
              fat_g: currentDiet.diet_templates.fat_g,
            },
            goalTag: currentDiet.diet_templates.goal_tag || '',
            checkinNotes,
            photoAnalysis: photoAnalysis || '',
          })
        : Promise.resolve(null)

      const routinePromise = currentWorkout?.workout_templates
        ? (async () => {
            const { data: days } = await supabase
              .from('workout_days')
              .select('id')
              .eq('workout_template_id', currentWorkout.workout_templates.id)
            // 'goal' no es una columna de profiles — el objetivo real vive en
            // la respuesta del cuestionario de onboarding (mismo campo que
            // usa routineGeneration.js internamente). La consulta anterior
            // pedía una columna inexistente, PostgREST la fallaba en
            // silencio, y el check-in periódico regeneraba SIEMPRE con
            // "hipertrofia" sin importar el objetivo real del socio
            // (pérdida de grasa, mantenimiento...).
            const { data: lastOnboarding } = await supabase
              .from('diet_onboarding_requests')
              .select('responses')
              .eq('member_id', memberId)
              .in('status', ['submitted', 'completed', 'reviewed'])
              .order('created_at', { ascending: false })
              .limit(1)
              .maybeSingle()
            const onboardingObjetivo = lastOnboarding?.responses?.objetivo
            const routineGoal = GOAL_FROM_ONBOARDING[onboardingObjetivo] || 'hipertrofia'
            const routineNotes = `Revisión periódica del socio. ${checkinNotes}.${photoAnalysis ? ` Análisis visual de fotos: ${photoAnalysis}` : ''} Ajusta variedad de ejercicios y/o intensidad en consecuencia (sube si hay buena adherencia y evolución, baja/simplifica si hay fatiga, mala adherencia o molestias).`
            return generateRoutineForMember({
              supabase,
              member_id: memberId,
              criteria: {
                days_per_week: Math.max(1, days?.length || 4),
                goal: routineGoal,
                level: 'intermedio',
                session_duration_min: 60,
                notes: routineNotes,
                allow_supersets: true,
                equipment: [],
              },
            })
          })()
        : Promise.resolve(null)

      const [dietResult, routineResult] = await Promise.all([dietPromise, routinePromise])

      const updatePayload = { status: 'draft_ready', photo_analysis: photoAnalysis || null }
      if (dietResult) {
        updatePayload.draft_diet_content = dietResult.adaptedContent
        updatePayload.draft_calories = dietResult.macros?.calories || null
        updatePayload.draft_protein_g = dietResult.macros?.protein_g || null
        updatePayload.draft_carbs_g = dietResult.macros?.carbs_g || null
        updatePayload.draft_fat_g = dietResult.macros?.fat_g || null
        updatePayload.diet_change_summary = dietResult.changeSummary || null
      }
      if (routineResult) {
        updatePayload.draft_routine_data = routineResult.routine
        updatePayload.routine_change_summary = routineResult.rationale || null
      }

      await supabase.from('member_checkins').update(updatePayload).eq('id', checkin.id)
    } catch (analysisErr) {
      console.error('checkin/submit analysis error:', analysisErr)
      await supabase.from('member_checkins').update({
        status: 'failed',
        error_message: analysisErr.message,
      }).eq('id', checkin.id)
    }

    // 8. Notificar a admin + entrenador asignado.
    try {
      const { data: memberProfile } = await supabase
        .from('profiles').select('name, email').eq('id', memberId).single()
      const memberName = memberProfile?.name || memberProfile?.email?.split('@')[0] || 'Un socio'

      // Cuentas reales de admin — excluye las de prueba (@nlvipnutrition.internal,
      // usadas para QA). Bug real verificado en producción: con .limit(1) sin
      // este filtro, la revisión de Pau Mitjana y la de Elsa Leticia Díaz
      // Pereira notificaron solo a la cuenta de pruebas, y Nacho no se enteró.
      const { data: realAdmins } = await supabase
        .from('profiles').select('id').eq('role', 'admin')
        .not('email', 'like', '%@nlvipnutrition.internal')

      // Si el socio es de un entrenador (no del admin), el aviso es solo para
      // su entrenador: al admin del gimnasio no le llegan los socios de otros.
      const assigned = await getAssignedTrainer(supabase, memberId)
      const trainerId = assigned.trainerId
      const adminProfiles = assigned.isTrainerAccount ? [] : (realAdmins || [])

      const payload = {
        title: '📈 Nueva revisión recibida',
        body: `${memberName} ha enviado su revisión periódica. Revisa la propuesta de dieta y rutina.`,
        url: '/checkins',
      }

      const notifRows = []
      const notifiedIds = new Set()
      for (const admin of (adminProfiles || [])) {
        await sendNativePush(supabase, admin.id, payload)
        await sendPushToUser(supabase, admin.id, { ...payload, icon: '/icons/icon-192x192.png' })
        notifRows.push({ user_id: admin.id, title: payload.title, body: payload.body, type: 'checkin_submitted', reference_id: checkin.id, url: payload.url })
        notifiedIds.add(admin.id)
      }
      if (trainerId && !notifiedIds.has(trainerId)) {
        await sendNativePush(supabase, trainerId, payload)
        await sendPushToUser(supabase, trainerId, { ...payload, icon: '/icons/icon-192x192.png' })
        notifRows.push({ user_id: trainerId, title: payload.title, body: payload.body, type: 'checkin_submitted', reference_id: checkin.id, url: payload.url })
      }
      if (notifRows.length > 0) {
        await supabase.from('notifications').insert(notifRows)
      }
    } catch (notifErr) {
      console.warn('[Push] Error notificando revisión:', notifErr.message)
    }

    return NextResponse.json({
      success: true,
      checkinId: checkin.id,
      message: 'Tu revisión ha sido enviada. Te avisaremos cuando tu entrenador la haya revisado.',
    })
  } catch (error) {
    console.error('checkin/submit error:', error)
    return NextResponse.json({ error: error.message }, { status: 500 })
  }
}
