import { createClient } from '@supabase/supabase-js'
import { NextResponse } from 'next/server'
import { sendPushToUser } from '@/lib/webpush'
import { sendNativePush } from '@/lib/push'
import { canManageMember, NOT_YOUR_MEMBER } from '@/lib/staffAccess'

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    { auth: { autoRefreshToken: false, persistSession: false } }
  )
}

// POST /api/notifications/send
// Sends a push notification to a specific user.
// Only callable by admin or trainer.
// Body: { targetUserId, title, body, url? }
// Auth: Authorization: Bearer <supabase_jwt>
export async function POST(req) {
  const supabaseAdmin = getSupabase()
  try {
    const authHeader = req.headers.get('authorization') || ''
    const token = authHeader.replace('Bearer ', '').trim()
    if (!token) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

    const { data: { user }, error: authError } = await supabaseAdmin.auth.getUser(token)
    if (authError || !user) return NextResponse.json({ error: 'Token inválido' }, { status: 401 })

    // Only admin or trainer can send push notifications
    const { data: profile } = await supabaseAdmin
      .from('profiles')
      .select('role')
      .eq('id', user.id)
      .single()

    if (!profile || !['admin', 'trainer'].includes(profile.role)) {
      return NextResponse.json({ error: 'Sin permisos' }, { status: 403 })
    }

    const { targetUserId, title, body, url } = await req.json()
    if (!targetUserId || !title || !body) {
      return NextResponse.json({ error: 'targetUserId, title y body son requeridos' }, { status: 400 })
    }

    if (!(await canManageMember(supabaseAdmin, { callerId: user.id, callerRole: profile.role, memberId: targetUserId }))) {
      return NextResponse.json({ error: NOT_YOUR_MEMBER }, { status: 403 })
    }

    await sendPushToUser(supabaseAdmin, targetUserId, {
      title,
      body,
      url: url || '/',
      icon: '/icons/icon-192x192.png',
    })

    // Native Apple Push
    await sendNativePush(supabaseAdmin, targetUserId, {
      title,
      body,
      url: url || '/',
    })

    // Persist as an aviso so the recipient sees it in the Avisos tab,
    // not only as a transient device push.
    const { error: insertError } = await supabaseAdmin
      .from('trainer_notices')
      .insert({
        trainer_id: user.id,
        member_id: targetUserId,
        title,
        message: body,
        priority: 'normal',
      })

    if (insertError) {
      console.error('notifications/send insert error:', insertError)
      return NextResponse.json({ success: true, warning: 'push_sent_notice_failed' })
    }

    return NextResponse.json({ success: true })
  } catch (err) {
    console.error('notifications/send error:', err)
    return NextResponse.json({ error: err.message }, { status: 500 })
  }
}
