'use client'

import { useState, useEffect, useMemo } from 'react'
import { supabase } from '@/lib/supabase'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Textarea } from '@/components/ui/textarea'
import { Badge } from '@/components/ui/badge'
import {
  ClipboardCheck, Loader2, ChevronDown, ChevronUp, Check, X, MessageSquarePlus,
  Apple, Dumbbell, Camera as CameraIcon, Footprints, ChevronLeft, ChevronRight
} from 'lucide-react'
import { useSignedUrl } from '@/hooks/useStorage'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { authFetch } from '@/lib/utils'
import { useToast } from '@/hooks/use-toast'

const MEASURE_LABELS = {
  weight_kg: 'Peso (kg)', neck_cm: 'Cuello (cm)', chest_cm: 'Pecho (cm)', waist_cm: 'Cintura (cm)',
  hips_cm: 'Cadera (cm)',
  arms_cm: 'Brazo (cm)', arms_left_cm: 'Brazo izq. (cm)', arms_right_cm: 'Brazo der. (cm)',
  legs_cm: 'Muslo (cm)', legs_left_cm: 'Muslo izq. (cm)', legs_right_cm: 'Muslo der. (cm)',
  glutes_cm: 'Glúteo (cm)',
  calves_cm: 'Gemelo (cm)', calves_left_cm: 'Gemelo izq. (cm)', calves_right_cm: 'Gemelo der. (cm)',
}

// Las revisiones nuevas traen brazo/muslo por lado y además rellenan
// arms_cm/legs_cm como valor de referencia para no cortar las gráficas
// históricas. Si hay medida por lado, se oculta la genérica para no mostrar
// el mismo número dos veces; las revisiones antiguas siguen viéndose igual.
function visibleMeasureKeys(record) {
  const hasBilateralArms = record?.arms_left_cm != null || record?.arms_right_cm != null
  const hasBilateralLegs = record?.legs_left_cm != null || record?.legs_right_cm != null
  const hasBilateralCalves = record?.calves_left_cm != null || record?.calves_right_cm != null
  return Object.keys(MEASURE_LABELS).filter(key => {
    if (key === 'arms_cm' && hasBilateralArms) return false
    if (key === 'legs_cm' && hasBilateralLegs) return false
    if (key === 'calves_cm' && hasBilateralCalves) return false
    return true
  })
}

const PHOTO_LABELS = { front: 'Frente', side: 'Lado izq.', side_right: 'Lado der.', back: 'Espalda' }

function MeasurementDelta({ label, current, previous }) {
  if (current === null || current === undefined) return null
  const delta = (previous !== null && previous !== undefined) ? (current - previous) : null
  return (
    <div className="bg-black/30 rounded-xl px-3 py-2 border border-[#2a2a2a]">
      <p className="text-[10px] text-gray-500 uppercase">{label}</p>
      <div className="flex items-baseline gap-2">
        <p className="text-white font-bold">{current}</p>
        {delta !== null && delta !== 0 && (
          <span className={`text-xs font-semibold ${delta > 0 ? 'text-orange-400' : 'text-emerald-400'}`}>
            {delta > 0 ? '+' : ''}{delta.toFixed(1)}
          </span>
        )}
      </div>
    </div>
  )
}

