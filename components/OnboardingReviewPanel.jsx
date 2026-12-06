'use client'

import { useState, useEffect, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import {
  FileCheck, Loader2, ChevronDown, ChevronUp, Check, MessageSquarePlus, Apple, Dumbbell,
  Camera as CameraIcon, ChevronLeft, ChevronRight, Sparkles, RefreshCw, Pencil
} from 'lucide-react'
import { useSignedUrl } from '@/hooks/useStorage'
import { useBackgroundJob } from '@/hooks/useBackgroundJob'
import { authFetch } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'
import { DictationButton } from './DictationButton'
import { DietDraftPreview, RoutineDraftPreview } from './CheckInReviewPanel'

// Revisión del CUESTIONARIO INICIAL con el mismo formato que las revisiones
// periódicas (CheckInReviewPanel): una tarjeta por socio con sus medidas,
// respuestas y fotos; indicaciones para la IA ANTES de generar; y después la
// dieta y la rutina propuestas, cada una con "Pedir ajuste", y un Confirmar
// que asigna las dos de una vez.

const ONBOARDING_PHOTO_NOTE = 'Foto inicial cuestionario nutricional'
const PHOTO_LABELS = { front: 'Frente', side: 'Lado izq.', side_right: 'Lado der.', back: 'Espalda' }

const MEASURES = [
  ['Medida - Peso', 'Peso (kg)'], ['Medida - Altura', 'Altura (cm)'], ['Medida - Edad', 'Edad'],
  ['Medida - Pecho', 'Pecho (cm)'], ['Medida - Cintura', 'Cintura (cm)'], ['Medida - Cadera', 'Cadera (cm)'],
  ['Medida - Bíceps', 'Brazo (cm)'], ['Medida - Muslo', 'Muslo (cm)'], ['Medida - Glúteo', 'Glúteo (cm)'],
  ['Medida - Gemelo', 'Gemelo (cm)'],
]

const ANSWERS = [
  ['objetivo', 'Objetivo'], ['lesion', 'Lesiones'], ['condicion_medica', 'Condición médica'],
  ['restricciones', 'Restricciones'], ['no_me_gusta', 'No le gusta'], ['favoritos', 'Favoritos'],
  ['preferencias', 'Preferencias'], ['Comidas - Número', 'Nº de comidas'], ['Comidas - Horario', 'Horario de comidas'],
  ['Entreno - Momento', 'Cuándo entrena'], ['Entreno - Horario Detalle', 'Horario de entreno'],
  ['Trabajo - Horario', 'Horario de trabajo'], ['Trabajo - Intensidad', 'Trabajo (intensidad)'],
]

const OBJETIVO_LABEL = { perder_grasa: 'Perder grasa', mantenimiento: 'Mantenimiento', ganar_masa: 'Ganar masa' }
const ROUTINE_GOAL_FROM_ONBOARDING = { perder_grasa: 'definición', mantenimiento: 'hipertrofia', ganar_masa: 'hipertrofia' }
const LEVELS = [['principiante', 'Inicial'], ['intermedio', 'Medio'], ['avanzado', 'Avanzado']]

const isEmpty = (v) => v === null || v === undefined || String(v).trim() === ''
const showValue = (key, v) => (key === 'objetivo' ? (OBJETIVO_LABEL[v] || v) : Array.isArray(v) ? v.join(', ') : String(v))

// Los borradores sobreviven a cambiar de socio con Anterior/Siguiente (la
// tarjeta se desmonta) mientras no se recargue la app.
const draftCache = new Map()

function useCachedState(requestId, key, initial) {
  const cacheKey = `${requestId}:${key}`
  const [value, setValue] = useState(() => (draftCache.has(cacheKey) ? draftCache.get(cacheKey) : initial))
  useEffect(() => { draftCache.set(cacheKey, value) }, [cacheKey, value])
  return [value, setValue]
}

function InitialPhotos({ memberId }) {
  const [urls, setUrls] = useState(null)
  const [zoom, setZoom] = useState(null)
  const { getSignedUrls } = useSignedUrl()

  useEffect(() => {
    let active = true
    const load = async () => {
      const { data: rows } = await supabase
        .from('progress_photos')
        .select('photo_url, photo_type, group_id, created_at')
        .eq('member_id', memberId)
        .eq('notes', ONBOARDING_PHOTO_NOTE)
        .order('created_at', { ascending: false })
      // Solo el envío más reciente (si repitió las fotos, no se mezclan).
      const latestGroup = rows?.[0]?.group_id
      const group = (rows || []).filter(r => r.group_id === latestGroup)
      const map = {}
      if (group.length) {
        const signed = await getSignedUrls('progress_photos', group.map(r => r.photo_url), 3600)
        for (const s of signed) {
          const row = group.find(r => r.photo_url === s.path)
          if (row && s.url && !map[row.photo_type]) map[row.photo_type] = s.url
        }
      }
      if (active) setUrls(map)
    }
    load()
    return () => { active = false }
  }, [memberId])

  if (!urls) return <div className="flex justify-center py-6"><Loader2 className="w-6 h-6 text-violet-500 animate-spin" /></div>
  const types = ['front', 'side', 'side_right', 'back'].filter(t => urls[t])
  if (types.length === 0) {
    return <p className="text-xs text-gray-500 bg-black/30 border border-[#2a2a2a] rounded-xl p-3">No ha subido fotos con el cuestionario.</p>
  }
  return (
    <>
      <div className="grid grid-cols-4 gap-2">
        {types.map(type => (
          <button key={type} type="button" onClick={() => setZoom(type)} className="space-y-1 text-left group" title="Ampliar">
            <p className="text-[10px] text-gray-500 uppercase text-center group-hover:text-violet-300">{PHOTO_LABELS[type]}</p>
            <div className="aspect-[3/4] rounded-lg overflow-hidden bg-[#1a1a1a] border border-violet-500/40">
              <img src={urls[type]} alt={PHOTO_LABELS[type]} className="w-full h-full object-cover" />
            </div>
          </button>
        ))}
      </div>
      {zoom && (
        <Dialog open onOpenChange={() => setZoom(null)}>
          <DialogContent className="bg-[#111] border-[#2a2a2a] rounded-3xl max-w-xl p-4">
            <DialogHeader><DialogTitle className="text-white text-base">{PHOTO_LABELS[zoom]}</DialogTitle></DialogHeader>
            <div className="aspect-[3/4] max-h-[75vh] mx-auto rounded-2xl overflow-hidden bg-black">
              <img src={urls[zoom]} alt={PHOTO_LABELS[zoom]} className="w-full h-full object-contain" />
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  )
}

// Enlaza unas recetas del catálogo a la dieta recién creada (lo mismo que
// hacía el flujo anterior al asignar la dieta del cuestionario).
async function linkStarterRecipes(dietId) {
  try {
    const { data: diet } = await supabase.from('diet_templates').select('calories').eq('id', dietId).single()
    if (!diet?.calories) return
    const mealCalories = Math.round(diet.calories / 3)
    const { data: recipes } = await supabase.from('recipes')
      .select('id, category')
      .gte('calories', mealCalories * 0.7)
      .lte('calories', mealCalories * 1.3)
      .limit(4)
    if (recipes?.length) {
      await supabase.from('diet_recipes').upsert(
        recipes.map(r => ({ diet_template_id: dietId, recipe_id: r.id, meal_slot: r.category || 'lunch' })),
        { onConflict: 'diet_template_id, recipe_id' }
      )
    }
  } catch (e) {
    console.error('Error enlazando recetas:', e)
  }
}

function OnboardingCard({ request, onRefresh, defaultExpanded = false }) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [showAllAnswers, setShowAllAnswers] = useState(false)
  const responses = request.responses || {}
  const memberId = request.member_id
  const memberName = request.member?.name || request.member?.email?.split('@')[0] || 'Socio'
  const { toast } = useToast()

  // Indicaciones previas a generar
  const [setup, setSetup] = useCachedState(request.id, 'setup', { dietNotes: '', routineNotes: '', withRoutine: true, days: 4, level: 'intermedio' })
  // Borradores
  const [diet, setDiet] = useCachedState(request.id, 'diet', null) // { macros, fullDietContent, rationale }
  const [routine, setRoutine] = useCachedState(request.id, 'routine', null) // { status, routine, error }
  const [generatingDiet, setGeneratingDiet] = useState(false)
  const [assignRoutine, setAssignRoutine] = useCachedState(request.id, 'assignRoutine', true)
  const [correctionTarget, setCorrectionTarget] = useState(null) // 'diet' | 'routine'
  const [correction, setCorrection] = useState('')
  const [editingDiet, setEditingDiet] = useState(false)
  const [busy, setBusy] = useState(false)

  const dietJob = useBackgroundJob({
    storageKey: `nlvip_onb_draft_${request.id}`,
    statusUrlBase: '/api/diet-onboarding/generate-draft',
    onResume: (result) => {
      if (result?.success) {
        setDiet({ macros: result.macros, fullDietContent: result.fullDietContent, rationale: result.rationale || '' })
      }
      setGeneratingDiet(false)
    },
    onResumeError: (error) => {
      setGeneratingDiet(false)
      toast({ title: 'Error generando la dieta', description: error.message, variant: 'destructive' })
    },
  })

  const generateRoutine = async () => {
    setRoutine({ status: 'loading', routine: null, error: null })
    try {
      const criteria = {
        days_per_week: setup.days || 4,
        goal: ROUTINE_GOAL_FROM_ONBOARDING[responses.objetivo] || 'hipertrofia',
        level: setup.level || 'intermedio',
        session_duration_min: 60,
      }
      if (setup.routineNotes?.trim()) criteria.notes = setup.routineNotes.trim()
      const res = await authFetch('/api/generate-routine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member_id: memberId, criteria }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.preview) throw new Error(data.error || 'No se pudo generar la rutina')
      setRoutine({ status: 'ready', routine: data.preview, error: null })
    } catch (e) {
      setRoutine({ status: 'error', routine: null, error: e.message })
    }
  }

  const generateDiet = async () => {
    setGeneratingDiet(true)
    try {
      const res = await authFetch('/api/diet-onboarding/generate-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: request.id,
          memberId,
          responses,
          background: true,
          extraNotes: setup.dietNotes?.trim() || undefined,
        }),
      })
      const { jobId, error: startError } = await res.json()
      if (startError) throw new Error(startError)
      dietJob.savePendingJob(jobId, { requestId: request.id })
      const result = await dietJob.pollJob(jobId)
      if (!result?.success) throw new Error(result?.error || 'Error al generar la dieta')
      setDiet({ macros: result.macros, fullDietContent: result.fullDietContent, rationale: result.rationale || '' })
    } catch (e) {
      toast({ title: 'Error generando la dieta', description: e.message, variant: 'destructive' })
    } finally {
      setGeneratingDiet(false)
      dietJob.clearPendingJob()
    }
  }

  const handleGenerate = () => {
    setEditingDiet(false)
    setCorrectionTarget(null)
    setAssignRoutine(setup.withRoutine)
    if (setup.withRoutine) generateRoutine()
    else setRoutine(null)
    generateDiet()
  }

  const handleSendCorrection = async () => {
    const text = correction.trim()
    if (!text) return
    setBusy(true)
    try {
      if (correctionTarget === 'diet') {
        const res = await authFetch('/api/diet-onboarding/refine-draft', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            originalDraft: diet.fullDietContent,
            correction: text,
            macros: diet.macros,
            memberId,
            memberContext: {
              weight: responses['Medida - Peso'],
              goal: responses.objetivo,
              restrictions: responses.restricciones,
              numMeals: responses.num_comidas || responses['Comidas - Número'],
            },
          }),
        })
        const data = await res.json()
        if (!res.ok) throw new Error(data.error || 'Error al ajustar la dieta')
        setDiet(prev => ({
          ...prev,
          fullDietContent: data.updatedDietContent,
          macros: data.macros || prev.macros,
          rationale: data.explanation ? `${prev.rationale ? prev.rationale + '\n\n' : ''}• Ajuste (${text}): ${data.explanation}` : prev.rationale,
        }))
        toast({ title: 'Ajuste aplicado', description: data.explanation || 'Dieta actualizada por la IA.' })
        if (data.memoryUpdate) {
          const scopeLabel = data.memoryUpdate.scope === 'member' ? `Nota guardada sobre ${memberName}` : 'Guardado como preferencia general'
          toast({ title: `🧠 ${scopeLabel}`, description: data.memoryUpdate.note })
        }
      } else {
        const res = await authFetch('/api/refine-routine', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ routine: routine.routine, correction: text, memberId }),
        })
        const data = await res.json().catch(() => ({}))
        if (!res.ok || !data.updatedRoutine) throw new Error(data.error || 'No se pudo ajustar la rutina')
        setRoutine(prev => ({ ...prev, routine: data.updatedRoutine }))
        toast({ title: 'Ajuste aplicado', description: data.changeSummary || 'Rutina actualizada por la IA.' })
      }
      setCorrection('')
      setCorrectionTarget(null)
    } catch (e) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const routineReady = routine?.status === 'ready' && routine.routine
  const willAssignRoutine = assignRoutine && routineReady
  const waitingRoutine = assignRoutine && routine?.status === 'loading'

  const handleConfirm = async () => {
    setBusy(true)
    try {
      const res = await authFetch('/api/diet-onboarding/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: request.id, memberId, responses, ...diet }),
      })
      const result = await res.json()
      if (!res.ok) throw new Error(result.error || 'Error al asignar la dieta')
      if (result.dietId) await linkStarterRecipes(result.dietId)

      let routineAssigned = false
      if (willAssignRoutine) {
        try {
          const r = await authFetch('/api/save-routine', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ member_id: memberId, routine: routine.routine }),
          })
          const rd = await r.json().catch(() => ({}))
          if (!r.ok) throw new Error(rd.error || 'No se pudo asignar la rutina')
          routineAssigned = true
        } catch (routineErr) {
          toast({ title: 'La dieta se ha asignado, pero la rutina no', description: routineErr.message, variant: 'destructive' })
        }
      }

      toast({
        title: '✅ Plan asignado',
        description: routineAssigned ? `Dieta y rutina asignadas a ${memberName}.` : `Dieta asignada a ${memberName}.`,
      })
      for (const k of ['setup', 'diet', 'routine', 'assignRoutine']) draftCache.delete(`${request.id}:${k}`)
      onRefresh?.()
    } catch (e) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const measures = MEASURES.filter(([k]) => !isEmpty(responses[k]))
  const mainAnswers = ANSWERS.filter(([k]) => !isEmpty(responses[k]))
  const knownKeys = new Set([...MEASURES, ...ANSWERS].map(([k]) => k))
  const otherAnswers = Object.entries(responses).filter(([k, v]) => !knownKeys.has(k) && !isEmpty(v) && typeof v !== 'object')
  const hasDraft = !!diet
  const generating = generatingDiet || routine?.status === 'loading'

  const correctionBox = (target, placeholder) => correctionTarget === target && (
    <div className="flex gap-2">
      <Textarea value={correction} onChange={e => setCorrection(e.target.value)} placeholder={placeholder} className="bg-black/50 border-[#2a2a2a] rounded-xl text-white" />
      <div className="flex flex-col gap-2 shrink-0">
        <DictationButton disabled={busy} onText={(t) => setCorrection(c => (c ? c + ' ' : '') + t)} />
        <Button disabled={busy || !correction.trim()} onClick={handleSendCorrection} className="rounded-xl">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Enviar'}
        </Button>
      </div>
    </div>
  )

  return (
    <Card className="bg-gradient-to-br from-[#1a1a1a] to-[#151515] border-[#2a2a2a] rounded-3xl">
      <CardHeader className="cursor-pointer" onClick={() => setExpanded(v => !v)}>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-white flex items-center gap-2">
              <FileCheck className="w-5 h-5 text-violet-500" />
              {memberName}
            </CardTitle>
            <CardDescription className="text-gray-500">
              Cuestionario inicial · {new Date(request.updated_at || request.created_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}
              {generating && <span className="text-yellow-400 ml-2">· Generando...</span>}
              {!generating && hasDraft && <span className="text-emerald-400 ml-2">· Propuesta lista</span>}
            </CardDescription>
          </div>
          {expanded ? <ChevronUp className="w-5 h-5 text-gray-500" /> : <ChevronDown className="w-5 h-5 text-gray-500" />}
        </div>
      </CardHeader>

      {expanded && (
        <CardContent className="space-y-5">
          {measures.length > 0 && (
            <div>
              <p className="text-white font-bold text-sm mb-2">Medidas</p>
              <div className="grid grid-cols-3 md:grid-cols-4 gap-2">
                {measures.map(([k, label]) => (
                  <div key={k} className="bg-black/30 rounded-xl px-3 py-2 border border-[#2a2a2a]">
                    <p className="text-[10px] text-gray-500 uppercase">{label}</p>
                    <p className="text-white font-bold">{String(responses[k])}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {mainAnswers.length > 0 && (
            <div>
              <p className="text-white font-bold text-sm mb-2">Respuestas</p>
              <div className="bg-black/30 rounded-xl border border-[#2a2a2a] divide-y divide-white/5">
                {mainAnswers.map(([k, label]) => {
                  const alert = (k === 'lesion' || k === 'condicion_medica') && !/^(no|ninguna?|nada|-)\.?$/i.test(String(responses[k]).trim())
                  return (
                    <div key={k} className="px-3 py-2 flex gap-3 text-xs">
                      <span className={`w-32 shrink-0 uppercase text-[10px] pt-0.5 ${alert ? 'text-orange-400 font-bold' : 'text-gray-500'}`}>{label}</span>
                      <span className={alert ? 'text-orange-200' : 'text-gray-200'}>{showValue(k, responses[k])}</span>
                    </div>
                  )
                })}
              </div>
              {otherAnswers.length > 0 && (
                <>
                  <button type="button" onClick={() => setShowAllAnswers(v => !v)} className="text-[11px] text-violet-300 mt-2">
                    {showAllAnswers ? 'Ocultar el resto de respuestas' : `Ver el resto de respuestas (${otherAnswers.length})`}
                  </button>
                  {showAllAnswers && (
                    <div className="bg-black/30 rounded-xl border border-[#2a2a2a] divide-y divide-white/5 mt-2">
                      {otherAnswers.map(([k, v]) => (
                        <div key={k} className="px-3 py-2 flex gap-3 text-xs">
                          <span className="w-32 shrink-0 uppercase text-[10px] text-gray-500 pt-0.5">{k.replace(/_/g, ' ')}</span>
                          <span className="text-gray-200">{String(v)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div>
            <p className="text-white font-bold text-sm mb-2 flex items-center gap-2"><CameraIcon className="w-4 h-4 text-violet-400" /> Fotos iniciales</p>
            <InitialPhotos memberId={memberId} />
          </div>

          {/* Indicaciones ANTES de generar */}
          <div className="rounded-2xl border border-violet-500/20 bg-violet-500/5 p-4 space-y-4">
            <p className="text-white font-bold text-sm flex items-center gap-2"><Sparkles className="w-4 h-4 text-violet-400" /> Indicaciones para la IA</p>
            <div className="space-y-1.5">
              <p className="text-xs text-gray-400 flex items-center gap-1.5"><Apple className="w-3.5 h-3.5" /> Dieta (opcional)</p>
              <div className="flex gap-2">
                <Textarea value={setup.dietNotes} disabled={generating} onChange={e => setSetup(s => ({ ...s, dietNotes: e.target.value }))}
                  placeholder="Ej: 1900 kcal, sin lácteos, que cene ligero..." className="bg-black/50 border-[#2a2a2a] rounded-xl text-white text-sm min-h-[60px]" />
                <DictationButton disabled={generating} onText={(t) => setSetup(s => ({ ...s, dietNotes: (s.dietNotes ? s.dietNotes + ' ' : '') + t }))} />
              </div>
            </div>
            <div className="space-y-2">
              <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                <input type="checkbox" className="accent-violet-500 w-4 h-4" checked={setup.withRoutine} disabled={generating}
                  onChange={e => setSetup(s => ({ ...s, withRoutine: e.target.checked }))} />
                <Dumbbell className="w-3.5 h-3.5" /> Generar también la rutina
              </label>
              {setup.withRoutine && (
                <>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-gray-500">Días</span>
                      {[2, 3, 4, 5, 6].map(n => (
                        <button key={n} type="button" disabled={generating} onClick={() => setSetup(s => ({ ...s, days: n }))}
                          className={`h-8 w-8 rounded-lg border text-sm font-semibold ${setup.days === n ? 'bg-violet-500/30 border-violet-400 text-white' : 'bg-white/5 border-white/10 text-gray-300'}`}>{n}</button>
                      ))}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] text-gray-500">Nivel</span>
                      {LEVELS.map(([v, l]) => (
                        <button key={v} type="button" disabled={generating} onClick={() => setSetup(s => ({ ...s, level: v }))}
                          className={`h-8 px-2.5 rounded-lg border text-xs font-semibold ${setup.level === v ? 'bg-violet-500/30 border-violet-400 text-white' : 'bg-white/5 border-white/10 text-gray-300'}`}>{l}</button>
                      ))}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Textarea value={setup.routineNotes} disabled={generating} onChange={e => setSetup(s => ({ ...s, routineNotes: e.target.value }))}
                      placeholder="Ej: sin peso muerto por la lumbar, más glúteo, entrena en casa..." className="bg-black/50 border-[#2a2a2a] rounded-xl text-white text-sm min-h-[60px]" />
                    <DictationButton disabled={generating} onText={(t) => setSetup(s => ({ ...s, routineNotes: (s.routineNotes ? s.routineNotes + ' ' : '') + t }))} />
                  </div>
                </>
              )}
            </div>
            <Button disabled={generating || busy} onClick={handleGenerate} className="w-full bg-gradient-to-r from-violet-600 to-cyan-600 text-white font-bold rounded-xl">
              {generating
                ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" /> Generando…</>
                : hasDraft
                  ? <><RefreshCw className="w-4 h-4 mr-2" /> Volver a generar{setup.withRoutine ? ' dieta y rutina' : ' la dieta'}</>
                  : <><Sparkles className="w-4 h-4 mr-2" /> Generar{setup.withRoutine ? ' dieta y rutina' : ' dieta'}</>}
            </Button>
            {/* El aviso va fuera del botón: dentro se cortaba en pantallas de móvil. */}
            {generating && <p className="text-[11px] text-gray-500 text-center">Puede tardar un par de minutos.</p>}
          </div>

          {diet && !generatingDiet && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="text-white font-bold text-sm flex items-center gap-2"><Apple className="w-4 h-4 text-violet-400" /> Dieta propuesta</p>
                <Badge variant="outline" className="text-[10px]">{diet.macros?.calories} kcal · P{diet.macros?.protein_g} HC{diet.macros?.carbs_g} G{diet.macros?.fat_g}</Badge>
              </div>
              {diet.rationale && (
                <div className="bg-black/20 rounded-lg p-3 text-xs text-gray-300 whitespace-pre-wrap">
                  <p className="text-[10px] text-amber-300/80 uppercase font-bold mb-1">Por qué (solo lo ves tú)</p>
                  {diet.rationale}
                </div>
              )}
              {editingDiet ? (
                <div className="space-y-2">
                  <div className="grid grid-cols-4 gap-2">
                    {[['calories', 'kcal'], ['protein_g', 'Prot.'], ['carbs_g', 'HC'], ['fat_g', 'Grasa']].map(([k, l]) => (
                      <label key={k} className="text-[10px] text-gray-500 uppercase">
                        {l}
                        <input type="number" value={diet.macros?.[k] ?? ''} onChange={e => setDiet(d => ({ ...d, macros: { ...d.macros, [k]: parseInt(e.target.value) || 0 } }))}
                          className="mt-1 w-full h-9 rounded-lg bg-black/50 border border-[#2a2a2a] px-2 text-sm text-white" />
                      </label>
                    ))}
                  </div>
                  <Textarea value={diet.fullDietContent} onChange={e => setDiet(d => ({ ...d, fullDietContent: e.target.value }))}
                    className="bg-black/50 border-[#2a2a2a] rounded-xl text-gray-200 text-xs font-mono h-96" />
                </div>
              ) : (
                <DietDraftPreview content={diet.fullDietContent} />
              )}
              <div className="flex gap-2">
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setCorrectionTarget(correctionTarget === 'diet' ? null : 'diet')} className="rounded-xl flex-1">
                  <MessageSquarePlus className="w-3.5 h-3.5 mr-1" /> Pedir ajuste a la propuesta
                </Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={() => setEditingDiet(v => !v)} className="rounded-xl shrink-0">
                  <Pencil className="w-3.5 h-3.5 mr-1" /> {editingDiet ? 'Ver' : 'Editar'}
                </Button>
              </div>
              {correctionBox('diet', 'Ej: súbele los carbos en la comida de después de entrenar...')}
            </div>
          )}

          {routine && (
            <div className="space-y-2">
              <p className="text-white font-bold text-sm flex items-center gap-2"><Dumbbell className="w-4 h-4 text-violet-400" /> Rutina propuesta</p>
              {routine.status === 'loading' && (
                <div className="flex items-center gap-2 text-xs text-gray-400 bg-black/30 border border-[#2a2a2a] rounded-xl p-3">
                  <Loader2 className="w-4 h-4 animate-spin text-violet-400" /> Generando la rutina...
                </div>
              )}
              {routine.status === 'error' && (
                <div className="flex items-center justify-between gap-3 bg-red-500/5 border border-red-500/20 rounded-xl p-3">
                  <p className="text-xs text-red-300">No se pudo generar la rutina: {routine.error}</p>
                  <Button size="sm" variant="outline" onClick={generateRoutine} className="shrink-0 rounded-xl">Reintentar</Button>
                </div>
              )}
              {routineReady && (
                <>
                  <div>
                    <p className="text-white text-sm font-semibold">{routine.routine.routine_name}</p>
                    {routine.routine.medical_rationale && <p className="text-xs text-emerald-300/80 mt-1">{routine.routine.medical_rationale}</p>}
                  </div>
                  <RoutineDraftPreview routine={routine.routine} />
                  <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer">
                    <input type="checkbox" className="accent-violet-500 w-4 h-4" checked={assignRoutine} onChange={e => setAssignRoutine(e.target.checked)} />
                    Asignar también la rutina
                  </label>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => setCorrectionTarget(correctionTarget === 'routine' ? null : 'routine')} className="rounded-xl w-full">
                    <MessageSquarePlus className="w-3.5 h-3.5 mr-1" /> Pedir ajuste a la propuesta
                  </Button>
                  {correctionBox('routine', 'Ej: quita el peso muerto, le molesta la lumbar...')}
                </>
              )}
            </div>
          )}

          {diet && !generatingDiet && (
            <div className="space-y-2 pt-2 border-t border-[#2a2a2a]">
              <p className="text-[11px] text-gray-500">
                {waitingRoutine
                  ? 'Esperando a que termine la rutina...'
                  : `Al confirmar se asigna: dieta${willAssignRoutine ? ' y rutina' : ''}.`}
              </p>
              <Button size="sm" disabled={busy || waitingRoutine} onClick={handleConfirm} className="bg-gradient-to-r from-violet-500 to-cyan-500 text-black font-bold rounded-xl disabled:opacity-50">
                {busy ? <Loader2 className="w-3.5 h-3.5 mr-1 animate-spin" /> : <Check className="w-3.5 h-3.5 mr-1" />}
                {willAssignRoutine ? 'Confirmar y asignar dieta y rutina' : 'Confirmar y asignar dieta'}
              </Button>
            </div>
          )}
        </CardContent>
      )}
    </Card>
  )
}

// Cola de cuestionarios iniciales con el mismo aspecto que la de revisiones:
// uno cada vez, del más antiguo al más nuevo, con Anterior / Siguiente.
function OnboardingQueue({ requests, onRefresh }) {
  const ordered = useMemo(() => [...requests].sort((a, b) => new Date(a.updated_at || a.created_at) - new Date(b.updated_at || b.created_at)), [requests])
  const [pos, setPos] = useState(0)
  const idx = Math.min(pos, ordered.length - 1)
  const current = ordered[idx]
  const nameOf = (r) => r.member?.name || r.member?.email?.split('@')[0] || 'Socio'

  return (
    <div className="space-y-4 max-w-[880px]">
      <div className="flex items-end justify-between gap-3">
        <p className="text-[13px]" style={{ color: 'var(--nl-muted)' }}>
          <b className="nl-tabular" style={{ color: 'var(--nl-text)' }}>{ordered.length}</b> {ordered.length === 1 ? 'cuestionario inicial' : 'cuestionarios iniciales'} por revisar
        </p>
        <p className="nl-display nl-tabular text-[20px] leading-none" style={{ color: 'var(--nl-text)' }}>{idx + 1}<span style={{ color: 'var(--nl-dim)' }}> / {ordered.length}</span></p>
      </div>
      {ordered.length > 1 && (
        <div className="nl-noscroll -mx-4 px-4 overflow-x-auto">
          <div className="flex gap-1.5 w-max">
            {ordered.map((r, i) => {
              const on = i === idx
              return (
                <button key={r.id} type="button" onClick={() => setPos(i)} aria-pressed={on}
                  className="h-9 px-3 rounded-full text-[12.5px] font-semibold flex items-center gap-1.5 border transition-colors"
                  style={on ? { background: 'var(--nl-text)', color: '#0B0B0C', borderColor: 'transparent' } : { background: 'var(--nl-surface)', color: 'var(--nl-muted)', borderColor: 'var(--nl-line)' }}>
                  <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--nl-accent)' }} />
                  {nameOf(r)}
                  <span className="opacity-60">{new Date(r.updated_at || r.created_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '')}</span>
                </button>
              )
            })}
          </div>
        </div>
      )}
      <OnboardingCard key={current.id} request={current} onRefresh={onRefresh} defaultExpanded />
      {ordered.length > 1 && (
        <div className="flex gap-2.5">
          <button type="button" disabled={idx === 0} onClick={() => setPos(idx - 1)} className="nl-btn nl-btn-ghost flex-1 h-12 text-[15px] disabled:opacity-35">
            <ChevronLeft className="w-5 h-5" /> Anterior
          </button>
          <button type="button" disabled={idx >= ordered.length - 1} onClick={() => setPos(idx + 1)} className="nl-btn nl-btn-ghost flex-1 h-12 text-[15px] disabled:opacity-35">
            Siguiente <ChevronRight className="w-5 h-5" />
          </button>
        </div>
      )}
    </div>
  )
}

// Solo los cuestionarios ya rellenados (status 'submitted'); si no hay, no
// pinta nada y la pestaña Revisiones queda como antes.
export function OnboardingReviewPanel({ requests, onRefresh, variant }) {
  const pending = (requests || []).filter(r => r?.status === 'submitted')
  if (pending.length === 0) return null
  if (variant === 'queue') return <OnboardingQueue requests={pending} onRefresh={onRefresh} />
  return (
    <div className="space-y-4">
      {pending.map(r => <OnboardingCard key={r.id} request={r} onRefresh={onRefresh} />)}
    </div>
  )
}
