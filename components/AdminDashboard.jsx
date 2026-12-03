'use client'

import { useState, useEffect, useMemo, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger, DropdownMenuSeparator, DropdownMenuLabel } from '@/components/ui/dropdown-menu'
import { Users, Key, Shield, LogOut, UserPlus, Code, Plus, Calculator, Send, Loader2, UtensilsCrossed, Bot, Dumbbell, Apple, Target, Trophy, TrendingUp, Settings, ChevronDown, Link, FileCheck, MessageSquare, Trash2, Search, Flame, Clock, Edit2, Mic, ChefHat, Sparkles } from 'lucide-react'
import { useToast } from '@/hooks/use-toast'
import { Toaster } from '@/components/ui/toaster'
import { RecipesManager } from './RecipesManager'
import AdminAssistant from './AdminAssistant'
import AdminCommandCenter from './AdminCommandCenter'
import { AdminUsersTab } from './AdminUsersTab'
import { AdminContentTab } from './AdminContentTab'
import { AdminCodesTab } from './AdminCodesTab'
import { AdminFeedTab } from './AdminFeedTab'
import { MemberDetailPanel } from './MemberDetailPanel'
import { CheckInReviewPanel } from './CheckInReviewPanel'
import { WorkoutBuilder } from './WorkoutBuilder'
import { DietBuilder } from './DietBuilder'
import { AvatarBubble, ProfileModal } from './UserProfile'
import { isGoldDesign } from '@/lib/design'
import { GoldStaffBar } from './GoldStaffBar'
import { GoldBottomNav, GoldSectionHeader } from './GoldNav'
import { ADMIN_SECTIONS, adminSectionForTab, GoldAdminToday, GoldAdminMembers } from './GoldAdmin'
import FloatingChat from './FloatingChat'
import FloatingAdminAssistant from './FloatingAdminAssistant'
import { FeedSection } from './FeedSection'
import AIRoutineGenerator from './AIRoutineGenerator'
import { getApiUrl, authFetch } from '@/lib/utils'
import { calculateMacros as sharedCalculateMacros } from '@/lib/macroCalculator'
import { useBackgroundJob } from '@/hooks/useBackgroundJob'
import { useMemberActivity, MemberActivityLine } from './MemberNudge'
import { BroadcastUpdateButton } from './BroadcastUpdateButton'

// Botón de dictado: añade al campo lo que se dice por voz (Chrome/Safari).
function DictationButton({ onText, disabled }) {
  const [rec, setRec] = useState(null)
  const toggle = () => {
    if (rec) { rec.stop(); return }
    const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition)
    if (!SR) { alert('El dictado por voz no está disponible en este navegador.'); return }
    const r = new SR()
    r.lang = 'es-ES'
    r.interimResults = false
    r.continuous = true
    r.onresult = (e) => {
      let t = ''
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) t += e.results[i][0].transcript
      if (t.trim()) onText(t.trim())
    }
    r.onend = () => setRec(null)
    r.onerror = () => setRec(null)
    r.start()
    setRec(r)
  }
  return (
    <Button type="button" size="icon" variant="ghost" disabled={disabled} onClick={toggle}
      title={rec ? 'Detener dictado' : 'Dictar por voz'}
      className={`h-10 w-10 shrink-0 rounded-xl ${rec ? 'bg-red-500 text-white animate-pulse hover:bg-red-600' : 'border border-violet-500/30 text-violet-400 hover:bg-violet-500/10'}`}>
      <Mic className="w-4 h-4" />
    </Button>
  )
}

