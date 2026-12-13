import { NextResponse } from 'next/server'
import * as Sentry from '@sentry/nextjs'
import { createClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { checkRateLimit, getIdentifier } from '@/lib/rateLimit'
import { persistRoutine } from '@/lib/routinePersistence'
import { canManageMember, NOT_YOUR_MEMBER } from '@/lib/staffAccess'
import { getLatestOnboardingResponses, onboardingHealthText } from '@/lib/onboardingResponses'
import {
  detectInjuries,
  getBlockedMuscles,
  describeInjuries
} from '@/lib/injuryValidation'

const exerciseSchema = z.object({
  exercise_name: z.string().min(1),
  sets: z.number().int().min(1).max(20),
  reps: z.union([z.string(), z.number()]).transform(v => String(v)),
  rest_seconds: z.number().int().min(0).max(600),
  superset_group: z.number().int().nullable().optional(),
  notes: z.string().nullable().optional()
})

const daySchema = z.object({
  day_number: z.number().int().min(1).max(7),
  day_name: z.string().min(1),
  exercises: z.array(exerciseSchema)
})

const routineSchema = z.object({
  routine_name: z.string().min(1).max(120),
  routine_description: z.string().max(500).nullable().optional(),
  medical_rationale: z.string().max(4000).nullable().optional(),
  days: z.array(daySchema).min(1).max(7)
})

const bodySchema = z.object({
  trainer_id: z.string().uuid().optional().nullable(),
  member_id: z.string().uuid().optional().nullable(),
  routine_slot: z.enum(['principal', 'alternativa']).optional().default('principal'),
  notes: z.string().max(500).optional().nullable(),
  routine: routineSchema
})

export async function POST(request) {
  try {
    const limit = await checkRateLimit(getIdentifier(request), 30, 60_000)
    if (!limit.success) {
      return NextResponse.json(
        { error: 'Demasiadas peticiones. Inténtalo de nuevo más tarde.' },
        { status: 429 }
      )
    }

    const parsed = bodySchema.safeParse(await request.json())
    if (!parsed.success) {
      return NextResponse.json({ error: parsed.error.errors[0].message }, { status: 400 })
    }
    const { trainer_id, member_id, routine, notes = '', routine_slot = 'principal' } = parsed.data

    const supabase = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL,
      process.env.SUPABASE_SERVICE_ROLE_KEY,
      { auth: { autoRefreshToken: false, persistSession: false } }
    )

    const token = request.headers.get('Authorization')?.replace(/^Bearer\s+/i, '')
    if (!token) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
    const { data: { user: caller }, error: authErr } = await supabase.auth.getUser(token)
    if (authErr || !caller) return NextResponse.json({ error: 'Token inválido' }, { status: 401 })

    const { data: callerProfile } = await supabase
      .from('profiles')
      .select('role')
      .eq('id', caller.id)
      .maybeSingle()
    const callerRole = callerProfile?.role
    if (callerRole !== 'admin' && callerRole !== 'trainer') {
      return NextResponse.json({ error: 'Prohibido' }, { status: 403 })
    }
    if (trainer_id && callerRole !== 'admin' && trainer_id !== caller.id) {
      return NextResponse.json({ error: 'No puedes asignar rutinas a otro entrenador' }, { status: 403 })
    }
    if (member_id && !(await canManageMember(supabase, { callerId: caller.id, callerRole, memberId: member_id }))) {
      return NextResponse.json({ error: NOT_YOUR_MEMBER }, { status: 403 })
    }

    const { data: catalog, error: catalogError } = await supabase
      .from('exercises')
      .select('name, muscle_primary')
      .eq('is_global', true)
    if (catalogError) throw catalogError

    const normalize = s => (s || '').toString().trim().toLowerCase()
    const catalogByName = new Map((catalog || []).map(e => [normalize(e.name), e]))

    const invalid = []
    for (const day of routine.days) {
      for (const ex of day.exercises) {
        if (!catalogByName.has(normalize(ex.exercise_name))) {
          invalid.push({ day: day.day_name, name: ex.exercise_name })
        }
      }
    }
    if (invalid.length > 0) {
      return NextResponse.json(
        {
          error: `Algunos ejercicios no están en el catálogo: ${invalid.map(i => i.name).join(', ')}`,
          invalid
        },
        { status: 400 }
      )
    }

    let memberConditions = null
    if (member_id) {
      memberConditions = onboardingHealthText(await getLatestOnboardingResponses(supabase, member_id))
    }

    const injuries = detectInjuries(notes, memberConditions)
    const blockedMuscles = getBlockedMuscles(injuries)
    if (blockedMuscles.size > 0) {
      const blocked = []
      for (const day of routine.days) {
        for (const ex of day.exercises) {
          const cat = catalogByName.get(normalize(ex.exercise_name))
          if (cat && blockedMuscles.has(cat.muscle_primary)) {
            blocked.push({
              day: day.day_name,
              name: ex.exercise_name,
              muscle: cat.muscle_primary
            })
          }
        }
      }
      if (blocked.length > 0) {
        return NextResponse.json(
          {
            error: `No se puede guardar: hay ejercicios incompatibles con la lesión de ${describeInjuries(injuries)} indicada en las notas (${blocked.map(b => `"${b.name}" — ${b.muscle}`).join(', ')}). Elimínalos o sustitúyelos antes de guardar.`,
            blocked,
            injuries: [...injuries]
          },
          { status: 400 }
        )
      }
    }

    const template = await persistRoutine(supabase, {
      trainerId: trainer_id || caller.id,
      routine,
      memberId: member_id || null
    })

    if (member_id) {
      await supabase
        .from('member_workouts')
        .upsert(
          [{ member_id, workout_template_id: template.id, routine_slot, assigned_by: trainer_id || caller.id }],
          { onConflict: 'member_id,routine_slot' }
        )
    }

    return NextResponse.json({
      success: true,
      workout_template_id: template.id,
      assigned: !!member_id
    })

  } catch (error) {
    Sentry.captureException(error, { tags: { endpoint: 'save-routine' } })
    console.error('Save routine error:', error)
    return NextResponse.json(
      { error: error.message || 'Error al guardar la rutina' },
      { status: 500 }
    )
  }
}