// Cumplimiento REAL de pasos del periodo, contrastado con lo que el socio dijo
// en el formulario. El valor está en ver las dos cosas juntas: "dice que sí" +
// "cumplió 4 de 21 días" es información que ahora mismo nadie tiene.
function StepsCompliance({ summary, declared }) {
  if (!summary) return null

  const pct = summary.compliance_pct ?? 0
  const goal = summary.steps_goal ?? 8000
  const nf = (n) => Number(n || 0).toLocaleString('es-ES')

  const tone = pct >= 80
    ? { text: 'text-emerald-400', bar: 'bg-emerald-400' }
    : pct >= 50
      ? { text: 'text-amber-400', bar: 'bg-amber-400' }
      : { text: 'text-orange-400', bar: 'bg-orange-400' }

  // Solo se marca discrepancia cuando el dato es fiable: con registro en menos
  // de la mitad de los días, el porcentaje no da para contradecir a nadie.
  let mismatch = null
  if (summary.reliable && declared === true && pct < 50) {
    mismatch = { label: 'No cuadra con lo que dice', cls: 'text-orange-300 bg-orange-500/10 border-orange-400/30' }
  } else if (summary.reliable && declared === false && pct >= 80) {
    mismatch = { label: 'Mejor de lo que él cree', cls: 'text-emerald-300 bg-emerald-500/10 border-emerald-400/30' }
  }

  return (
    <div className="bg-black/30 rounded-xl border border-[#2a2a2a] p-3 space-y-2">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-white font-bold text-sm flex items-center gap-2">
          <Footprints className="w-4 h-4 text-violet-400" /> Pasos del periodo
        </p>
        {mismatch && (
          <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${mismatch.cls}`}>
            {mismatch.label}
          </span>
        )}
      </div>

      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-white font-bold text-lg tabular-nums">{nf(summary.avg_steps)}</span>
        <span className="text-xs text-gray-500">pasos/día de media · objetivo {nf(goal)}</span>
      </div>

      <div>
        <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
          <div className={`h-full rounded-full ${tone.bar}`} style={{ width: `${Math.min(100, pct)}%` }} />
        </div>
        <p className="text-xs text-gray-400 mt-1.5">
          Llegó al objetivo <span className={`font-bold ${tone.text}`}>{summary.days_goal_met} de {summary.days_with_data} días</span>
          {' '}con registro ({pct}%).
        </p>
      </div>

      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-gray-500">
        <span>Periodo: {summary.period_days} días</span>
        {summary.device_days > 0
          ? <span>{summary.device_days} días desde el reloj</span>
          : <span>Todo introducido a mano</span>}
        {declared !== null && declared !== undefined && (
          <span>Él dijo: <span className="text-gray-400 font-semibold">{declared ? 'sí cumplí' : 'no cumplí'}</span></span>
        )}
      </div>

      {!summary.reliable && (
        <p className="text-[11px] text-gray-500 italic">
          Solo registró {summary.days_with_data} de {summary.period_days} días: el porcentaje es orientativo.
        </p>
      )}
    </div>
  )
}

export function DietDraftPreview({ content }) {
  return (
    <div className="bg-black/30 rounded-xl border border-[#2a2a2a] p-4 max-h-96 overflow-y-auto">
      <pre className="text-xs text-gray-300 whitespace-pre-wrap font-sans leading-relaxed">{content}</pre>
    </div>
  )
}

export function RoutineDraftPreview({ routine }) {
  if (!routine?.days) return null
  return (
    <div className="space-y-3 max-h-96 overflow-y-auto">
      {routine.days.map((day, i) => (
        <div key={i} className="bg-black/30 rounded-xl border border-[#2a2a2a] p-3">
          <p className="text-violet-400 font-bold text-sm mb-2">Día {day.day_number} — {day.day_name}</p>
          <div className="space-y-1">
            {(day.exercises || []).map((ex, j) => (
              <div key={j} className="flex justify-between text-xs text-gray-300">
                <span>{ex.exercise_name}</span>
                <span className="text-gray-500">{ex.sets}x{ex.reps} · {ex.rest_seconds}s</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function PhotoCompare({ groupId, previousGroupId }) {
  const [newUrls, setNewUrls] = useState({})
  const [prevUrls, setPrevUrls] = useState({})
  const [loading, setLoading] = useState(true)
  const [zoomType, setZoomType] = useState(null)
  const { getSignedUrls } = useSignedUrl()

  useEffect(() => {
    let active = true
    const load = async () => {
      setLoading(true)
      const loadGroup = async (gid) => {
        if (!gid) return {}
        const { data: rows } = await supabase.from('progress_photos').select('photo_url, photo_type').eq('group_id', gid)
        if (!rows?.length) return {}
        const signed = await getSignedUrls('progress_photos', rows.map(r => r.photo_url), 3600)
        const map = {}
        for (const s of signed) {
          const row = rows.find(r => r.photo_url === s.path)
          if (row && s.url) map[row.photo_type] = s.url
        }
        return map
      }
      const [nu, pu] = await Promise.all([loadGroup(groupId), loadGroup(previousGroupId)])
      if (active) { setNewUrls(nu); setPrevUrls(pu); setLoading(false) }
    }
    load()
    return () => { active = false }
  }, [groupId, previousGroupId])

  if (loading) return <div className="flex justify-center py-6"><Loader2 className="w-6 h-6 text-violet-500 animate-spin" /></div>

  // El lado derecho solo existe en revisiones enviadas desde la app nueva;
  // en las antiguas no se pinta la columna para no dejar un hueco vacío.
  const hasRightSide = Boolean(newUrls.side_right || prevUrls.side_right)
  const types = hasRightSide ? ['front', 'side', 'side_right', 'back'] : ['front', 'side', 'back']

  return (
    <>
      <div className={`grid gap-2 ${hasRightSide ? 'grid-cols-4' : 'grid-cols-3'}`}>
        {types.map(type => (
          <button
            key={type}
            type="button"
            onClick={() => (newUrls[type] || prevUrls[type]) && setZoomType(type)}
            className="space-y-1 text-left group"
            title="Ampliar y comparar"
          >
            <p className="text-[10px] text-gray-500 uppercase text-center group-hover:text-violet-300">{PHOTO_LABELS[type]}</p>
            <div className="grid grid-cols-2 gap-1">
              <div className="aspect-[3/4] rounded-lg overflow-hidden bg-[#1a1a1a] border border-[#2a2a2a]">
                {prevUrls[type] ? <img src={prevUrls[type]} className="w-full h-full object-cover opacity-60" /> : <div className="w-full h-full flex items-center justify-center text-[8px] text-gray-600">Sin anterior</div>}
              </div>
              <div className="aspect-[3/4] rounded-lg overflow-hidden bg-[#1a1a1a] border border-violet-500/40">
                {newUrls[type] ? <img src={newUrls[type]} className="w-full h-full object-cover" /> : null}
              </div>
            </div>
          </button>
        ))}
      </div>
      <p className="text-[10px] text-gray-600 mt-1">Toca una vista para ampliarla y compararla con un deslizador.</p>

      {zoomType && (
        <PhotoCompareZoom
          label={PHOTO_LABELS[zoomType]}
          prevUrl={prevUrls[zoomType]}
          newUrl={newUrls[zoomType]}
          onClose={() => setZoomType(null)}
        />
      )}
    </>
  )
}

// Comparación ampliada de una vista: modo "superpuesta" (deslizador que
// descubre la foto nueva sobre la anterior, para notar cambios sutiles) y
// modo "lado a lado".
function PhotoCompareZoom({ label, prevUrl, newUrl, onClose }) {
  const [mode, setMode] = useState(prevUrl && newUrl ? 'overlay' : 'side')
  const [split, setSplit] = useState(50)

  return (
    <Dialog open onOpenChange={onClose}>
      <DialogContent className="bg-[#111] border-[#2a2a2a] rounded-3xl max-w-3xl p-4">
        <DialogHeader>
          <DialogTitle className="text-white text-base flex items-center justify-between gap-3">
            <span>{label}: anterior vs. nueva</span>
            {prevUrl && newUrl && (
              <span className="flex p-0.5 bg-black/40 rounded-xl border border-white/5 text-xs">
                <button type="button" onClick={() => setMode('overlay')} className={`px-3 py-1 rounded-lg ${mode === 'overlay' ? 'bg-violet-600 text-white' : 'text-gray-400'}`}>Superpuesta</button>
                <button type="button" onClick={() => setMode('side')} className={`px-3 py-1 rounded-lg ${mode === 'side' ? 'bg-violet-600 text-white' : 'text-gray-400'}`}>Lado a lado</button>
              </span>
            )}
          </DialogTitle>
        </DialogHeader>

        {mode === 'overlay' && prevUrl && newUrl ? (
          <div className="space-y-2">
            <div className="relative w-full max-h-[70vh] aspect-[3/4] mx-auto rounded-2xl overflow-hidden bg-black select-none">
              <img src={prevUrl} alt="Anterior" className="absolute inset-0 w-full h-full object-contain" draggable={false} />
              <img
                src={newUrl}
                alt="Nueva"
                className="absolute inset-0 w-full h-full object-contain"
                style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
                draggable={false}
              />
              <div className="absolute top-0 bottom-0 w-0.5 bg-violet-400 shadow-[0_0_8px_rgba(167,139,250,0.9)]" style={{ left: `${split}%` }} />
              <span className="absolute top-2 left-2 text-[10px] font-bold px-2 py-0.5 rounded-md bg-violet-600/90 text-white">NUEVA</span>
              <span className="absolute top-2 right-2 text-[10px] font-bold px-2 py-0.5 rounded-md bg-black/70 text-gray-300">ANTERIOR</span>
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={split}
              onChange={e => setSplit(Number(e.target.value))}
              className="w-full accent-violet-500"
              aria-label="Deslizar para comparar"
            />
            <p className="text-[11px] text-gray-500 text-center">Desliza para descubrir la foto nueva sobre la anterior.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <p className="text-[11px] text-gray-500 uppercase text-center">Anterior</p>
              <div className="aspect-[3/4] rounded-2xl overflow-hidden bg-black border border-[#2a2a2a]">
                {prevUrl ? <img src={prevUrl} className="w-full h-full object-contain" /> : <div className="w-full h-full flex items-center justify-center text-xs text-gray-600">Sin anterior</div>}
              </div>
            </div>
            <div className="space-y-1">
              <p className="text-[11px] text-violet-300 uppercase text-center">Nueva</p>
              <div className="aspect-[3/4] rounded-2xl overflow-hidden bg-black border border-violet-500/40">
                {newUrl ? <img src={newUrl} className="w-full h-full object-contain" /> : null}
              </div>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  )
}

// Botón de selección tipo "radio" para elegir, por cada parte, entre aplicar
// la propuesta nueva o mantener la que el socio ya tenía. Las dos decisiones
// (dieta y rutina) son independientes: elegir una no condiciona la otra.
function ChoiceButton({ active, variant, onClick, disabled, children }) {
  const base = 'flex-1 text-xs font-semibold rounded-xl px-3 py-2 border transition-colors'
  const styles = active
    ? (variant === 'apply'
        ? 'bg-emerald-600 border-emerald-500 text-white'
        : 'bg-slate-600 border-slate-500 text-white')
    : 'bg-black/30 border-[#2a2a2a] text-gray-400 hover:border-gray-500'
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`${base} ${styles} disabled:opacity-50`}>
      {children}
    </button>
  )
}

function CheckInCard({ checkin, onRefresh, defaultExpanded = false }) {
  const [expanded, setExpanded] = useState(defaultExpanded)
  const [progressRecord, setProgressRecord] = useState(null)
  const [previousRecord, setPreviousRecord] = useState(null)
  const [correctionTarget, setCorrectionTarget] = useState(null) // 'diet' | 'routine' | null
  const [correction, setCorrection] = useState('')
  const [busy, setBusy] = useState(false)
  // Decisión por parte: 'apply' (aplicar la nueva) | 'keep' (mantener la actual) | null (sin decidir)
  const [dietChoice, setDietChoice] = useState(null)
  const [routineChoice, setRoutineChoice] = useState(null)
  // Análisis de fotos: se puede rehacer si la IA se negó al enviar la revisión.
  const [photoAnalysis, setPhotoAnalysis] = useState(checkin.photo_analysis || null)
  const [reanalyzing, setReanalyzing] = useState(false)
  const { toast } = useToast()

  const reanalyzePhotos = async () => {
    setReanalyzing(true)
    try {
      const res = await authFetch('/api/checkin/reanalyze-photos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkinId: checkin.id }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.error || 'No se pudo analizar')
      setPhotoAnalysis(data.photo_analysis)
    } catch (e) {
      toast({ title: 'Comparación de fotos', description: e.message, variant: 'destructive' })
    } finally {
      setReanalyzing(false)
    }
  }

  const dietPresent = !!checkin.draft_diet_content
  const routinePresent = !!checkin.draft_routine_data
  const dietDecided = !dietPresent || dietChoice !== null
  const routineDecided = !routinePresent || routineChoice !== null
  const canConfirm = (dietPresent || routinePresent) && dietDecided && routineDecided

  useEffect(() => {
    if (!expanded || progressRecord) return
    const load = async () => {
      const { data: pr } = await supabase.from('progress_records').select('*').eq('id', checkin.progress_record_id).maybeSingle()
      setProgressRecord(pr)
      if (pr) {
        const { data: prev } = await supabase
          .from('progress_records').select('*')
          .eq('member_id', checkin.member_id)
          .lt('date', pr.date)
          .order('date', { ascending: false })
          .limit(1)
          .maybeSingle()
        setPreviousRecord(prev)
      }
    }
    load()
  }, [expanded])

  const memberName = checkin.member?.name || checkin.member?.email?.split('@')[0] || 'Socio'

  const handleApprove = async (approveDiet, approveRoutine) => {
    setBusy(true)
    try {
      const res = await authFetch('/api/checkin/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkinId: checkin.id, approveDiet, approveRoutine }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error al aprobar')
      toast({ title: '✅ Revisión aprobada', description: data.message })
      onRefresh?.()
    } catch (e) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  // Descartar con motivo: el motivo se guarda como memoria del asistente para
  // que la próxima propuesta no repita el fallo. "Error / sin motivo" descarta
  // sin aprender nada.
  const [dismissing, setDismissing] = useState(false)
  const [dismissReason, setDismissReason] = useState('')

  const handleDismiss = async (reason) => {
    setBusy(true)
    try {
      const res = await authFetch('/api/checkin/dismiss', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkinId: checkin.id, reason: reason || '' }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error al descartar')
      toast({ title: 'Revisión descartada', description: reason ? 'No se tocará su dieta ni rutina.' : 'Descartada sin guardar motivo.' })
      if (data.memoryUpdate) {
        const scopeLabel = data.memoryUpdate.scope === 'member' ? `Nota guardada sobre ${memberName}` : 'Guardado como preferencia general'
        toast({ title: `🧠 ${scopeLabel}`, description: data.memoryUpdate.note })
      }
      setDismissing(false)
      setDismissReason('')
      onRefresh?.()
    } catch (e) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  const handleSendCorrection = async () => {
    if (!correction.trim()) return
    setBusy(true)
    try {
      const res = await authFetch('/api/checkin/refine-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkinId: checkin.id, target: correctionTarget, correction }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Error al ajustar')
      toast({ title: 'Ajuste aplicado', description: data.explanation || data.changeSummary || 'Borrador actualizado por la IA.' })
      if (data.memoryUpdate) {
        const scopeLabel = data.memoryUpdate.scope === 'member' ? `Nota guardada sobre ${memberName}` : 'Guardado como preferencia general'
        toast({ title: `🧠 ${scopeLabel}`, description: data.memoryUpdate.note })
      }
      setCorrection('')
      setCorrectionTarget(null)
      onRefresh?.()
    } catch (e) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  // Cierra la revisión sin tocar nada: se mantienen la dieta y la rutina
  // actuales del socio (cuando el admin elige "mantener" en todas las partes).
  const handleKeepAll = async () => {
    setBusy(true)
    try {
      const { error } = await supabase.from('member_checkins').update({ status: 'dismissed' }).eq('id', checkin.id)
      if (error) throw error
      toast({ title: 'Sin cambios', description: `Se mantienen la dieta y la rutina actuales de ${memberName}.` })
      onRefresh?.()
    } catch (e) {
      toast({ title: 'Error', description: e.message, variant: 'destructive' })
    } finally {
      setBusy(false)
    }
  }

  // Aplica cada decisión de forma independiente: sólo se cambia lo que el admin
  // haya marcado como "aplicar la nueva". Lo marcado como "mantener" no se toca.
  const handleConfirm = async () => {
    const approveDiet = dietPresent && dietChoice === 'apply'
    const approveRoutine = routinePresent && routineChoice === 'apply'
    if (!approveDiet && !approveRoutine) {
      // Todo en "mantener": no hay nada que aplicar → se cierra sin cambios.
      await handleKeepAll()
      return
    }
    await handleApprove(approveDiet, approveRoutine)
  }

  return (
    <Card className="bg-gradient-to-br from-[#1a1a1a] to-[#151515] border-[#2a2a2a] rounded-3xl">
      <CardHeader className="cursor-pointer" onClick={() => setExpanded(v => !v)}>
        <div className="flex items-center justify-between">
          <div>
            <CardTitle className="text-white flex items-center gap-2">
              <ClipboardCheck className="w-5 h-5 text-violet-500" />
              {memberName}
            </CardTitle>
            <CardDescription className="text-gray-500">
              {new Date(checkin.created_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })}
              {checkin.status === 'failed' && <span className="text-red-400 ml-2">· Análisis falló</span>}
              {checkin.status === 'analyzing' && <span className="text-yellow-400 ml-2">· Analizando...</span>}
            </CardDescription>
          </div>
          {expanded ? <ChevronUp className="w-5 h-5 text-gray-500" /> : <ChevronDown className="w-5 h-5 text-gray-500" />}
        </div>
      </CardHeader>
      {expanded && (
        <CardContent className="space-y-5">
          {progressRecord && (
            <div>
              <p className="text-white font-bold text-sm mb-2">Medidas</p>
              <div className="grid grid-cols-3 md:grid-cols-4 gap-2">
                {visibleMeasureKeys(progressRecord).map(key => (
                  <MeasurementDelta key={key} label={MEASURE_LABELS[key]} current={progressRecord[key]} previous={previousRecord?.[key]} />
                ))}
              </div>
              {progressRecord.notes && <p className="text-gray-400 text-xs mt-2 italic">"{progressRecord.notes}"</p>}
            </div>
          )}

          <StepsCompliance
            summary={checkin.steps_summary}
            declared={progressRecord?.activity_adherence}
          />

          <div>
            <p className="text-white font-bold text-sm mb-2 flex items-center gap-2"><CameraIcon className="w-4 h-4 text-violet-400" /> Fotos (anterior vs. nueva)</p>
            <PhotoCompare groupId={checkin.photo_group_id} previousGroupId={checkin.previous_photo_group_id} />
          </div>

          {photoAnalysis ? (
            <div className="bg-violet-500/5 border border-violet-400/20 rounded-xl p-3">
              <p className="text-[10px] text-violet-400 uppercase font-bold mb-1">Análisis IA de fotos</p>
              <p className="text-gray-300 text-xs whitespace-pre-wrap">{photoAnalysis}</p>
            </div>
          ) : checkin.photo_group_id && checkin.status !== 'analyzing' && (
            <div className="bg-white/[0.03] border border-white/10 rounded-xl p-3 flex items-center justify-between gap-3">
              <p className="text-gray-400 text-xs">La IA no hizo la comparación de fotos de esta revisión. Si las fotos son sin ropa deportiva, la IA no las analiza: compáralas con el deslizador.</p>
              <Button size="sm" variant="outline" disabled={reanalyzing} onClick={reanalyzePhotos} className="shrink-0">
                {reanalyzing ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Comparar fotos con IA'}
              </Button>
            </div>
          )}

          {checkin.draft_diet_content && (
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <p className="text-white font-bold text-sm flex items-center gap-2"><Apple className="w-4 h-4 text-violet-400" /> Dieta propuesta</p>
                <Badge variant="outline" className="text-[10px]">{checkin.draft_calories} kcal · P{checkin.draft_protein_g} HC{checkin.draft_carbs_g} G{checkin.draft_fat_g}</Badge>
              </div>
              {checkin.diet_change_summary && (
                <div className="bg-black/20 rounded-lg p-3 text-xs text-gray-300 whitespace-pre-wrap">{checkin.diet_change_summary}</div>
              )}
              <DietDraftPreview content={checkin.draft_diet_content} />
              <div className="flex gap-2">
                <ChoiceButton active={dietChoice === 'apply'} variant="apply" disabled={busy} onClick={() => setDietChoice('apply')}>
                  <Check className="w-3.5 h-3.5 mr-1 inline" /> Aplicar nueva dieta
                </ChoiceButton>
                <ChoiceButton active={dietChoice === 'keep'} variant="keep" disabled={busy} onClick={() => setDietChoice('keep')}>
                  Mantener la actual
                </ChoiceButton>
              </div>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setCorrectionTarget(correctionTarget === 'diet' ? null : 'diet')} className="rounded-xl w-full">
                <MessageSquarePlus className="w-3.5 h-3.5 mr-1" /> Pedir ajuste a la propuesta
              </Button>
              {correctionTarget === 'diet' && (
                <div className="flex gap-2">
                  <Textarea value={correction} onChange={e => setCorrection(e.target.value)} placeholder="Ej: no le bajes tanto los carbos..." className="bg-black/50 border-[#2a2a2a] rounded-xl text-white" />
                  <Button disabled={busy} onClick={handleSendCorrection} className="rounded-xl shrink-0">Enviar</Button>
                </div>
              )}
            </div>
          )}

          {checkin.draft_routine_data && (
            <div className="space-y-2">
              <p className="text-white font-bold text-sm flex items-center gap-2"><Dumbbell className="w-4 h-4 text-violet-400" /> Rutina propuesta</p>
              {checkin.routine_change_summary && (
                <div className="bg-black/20 rounded-lg p-3 text-xs text-gray-300 whitespace-pre-wrap">{checkin.routine_change_summary}</div>
              )}
              <RoutineDraftPreview routine={checkin.draft_routine_data} />
              <div className="flex gap-2">
                <ChoiceButton active={routineChoice === 'apply'} variant="apply" disabled={busy} onClick={() => setRoutineChoice('apply')}>
                  <Check className="w-3.5 h-3.5 mr-1 inline" /> Aplicar nueva rutina
                </ChoiceButton>
                <ChoiceButton active={routineChoice === 'keep'} variant="keep" disabled={busy} onClick={() => setRoutineChoice('keep')}>
                  Mantener la actual
                </ChoiceButton>
              </div>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setCorrectionTarget(correctionTarget === 'routine' ? null : 'routine')} className="rounded-xl w-full">
                <MessageSquarePlus className="w-3.5 h-3.5 mr-1" /> Pedir ajuste a la propuesta
              </Button>
              {correctionTarget === 'routine' && (
                <div className="flex gap-2">
                  <Textarea value={correction} onChange={e => setCorrection(e.target.value)} placeholder="Ej: quita el peso muerto, le sigue molestando la lumbar..." className="bg-black/50 border-[#2a2a2a] rounded-xl text-white" />
                  <Button disabled={busy} onClick={handleSendCorrection} className="rounded-xl shrink-0">Enviar</Button>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2 pt-2 border-t border-[#2a2a2a]">
            {(dietPresent || routinePresent) && (
              <p className="text-[11px] text-gray-500">
                {(() => {
                  if (!dietDecided || !routineDecided) {
                    return 'Elige qué hacer con cada parte para poder confirmar.'
                  }
                  const parts = []
                  if (dietPresent) parts.push(dietChoice === 'apply' ? 'nueva dieta' : 'dieta actual (sin cambios)')
                  if (routinePresent) parts.push(routineChoice === 'apply' ? 'nueva rutina' : 'rutina actual (sin cambios)')
                  return `Al confirmar: ${parts.join(' · ')}.`
                })()}
              </p>
            )}
            <div className="flex items-center justify-between">
              <Button size="sm" disabled={busy || !canConfirm} onClick={handleConfirm} className="bg-gradient-to-r from-violet-500 to-cyan-500 text-black font-bold rounded-xl disabled:opacity-50">
                <Check className="w-3.5 h-3.5 mr-1" /> Confirmar
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setDismissing(v => !v)} className="text-red-400/70 hover:text-red-400 hover:bg-red-500/10 rounded-xl ml-auto">
                <X className="w-3.5 h-3.5 mr-1" /> Descartar revisión
              </Button>
            </div>
            {dismissing && (
              <div className="mt-2 p-3 rounded-2xl bg-red-500/5 border border-red-500/20 space-y-2">
                <p className="text-xs text-gray-300">
                  ¿Por qué descartas esta propuesta? Dímelo en una línea y la IA aprenderá para la próxima vez (de {memberName} o de tu forma de trabajar en general).
                </p>
                <Textarea
                  value={dismissReason}
                  onChange={e => setDismissReason(e.target.value)}
                  placeholder="Ej: le ha subido demasiado las calorías, yo nunca subo más de 200 de golpe..."
                  className="bg-black/50 border-[#2a2a2a] rounded-xl text-white text-sm min-h-[60px]"
                />
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" disabled={busy || !dismissReason.trim()} onClick={() => handleDismiss(dismissReason.trim())} className="bg-red-500/80 hover:bg-red-500 text-white rounded-xl">
                    Descartar y que aprenda
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => handleDismiss('')} className="rounded-xl border-[#2a2a2a] text-gray-300">
                    Error / sin motivo (no aprender)
                  </Button>
                  <Button size="sm" variant="ghost" disabled={busy} onClick={() => { setDismissing(false); setDismissReason('') }} className="rounded-xl text-gray-500">
                    Cancelar
                  </Button>
                </div>
              </div>
            )}
          </div>
        </CardContent>
      )}
    </Card>
  )
}

// Panel de revisión para admin/entrenador: lista las revisiones pendientes
// (status='draft_ready' o 'analyzing'/'failed') y permite aprobar, pedir un
// ajuste o descartar la dieta y/o rutina propuestas para cada una.
// Diseño negro y oro (panel de administración): las revisiones en cola, una
// cada vez y de la más antigua a la más nueva, con Anterior / Siguiente. Al
// aprobar o descartar una, la siguiente ocupa su lugar.
function CheckInQueue({ checkins, onRefresh }) {
  const ordered = useMemo(() => [...(checkins || [])].sort((a, b) => {
    const waiting = (c) => (c.status === 'analyzing' ? 1 : 0)
    return waiting(a) - waiting(b) || new Date(a.created_at) - new Date(b.created_at)
  }), [checkins])
  const [pos, setPos] = useState(0)

  if (ordered.length === 0) {
    return (
      <div className="nl-card px-6 py-12 text-center">
        <ClipboardCheck className="w-11 h-11 mx-auto" style={{ color: 'rgba(212,175,106,0.4)' }} />
        <p className="nl-display text-[28px] mt-4" style={{ color: 'var(--nl-text)' }}>Todo revisado</p>
        <p className="text-[13.5px] mt-1.5" style={{ color: 'var(--nl-muted)' }}>No hay revisiones pendientes. Aparecerán aquí en cuanto un socio envíe la suya.</p>
      </div>
    )
  }

  const idx = Math.min(pos, ordered.length - 1)
  const current = ordered[idx]
  const ready = ordered.filter(c => c.status === 'draft_ready' || c.status === 'failed').length
  const analyzing = ordered.length - ready
  const nameOf = (c) => c.member?.name || c.member?.email?.split('@')[0] || 'Socio'

  return (
    // Ancho de lectura: en el ordenador las fotos y los textos de la revisión
    // no se estiran a toda la pantalla.
    <div className="space-y-4 max-w-[880px]">
      <div className="flex items-end justify-between gap-3">
        <p className="text-[13px]" style={{ color: 'var(--nl-muted)' }}>
          <b className="nl-tabular" style={{ color: 'var(--nl-text)' }}>{ready}</b> por revisar{analyzing > 0 ? ` · ${analyzing} analizándose` : ''}
        </p>
        <p className="nl-display nl-tabular text-[20px] leading-none" style={{ color: 'var(--nl-text)' }}>{idx + 1}<span style={{ color: 'var(--nl-dim)' }}> / {ordered.length}</span></p>
      </div>
      <div className="nl-noscroll -mx-4 px-4 overflow-x-auto">
        <div className="flex gap-1.5 w-max">
          {ordered.map((c, i) => {
            const on = i === idx
            const dot = c.status === 'failed' ? '#EF7F7F' : c.status === 'analyzing' ? 'var(--nl-dim)' : 'var(--nl-accent)'
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setPos(i)}
                aria-pressed={on}
                className="h-9 px-3 rounded-full text-[12.5px] font-semibold flex items-center gap-1.5 border transition-colors"
                style={on ? { background: 'var(--nl-text)', color: '#0B0B0C', borderColor: 'transparent' } : { background: 'var(--nl-surface)', color: 'var(--nl-muted)', borderColor: 'var(--nl-line)' }}
              >
                <span className="w-1.5 h-1.5 rounded-full" style={{ background: dot }} />
                {nameOf(c)}
                <span className="opacity-60">{new Date(c.created_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }).replace('.', '')}</span>
              </button>
            )
          })}
        </div>
      </div>
      <CheckInCard key={current.id} checkin={current} onRefresh={onRefresh} defaultExpanded />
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

export function CheckInReviewPanel({ checkins, onRefresh, variant }) {
  if (variant === 'queue') return <CheckInQueue checkins={checkins} onRefresh={onRefresh} />
  if (!checkins || checkins.length === 0) {
    return (
      <Card className="bg-gradient-to-br from-[#1a1a1a] to-[#151515] border-[#2a2a2a] rounded-3xl">
        <CardContent className="py-20 text-center">
          <ClipboardCheck className="w-16 h-16 mx-auto text-violet-500/20 mb-4" />
          <p className="text-gray-500">No hay revisiones pendientes</p>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      {checkins.map(c => <CheckInCard key={c.id} checkin={c} onRefresh={onRefresh} />)}
    </div>
  )
}