export default function AdminDashboard({ user, profile, setProfile, onLogout }) {
  // Diseño negro y oro (en pruebas, ver lib/design.js)
  const [isGold] = useState(() => isGoldDesign())
  const [trainers, setTrainers] = useState([])
  const [codes, setCodes] = useState([])
  const [members, setMembers] = useState([])
  const [memberSearch, setMemberSearch] = useState('')
  const { activity: memberActivity, refresh: refreshMemberActivity } = useMemberActivity(members)
  const [feedPosts, setFeedPosts] = useState([])
  const [allProgress, setAllProgress] = useState([])
  // En el diseño nuevo se entra a Hoy (lo pendiente); en el clásico, al asistente.
  const [activeTab, setActiveTab] = useState(() => (isGoldDesign() ? 'today' : 'assistant'))
  // Diseño nuevo: filtro de la lista de socios y petición para el asistente
  // ("Generar IA" desde Hoy se envía al abrir el asistente).
  const [memberFilter, setMemberFilter] = useState('todos')
  const [pendingAssistantPrompt, setPendingAssistantPrompt] = useState(null)
  const [tabHistory, setTabHistory] = useState([])
  const [voiceTrigger, setVoiceTrigger] = useState(0)
  const [allAssignments, setAllAssignments] = useState([])
  const [trainingVideos, setTrainingVideos] = useState([])
  const [loading, setLoading] = useState(false)
  const [generatingDietId, setGeneratingDietId] = useState(null)
  const [selectedMember, setSelectedMember] = useState(null)
  const [showMemberDetail, setShowMemberDetail] = useState(false)
  const [memberDetailTab, setMemberDetailTab] = useState('form')
  const [showWorkoutBuilder, setShowWorkoutBuilder] = useState(false)
  const [showDietBuilder, setShowDietBuilder] = useState(false)
  const [editingWorkout, setEditingWorkout] = useState(null)
  const [editingDiet, setEditingDiet] = useState(null)
  const [showProfileModal, setShowProfileModal] = useState(false)
  const { toast } = useToast()

  // New states for trainer-like features
  const [workoutTemplates, setWorkoutTemplates] = useState([])
  const [dietTemplates, setDietTemplates] = useState([])
  const [challenges, setChallenges] = useState([])
  const [challengeParticipants, setChallengeParticipants] = useState({})
  const [dietRequests, setDietRequests] = useState([])
  const [pendingCheckins, setPendingCheckins] = useState([])
  const [selectedRequestAnswers, setSelectedRequestAnswers] = useState(null)
  const [dietDraft, setDietDraft] = useState(null)
  // Rutina que se genera A LA VEZ que la dieta del cuestionario, para mandar
  // al socio el planning completo de una vez (antes solo salía la dieta y la
  // rutina había que pedírsela aparte al asistente).
  // { status: 'loading' | 'ready' | 'error', memberId, routine, error }
  const [routineDraft, setRoutineDraft] = useState(null)
  const [includeRoutine, setIncludeRoutine] = useState(true)
  // Paso previo a generar: el entrenador puede dar indicaciones a la dieta y a
  // la rutina ANTES de que la IA las haga (antes solo podía corregir después).
  const [planSetup, setPlanSetup] = useState(null)
  const [lastPlanOptions, setLastPlanOptions] = useState(null)
  const [routineCorrection, setRoutineCorrection] = useState('')
  const [refiningRoutine, setRefiningRoutine] = useState(false)
  // Generar el borrador puede tardar bastante (llamada a OpenAI). Corre en
  // segundo plano en el servidor para que minimizar/cerrar la app mientras
  // se genera no la corte — igual que ya hace el asistente de IA.
  const dietDraftJob = useBackgroundJob({
    storageKey: 'nlvip_diet_draft_job',
    statusUrlBase: '/api/diet-onboarding/generate-draft',
    onResume: (result, saved) => {
      if (result?.success) {
        setDietDraft({
          requestId: saved.requestId,
          memberId: saved.memberId,
          responses: saved.responses ?? {},
          macros: result.macros,
          fullDietContent: result.fullDietContent,
          rationale: result.rationale || ''
        })
        toast({ title: '✅ Borrador listo', description: 'La dieta se generó mientras la app estaba en segundo plano.' })
      }
      setGeneratingDietId(null)
    },
    onResumeError: (error) => {
      setGeneratingDietId(null)
      toast({ title: 'Error calculando borrador IA', description: error.message, variant: 'destructive' })
    },
  })
  const [draftCorrection, setDraftCorrection] = useState('')
  const [draftCorrectionHistory, setDraftCorrectionHistory] = useState([])
  const [refining, setRefining] = useState(false)
  const [isRecordingCorrection, setIsRecordingCorrection] = useState(false)
  const correctionRecognitionRef = useRef(null)
  const correctionTranscriptRef = useRef('')
  const dietDraftRef = useRef(null)

  // Workout builder assistant state
  const [showAIGenerator, setShowAIGenerator] = useState(false)

  // Form states
  const [newTrainerEmail, setNewTrainerEmail] = useState('')
  const [newTrainerPassword, setNewTrainerPassword] = useState('')
  const [newTrainerName, setNewTrainerName] = useState('')
  const [selectedTrainerId, setSelectedTrainerId] = useState('')
  const [codeMaxUses, setCodeMaxUses] = useState('10')
  const [codeExpireDays, setCodeExpireDays] = useState('30')
  
  // Video form
  const [videoTitle, setVideoTitle] = useState('')
  const [videoDescription, setVideoDescription] = useState('')
  const [videoUrl, setVideoUrl] = useState('')
  const [videoThumbnail, setVideoThumbnail] = useState('')

  // Workout/Diet form states
  const [newWorkoutName, setNewWorkoutName] = useState('')
  const [newWorkoutDesc, setNewWorkoutDesc] = useState('')
  const [newDietName, setNewDietName] = useState('')
  const [newDietCalories, setNewDietCalories] = useState('')
  const [newDietProtein, setNewDietProtein] = useState('')
  const [newDietCarbs, setNewDietCarbs] = useState('')
  const [newDietFat, setNewDietFat] = useState('')
  const [newDietContent, setNewDietContent] = useState('')
  const [newDietMeals, setNewDietMeals] = useState([
    { name: 'Desayuno', time: '08:00', calories: '', protein: '', carbs: '', fat: '', note: '' }
  ])

  // Challenge form states
  const [challengeTitle, setChallengeTitle] = useState('')
  const [challengeDesc, setChallengeDesc] = useState('')
  const [challengeType, setChallengeType] = useState('workouts')
  const [challengeTarget, setChallengeTarget] = useState('')
  const [challengeDays, setChallengeDays] = useState('14')

  // Macro calculator states
  const [macroGender, setMacroGender] = useState('male')
  const [macroAge, setMacroAge] = useState('')
  const [macroHeight, setMacroHeight] = useState('')
  const [macroWeight, setMacroWeight] = useState('')
  const [macroActivity, setMacroActivity] = useState('moderate')
  const [macroGoal, setMacroGoal] = useState('maintain')
  const [macroResults, setMacroResults] = useState(null)
  const [selectedMemberForMacros, setSelectedMemberForMacros] = useState('')
  const [selectedTrainerForMacros, setSelectedTrainerForMacros] = useState('')

  // In-app notice counter: cuántos cuestionarios nutricionales están
  // esperando revisión del admin (status='submitted'). Alimenta el banner
  // superior y los badges en los botones de navegación.
  const pendingDietSubmissions = (dietRequests || []).filter(
    r => r && r.status === 'submitted'
  ).length

  // Revisiones periódicas listas para revisar (o que fallaron y requieren
  // atención). 'analyzing' no cuenta: todavía no hay nada que aprobar.
  const pendingCheckinsCount = (pendingCheckins || []).filter(
    c => c && (c.status === 'draft_ready' || c.status === 'failed')
  ).length

  const [unreadNotifications, setUnreadNotifications] = useState([])

  const loadNotifications = async () => {
    const { data } = await supabase
      .from('notifications')
      .select('id, title, body, created_at')
      .is('read_at', null)
      .eq('type', 'diet_submission')
      .order('created_at', { ascending: false })
      .limit(20)
    setUnreadNotifications(data || [])
  }

  const markNotificationsRead = async () => {
    if (unreadNotifications.length === 0) return
    const ids = unreadNotifications.map(n => n.id)
    await supabase.from('notifications').update({ read_at: new Date().toISOString() }).in('id', ids)
    setUnreadNotifications([])
  }

  const membersWithoutWorkout = useMemo(() => {
    const assigned = new Set((allAssignments?.workouts || []).map(a => a.member_id))
    return (members || []).filter(m => !assigned.has(m.id))
  }, [members, allAssignments])

  const membersWithoutDiet = useMemo(() => {
    const assigned = new Set((allAssignments?.diets || []).map(a => a.member_id))
    return (members || []).filter(m => !assigned.has(m.id))
  }, [members, allAssignments])

  useEffect(() => {
    loadData().catch(err => {
      console.error('Error loading dashboard data:', err)
      toast({
        title: 'Error de carga',
        description: 'Hubo un problema recuperando algunos datos. La interfaz podría estar incompleta.',
        variant: 'destructive'
      })
    })

    // Realtime: socio envía el cuestionario nutricional → status pasa a
    // 'submitted'. Refrescamos la lista y lanzamos un toast para que el
    // admin se entere aunque esté en otra pestaña de la app.
    const dietRequestsChannel = supabase
      .channel('admin_diet_requests')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'diet_onboarding_requests',
      }, async (payload) => {
        loadDietRequests()
        if (payload.eventType === 'UPDATE' && payload.new?.status === 'submitted') {
          let memberName = 'Un socio'
          try {
            const { data: mp } = await supabase
              .from('profiles')
              .select('name, email')
              .eq('id', payload.new.member_id)
              .maybeSingle()
            memberName = mp?.name || mp?.email?.split('@')[0] || memberName
          } catch {}
          toast({
            title: '📋 Cuestionario recibido',
            description: `${memberName} ha rellenado el formulario nutricional.`,
          })
        }
      })
      .subscribe()

    const notificationsChannel = supabase
      .channel('admin_notifications')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, () => {
        loadNotifications()
      })
      .subscribe()

    // Realtime: socio envía una revisión periódica (check-in) → refrescamos
    // la lista y avisamos con un toast, igual que con los cuestionarios.
    const checkinsChannel = supabase
      .channel('admin_checkins')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'member_checkins' }, async (payload) => {
        loadPendingCheckins()
        if (payload.eventType === 'INSERT') {
          let memberName = 'Un socio'
          try {
            const { data: mp } = await supabase.from('profiles').select('name, email').eq('id', payload.new.member_id).maybeSingle()
            memberName = mp?.name || mp?.email?.split('@')[0] || memberName
          } catch {}
          toast({ title: '📈 Nueva revisión recibida', description: `${memberName} ha enviado su revisión periódica.` })
        }
      })
      .subscribe()

    return () => {
      supabase.removeChannel(dietRequestsChannel)
      supabase.removeChannel(notificationsChannel)
      supabase.removeChannel(checkinsChannel)
    }
  }, [])

  const loadData = async () => {
    await Promise.all([
      loadTrainers(),
      loadCodes(),
      loadMembers(),
      loadFeedPosts(),
      loadAllProgress(),
      loadAllAssignments(),
      loadTrainingVideos(),
      loadWorkoutTemplates(),
      loadDietTemplates(),
      loadChallenges(),
      loadDietRequests(),
      loadNotifications(),
      loadPendingCheckins()
    ])
  }

  // Load workout templates (all trainers)
  const loadWorkoutTemplates = async () => {
    const { data } = await supabase
      .from('workout_templates')
      .select('*, trainer:profiles!workout_templates_trainer_id_fkey(name)')
      .order('created_at', { ascending: false })
    if (data) setWorkoutTemplates(data)
  }

  // Load diet templates (all trainers)
  const loadDietTemplates = async () => {
    const { data } = await supabase
      .from('diet_templates')
      .select('*, trainer:profiles!diet_templates_trainer_id_fkey(name)')
      .order('created_at', { ascending: false })
    if (data) setDietTemplates(data)
  }
  
  // Load pending member check-ins (revisiones periódicas) awaiting review
  const loadPendingCheckins = async () => {
    const { data } = await supabase
      .from('member_checkins')
      .select('*, member:profiles!member_checkins_member_id_fkey(name, email)')
      .in('status', ['analyzing', 'draft_ready', 'failed'])
      .order('created_at', { ascending: false })
    setPendingCheckins(data || [])
  }

  // Load diet requests that still need action.
  // Regla: "Generar dieta con IA" es SOLO para altas nuevas que aún no tienen
  // dieta. Los socios importados (a los que ya se les asignó su dieta) no deben
  // aparecer aquí aunque tengan un cuestionario registrado.
  const loadDietRequests = async () => {
    const { data } = await supabase
      .from('diet_onboarding_requests')
      .select('*, member:profiles!diet_onboarding_requests_member_id_fkey(name, email)')
      .order('created_at', { ascending: false })

    if (!data) return

    // Excluir a quien ya tenga una dieta asignada.
    const memberIds = [...new Set(data.map(r => r.member_id))]
    let membersWithDiet = new Set()
    if (memberIds.length) {
      const { data: diets } = await supabase
        .from('member_diets')
        .select('member_id')
        .in('member_id', memberIds)
      membersWithDiet = new Set((diets || []).map(d => d.member_id))
    }

    // Un solo cuestionario por socio (el más reciente) y solo si no tiene dieta.
    const uniqueRequests = []
    const seenMembers = new Set()
    for (const req of data) {
      if (seenMembers.has(req.member_id)) continue
      seenMembers.add(req.member_id)
      if (membersWithDiet.has(req.member_id)) continue
      uniqueRequests.push(req)
    }
    setDietRequests(uniqueRequests)
  }

  // Load challenges (all)
  const loadChallenges = async () => {
    // Single query: challenges + participants in one round trip (eliminates N+1)
    const { data } = await supabase
      .from('challenges')
      .select('*, creator:profiles!challenges_created_by_fkey(name), challenge_participants(*, member:profiles!challenge_participants_member_id_fkey(name))')
      .order('created_at', { ascending: false })

    if (data) {
      setChallenges(data)
      const map = {}
      for (const challenge of data) {
        map[challenge.id] = challenge.challenge_participants || []
      }
      setChallengeParticipants(map)
    }
  }

  const openMemberPanel = (member, tab = 'form') => {
    setSelectedMember(member)
    setMemberDetailTab(tab)
    setShowMemberDetail(true)
  }

  // Diseño nuevo: ir a una pestaña (opcionalmente con un filtro de socios) o
  // a la primera pestaña de una sección de la barra inferior.
  const goToTab = (tab, filter) => {
    setTabHistory(prev => [...prev, activeTab])
    setActiveTab(tab)
    if (filter) setMemberFilter(filter)
    if (tab === 'diets') markNotificationsRead()
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 })
  }
  const goToSection = (sectionId) => {
    const section = ADMIN_SECTIONS.find(s => s.id === sectionId)
    if (!section) return
    if (sectionId === adminSectionForTab(activeTab)) {
      if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    goToTab(section.tabs[0].value)
  }

// Create workout template
  const handleCreateWorkout = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      const { error } = await supabase.from('workout_templates').insert([{ 
        trainer_id: user.id, 
        name: newWorkoutName, 
        description: newWorkoutDesc 
      }])
      if (error) throw error
      toast({ title: '¡Rutina creada!' })
      setNewWorkoutName(''); setNewWorkoutDesc('')
      loadWorkoutTemplates()
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }


  const handleCreateDiet = async (e) => {
    e.preventDefault()
    setLoading(true)
    try {
      // Generar contenido estructurado a partir de las comidas
      const structuredContent = newDietMeals.map(m => (
        `### ${m.name} (${m.time})\n🔥 ${m.calories}kcal | 🥩 ${m.protein}g P | 🍚 ${m.carbs}g C | 🥑 ${m.fat}g G\n${m.note}`
      )).join('\n\n')

      const { error } = await supabase.from('diet_templates').insert([{
        trainer_id: user.id, 
        name: newDietName, 
        calories: parseInt(newDietCalories) || 0,
        protein_g: parseInt(newDietProtein) || 0, 
        carbs_g: parseInt(newDietCarbs) || 0, 
        fat_g: parseInt(newDietFat) || 0, 
        content: structuredContent || newDietContent
      }])
      if (error) throw error
      toast({ title: '¡Dieta Pro creada!' })
      setNewDietName(''); setNewDietCalories(''); setNewDietProtein(''); setNewDietCarbs(''); setNewDietFat(''); setNewDietContent('')
      setNewDietMeals([{ name: 'Desayuno', time: '08:00', calories: '', protein: '', carbs: '', fat: '', note: '' }])
      loadDietTemplates()
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  const ROUTINE_GOAL_FROM_ONBOARDING = { perder_grasa: 'definición', mantenimiento: 'hipertrofia', ganar_masa: 'hipertrofia' }

  const generateRoutineForRequest = async (request, opts = {}) => {
    const memberId = request.member_id
    setRoutineDraft({ status: 'loading', memberId, routine: null, error: null })
    try {
      const goal = ROUTINE_GOAL_FROM_ONBOARDING[request.responses?.objetivo] || 'hipertrofia'
      const criteria = {
        days_per_week: opts.days || 4,
        goal,
        level: opts.level || 'intermedio',
        session_duration_min: 60,
      }
      if (opts.routineNotes?.trim()) criteria.notes = opts.routineNotes.trim()
      const res = await authFetch('/api/generate-routine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member_id: memberId, criteria }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.preview) throw new Error(data.error || 'No se pudo generar la rutina')
      setRoutineDraft(prev => (prev?.memberId === memberId ? { status: 'ready', memberId, routine: data.preview, error: null } : prev))
    } catch (e) {
      setRoutineDraft(prev => (prev?.memberId === memberId ? { status: 'error', memberId, routine: null, error: e.message } : prev))
    }
  }

  const handleRefineRoutineDraft = async () => {
    const text = routineCorrection.trim()
    if (!text || routineDraft?.status !== 'ready') return
    setRefiningRoutine(true)
    try {
      const res = await authFetch('/api/refine-routine', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ routine: routineDraft.routine, correction: text, memberId: routineDraft.memberId }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.updatedRoutine) throw new Error(data.error || 'No se pudo corregir la rutina')
      setRoutineDraft(prev => ({ ...prev, routine: data.updatedRoutine }))
      setRoutineCorrection('')
      toast({ title: '✅ Rutina corregida', description: data.changeSummary || 'La IA ha aplicado tu indicación.' })
    } catch (e) {
      toast({ title: 'Error al corregir la rutina', description: e.message, variant: 'destructive' })
    } finally {
      setRefiningRoutine(false)
    }
  }

  const openPlanSetup = (request) => {
    setPlanSetup({ request, dietNotes: '', routineNotes: '', withRoutine: true, days: 4, level: 'intermedio' })
  }

  const handleGenerateDietFromRequest = async (request, opts = {}) => {
    setGeneratingDietId(request.id)
    setLastPlanOptions(opts)
    setIncludeRoutine(opts.withRoutine !== false)
    setRoutineCorrection('')
    // La rutina va en paralelo: no espera a la dieta ni la retrasa.
    if (opts.withRoutine !== false) generateRoutineForRequest(request, opts)
    else setRoutineDraft(null)
    try {
      const res = await authFetch('/api/diet-onboarding/generate-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          requestId: request.id,
          memberId: request.member_id,
          responses: request.responses,
          background: true,
          extraNotes: opts.dietNotes?.trim() || undefined,
        })
      })
      const { jobId, error: startError } = await res.json()
      if (startError) throw new Error(startError)

      // A partir de aquí, la generación corre en el servidor pase lo que
      // pase con esta pestaña/app — si se minimiza o se cierra del todo,
      // este job se retoma solo al volver (ver useBackgroundJob).
      dietDraftJob.savePendingJob(jobId, { requestId: request.id, memberId: request.member_id, responses: request.responses })
      const result = await dietDraftJob.pollJob(jobId)
      if (!result?.success) throw new Error(result?.error || 'Error al generar borrador')

      setDietDraft({
        requestId: request.id,
        memberId: request.member_id,
        responses: request.responses ?? {},
        macros: result.macros,
        fullDietContent: result.fullDietContent,
        rationale: result.rationale || ''
      })
    } catch (error) {
      toast({ title: 'Error calculando borrador IA', description: error.message, variant: 'destructive' })
    } finally {
      setGeneratingDietId(null)
      dietDraftJob.clearPendingJob()
    }
  }

  // Keep ref in sync so voice callbacks don't have stale dietDraft
  useEffect(() => { dietDraftRef.current = dietDraft }, [dietDraft])

  const handleRefineDraft = async (correctionText) => {
    const text = (correctionText || draftCorrection).trim()
    if (!text || !dietDraftRef.current) return
    setRefining(true)
    try {
      const draft = dietDraftRef.current
      const res = await authFetch('/api/diet-onboarding/refine-draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalDraft: draft.fullDietContent,
          correction: text,
          macros: draft.macros,
          memberId: draft.memberId,
          memberContext: {
            weight: draft.responses?.['Medida - Peso'],
            goal: draft.responses?.objetivo,
            restrictions: draft.responses?.restricciones,
            numMeals: draft.responses?.num_comidas || draft.responses?.['Comidas - Número']
          }
        })
      })
      const result = await res.json()
      if (!res.ok) throw new Error(result.error || 'Error al refinar')
      setDietDraft(prev => ({
        ...prev,
        fullDietContent: result.updatedDietContent,
        macros: result.macros || prev.macros,
        rationale: result.explanation ? `${prev.rationale ? prev.rationale + '\n\n' : ''}• Último ajuste (${text}): ${result.explanation}` : prev.rationale
      }))
      setDraftCorrectionHistory(prev => [...prev, { userText: text, aiExplanation: result.explanation || result.changeSummary }])
      setDraftCorrection('')
      correctionTranscriptRef.current = ''
      toast({ title: '✅ Corrección aplicada', description: result.explanation ? 'La IA ha actualizado el borrador y respondido a tu indicación.' : 'El borrador ha sido actualizado.' })
      if (result.memoryUpdate) {
        const scopeLabel = result.memoryUpdate.scope === 'member' ? 'Nota guardada sobre este socio' : 'Guardado como preferencia general'
        toast({ title: `🧠 ${scopeLabel}`, description: result.memoryUpdate.note })
      }
    } catch (error) {
      toast({ title: 'Error al corregir', description: error.message, variant: 'destructive' })
    } finally {
      setRefining(false)
    }
  }

  const toggleVoiceCorrection = () => {
    if (isRecordingCorrection) {
      correctionRecognitionRef.current?.stop()
      setIsRecordingCorrection(false)
      return
    }
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognition) {
      toast({ title: 'Voz no disponible', description: 'Tu navegador no soporta reconocimiento de voz', variant: 'destructive' })
      return
    }
    correctionTranscriptRef.current = ''
    setDraftCorrection('')
    const recognition = new SpeechRecognition()
    recognition.lang = 'es-ES'
    recognition.interimResults = true
    recognition.continuous = true
    recognition.onresult = (event) => {
      let transcript = ''
      for (let i = 0; i < event.results.length; i++) {
        transcript += event.results[i][0].transcript
      }
      correctionTranscriptRef.current = transcript
      setDraftCorrection(transcript)
    }
    recognition.onend = () => {
      setIsRecordingCorrection(false)
      const text = correctionTranscriptRef.current.trim()
      if (text) handleRefineDraft(text)
    }
    recognition.onerror = () => setIsRecordingCorrection(false)
    correctionRecognitionRef.current = recognition
    recognition.start()
    setIsRecordingCorrection(true)
  }

  const handleAssignDraftDiet = async () => {
    setLoading(true)
    try {
      const res = await authFetch('/api/diet-onboarding/complete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(dietDraft)
      })
      const result = await res.json()
      if (!res.ok) throw new Error(result.error || 'Error al completar la dieta')
      
      // AUTO-ASSIGN RECIPES from catalog after diet is created
      if (result.dietId) {
        try {
          const { data: diet } = await supabase.from('diet_templates').select('*').eq('id', result.dietId).single()
          if (diet) {
            // Find recipes for about 1/3 of daily calories for main meals
            const mealCalories = Math.round(diet.calories / 3)
            const { data: recipes } = await supabase.from('recipes')
              .select('id, category')
              .gte('calories', mealCalories * 0.7)
              .lte('calories', mealCalories * 1.3)
              .limit(4)
            
            if (recipes && recipes.length > 0) {
              const links = recipes.map(r => ({
                diet_template_id: result.dietId,
                recipe_id: r.id,
                meal_slot: r.category || 'lunch'
              }))
              await supabase.from('diet_recipes').upsert(links, { onConflict: 'diet_template_id, recipe_id' })
            }
          }
        } catch (recipeErr) {
          console.error('Error linking recipes automatically:', recipeErr)
        }
      }

      let routineAssigned = false
      if (includeRoutine && routineDraft?.status === 'ready' && routineDraft.memberId === dietDraft.memberId) {
        try {
          const r = await authFetch('/api/save-routine', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ member_id: dietDraft.memberId, routine: routineDraft.routine }),
          })
          const rd = await r.json().catch(() => ({}))
          if (!r.ok) throw new Error(rd.error || 'No se pudo asignar la rutina')
          routineAssigned = true
        } catch (routineErr) {
          toast({ title: 'La dieta se ha asignado, pero la rutina no', description: routineErr.message, variant: 'destructive' })
        }
      }

      toast({
        title: '¡Plan Asignado!',
        description: routineAssigned ? 'La dieta y la rutina se han asignado al socio.' : 'La dieta revisada ha sido asignada al socio.',
      })
      setDietDraft(null)
      setRoutineDraft(null)
      loadDietRequests()
      loadDietTemplates()
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  // Delete workout template
  const handleDeleteWorkout = async (workoutId) => {
    if (!confirm('¿Eliminar esta rutina? Se eliminarán también todos los días y ejercicios asociados.')) return
    try {
      // Primero eliminar ejercicios de los días
      const { data: days } = await supabase.from('workout_days').select('id').eq('workout_template_id', workoutId)
      if (days && days.length > 0) {
        const dayIds = days.map(d => d.id)
        await supabase.from('workout_exercises').delete().in('workout_day_id', dayIds)
      }
      // Eliminar días
      await supabase.from('workout_days').delete().eq('workout_template_id', workoutId)
      // Eliminar rutina
      const { data, error } = await supabase.from('workout_templates').delete().eq('id', workoutId).select()
      if (error) throw error
      if (!data || data.length === 0) throw new Error('Operación bloqueada por los permisos del servidor (RLS).')
      toast({ title: 'Rutina eliminada' })
      loadWorkoutTemplates()
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    }
  }

  // Delete diet template
  const handleDeleteDiet = async (dietId) => {
    if (!confirm('¿Eliminar esta dieta?')) return
    try {
      const { data, error } = await supabase.from('diet_templates').delete().eq('id', dietId).select()
      if (error) throw error
      if (!data || data.length === 0) throw new Error('Operación bloqueada por los permisos del servidor (RLS).')
      toast({ title: 'Dieta eliminada' })
      loadDietTemplates()
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    }
  }

  // Delete trainer (change to member)
  const handleDeleteTrainer = async (trainerId) => {
    if (!confirm('¿Quitar rol de entrenador a este usuario? Se convertirá en socio.')) return
    try {
      const { error } = await supabase.from('profiles').update({ role: 'member' }).eq('id', trainerId)
      if (error) throw error
      toast({ title: 'Entrenador degradado a socio' })
      loadTrainers()
      loadMembers()
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    }
  }

  // Delete member
  const handleDeleteMember = async (memberId) => {
    if (!confirm('¿Eliminar este socio de forma permanente? Esta acción borrará su cuenta completa.')) return
    setLoading(true)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      
      const response = await fetch(getApiUrl() + '/api/admin-delete-user', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({ userId: memberId })
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Error al eliminar el socio')
      }

      toast({ title: 'Socio eliminado exitosamente' })
      loadMembers()
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  // Delete challenge
  const handleDeleteChallenge = async (challengeId) => {
    if (!confirm('¿Eliminar este reto?')) return
    try {
      await supabase.from('challenge_participants').delete().eq('challenge_id', challengeId)
      const { data, error } = await supabase.from('challenges').delete().eq('id', challengeId).select()
      if (error) throw error
      if (!data || data.length === 0) throw new Error('No tienes permisos para borrar este reto (RLS)')
      toast({ title: 'Reto eliminado' })
      loadChallenges()
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    }
  }

  // Create challenge
  const handleCreateChallenge = async (e) => {
    e.preventDefault()
    if (!challengeTitle || !challengeTarget) {
      toast({ title: 'Error', description: 'Completa todos los campos', variant: 'destructive' })
      return
    }
    setLoading(true)
    try {
      const startDate = new Date()
      const endDate = new Date(startDate.getTime() + parseInt(challengeDays) * 86400000)
      
      const { error } = await supabase.from('challenges').insert([{
        title: challengeTitle,
        description: challengeDesc,
        type: challengeType,
        target_value: parseFloat(challengeTarget),
        start_date: startDate.toISOString().split('T')[0],
        end_date: endDate.toISOString().split('T')[0],
        created_by: user.id,
        is_active: true
      }])
      
      if (error) throw error
      toast({ title: '¡Reto creado!', description: 'Los socios ya pueden unirse' })
      setChallengeTitle('')
      setChallengeDesc('')
      setChallengeTarget('')
      loadChallenges()
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  const loadTrainers = async () => {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .in('role', ['trainer', 'admin'])
      .order('name', { ascending: true })
    
    if (data) setTrainers(data)
  }

  const handleAssignTrainerToMember = async (memberId, trainerId) => {
    setLoading(true)
    try {
      const { error } = await supabase
        .from('trainer_members')
        .upsert([{
          trainer_id: trainerId,
          member_id: memberId
        }], { onConflict: 'member_id' })

      if (error) throw error
      toast({ title: '¡Entrenador asignado!', description: 'El socio ahora está vinculado al nuevo entrenador.' })
      loadMembers()
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  const loadCodes = async () => {
    const { data, error } = await supabase
      .from('invitation_codes')
      .select('*, profiles!invitation_codes_trainer_id_fkey(name)')
      .order('created_at', { ascending: false })
    
    if (data) setCodes(data)
  }

  const loadMembers = async () => {
    const { data, error } = await supabase
      .from('profiles')
      .select(`
        *,
        trainer_members!trainer_members_member_id_fkey(
          trainer_id,
          trainer:profiles!trainer_members_trainer_id_fkey(id, name)
        )
      `)
      .eq('role', 'member')
      .order('created_at', { ascending: false })
    
    if (data) setMembers(data)
  }

  const loadFeedPosts = async () => {
    const { data, error } = await supabase
      .from('feed_posts')
      .select(`
        *,
        author:profiles!feed_posts_author_id_fkey(name),
        feed_reports(id)
      `)
      .eq('is_hidden', false)
      .order('created_at', { ascending: false })
      .limit(20)
    
    if (data) setFeedPosts(data)
  }

  const handleCreateTrainer = async (e) => {
    e.preventDefault()
    setLoading(true)

    try {
      const { data: { session } } = await supabase.auth.getSession()

      // Llamar al endpoint seguro
      const response = await fetch(getApiUrl() + '/api/create-trainer', {
        method: 'POST',
        headers: { 
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${session?.access_token}`
        },
        body: JSON.stringify({
          email: newTrainerEmail,
          password: newTrainerPassword,
          name: newTrainerName
        })
      })

      const result = await response.json()

      if (!response.ok) {
        throw new Error(result.error || 'Error al crear entrenador')
      }

      toast({
        title: '¡Entrenador creado!',
        description: `${newTrainerName} puede iniciar sesión ahora`
      })

      setNewTrainerEmail('')
      setNewTrainerPassword('')
      setNewTrainerName('')
      loadTrainers()

    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive'
      })
    } finally {
      setLoading(false)
    }
  }

  const handleCreateCode = async (e) => {
    e.preventDefault()
    setLoading(true)

    try {
      const code = `NLVIP-${Math.random().toString(36).substr(2, 8).toUpperCase()}`
      const expiresAt = new Date()
      expiresAt.setDate(expiresAt.getDate() + parseInt(codeExpireDays))

      const { error } = await supabase
        .from('invitation_codes')
        .insert([{
          code,
          trainer_id: selectedTrainerId,
          max_uses: parseInt(codeMaxUses),
          expires_at: expiresAt.toISOString()
        }])

      if (error) throw error

      toast({
        title: '¡Código creado!',
        description: `Código: ${code}`
      })

      loadCodes()

    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive'
      })
    } finally {
      setLoading(false)
    }
  }

  const toggleCodeStatus = async (codeId, currentStatus) => {
    const { error } = await supabase
      .from('invitation_codes')
      .update({ is_active: !currentStatus })
      .eq('id', codeId)

    if (!error) {
      toast({
        title: 'Estado actualizado',
        description: !currentStatus ? 'Código activado' : 'Código desactivado'
      })
      loadCodes()
    } else {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    }
  }

  const deleteCode = async (codeId, codeLabel) => {
    if (!window.confirm(`¿Borrar el código ${codeLabel}? Los socios que ya lo canjearon no se verán afectados, pero nadie más podrá usarlo.`)) {
      return
    }
    const { error } = await supabase
      .from('invitation_codes')
      .delete()
      .eq('id', codeId)

    if (!error) {
      toast({ title: 'Código borrado', description: `${codeLabel} ya no existe.` })
      loadCodes()
    } else {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    }
  }

  const hidePost = async (postId) => {
    const { error } = await supabase
      .from('feed_posts')
      .update({ is_hidden: true })
      .eq('id', postId)

    if (!error) {
      toast({
        title: 'Post ocultado',
        description: 'El post ya no será visible en el feed'
      })
      loadFeedPosts()
    } else {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    }
  }

  const loadAllProgress = async () => {
    const { data, error } = await supabase
      .from('progress_records')
      .select(`
        *,
        member:profiles!progress_records_member_id_fkey(name, email)
      `)
      .order('date', { ascending: false })
      .limit(100)
    
    if (data) setAllProgress(data)
  }

  const loadAllAssignments = async () => {
    const { data: workouts } = await supabase
      .from('member_workouts')
      .select(`
        *,
        member:profiles!member_workouts_member_id_fkey(name, email),
        workout:workout_templates(name, description),
        assigned:profiles!member_workouts_assigned_by_fkey(name)
      `)
    
    const { data: diets } = await supabase
      .from('member_diets')
      .select(`
        *,
        member:profiles!member_diets_member_id_fkey(name, email),
        diet:diet_templates(name, calories, protein_g, carbs_g, fat_g),
        assigned:profiles!member_diets_assigned_by_fkey(name)
      `)
    
    setAllAssignments({ workouts: workouts || [], diets: diets || [] })
  }

  const loadTrainingVideos = async () => {
    const { data, error } = await supabase
      .from('training_videos')
      .select(`
        *,
        uploader:profiles!training_videos_uploaded_by_fkey(name, role),
        approver:profiles!training_videos_approved_by_fkey(name)
      `)
      .order('created_at', { ascending: false })
    
    if (data) setTrainingVideos(data)
  }

  const handleCreateVideo = async (e) => {
    e.preventDefault()
    setLoading(true)

    try {
      const { error } = await supabase
        .from('training_videos')
        .insert([{
          title: videoTitle,
          description: videoDescription,
          video_url: videoUrl,
          thumbnail_url: videoThumbnail,
          uploaded_by: user.id,
          is_approved: true,
          approved_by: user.id,
          approved_at: new Date().toISOString()
        }])

      if (error) throw error

      toast({
        title: '¡Video publicado!',
        description: 'El video ya está disponible para todos'
      })

      setVideoTitle('')
      setVideoDescription('')
      setVideoUrl('')
      setVideoThumbnail('')
      loadTrainingVideos()

    } catch (error) {
      toast({
        title: 'Error',
        description: error.message,
        variant: 'destructive'
      })
    } finally {
      setLoading(false)
    }
  }

  const handleApproveVideo = async (videoId) => {
    const { error } = await supabase
      .from('training_videos')
      .update({
        is_approved: true,
        approved_by: user.id,
        approved_at: new Date().toISOString()
      })
      .eq('id', videoId)

    if (!error) {
      toast({
        title: 'Video aprobado',
        description: 'El video ya está visible para todos'
      })
      loadTrainingVideos()
    }
  }

  const handleDeleteVideo = async (videoId) => {
    const { error } = await supabase
      .from('training_videos')
      .delete()
      .eq('id', videoId)

    if (!error) {
      toast({
        title: 'Video eliminado',
        description: 'El video ha sido eliminado'
      })
      loadTrainingVideos()
    }
  }

  const calculateMacros = () => {
    const result = sharedCalculateMacros({
      weight: macroWeight,
      height: macroHeight,
      age: macroAge,
      sex: macroGender,
      activity: macroActivity,
      goal: macroGoal,
    })
    if (!result) {
      toast({ title: 'Error', description: 'Por favor completa todos los campos', variant: 'destructive' })
      return
    }
    setMacroResults({
      calories: result.calories,
      protein: result.protein_g,
      carbs: result.carbs_g,
      fat: result.fat_g,
    })
  }

  const assignMacrosToMember = async () => {
    if (!selectedMemberForMacros || !macroResults || !selectedTrainerForMacros) {
      toast({ title: 'Error', description: 'Selecciona un entrenador, un socio y calcula los macros primero', variant: 'destructive' })
      return
    }
    setLoading(true)
    try {
      const member = members.find(m => m.id === selectedMemberForMacros)
      const rawName = (member?.name && member.name.trim() !== '') 
        ? member.name.trim()
        : (member?.email ? member.email.split('@')[0] : 'Socio')
      const formattedName = rawName.charAt(0).toUpperCase() + rawName.slice(1).toLowerCase()
      const dietName = `Dieta personalizada (${formattedName})`
      
      // Create the diet template
      const { data: diet, error: dietError } = await supabase.from('diet_templates').insert([{
        trainer_id: selectedTrainerForMacros,
        name: dietName,
        calories: macroResults.calories,
        protein_g: macroResults.protein,
        carbs_g: macroResults.carbs,
        fat_g: macroResults.fat,
        content: `Plan personalizado:\n- Calorías: ${macroResults.calories} kcal\n- Proteína: ${macroResults.protein}g\n- Carbohidratos: ${macroResults.carbs}g\n- Grasas: ${macroResults.fat}g`
      }]).select().single()
      
      if (dietError) throw dietError

      // Assign to member
      const { error: assignError } = await supabase.from('member_diets').upsert([{
        member_id: selectedMemberForMacros,
        diet_template_id: diet.id,
        assigned_by: selectedTrainerForMacros
      }], { onConflict: 'member_id' })

      if (assignError) throw assignError

      toast({ title: '¡Macros asignados!', description: `Dieta asignada a ${member?.name}. Generando plan de recetas...` })

      authFetch('/api/generate-recipe-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId: selectedMemberForMacros, dietId: diet.id, trainerId: selectedTrainerForMacros })
      }).catch(e => console.warn('Recipe plan generation failed:', e))

      setSelectedMemberForMacros('')
      setSelectedTrainerForMacros('')
      setMacroResults(null)
    } catch (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-[#0B0B0B]" style={isGold ? { background: 'var(--nl-bg)' } : undefined}>
      {isGold ? (
        <GoldStaffBar
          profile={profile}
          roleLabel="Administración"
          onAvatar={() => setShowProfileModal(true)}
          onLogout={onLogout}
          actions={
            <button
              type="button"
              aria-label="Asistente por voz"
              onClick={() => {
                setTabHistory(prev => [...prev, activeTab])
                setActiveTab('assistant')
                setVoiceTrigger(Date.now())
              }}
              className="w-10 h-10 rounded-full flex items-center justify-center border border-white/[0.07] shrink-0"
              style={{ background: 'var(--nl-soft)', color: 'var(--nl-accent)' }}
            >
              <Mic className="w-[18px] h-[18px]" />
            </button>
          }
        />
      ) : (
        <>
        {/* Navbar Estática */}
        <header className="sticky top-0 z-50 bg-[#0B0B0B]/80 backdrop-blur-xl border-b border-violet-500/20">
          <div className="absolute inset-0 bg-gradient-to-br from-violet-500/10 via-transparent to-violet-500/5 header-gradient opacity-30" />
        
          <div className="relative container mx-auto px-4 pt-12 pb-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-3">
                  <img 
                    src="/logo-nl-vip.jpg" 
                    alt="NL VIP TEAM" 
                    className="w-10 h-10 rounded-xl object-cover shadow-lg shadow-violet-500/20"
                  />
                  <div className="hidden sm:block">
                    <h1 className="text-xl font-black text-transparent bg-clip-text bg-gradient-to-r from-violet-500 to-cyan-500 tracking-tight">NL VIP Team</h1>
                    <p className="text-[10px] text-gray-500 uppercase font-bold tracking-wider">Master Admin</p>
                  </div>
                </div>

                {/* Botón de Voz Compacto */}
                <Button 
                  size="icon"
                  variant="outline"
                  onClick={() => {
                    setTabHistory(prev => [...prev, activeTab])
                    setActiveTab('assistant')
                    setVoiceTrigger(Date.now())
                  }}
                  className="h-10 w-10 rounded-xl border-violet-500/30 bg-violet-500/10 text-violet-400 hover:bg-violet-500/20 transition-all flex-shrink-0"
                >
                  <Mic className="w-5 h-5" />
                </Button>
              </div>

              <div className="flex items-center gap-3">
                <AvatarBubble 
                  profile={profile} 
                  size="md" 
                  onClick={() => setShowProfileModal(true)} 
                />
                <Button variant="ghost" size="icon" className="rounded-xl text-gray-400 hover:text-red-400 hover:bg-red-400/10" onClick={onLogout}>
                  <LogOut className="w-5 h-5" />
                </Button>
              </div>
            </div>
          </div>
        </header>

        {/* Hero Section (Scrollable) */}
        <div className="relative overflow-hidden pt-4 pb-4 border-b border-white/5 bg-black/40">
          <div className="absolute top-0 right-0 w-96 h-96 bg-violet-500/10 rounded-full blur-3xl" />
          <div className="container mx-auto px-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-4">
                <div className="w-16 h-16 rounded-2xl bg-gradient-to-br from-violet-500 to-fuchsia-500 flex items-center justify-center text-3xl font-black text-black shadow-xl shadow-violet-500/30">
                  A
                </div>
                <div>
                  <p className="text-gray-400 text-sm font-medium">Control Total,</p>
                  <h2 className="text-2xl font-black text-white">{profile.name}</h2>
                  <div className="flex items-center gap-1 mt-1">
                    <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></div>
                    <p className="text-xs text-emerald-500 font-bold uppercase tracking-wider">Sistema Activo</p>
                  </div>
                </div>
              </div>
              {/* Quick stats could go here */}
            </div>
          </div>
        </div>
        </>
      )}

      {/* Profile Modal */}
      <ProfileModal
        user={user}
        profile={profile}
        isOpen={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        onProfileUpdate={(updatedProfile) => {
          setProfile(updatedProfile)
        }}
        onLogout={onLogout}
      />

      <main
        className={isGold ? 'mx-auto w-full max-w-[1120px] px-4 md:px-8 pt-6 overflow-x-hidden' : 'container mx-auto px-4 py-8 overflow-x-hidden'}
        style={isGold ? { paddingBottom: 'calc(120px + env(safe-area-inset-bottom))' } : undefined}
      >
        {isGold && (() => {
          const section = ADMIN_SECTIONS.find(s => s.id === adminSectionForTab(activeTab))
          const firstName = profile?.name?.split(' ')[0]
          const date = new Date().toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'short' }).replace(',', '').replace('.', '')
          return (
            <GoldSectionHeader
              kicker={section.id === 'hoy' ? `Administración · ${date}` : null}
              title={section.id === 'hoy' ? (firstName ? `Hola, ${firstName}` : 'Hola') : section.title}
              tabs={section.tabs}
              activeTab={activeTab}
              onTab={(tab) => goToTab(tab)}
              hasPremium
            />
          )
        })()}
        {/* Aviso in-app: formularios nutricionales pendientes de revisión
            (en el diseño nuevo está en Hoy y en el aviso de la barra inferior). */}
        {!isGold && pendingDietSubmissions > 0 && activeTab !== 'diets' && (
          <div className="mb-6">
            <button
              type="button"
              onClick={() => { setActiveTab('diets'); markNotificationsRead() }}
              className="w-full flex items-center gap-3 p-4 rounded-2xl bg-gradient-to-r from-violet-900/50 to-cyan-900/30 border border-violet-500/40 hover:from-violet-900/70 hover:to-cyan-900/50 transition-all text-left"
            >
              <div className="w-10 h-10 rounded-full bg-violet-500/20 flex items-center justify-center flex-shrink-0 relative">
                <ChefHat className="w-5 h-5 text-violet-300" />
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center animate-pulse">
                  {pendingDietSubmissions}
                </span>
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-white font-bold text-sm flex items-center gap-2 flex-wrap">
                  {pendingDietSubmissions === 1
                    ? 'Tienes 1 cuestionario nutricional pendiente de revisar'
                    : `Tienes ${pendingDietSubmissions} cuestionarios nutricionales pendientes de revisar`}
                  {unreadNotifications.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold">
                      {unreadNotifications.length} nuevo{unreadNotifications.length > 1 ? 's' : ''}
                    </span>
                  )}
                </p>
                <p className="text-violet-300 text-xs mt-0.5">Toca para ir a Dietas y prepararles el plan.</p>
              </div>
              <ChevronDown className="w-4 h-4 text-violet-300 flex-shrink-0 rotate-[-90deg]" />
            </button>
          </div>
        )}

        <Tabs value={activeTab} onValueChange={(tab) => { setTabHistory(prev => [...prev, activeTab]); setActiveTab(tab); if (tab === 'diets') markNotificationsRead() }} className="space-y-6">
          {!isGold && (
          <div className="flex items-center gap-2 pb-2 flex-wrap">

            {/* Botón Atrás */}
            {tabHistory.length > 0 && (
              <button
                onClick={() => {
                  const prev = tabHistory[tabHistory.length - 1]
                  setTabHistory(h => h.slice(0, -1))
                  setActiveTab(prev)
                }}
                className="flex items-center gap-1.5 h-10 px-3 rounded-xl border border-white/10 bg-white/5 text-gray-400 hover:text-white hover:bg-white/10 hover:border-white/20 transition-all text-sm"
              >
                <svg xmlns="http://www.w3.org/2000/svg" className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
                Atrás
              </button>
            )}

            {/* Tabs principales - Solo 2 */}
            <TabsList className="bg-[#1a1a1a] border border-violet-500/20 inline-flex">
              <TabsTrigger value="assistant" className="data-[state=active]:bg-gradient-to-r from-violet-600 to-cyan-600 data-[state=active]:text-black whitespace-nowrap px-4">
                <Bot className="w-4 h-4 mr-2" />
                Asistente IA
              </TabsTrigger>
              <TabsTrigger value="feed" className="data-[state=active]:bg-gradient-to-r from-violet-600 to-cyan-600 data-[state=active]:text-black whitespace-nowrap px-4">
                <MessageSquare className="w-4 h-4 mr-2" />
                Feed
              </TabsTrigger>
            </TabsList>

            {/* Botón SOCIOS */}
            <Button
              variant="outline"
              onClick={() => setActiveTab('members')}
              className={`border-violet-500/30 bg-[#1a1a1a] hover:bg-violet-500/10 rounded-xl gap-2 h-10 ${
                activeTab === 'members'
                  ? 'bg-gradient-to-r from-violet-600 to-cyan-600 text-black border-transparent'
                  : 'text-gray-300'
              }`}
            >
              <Users className="w-4 h-4" />
              Socios
            </Button>

            {/* Botón REVISIONES */}
            <Button
              variant="outline"
              onClick={() => setActiveTab('checkins')}
              className={`relative border-violet-500/30 bg-[#1a1a1a] hover:bg-violet-500/10 rounded-xl gap-2 h-10 ${
                activeTab === 'checkins'
                  ? 'bg-gradient-to-r from-violet-600 to-cyan-600 text-black border-transparent'
                  : 'text-gray-300'
              }`}
            >
              <FileCheck className="w-4 h-4" />
              Revisiones
              {pendingCheckinsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center animate-pulse">
                  {pendingCheckinsCount}
                </span>
              )}
            </Button>

            {/* Menú ENTRENAMIENTOS */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  className={`relative border-violet-500/30 bg-[#1a1a1a] hover:bg-violet-500/10 rounded-xl gap-2 h-10 ${
                    ['challenges', 'workouts', 'diets', 'recipes', 'calculator'].includes(activeTab)
                      ? 'bg-gradient-to-r from-violet-600 to-cyan-600 text-black border-transparent'
                      : 'text-gray-300'
                  }`}
                >
                  <Dumbbell className="w-4 h-4" />
                  Entrenamientos
                  <ChevronDown className="w-3 h-3" />
                  {pendingDietSubmissions > 0 && (
                    <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center animate-pulse">
                      {pendingDietSubmissions}
                    </span>
                  )}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="bg-[#1a1a1a] border-violet-500/30 text-white min-w-[180px]">
                <DropdownMenuItem 
                  onClick={() => setActiveTab('challenges')}
                  className={`cursor-pointer gap-3 ${activeTab === 'challenges' ? 'bg-violet-500/20 text-violet-300' : 'hover:bg-violet-500/10'}`}
                >
                  <Target className="w-4 h-4" />
                  Retos
                </DropdownMenuItem>
                <DropdownMenuItem 
                  onClick={() => setActiveTab('workouts')}
                  className={`cursor-pointer gap-3 ${activeTab === 'workouts' ? 'bg-violet-500/20 text-violet-300' : 'hover:bg-violet-500/10'}`}
                >
                  <Dumbbell className="w-4 h-4" />
                  Rutinas
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-violet-500/20" />
                <DropdownMenuItem
                  onClick={() => setActiveTab('diets')}
                  className={`cursor-pointer gap-3 ${activeTab === 'diets' ? 'bg-violet-500/20 text-violet-300' : 'hover:bg-violet-500/10'}`}
                >
                  <Apple className="w-4 h-4" />
                  <span className="flex-1">Dietas</span>
                  {pendingDietSubmissions > 0 && (
                    <span className="min-w-[20px] h-[20px] px-1.5 bg-red-500 text-white text-[10px] font-black rounded-full flex items-center justify-center">
                      {pendingDietSubmissions}
                    </span>
                  )}
                </DropdownMenuItem>
                <DropdownMenuItem 
                  onClick={() => setActiveTab('recipes')}
                  className={`cursor-pointer gap-3 ${activeTab === 'recipes' ? 'bg-violet-500/20 text-violet-300' : 'hover:bg-violet-500/10'}`}
                >
                  <UtensilsCrossed className="w-4 h-4" />
                  Recetas
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-violet-500/20" />
                <DropdownMenuItem 
                  onClick={() => setActiveTab('calculator')}
                  className={`cursor-pointer gap-3 ${activeTab === 'calculator' ? 'bg-violet-500/20 text-violet-300' : 'hover:bg-violet-500/10'}`}
                >
                  <Calculator className="w-4 h-4" />
                  Calculadora Macros
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

            {/* Menú GESTIÓN */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button 
                  variant="outline" 
                  className={`border-violet-500/30 bg-[#1a1a1a] hover:bg-violet-500/10 rounded-xl gap-2 h-10 ${
                    ['trainers', 'codes', 'assignments', 'moderation'].includes(activeTab) 
                      ? 'bg-gradient-to-r from-violet-600 to-cyan-600 text-black border-transparent' 
                      : 'text-gray-300'
                  }`}
                >
                  <Settings className="w-4 h-4" />
                  Gestión
                  <ChevronDown className="w-3 h-3" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent className="bg-[#1a1a1a] border-violet-500/30 text-white min-w-[200px]">
                <DropdownMenuLabel className="text-violet-400 text-xs">Administración</DropdownMenuLabel>
                <DropdownMenuSeparator className="bg-violet-500/20" />
                <DropdownMenuItem 
                  onClick={() => setActiveTab('trainers')}
                  className={`cursor-pointer gap-3 ${activeTab === 'trainers' ? 'bg-violet-500/20 text-violet-300' : 'hover:bg-violet-500/10'}`}
                >
                  <Users className="w-4 h-4" />
                  Entrenadores
                </DropdownMenuItem>
                <DropdownMenuItem 
                  onClick={() => setActiveTab('codes')}
                  className={`cursor-pointer gap-3 ${activeTab === 'codes' ? 'bg-violet-500/20 text-violet-300' : 'hover:bg-violet-500/10'}`}
                >
                  <Key className="w-4 h-4" />
                  Códigos de Invitación
                </DropdownMenuItem>
                <DropdownMenuItem 
                  onClick={() => setActiveTab('assignments')}
                  className={`cursor-pointer gap-3 ${activeTab === 'assignments' ? 'bg-violet-500/20 text-violet-300' : 'hover:bg-violet-500/10'}`}
                >
                  <Link className="w-4 h-4" />
                  Asignaciones
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-violet-500/20" />
                <DropdownMenuItem 
                  onClick={() => setActiveTab('moderation')}
                  className={`cursor-pointer gap-3 ${activeTab === 'moderation' ? 'bg-violet-500/20 text-violet-300' : 'hover:bg-violet-500/10'}`}
                >
                  <Shield className="w-4 h-4" />
                  Moderación
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>

          </div>
          )}

          {/* Diseño nuevo: Hoy */}
          {isGold && (
            <TabsContent value="today" className="space-y-4">
              <GoldAdminToday
                members={members}
                membersWithoutWorkout={membersWithoutWorkout}
                membersWithoutDiet={membersWithoutDiet}
                dietRequests={dietRequests}
                pendingCheckinsCount={pendingCheckinsCount}
                pendingDietSubmissions={pendingDietSubmissions}
                memberActivity={memberActivity}
                onGo={goToTab}
                onOpenMember={openMemberPanel}
                onGeneratePlan={(prompt) => { setPendingAssistantPrompt(prompt); goToTab('assistant') }}
                onAssistant={(voice) => { goToTab('assistant'); if (voice) setVoiceTrigger(Date.now()) }}
              />
            </TabsContent>
          )}

          {/* Centro de Mando */}
          <TabsContent value="assistant" className="space-y-4">
            <AdminCommandCenter
              assistantOnly={isGold}
              pendingPrompt={pendingAssistantPrompt}
              onPromptConsumed={() => setPendingAssistantPrompt(null)}
              userId={user.id}
              voiceTrigger={voiceTrigger}
              members={members}
              allAssignments={allAssignments}
              workoutTemplates={workoutTemplates}
              dietTemplates={dietTemplates}
              trainers={trainers}
              pendingDietSubmissions={pendingDietSubmissions}
              membersWithoutWorkout={membersWithoutWorkout}
              membersWithoutDiet={membersWithoutDiet}
              dietRequests={dietRequests}
              onNavigate={(tab) => { setTabHistory(prev => [...prev, activeTab]); setActiveTab(tab) }}
              onSelectMember={(member) => openMemberPanel(member, 'form')}
            />
          </TabsContent>

          {/* Entrenadores */}
          <TabsContent value="trainers" className="space-y-4">
            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400">Crear Entrenador</CardTitle>
                <CardDescription className="text-gray-400">
                  Agrega un nuevo entrenador al sistema
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateTrainer} className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="space-y-2">
                      <Label className="text-gray-200">Nombre</Label>
                      <Input
                        value={newTrainerName}
                        onChange={(e) => setNewTrainerName(e.target.value)}
                        placeholder="Juan Pérez"
                        required
                        className="bg-black border-violet-500/20 text-white"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-gray-200">Email</Label>
                      <Input
                        type="email"
                        value={newTrainerEmail}
                        onChange={(e) => setNewTrainerEmail(e.target.value)}
                        placeholder="entrenador@nlvip.com"
                        required
                        className="bg-black border-violet-500/20 text-white"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-gray-200">Contraseña</Label>
                      <Input
                        type="password"
                        value={newTrainerPassword}
                        onChange={(e) => setNewTrainerPassword(e.target.value)}
                        placeholder="••••••••"
                        required
                        minLength={8}
                        className="bg-black border-violet-500/20 text-white"
                      />
                    </div>
                  </div>
                  <Button 
                    type="submit" 
                    className="bg-gradient-to-r from-violet-600 to-cyan-600 hover:bg-[rgb(6, 182, 212)] text-black"
                    disabled={loading}
                  >
                    <UserPlus className="w-4 h-4 mr-2" />
                    Crear Entrenador
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400">Entrenadores Registrados</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {(trainers || []).map((trainer) => (
                    <div key={trainer.id} className="flex items-center justify-between p-4 bg-black/50 rounded-lg border border-violet-500/10">
                      <div>
                        <p className="font-semibold text-white">{trainer.name}</p>
                        <p className="text-sm text-gray-400">{trainer.email}</p>
                      </div>
                      <div className="flex items-center gap-3">
                        <div className="text-sm text-gray-400">
                          {new Date(trainer.created_at).toLocaleDateString()}
                        </div>
                        <Button
                          size="icon"
                          variant="ghost"
                          className="h-8 w-8 text-gray-400 hover:text-red-500 hover:bg-red-500/10"
                          onClick={() => handleDeleteTrainer(trainer.id)}
                          title="Quitar rol de entrenador"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                  {trainers.length === 0 && (
                    <p className="text-center text-gray-400 py-8">No hay entrenadores registrados</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Códigos */}
          <TabsContent value="codes" className="space-y-4">
            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400">Generar Código de Invitación</CardTitle>
                <CardDescription className="text-gray-400">
                  Crea un código para que nuevos socios puedan registrarse
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateCode} className="space-y-4">
                  <div className="grid gap-4 md:grid-cols-3">
                    <div className="space-y-2">
                      <Label className="text-gray-200">Entrenador Asignado</Label>
                      <Select value={selectedTrainerId} onValueChange={setSelectedTrainerId} required>
                        <SelectTrigger className="bg-black border-violet-500/20 text-white">
                          <SelectValue placeholder="Seleccionar..." />
                        </SelectTrigger>
                        <SelectContent>
                          {(trainers || []).map((trainer) => (
                            <SelectItem key={trainer.id} value={trainer.id}>
                              {trainer.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label className="text-gray-200">Máx. Usos</Label>
                      <Input
                        type="number"
                        value={codeMaxUses}
                        onChange={(e) => setCodeMaxUses(e.target.value)}
                        min="1"
                        required
                        className="bg-black border-violet-500/20 text-white"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label className="text-gray-200">Expira en (días)</Label>
                      <Input
                        type="number"
                        value={codeExpireDays}
                        onChange={(e) => setCodeExpireDays(e.target.value)}
                        min="1"
                        required
                        className="bg-black border-violet-500/20 text-white"
                      />
                    </div>
                  </div>
                  <Button 
                    type="submit" 
                    className="bg-gradient-to-r from-violet-600 to-cyan-600 hover:bg-[rgb(6, 182, 212)] text-black"
                    disabled={loading || !selectedTrainerId}
                  >
                    <Code className="w-4 h-4 mr-2" />
                    Generar Código
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400">Códigos Generados</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {(codes || []).map((code) => (
                    <div key={code.id} className="flex items-center justify-between p-4 bg-black/50 rounded-lg border border-violet-500/10">
                      <div className="flex-1">
                        <p className="font-mono font-bold text-violet-400 text-lg">{code.code}</p>
                        <p className="text-sm text-gray-400">Entrenador: {code.profiles?.name}</p>
                        <p className="text-xs text-gray-500">
                          Usos: {code.current_uses || 0}/{code.max_uses} |
                          Expira: {new Date(code.expires_at).toLocaleDateString()}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          size="sm"
                          variant={code.is_active ? "destructive" : "default"}
                          className={code.is_active ? "" : "bg-gradient-to-r from-violet-600 to-cyan-600 hover:bg-[rgb(6, 182, 212)] text-black"}
                          onClick={() => toggleCodeStatus(code.id, code.is_active)}
                        >
                          {code.is_active ? 'Desactivar' : 'Activar'}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-red-400 hover:text-red-300 hover:bg-red-500/10"
                          onClick={() => deleteCode(code.id, code.code)}
                          title="Borrar código"
                        >
                          <Trash2 className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  ))}
                  {codes.length === 0 && (
                    <p className="text-center text-gray-400 py-8">No hay códigos generados</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Socios */}
          <TabsContent value="checkins" className="space-y-4">
            <CheckInReviewPanel checkins={pendingCheckins} onRefresh={loadPendingCheckins} variant={isGold ? 'queue' : undefined} />
          </TabsContent>

          <TabsContent value="members" className="space-y-4">
            {isGold ? (
              <GoldAdminMembers
                members={members}
                trainers={trainers}
                memberActivity={memberActivity}
                refreshMemberActivity={refreshMemberActivity}
                membersWithoutWorkout={membersWithoutWorkout}
                membersWithoutDiet={membersWithoutDiet}
                pendingCheckins={pendingCheckins}
                loading={loading}
                search={memberSearch}
                onSearch={setMemberSearch}
                filter={memberFilter}
                onFilter={setMemberFilter}
                onOpenMember={openMemberPanel}
                onAssignTrainer={handleAssignTrainerToMember}
                onDelete={handleDeleteMember}
              />
            ) : (
            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <CardTitle className="text-violet-400">Socios Registrados ({members.length})</CardTitle>
                  <BroadcastUpdateButton memberCount={members.length} />
                </div>
                <div className="relative mt-2">
                  <Search className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <Input
                    value={memberSearch}
                    onChange={(e) => setMemberSearch(e.target.value)}
                    placeholder="Buscar socio por nombre o email..."
                    className="bg-black/30 border-[#2a2a2a] rounded-xl text-white pl-9"
                  />
                </div>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {(members || [])
                    .filter((member) => {
                      const q = memberSearch.trim().toLowerCase()
                      if (!q) return true
                      return member.name?.toLowerCase().includes(q) || member.email?.toLowerCase().includes(q)
                    })
                    .map((member) => (
                    <div
                      key={member.id}
                      className="p-4 bg-black/50 rounded-lg border border-violet-500/10 hover:border-violet-500/20 transition-all space-y-2"
                    >
                      {/* Fila superior: solo avatar + nombre/email, a todo el ancho */}
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-violet-500 to-cyan-500 flex items-center justify-center text-black font-bold flex-shrink-0">
                          {member.name?.charAt(0)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-white truncate">{member.name}</p>
                          <p className="text-sm text-gray-400 truncate">
                            {member.email}
                            {member.app_version && (
                              <span className="ml-2 text-[10px] text-gray-500 bg-white/5 border border-white/10 rounded-md px-1.5 py-0.5" title={`Versión de la app (vista ${member.app_version_seen_at ? new Date(member.app_version_seen_at).toLocaleDateString('es-ES') : ''})`}>
                                app {member.app_version}
                              </span>
                            )}
                          </p>
                          <MemberActivityLine memberId={member.id} memberName={member.name} info={memberActivity[member.id]} onNudged={refreshMemberActivity} />
                        </div>
                      </div>
                      {/* Fila inferior: selector de entrenador + botones de acción */}
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <Select
                          value={member.trainer_members?.[0]?.trainer_id || member.trainer_members?.[0]?.trainer?.id || ""}
                          onValueChange={(val) => handleAssignTrainerToMember(member.id, val)}
                          disabled={loading}
                        >
                          <SelectTrigger className="h-7 bg-violet-500/10 border-violet-500/20 text-[10px] text-violet-300 flex-1 min-w-[120px] max-w-[180px] rounded-lg">
                            <SelectValue placeholder="Sin entrenador" />
                          </SelectTrigger>
                          <SelectContent>
                            {trainers.map(t => (
                              <SelectItem key={t.id} value={t.id} className="text-xs">{t.name} ({t.role === 'admin' ? 'Admin' : 'Coach'})</SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <div className="flex items-center gap-1 flex-shrink-0">
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 text-gray-300 hover:text-violet-300 hover:bg-violet-500/10 text-base"
                            onClick={() => openMemberPanel(member, 'form')}
                            title="Formulario"
                          >
                            📋
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 text-gray-300 hover:text-cyan-300 hover:bg-cyan-500/10 text-base"
                            onClick={() => openMemberPanel(member, 'photos')}
                            title="Fotos y Medidas"
                          >
                            📸
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 text-gray-300 hover:text-violet-300 hover:bg-violet-500/10 text-base"
                            onClick={() => openMemberPanel(member, 'workout')}
                            title="Rutina"
                          >
                            💪
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 text-gray-300 hover:text-green-300 hover:bg-green-500/10 text-base"
                            onClick={() => openMemberPanel(member, 'diet')}
                            title="Dieta"
                          >
                            🥗
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-9 w-9 text-gray-400 hover:text-red-500 hover:bg-red-500/10"
                            onClick={() => handleDeleteMember(member.id)}
                            title="Eliminar socio"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                    </div>
                  ))}
                  {members.length === 0 && (
                    <p className="text-center text-gray-400 py-8">No hay socios registrados</p>
                  )}
                </div>
              </CardContent>
            </Card>
            )}
          </TabsContent>

          {/* RETOS / CHALLENGES */}
          <TabsContent value="challenges" className="space-y-4">
            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400 flex items-center gap-2">
                  <Plus className="w-5 h-5" />
                  Crear Nuevo Reto
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateChallenge} className="space-y-4">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="md:col-span-2">
                      <Label className="text-gray-400 text-xs">Título del Reto</Label>
                      <Input 
                        placeholder="💪 Desafío de Fuerza" 
                        value={challengeTitle}
                        onChange={(e) => setChallengeTitle(e.target.value)}
                        className="bg-black/50 border-violet-500/20 rounded-xl text-white mt-1"
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Label className="text-gray-400 text-xs">Descripción</Label>
                      <Textarea 
                        placeholder="Describe el reto..." 
                        value={challengeDesc}
                        onChange={(e) => setChallengeDesc(e.target.value)}
                        className="bg-black/50 border-violet-500/20 rounded-xl text-white mt-1"
                      />
                    </div>
                    <div>
                      <Label className="text-gray-400 text-xs">Tipo de Reto</Label>
                      <Select value={challengeType} onValueChange={setChallengeType}>
                        <SelectTrigger className="bg-black/50 border-violet-500/20 rounded-xl text-white mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="workouts">🏋️ Entrenamientos</SelectItem>
                          <SelectItem value="consistency">🔥 Días consecutivos</SelectItem>
                          <SelectItem value="weight">⚖️ Pérdida de peso (kg)</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <div>
                      <Label className="text-gray-400 text-xs">
                        Objetivo ({challengeType === 'workouts' ? 'entrenos' : challengeType === 'consistency' ? 'días' : 'kg'})
                      </Label>
                      <Input 
                        type="number" 
                        placeholder="10" 
                        value={challengeTarget}
                        onChange={(e) => setChallengeTarget(e.target.value)}
                        className="bg-black/50 border-violet-500/20 rounded-xl text-white mt-1"
                      />
                    </div>
                    <div>
                      <Label className="text-gray-400 text-xs">Duración (días)</Label>
                      <Select value={challengeDays} onValueChange={setChallengeDays}>
                        <SelectTrigger className="bg-black/50 border-violet-500/20 rounded-xl text-white mt-1">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="7">1 semana</SelectItem>
                          <SelectItem value="14">2 semanas</SelectItem>
                          <SelectItem value="30">1 mes</SelectItem>
                          <SelectItem value="60">2 meses</SelectItem>
                          <SelectItem value="90">3 meses</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <Button 
                    type="submit" 
                    disabled={loading}
                    className="w-full bg-gradient-to-r from-violet-600 to-cyan-600 text-white font-bold rounded-2xl py-6"
                  >
                    {loading ? <Loader2 className="w-5 h-5 animate-spin mr-2" /> : <Target className="w-5 h-5 mr-2" />}
                    Crear Reto
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400 flex items-center gap-2">
                  <Trophy className="w-5 h-5" />
                  Todos los Retos ({challenges.length})
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {(challenges || []).map(challenge => {
                  const participants = challengeParticipants[challenge.id] || []
                  const daysLeft = Math.max(0, Math.ceil((new Date(challenge.end_date) - new Date()) / 86400000))
                  
                  return (
                    <div key={challenge.id} className="p-4 bg-black/50 rounded-2xl border border-violet-500/10">
                      <div className="flex items-start justify-between mb-3">
                        <div className="flex-1">
                          <h3 className="font-bold text-white text-lg">{challenge.title}</h3>
                          <p className="text-sm text-gray-400">{challenge.description}</p>
                          <p className="text-xs text-violet-400 mt-1">Creado por: {challenge.creator?.name}</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <div className={`px-3 py-1 rounded-lg text-xs font-bold ${challenge.is_active ? 'bg-green-500/20 text-green-400' : 'bg-gray-500/20 text-gray-400'}`}>
                            {challenge.is_active ? `${daysLeft}d restantes` : 'Finalizado'}
                          </div>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="h-8 w-8 text-gray-400 hover:text-red-500 hover:bg-red-500/10"
                            onClick={() => handleDeleteChallenge(challenge.id)}
                            title="Eliminar reto"
                          >
                            <Trash2 className="w-4 h-4" />
                          </Button>
                        </div>
                      </div>
                      
                      <div className="flex items-center gap-4 text-sm text-gray-400 mb-3">
                        <span>🎯 Meta: {challenge.target_value} {challenge.type === 'workouts' ? 'entrenos' : challenge.type === 'consistency' ? 'días' : 'kg'}</span>
                        <span>👥 {participants.length} participantes</span>
                      </div>

                      {participants.length > 0 && (
                        <div className="space-y-2">
                          <p className="text-xs text-gray-500 font-semibold">Progreso:</p>
                          {participants.map(p => (
                            <div key={p.id} className="flex items-center gap-3">
                              <span className="text-white text-sm w-24 truncate">{p.member?.name}</span>
                              <div className="flex-1 h-2 bg-black/50 rounded-full overflow-hidden">
                                <div 
                                  className={`h-full rounded-full ${p.completed ? 'bg-green-500' : 'bg-gradient-to-r from-violet-500 to-cyan-500'}`}
                                  style={{ width: `${Math.min((p.progress_value / challenge.target_value) * 100, 100)}%` }}
                                />
                              </div>
                              <span className="text-xs text-gray-400 w-16 text-right">
                                {p.progress_value}/{challenge.target_value}
                              </span>
                              {p.completed && <span className="text-green-400">✓</span>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })}
                {challenges.length === 0 && (
                  <p className="text-center text-gray-400 py-8">No hay retos creados</p>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* RUTINAS / WORKOUTS */}
          <TabsContent value="workouts" className="space-y-4">
            {showWorkoutBuilder ? (
              <WorkoutBuilder
                trainerId={user.id}
                existingWorkout={editingWorkout}
                onSave={() => {
                  setShowWorkoutBuilder(false)
                  setEditingWorkout(null)
                  loadWorkoutTemplates()
                }}
                onCancel={() => {
                  setShowWorkoutBuilder(false)
                  setEditingWorkout(null)
                }}
              />
            ) : (
              <>
                <Card className="bg-[#1a1a1a] border-violet-500/20">
                  <CardContent className="pt-6 space-y-3">
                    <Button
                      onClick={() => setShowWorkoutBuilder(true)}
                      className="w-full h-auto whitespace-normal text-center bg-gradient-to-r from-violet-600 to-cyan-600 text-white font-bold rounded-2xl py-4"
                    >
                      <Plus className="w-5 h-5 mr-2 shrink-0" /> Crear Nueva Rutina (con días y ejercicios)
                    </Button>
                    <Button
                      onClick={() => setShowAIGenerator(true)}
                      variant="outline"
                      className="w-full border-violet-500/40 text-violet-300 hover:bg-violet-500/10 font-bold rounded-2xl py-6"
                    >
                      <Sparkles className="w-5 h-5 mr-2" /> Generar Rutina con IA
                    </Button>
                    <p className="text-xs text-gray-500 text-center">
                      Crea rutinas manualmente o déjale a la IA que las diseñe por ti
                    </p>
                  </CardContent>
                </Card>

                <AIRoutineGenerator
                  open={showAIGenerator}
                  onClose={() => setShowAIGenerator(false)}
                  trainerId={user.id}
                  onRoutineSaved={() => {
                    setShowAIGenerator(false)
                    loadWorkoutTemplates()
                  }}
                />

                <Card className="bg-[#1a1a1a] border-violet-500/20">
                  <CardHeader>
                    <CardTitle className="text-violet-400">Todas las Rutinas ({workoutTemplates.length})</CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-3">
                    {(workoutTemplates || []).map(workout => (
                      <div 
                        key={workout.id} 
                        className="p-4 bg-black/50 rounded-2xl border border-violet-500/10 hover:bg-violet-500/10 hover:border-violet-500/30 transition-all"
                      >
                        <div className="flex items-start justify-between">
                          <div 
                            className="flex items-center gap-3 flex-1 cursor-pointer"
                            onClick={() => {
                              setEditingWorkout(workout)
                              setShowWorkoutBuilder(true)
                            }}
                          >
                            <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-violet-500 to-cyan-500 flex items-center justify-center">
                              <Dumbbell className="w-6 h-6 text-black" />
                            </div>
                            <div>
                              <h4 className="font-bold text-white">{workout.name}</h4>
                              <p className="text-sm text-gray-400 line-clamp-1 mt-1">{workout.description}</p>
                              <p className="text-xs text-violet-400 mt-1">Creado por: {workout.trainer?.name || 'Admin'}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <Button
                              size="icon"
                              variant="ghost"
                              className="h-8 w-8 text-gray-400 hover:text-red-500 hover:bg-red-500/10"
                              onClick={(e) => {
                                e.stopPropagation()
                                handleDeleteWorkout(workout.id)
                              }}
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>
                      </div>
                    ))}
                    {workoutTemplates.length === 0 && <p className="text-center text-gray-400 py-8">No hay rutinas creadas</p>}
                  </CardContent>
                </Card>
              </>
            )}
          </TabsContent>

          {/* DIETAS */}
          <TabsContent value="diets" className="space-y-4">
            {/* Solicitudes Pendientes */}
            {dietRequests.length > 0 && (
              <Card className="bg-gradient-to-br from-violet-900/40 to-cyan-900/20 border-violet-500/40 shadow-xl shadow-violet-500/10">
                <CardHeader>
                  <CardTitle className="text-white flex items-center gap-2">
                    <ChefHat className="w-5 h-5 text-violet-400" />
                    Solicitudes de Dieta ({dietRequests.length})
                  </CardTitle>
                  <CardDescription className="text-gray-400">
                    Cuestionarios rellenados por los socios para generar sus planes.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {(dietRequests || []).map(req => (
                    <div key={req.id} className="p-4 bg-black/60 rounded-2xl border border-violet-500/20 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-violet-500/20 flex items-center justify-center text-violet-400 font-bold">
                          {req.member?.name?.[0] || 'M'}
                        </div>
                        <div>
                          <p className="text-white font-bold text-sm">{req.member?.name || 'Usuario desconocido'}</p>
                          <p className="text-gray-500 text-xs">{req.member?.email || 'Sin email'}</p>
                          <span className={`text-[10px] uppercase font-black px-1.5 py-0.5 rounded ${req.status === 'completed' ? 'bg-green-500/20 text-green-400' : 'bg-amber-500/20 text-amber-400 animate-pulse'}`}>
                            {req.status === 'completed' ? 'Procesado' : 'Pendiente'}
                          </span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Dialog>
                          <DialogTrigger asChild>
                            <Button variant="outline" size="sm" className="border-violet-500/30 text-violet-300 hover:bg-violet-500/10">
                              <FileCheck className="w-4 h-4 mr-2" /> Ver Respuestas
                            </Button>
                          </DialogTrigger>
                          <DialogContent className="bg-[#1a1a1a] border-violet-500/30 text-white max-w-md max-h-[80vh] overflow-y-auto">
                            <DialogHeader>
                              <DialogTitle>Cuestionario de {req.member?.name}</DialogTitle>
                            </DialogHeader>
                            <div className="space-y-4 mt-4">
                              {Object.entries(req.responses || {}).map(([key, value]) => (
                                <div key={key} className="border-b border-white/5 pb-2">
                                  <p className="text-[10px] text-violet-400 uppercase font-bold">{key.replace(/_/g, ' ')}</p>
                                  <p className="text-sm text-gray-200 mt-1">{String(value)}</p>
                                </div>
                              ))}
                            </div>
                          </DialogContent>
                        </Dialog>
                        
                        <Button
                          size="sm"
                          disabled={generatingDietId === req.id}
                          onClick={() => openPlanSetup(req)}
                          className="bg-gradient-to-r from-violet-600 to-cyan-600 text-white shadow-lg shadow-cyan-500/20"
                        >
                          {generatingDietId === req.id ? <Loader2 className="w-4 h-4 animate-spin mr-1" /> : <Bot className="w-4 h-4 mr-1" />}
                          Generar con IA
                        </Button>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}

            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400 flex items-center gap-2">
                  <Plus className="w-5 h-5" />
                  Crear Dieta
                </CardTitle>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateDiet} className="space-y-4">
                  <div>
                    <Label className="text-gray-400 text-sm">Nombre</Label>
                    <Input 
                      value={newDietName} 
                      onChange={(e) => setNewDietName(e.target.value)} 
                      placeholder="Ej: Definición 2000kcal" 
                      required 
                      className="bg-black/50 border-violet-500/20 rounded-xl text-white mt-1" 
                    />
                  </div>
                  <div className="grid grid-cols-4 gap-3">
                    {[
                      { label: 'Calorías', value: newDietCalories, setter: setNewDietCalories, placeholder: '2000' },
                      { label: 'Proteína (g)', value: newDietProtein, setter: setNewDietProtein, placeholder: '150' },
                      { label: 'Carbos (g)', value: newDietCarbs, setter: setNewDietCarbs, placeholder: '200' },
                      { label: 'Grasas (g)', value: newDietFat, setter: setNewDietFat, placeholder: '60' },
                    ].map(f => (
                      <div key={f.label}>
                        <Label className="text-gray-400 text-xs">{f.label}</Label>
                        <Input 
                          type="number" 
                          value={f.value} 
                          onChange={(e) => f.setter(e.target.value)} 
                          placeholder={f.placeholder} 
                          required 
                          className="bg-black/50 border-violet-500/20 rounded-xl text-white mt-1" 
                        />
                      </div>
                    ))}
                  </div>
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <Label className="text-violet-400 font-bold uppercase tracking-wider text-xs">Estructura de Comidas (Horarios y Macros)</Label>
                      <Button 
                        type="button" 
                        variant="outline" 
                        size="sm" 
                        className="bg-violet-500/10 border-violet-500/20 text-violet-400 h-8 rounded-lg"
                        onClick={() => setNewDietMeals([...newDietMeals, { name: 'Nueva Comida', time: '12:00', calories: '', protein: '', carbs: '', fat: '', note: '' }])}
                      >
                        <Plus className="w-4 h-4 mr-2" /> Añadir Comida
                      </Button>
                    </div>

                    <div className="grid gap-4">
                      {newDietMeals.map((meal, idx) => (
                        <div key={idx} className="p-4 bg-black/40 rounded-2xl border border-white/5 space-y-3 relative group">
                          <button 
                            type="button"
                            onClick={() => setNewDietMeals(newDietMeals.filter((_, i) => i !== idx))}
                            className="absolute top-2 right-2 text-gray-600 hover:text-red-500 opacity-0 group-hover:opacity-100 transition-opacity"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                          
                          <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <Label className="text-[10px] text-gray-500 uppercase">Nombre</Label>
                              <Input 
                                value={meal.name} 
                                onChange={(e) => {
                                  const updated = [...newDietMeals]
                                  updated[idx].name = e.target.value
                                  setNewDietMeals(updated)
                                }}
                                className="h-9 bg-black border-white/5 rounded-xl text-xs"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[10px] text-gray-500 uppercase">Horario</Label>
                              <Input 
                                type="time"
                                value={meal.time} 
                                onChange={(e) => {
                                  const updated = [...newDietMeals]
                                  updated[idx].time = e.target.value
                                  setNewDietMeals(updated)
                                }}
                                className="h-9 bg-black border-white/5 rounded-xl text-xs"
                              />
                            </div>
                          </div>

                          <div className="grid grid-cols-4 gap-2">
                            {[
                              { label: 'Kcal', key: 'calories' },
                              { label: 'P(g)', key: 'protein' },
                              { label: 'C(g)', key: 'carbs' },
                              { label: 'G(g)', key: 'fat' },
                            ].map(macro => (
                              <div key={macro.label} className="space-y-1">
                                <Label className="text-[9px] text-gray-600 uppercase">{macro.label}</Label>
                                <Input 
                                  type="number"
                                  value={meal[macro.key]} 
                                  onChange={(e) => {
                                    const updated = [...newDietMeals]
                                    updated[idx][macro.key] = e.target.value
                                    setNewDietMeals(updated)
                                  }}
                                  className="h-8 bg-black/50 border-white/5 rounded-lg text-[11px]"
                                />
                              </div>
                            ))}
                          </div>
                          
                          <Input 
                            placeholder="Notas o alimentos sugeridos..." 
                            value={meal.note} 
                            onChange={(e) => {
                              const updated = [...newDietMeals]
                              updated[idx].note = e.target.value
                              setNewDietMeals(updated)
                            }}
                            className="h-9 bg-black/30 border-dashed border-white/5 rounded-xl text-xs italic"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <Button type="submit" disabled={loading} className="w-full h-14 bg-gradient-to-r from-violet-600 to-cyan-600 text-white font-bold rounded-2xl shadow-xl shadow-violet-500/20">
                    <Apple className="w-5 h-5 mr-2" /> Guardar Dieta Pro
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400">Todas las Dietas ({dietTemplates.length})</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {(dietTemplates || []).map(diet => (
                  <div key={diet.id} className="p-4 bg-black/50 rounded-2xl border border-violet-500/10">
                    <div className="flex items-start justify-between">
                      <div className="flex-1">
                        <h4 className="font-bold text-white mb-2">{diet.name}</h4>
                        <div className="flex gap-4 text-sm">
                          <span className="text-violet-400 font-semibold">{diet.calories} kcal</span>
                          <span className="text-gray-400">P: {diet.protein_g}g</span>
                          <span className="text-gray-400">C: {diet.carbs_g}g</span>
                          <span className="text-gray-400">G: {diet.fat_g}g</span>
                        </div>
                        <p className="text-xs text-violet-400 mt-2">Creado por: {diet.trainer?.name || 'Admin'}</p>
                      </div>
                      <Button
                        size="icon"
                        variant="ghost"
                        className="h-8 w-8 text-gray-400 hover:text-red-500 hover:bg-red-500/10"
                        onClick={() => handleDeleteDiet(diet.id)}
                      >
                        <Trash2 className="w-4 h-4" />
                      </Button>
                    </div>
                  </div>
                ))}
                {dietTemplates.length === 0 && <p className="text-center text-gray-400 py-8">No hay dietas creadas</p>}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Recetas */}
          <TabsContent value="recipes" className="space-y-4">
            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400 flex items-center gap-2">
                  <UtensilsCrossed className="w-5 h-5" />
                  Gestión de Recetas
                </CardTitle>
                <CardDescription className="text-gray-400">
                  Crea y gestiona las recetas del sistema. Puedes subir fotos desde tu dispositivo.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <RecipesManager userId={user.id} />
              </CardContent>
            </Card>
          </TabsContent>

          {/* FEED - Admin puede publicar y moderar */}
          <TabsContent value="feed" className="space-y-4">
            <Card className="bg-[#1a1a1a] border-violet-500/20 rounded-3xl">
              <CardHeader>
                <CardTitle className="text-violet-400 flex items-center gap-2">
                  <MessageSquare className="w-5 h-5" />
                  Feed del Gimnasio
                  <span className="text-xs bg-cyan-500/20 px-2 py-1 rounded-full text-cyan-300">Moderador</span>
                </CardTitle>
                <CardDescription className="text-gray-400">
                  Publica anuncios y modera el contenido del feed. Como admin puedes ocultar o eliminar posts.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <FeedSection userId={user.id} userRole="admin" canModerate={true} />
              </CardContent>
            </Card>
          </TabsContent>


          {/* Rutinas y Dietas Asignadas */}
          <TabsContent value="assignments" className="space-y-4">
            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400">Rutinas Asignadas</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {allAssignments.workouts?.map((assignment) => (
                    <div key={assignment.id} className="p-4 bg-black/50 rounded-lg border border-violet-500/10">
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="font-semibold text-white flex items-center gap-2">
                            {assignment.member?.name}
                            {assignment.routine_slot === 'alternativa' && (
                              <span className="text-[10px] uppercase font-black px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-400">Alternativa</span>
                            )}
                          </p>
                          <p className="text-sm text-violet-400 mt-1">{assignment.workout?.name}</p>
                          <p className="text-xs text-gray-400 mt-1">
                            Asignado por: {assignment.assigned?.name}
                          </p>
                        </div>
                        <div className="text-right text-xs text-gray-400">
                          {new Date(assignment.assigned_at).toLocaleDateString()}
                        </div>
                      </div>
                    </div>
                  ))}
                  {(!allAssignments.workouts || allAssignments.workouts.length === 0) && (
                    <p className="text-center text-gray-400 py-8">No hay rutinas asignadas</p>
                  )}
                </div>
              </CardContent>
            </Card>

            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400">Dietas Asignadas</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {allAssignments.diets?.map((assignment) => (
                    <div key={assignment.id} className="p-4 bg-black/50 rounded-lg border border-violet-500/10">
                      <div className="flex items-start justify-between">
                        <div>
                          <p className="font-semibold text-white">{assignment.member?.name}</p>
                          <p className="text-sm text-violet-400 mt-1">
                            {assignment.diet?.name} - {assignment.diet?.calories} kcal
                          </p>
                          <div className="flex gap-3 mt-1 text-xs text-gray-400">
                            <span>P: {assignment.diet?.protein_g}g</span>
                            <span>C: {assignment.diet?.carbs_g}g</span>
                            <span>G: {assignment.diet?.fat_g}g</span>
                          </div>
                          <p className="text-xs text-gray-400 mt-1">
                            Asignado por: {assignment.assigned?.name}
                          </p>
                        </div>
                        <div className="text-right text-xs text-gray-400">
                          {new Date(assignment.assigned_at).toLocaleDateString()}
                        </div>
                      </div>
                    </div>
                  ))}
                  {(!allAssignments.diets || allAssignments.diets.length === 0) && (
                    <p className="text-center text-gray-400 py-8">No hay dietas asignadas</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Videos de Entrenamiento */}
          <TabsContent value="videos" className="space-y-4">
            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400">Publicar Video de Entrenamiento</CardTitle>
                <CardDescription className="text-gray-400">
                  Como admin, tus videos se publican automáticamente
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form onSubmit={handleCreateVideo} className="space-y-4">
                  <div className="space-y-2">
                    <Label className="text-gray-200">Título del Video</Label>
                    <Input
                      value={videoTitle}
                      onChange={(e) => setVideoTitle(e.target.value)}
                      placeholder="Ej: Técnica correcta de sentadilla"
                      required
                      className="bg-black border-violet-500/20 text-white"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-gray-200">Descripción</Label>
                    <Textarea
                      value={videoDescription}
                      onChange={(e) => setVideoDescription(e.target.value)}
                      placeholder="Describe el contenido del video..."
                      className="bg-black border-violet-500/20 text-white"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-gray-200">URL del Video (YouTube, Vimeo, etc.)</Label>
                    <Input
                      value={videoUrl}
                      onChange={(e) => setVideoUrl(e.target.value)}
                      placeholder="https://youtube.com/watch?v=..."
                      required
                      className="bg-black border-violet-500/20 text-white"
                    />
                  </div>
                  <div className="space-y-2">
                    <Label className="text-gray-200">URL de la Miniatura (opcional)</Label>
                    <Input
                      value={videoThumbnail}
                      onChange={(e) => setVideoThumbnail(e.target.value)}
                      placeholder="https://..."
                      className="bg-black border-violet-500/20 text-white"
                    />
                  </div>
                  <Button 
                    type="submit" 
                    className="bg-gradient-to-r from-violet-600 to-cyan-600 hover:bg-[rgb(6, 182, 212)] text-black"
                    disabled={loading}
                  >
                    <Plus className="w-4 h-4 mr-2" />
                    Publicar Video
                  </Button>
                </form>
              </CardContent>
            </Card>

            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400">Todos los Videos</CardTitle>
                <CardDescription className="text-gray-400">
                  Gestiona y aprueba videos de entrenadores
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-3">
                  {(trainingVideos || []).map((video) => (
                    <div key={video.id} className="p-4 bg-black/50 rounded-lg border border-violet-500/10">
                      <div className="flex items-start justify-between mb-2">
                        <div>
                          <p className="font-semibold text-white">{video.title}</p>
                          <p className="text-sm text-gray-400 mt-1">{video.description}</p>
                          <p className="text-xs text-gray-500 mt-1">
                            Subido por: {video.uploader?.name} ({video.uploader?.role === 'admin' ? 'Admin' : 'Trainer'})
                          </p>
                          {video.is_approved && (
                            <p className="text-xs text-violet-400 mt-1">
                              ✓ Aprobado por {video.approver?.name}
                            </p>
                          )}
                        </div>
                        <div className="flex gap-2">
                          {!video.is_approved && (
                            <Button
                              size="sm"
                              className="bg-gradient-to-r from-violet-600 to-cyan-600 hover:bg-[rgb(6, 182, 212)] text-black"
                              onClick={() => handleApproveVideo(video.id)}
                            >
                              Aprobar
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() => handleDeleteVideo(video.id)}
                          >
                            Eliminar
                          </Button>
                        </div>
                      </div>
                      <a 
                        href={video.video_url} 
                        target="_blank" 
                        rel="noopener noreferrer"
                        className="text-sm text-violet-400 hover:underline"
                      >
                        Ver video →
                      </a>
                    </div>
                  ))}
                  {trainingVideos.length === 0 && (
                    <p className="text-center text-gray-400 py-8">No hay videos publicados</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>

          {/* Calculator / Macros */}
          <TabsContent value="calculator" className="space-y-4">
            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400 flex items-center gap-2">
                  <Calculator className="w-5 h-5" />
                  Calculadora de Macros
                </CardTitle>
                <CardDescription className="text-gray-400">
                  Fórmula Mifflin-St Jeor • Calcula y asigna macros a cualquier socio
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
                  <div>
                    <Label className="text-gray-400 text-xs">Género</Label>
                    <Select value={macroGender} onValueChange={setMacroGender}>
                      <SelectTrigger className="bg-black/50 border-[#2a2a2a] text-white mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="male">Hombre</SelectItem>
                        <SelectItem value="female">Mujer</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-gray-400 text-xs">Edad (años)</Label>
                    <Input type="number" placeholder="25" value={macroAge} onChange={(e) => setMacroAge(e.target.value)} className="bg-black/50 border-[#2a2a2a] text-white mt-1" />
                  </div>
                  <div>
                    <Label className="text-gray-400 text-xs">Altura (cm)</Label>
                    <Input type="number" placeholder="175" value={macroHeight} onChange={(e) => setMacroHeight(e.target.value)} className="bg-black/50 border-[#2a2a2a] text-white mt-1" />
                  </div>
                  <div>
                    <Label className="text-gray-400 text-xs">Peso (kg)</Label>
                    <Input type="number" placeholder="70" value={macroWeight} onChange={(e) => setMacroWeight(e.target.value)} className="bg-black/50 border-[#2a2a2a] text-white mt-1" />
                  </div>
                  <div>
                    <Label className="text-gray-400 text-xs">Nivel de Actividad</Label>
                    <Select value={macroActivity} onValueChange={setMacroActivity}>
                      <SelectTrigger className="bg-black/50 border-[#2a2a2a] text-white mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="sedentary">Sedentario (poco ejercicio)</SelectItem>
                        <SelectItem value="light">Ligera (1-3 días/sem)</SelectItem>
                        <SelectItem value="moderate">Moderada (3-5 días/sem)</SelectItem>
                        <SelectItem value="active">Activa (6-7 días/sem)</SelectItem>
                        <SelectItem value="very_active">Muy activa (atleta)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <div>
                    <Label className="text-gray-400 text-xs">Objetivo</Label>
                    <Select value={macroGoal} onValueChange={setMacroGoal}>
                      <SelectTrigger className="bg-black/50 border-[#2a2a2a] text-white mt-1"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="cut">Definición (-15%)</SelectItem>
                        <SelectItem value="maintain">Mantener peso</SelectItem>
                        <SelectItem value="bulk">Volumen (+15%)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <Button onClick={calculateMacros} className="w-full bg-gradient-to-r from-violet-500 to-cyan-500 text-black font-bold py-5">
                  <Calculator className="w-5 h-5 mr-2" /> Calcular Macros
                </Button>

                {macroResults && (
                  <div className="space-y-4 pt-4 border-t border-violet-500/20">
                    <h3 className="text-white font-bold text-lg">Resultados del Cálculo</h3>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                      {[
                        { label: 'Calorías', value: macroResults.calories, unit: 'kcal', color: 'from-orange-500/20' },
                        { label: 'Proteína', value: macroResults.protein, unit: 'g', color: 'from-blue-500/20' },
                        { label: 'Carbohidratos', value: macroResults.carbs, unit: 'g', color: 'from-yellow-500/20' },
                        { label: 'Grasas', value: macroResults.fat, unit: 'g', color: 'from-purple-500/20' },
                      ].map(m => (
                        <div key={m.label} className={`bg-gradient-to-br ${m.color} to-transparent rounded-xl p-4 border border-white/5`}>
                          <p className="text-2xl font-black text-white">{m.value}<span className="text-sm font-normal text-gray-400 ml-1">{m.unit}</span></p>
                          <p className="text-xs text-gray-500">{m.label}</p>
                        </div>
                      ))}
                    </div>

                    <div className="bg-black/30 rounded-xl p-5 border border-violet-500/20 space-y-4">
                      <h4 className="text-white font-semibold flex items-center gap-2">
                        <Send className="w-4 h-4 text-violet-400" />
                        Asignar a un Socio
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <Label className="text-gray-400 text-xs">Entrenador responsable</Label>
                          <Select value={selectedTrainerForMacros} onValueChange={setSelectedTrainerForMacros}>
                            <SelectTrigger className="bg-black/50 border-[#2a2a2a] text-white mt-1">
                              <SelectValue placeholder="Selecciona entrenador..." />
                            </SelectTrigger>
                            <SelectContent>
                              {trainers.map(t => (
                                <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                        <div>
                          <Label className="text-gray-400 text-xs">Socio</Label>
                          <Select value={selectedMemberForMacros} onValueChange={setSelectedMemberForMacros}>
                            <SelectTrigger className="bg-black/50 border-[#2a2a2a] text-white mt-1">
                              <SelectValue placeholder="Selecciona socio..." />
                            </SelectTrigger>
                            <SelectContent>
                              {members.map(m => (
                                <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                      <Button 
                        onClick={assignMacrosToMember} 
                        disabled={loading || !selectedMemberForMacros || !selectedTrainerForMacros}
                        className="w-full bg-gradient-to-r from-green-600 to-green-500 hover:from-green-500 hover:to-green-400 text-white font-bold py-5"
                      >
                        {loading ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <Send className="w-5 h-5 mr-2" />}
                        Crear y Asignar Dieta
                      </Button>
                      <p className="text-xs text-gray-500 text-center">Se creará una nueva dieta con estos macros y se asignará automáticamente al socio</p>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          </TabsContent>

          {/* Moderación - Solo para revisar reportes */}
          <TabsContent value="moderation" className="space-y-4">
            <Card className="bg-[#1a1a1a] border-violet-500/20">
              <CardHeader>
                <CardTitle className="text-violet-400 flex items-center gap-2">
                  <Shield className="w-5 h-5" />
                  Moderación del Feed
                  <span className="text-xs bg-red-500/20 px-2 py-1 rounded-full text-red-300">
                    {feedPosts.filter(p => p.feed_reports?.length > 0).length} reportados
                  </span>
                </CardTitle>
                <CardDescription className="text-gray-400">
                  Revisa posts reportados y modera el contenido del feed
                </CardDescription>
              </CardHeader>
              <CardContent>
                <div className="space-y-4">
                  {feedPosts.filter(p => p.feed_reports?.length > 0 || !p.is_hidden).map((post) => (
                    <div key={post.id} className={`p-4 bg-black/50 rounded-lg border ${post.feed_reports?.length > 0 ? 'border-red-500/30' : 'border-violet-500/10'}`}>
                      <div className="flex items-start justify-between mb-2">
                        <div>
                          <p className="font-semibold text-white">{post.author?.name}</p>
                          <p className="text-xs text-gray-400">
                            {new Date(post.created_at).toLocaleString()}
                          </p>
                        </div>
                        {post.feed_reports && post.feed_reports.length > 0 && (
                          <span className="text-xs bg-red-500/20 text-red-400 px-2 py-1 rounded">
                            ⚠️ {post.feed_reports.length} reportes
                          </span>
                        )}
                      </div>
                      <p className="text-gray-200 mb-3">{post.content}</p>
                      {post.image_url && (
                        <img 
                          src={post.image_url} 
                          alt="Post" 
                          className="rounded-lg max-h-64 object-cover mb-3"
                        />
                      )}
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          className="border-yellow-500/30 text-yellow-400 hover:bg-yellow-500/10"
                          onClick={() => hidePost(post.id)}
                        >
                          Ocultar
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          onClick={async () => {
                            await supabase.from('feed_posts').delete().eq('id', post.id)
                            loadFeedPosts()
                          }}
                        >
                          Eliminar
                        </Button>
                      </div>
                    </div>
                  ))}
                  {feedPosts.length === 0 && (
                    <p className="text-center text-gray-400 py-8">No hay posts para moderar</p>
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>

      {/* Paso previo: indicaciones antes de generar dieta y rutina */}
      <Dialog open={planSetup !== null} onOpenChange={(val) => { if (!val) setPlanSetup(null) }}>
        <DialogContent className="bg-[#1a1a1a] border-violet-500/20 text-white max-w-2xl max-h-[90vh] overflow-y-auto grid-cols-[minmax(0,1fr)]">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <Bot className="w-6 h-6 text-violet-400" />
              Plan para {planSetup?.request?.member?.name || 'el socio'}
            </DialogTitle>
            <DialogDescription className="text-gray-400">
              Dile a la IA cómo quieres la dieta y la rutina antes de generarlas. Si lo dejas en blanco, las hará según su cuestionario.
            </DialogDescription>
          </DialogHeader>

          {planSetup && (
            <div className="space-y-6 py-2">
              <div className="space-y-2">
                <h3 className="text-base font-black text-white border-b border-white/10 pb-2">🍽️ Dieta</h3>
                <Label className="text-gray-400 text-xs">Indicaciones para la dieta (opcional)</Label>
                <div className="flex gap-2 items-start">
                  <Textarea
                    rows={3}
                    placeholder='Ej: "4 comidas, sin lácteos, que cene ligero, unas 1900 kcal"'
                    className="bg-black/50 border-[#2a2a2a] text-white text-sm flex-1"
                    value={planSetup.dietNotes}
                    onChange={(e) => setPlanSetup(p => ({ ...p, dietNotes: e.target.value }))}
                  />
                  <DictationButton onText={(t) => setPlanSetup(p => ({ ...p, dietNotes: (p.dietNotes ? p.dietNotes + ' ' : '') + t }))} />
                </div>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-2">
                  <h3 className="text-base font-black text-white">🏋️ Rutina</h3>
                  <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer select-none">
                    <input type="checkbox" className="accent-violet-500 w-4 h-4" checked={planSetup.withRoutine} onChange={(e) => setPlanSetup(p => ({ ...p, withRoutine: e.target.checked }))} />
                    Generar también la rutina
                  </label>
                </div>
                {planSetup.withRoutine && (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <Label className="text-gray-400 text-xs">Días por semana</Label>
                        <div className="grid grid-cols-5 gap-1.5 mt-1">
                          {[2, 3, 4, 5, 6].map(n => (
                            <button key={n} type="button" onClick={() => setPlanSetup(p => ({ ...p, days: n }))}
                              className={`h-9 rounded-lg border text-sm font-semibold ${planSetup.days === n ? 'bg-violet-500/30 border-violet-400 text-white' : 'bg-white/5 border-white/10 text-gray-300'}`}>{n}</button>
                          ))}
                        </div>
                      </div>
                      <div>
                        <Label className="text-gray-400 text-xs">Nivel</Label>
                        <div className="grid grid-cols-3 gap-1.5 mt-1">
                          {[['principiante', 'Inicial'], ['intermedio', 'Medio'], ['avanzado', 'Avanzado']].map(([v, l]) => (
                            <button key={v} type="button" onClick={() => setPlanSetup(p => ({ ...p, level: v }))}
                              className={`h-9 rounded-lg border text-xs font-semibold ${planSetup.level === v ? 'bg-violet-500/30 border-violet-400 text-white' : 'bg-white/5 border-white/10 text-gray-300'}`}>{l}</button>
                          ))}
                        </div>
                      </div>
                    </div>
                    <Label className="text-gray-400 text-xs">Indicaciones para la rutina (opcional)</Label>
                    <div className="flex gap-2 items-start">
                      <Textarea
                        rows={4}
                        placeholder='Ej: "lunes pierna y glúteo, martes espalda y bíceps… aductor y abductor en biserie, nada de hip thrust"'
                        className="bg-black/50 border-[#2a2a2a] text-white text-sm flex-1"
                        value={planSetup.routineNotes}
                        onChange={(e) => setPlanSetup(p => ({ ...p, routineNotes: e.target.value }))}
                      />
                      <DictationButton onText={(t) => setPlanSetup(p => ({ ...p, routineNotes: (p.routineNotes ? p.routineNotes + ' ' : '') + t }))} />
                    </div>
                  </>
                )}
              </div>

              <div className="flex gap-3 pt-2">
                <Button variant="outline" className="w-1/3 border-[#2a2a2a] text-white" onClick={() => setPlanSetup(null)}>Cancelar</Button>
                <Button
                  className="w-2/3 bg-gradient-to-r from-violet-600 to-cyan-600 font-bold"
                  onClick={() => {
                    const { request, ...opts } = planSetup
                    setPlanSetup(null)
                    handleGenerateDietFromRequest(request, opts)
                  }}
                >
                  <Sparkles className="w-4 h-4 mr-2" />
                  {planSetup.withRoutine ? 'Generar dieta y rutina' : 'Generar dieta'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Diet Validation Modal */}
      <Dialog open={dietDraft !== null} onOpenChange={(val) => { if (!val) { setDietDraft(null); setRoutineDraft(null); setDraftCorrectionHistory([]); setDraftCorrection('') } }}>
        <DialogContent className="bg-[#1a1a1a] border-violet-500/20 text-white max-w-4xl max-h-[90vh] overflow-y-auto grid-cols-[minmax(0,1fr)]">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <Bot className="w-6 h-6 text-violet-400" />
              Revisar Propuesta de Inteligencia Artificial
            </DialogTitle>
            <DialogDescription className="text-gray-400">
              Revisa la dieta y la rutina propuestas, corrígelas si hace falta y asígnalas al socio de una vez.
            </DialogDescription>
          </DialogHeader>

          {dietDraft && (
            <div className="space-y-6 py-4">
              <h3 className="text-base font-black text-white flex items-center gap-2 border-b border-white/10 pb-2">🍽️ Dieta</h3>
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div>
                  <Label className="text-gray-400">Calorías (kcal)</Label>
                  <Input
                    type="number"
                    className="bg-black/50 border-[#2a2a2a] text-white"
                    value={dietDraft.macros.calories}
                    onChange={(e) => setDietDraft({ ...dietDraft, macros: { ...dietDraft.macros, calories: parseInt(e.target.value) || 0 } })}
                  />
                </div>
                <div>
                  <Label className="text-gray-400">Proteínas (g)</Label>
                  <Input
                    type="number"
                    className="bg-black/50 border-[#2a2a2a] text-white"
                    value={dietDraft.macros.protein_g}
                    onChange={(e) => setDietDraft({ ...dietDraft, macros: { ...dietDraft.macros, protein_g: parseInt(e.target.value) || 0 } })}
                  />
                </div>
                <div>
                  <Label className="text-gray-400">Carbohidratos (g)</Label>
                  <Input
                    type="number"
                    className="bg-black/50 border-[#2a2a2a] text-white"
                    value={dietDraft.macros.carbs_g}
                    onChange={(e) => setDietDraft({ ...dietDraft, macros: { ...dietDraft.macros, carbs_g: parseInt(e.target.value) || 0 } })}
                  />
                </div>
                <div>
                  <Label className="text-gray-400">Grasas (g)</Label>
                  <Input
                    type="number"
                    className="bg-black/50 border-[#2a2a2a] text-white"
                    value={dietDraft.macros.fat_g}
                    onChange={(e) => setDietDraft({ ...dietDraft, macros: { ...dietDraft.macros, fat_g: parseInt(e.target.value) || 0 } })}
                  />
                </div>
              </div>

              {dietDraft.rationale && (
                <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4 space-y-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-amber-400" />
                    <span className="text-amber-300 text-sm font-semibold">Por qué la IA ha elegido esto</span>
                  </div>
                  <p className="text-xs text-amber-200/60">Explicación interna solo para ti. El socio no la verá ni la recibirá.</p>
                  <div className="text-sm text-gray-300 leading-relaxed whitespace-pre-wrap">{dietDraft.rationale}</div>
                </div>
              )}

              <div>
                <Label className="text-gray-400 mb-2 block">Menú Diario Propuesto</Label>
                <Textarea
                  className="w-full bg-black/50 border-[#2a2a2a] text-gray-200 h-[400px] font-mono text-sm leading-relaxed"
                  value={dietDraft.fullDietContent}
                  onChange={(e) => setDietDraft({ ...dietDraft, fullDietContent: e.target.value })}
                />
              </div>

              {/* Corrección por voz o texto */}
              <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-4 space-y-3">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-violet-400" />
                  <span className="text-violet-300 text-sm font-semibold">Corregir la dieta con IA</span>
                  {isRecordingCorrection && (
                    <span className="ml-auto flex items-center gap-1.5 text-red-400 text-xs animate-pulse">
                      <span className="w-2 h-2 rounded-full bg-red-500 inline-block" />
                      Escuchando...
                    </span>
                  )}
                </div>

                {draftCorrectionHistory.length > 0 && (
                  <div className="space-y-2 max-h-48 overflow-y-auto rounded-xl bg-slate-900/60 p-3 border border-slate-800">
                    {draftCorrectionHistory.map((item, i) => {
                      const userText = typeof item === 'string' ? item : item.userText
                      const aiExplanation = typeof item === 'object' ? item.aiExplanation : null
                      return (
                        <div key={i} className="space-y-1 text-xs">
                          <div className="flex items-start gap-1.5 text-violet-300 font-medium bg-violet-500/10 rounded-lg px-2.5 py-1.5 border border-violet-500/20">
                            <span className="shrink-0">👤</span>
                            <span>{userText}</span>
                          </div>
                          {aiExplanation && (
                            <div className="flex items-start gap-1.5 text-amber-200 bg-amber-500/10 border border-amber-500/20 rounded-lg px-2.5 py-1.5 ml-3">
                              <span className="shrink-0">🤖</span>
                              <span className="whitespace-pre-wrap">{aiExplanation}</span>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                )}

                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className={`h-10 w-10 shrink-0 rounded-xl transition-all ${
                      isRecordingCorrection
                        ? 'bg-red-500 text-white animate-pulse hover:bg-red-600'
                        : 'border border-violet-500/30 text-violet-400 hover:bg-violet-500/10'
                    }`}
                    onClick={toggleVoiceCorrection}
                    disabled={refining}
                    title={isRecordingCorrection ? 'Detener grabación' : 'Hablar corrección'}
                  >
                    <Mic className="w-4 h-4" />
                  </Button>
                  <Input
                    placeholder='Ej: "cambia el pollo por pavo" o "sube la proteína del desayuno"'
                    className="bg-black/50 border-[#2a2a2a] text-white text-sm flex-1"
                    value={draftCorrection}
                    onChange={(e) => setDraftCorrection(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleRefineDraft()}
                    disabled={refining || isRecordingCorrection}
                  />
                  <Button
                    onClick={() => handleRefineDraft()}
                    disabled={refining || !draftCorrection.trim() || isRecordingCorrection}
                    className="bg-violet-600 hover:bg-violet-500 text-white shrink-0"
                  >
                    {refining ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                  </Button>
                </div>
                <p className="text-xs text-gray-500">
                  Pulsa el micrófono y habla, o escribe y presiona Enter. La IA actualizará el menú manteniendo los macros.
                </p>
              </div>

              {/* RUTINA — se genera a la vez que la dieta */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-2">
                  <h3 className="text-base font-black text-white flex items-center gap-2">🏋️ Rutina</h3>
                  <label className="flex items-center gap-2 text-xs text-gray-300 cursor-pointer select-none">
                    <input type="checkbox" className="accent-violet-500 w-4 h-4" checked={includeRoutine} onChange={(e) => setIncludeRoutine(e.target.checked)} />
                    Asignar también la rutina
                  </label>
                </div>

                {routineDraft?.status === 'loading' && (
                  <div className="flex items-center gap-2 text-sm text-gray-400 py-4">
                    <Loader2 className="w-4 h-4 animate-spin text-violet-400" /> Generando la rutina según su cuestionario… (1-2 min)
                  </div>
                )}

                {routineDraft?.status === 'error' && (
                  <div className="rounded-xl border border-red-500/30 bg-red-500/5 p-3 flex items-center justify-between gap-3">
                    <p className="text-sm text-red-300">No se pudo generar la rutina: {routineDraft.error}</p>
                    <Button size="sm" variant="outline" className="shrink-0" onClick={() => {
                      const req = (dietRequests || []).find(r => r.id === dietDraft.requestId) || { member_id: dietDraft.memberId, responses: dietDraft.responses }
                      generateRoutineForRequest(req, lastPlanOptions || {})
                    }}>Reintentar</Button>
                  </div>
                )}

                {routineDraft?.status === 'ready' && routineDraft.routine && (
                  <div className="space-y-3">
                    <div className="rounded-xl bg-black/40 border border-white/10 p-4 space-y-3">
                      <div>
                        <p className="text-white font-bold">{routineDraft.routine.routine_name}</p>
                        {routineDraft.routine.routine_description && <p className="text-xs text-gray-400 mt-1">{routineDraft.routine.routine_description}</p>}
                        {routineDraft.routine.medical_rationale && <p className="text-xs text-emerald-300/80 mt-1">{routineDraft.routine.medical_rationale}</p>}
                      </div>
                      {(routineDraft.routine.days || []).map(day => (
                        <div key={day.day_number}>
                          <p className="text-[11px] font-bold uppercase tracking-wide text-violet-300">Día {day.day_number} · {day.day_name}</p>
                          <ul className="mt-1 space-y-0.5">
                            {(day.exercises || []).map((ex, i) => (
                              <li key={i} className="text-xs text-gray-300 flex justify-between gap-3">
                                <span className="min-w-0">{ex.exercise_name}{ex.superset_group ? <span className="text-fuchsia-300"> · bi-serie {ex.superset_group}</span> : null}</span>
                                <span className="shrink-0 tabular-nums text-gray-400">{ex.sets}×{ex.reps} · {ex.rest_seconds}s</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <Input
                        placeholder='Corregir la rutina: "5 días en vez de 4", "quita el peso muerto"…'
                        className="bg-black/50 border-[#2a2a2a] text-white text-sm flex-1"
                        value={routineCorrection}
                        onChange={(e) => setRoutineCorrection(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && handleRefineRoutineDraft()}
                        disabled={refiningRoutine}
                      />
                      <Button onClick={handleRefineRoutineDraft} disabled={refiningRoutine || !routineCorrection.trim()} className="bg-violet-600 hover:bg-violet-500 text-white shrink-0">
                        {refiningRoutine ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                      </Button>
                    </div>
                  </div>
                )}
              </div>

              <div className="flex gap-4 pt-4">
                <Button variant="outline" className="w-1/3 border-[#2a2a2a] text-white" onClick={() => { setDietDraft(null); setRoutineDraft(null); setDraftCorrectionHistory([]); setDraftCorrection('') }}>
                  Cancelar
                </Button>
                <Button
                  disabled={loading || (includeRoutine && routineDraft?.status === 'loading')}
                  className="w-2/3 bg-gradient-to-r from-violet-600 to-cyan-600 font-bold"
                  onClick={handleAssignDraftDiet}
                >
                  {loading ? <Loader2 className="w-5 h-5 mr-2 animate-spin" /> : <Send className="w-5 h-5 mr-2" />}
                  {includeRoutine && routineDraft?.status === 'loading'
                    ? 'Esperando a la rutina…'
                    : includeRoutine && routineDraft?.status === 'ready' ? 'Confirmar y asignar dieta y rutina' : 'Confirmar y asignar dieta'}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Member Detail Panel */}
      <MemberDetailPanel
        member={selectedMember}
        isOpen={showMemberDetail}
        onClose={() => {
          setShowMemberDetail(false)
          setSelectedMember(null)
        }}
        trainers={trainers}
        allMembers={members}
        onRefresh={loadMembers}
        initialTab={memberDetailTab}
      />

      <FloatingAdminAssistant userId={user.id} />
      {isGold && (
        <GoldBottomNav
          sections={ADMIN_SECTIONS}
          activeSection={adminSectionForTab(activeTab)}
          onSection={goToSection}
          badges={{ revisiones: pendingCheckinsCount, contenido: pendingDietSubmissions }}
        />
      )}
      {showDietBuilder && (
        <Dialog open={showDietBuilder} onOpenChange={setShowDietBuilder}>
          <DialogContent className="max-w-4xl bg-[#1a1a1a] border-white/5 rounded-[40px] p-0 overflow-hidden">
            <DietBuilder
              trainerId={user.id} existingDiet={editingDiet}
              onSave={() => { setShowDietBuilder(false); loadData(); }}
              onCancel={() => setShowDietBuilder(false)}
            />
          </DialogContent>
        </Dialog>
      )}

      {showProfileModal && (
        <ProfileModal
          user={user} profile={profile}
          onClose={() => setShowProfileModal(false)}
        />
      )}

      <Toaster />
      <FloatingChat
        userId={user.id}
        userRole={profile?.role}
        members={members}
      />
    </div>
  )
}
// Admin moderation enabled
