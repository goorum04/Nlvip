'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Mic } from 'lucide-react'

// Botón de dictado: añade al campo lo que se dice por voz (Chrome/Safari).
export function DictationButton({ onText, disabled }) {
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
