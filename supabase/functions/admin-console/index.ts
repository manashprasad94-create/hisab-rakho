import { serve } from 'https://deno.land/std@0.168.0/http/server.ts'
import { adminClient } from '../_shared/auth.ts'
import {
  isUuid,
  signAdminToken,
  validateAdminNotificationInput,
  validateDisputeResolutionInput,
  validateProfileUpdateInput,
  validateQuotaResetInput,
  validateReason,
  verifyAdminPassword,
  verifyAdminToken,
} from '../_shared/adminAuth.ts'

const adminCorsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-admin-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...adminCorsHeaders, 'Content-Type': 'application/json' },
  })
}

function getSigningSecret(): string {
  const base =
    Deno.env.get('ADMIN_SESSION_SECRET') ||
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ||
    ''
  return base ? `hisab-kitab-admin-v1:${base}` : ''
}

function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const cfIp = req.headers.get('cf-connecting-ip')?.trim()
  return (forwarded || cfIp || 'unknown').slice(0, 64)
}

async function writeAuditLog(
  supabaseAdmin: ReturnType<typeof adminClient>,
  entry: {
    action: string
    target_user_id?: string | null
    target_table?: string | null
    target_id?: string | null
    reason?: string | null
    before_state?: unknown
    after_state?: unknown
    ip_address?: string | null
  }
) {
  const { error } = await supabaseAdmin.from('admin_audit_logs').insert({
    action: entry.action,
    target_user_id: entry.target_user_id ?? null,
    target_table: entry.target_table ?? null,
    target_id: entry.target_id ?? null,
    reason: entry.reason ?? null,
    before_state: entry.before_state ?? null,
    after_state: entry.after_state ?? null,
    ip_address: entry.ip_address ?? null,
  })
  if (error) {
    console.error('Failed to write admin audit log:', error.message)
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: adminCorsHeaders })
  }

  if (req.method !== 'POST') {
    return json({ error: 'Method not allowed' }, 405)
  }

  const supabaseAdmin = adminClient()
  const signingSecret = getSigningSecret()
  const clientIp = getClientIp(req)

  let payload: Record<string, unknown>
  try {
    payload = (await req.json()) as Record<string, unknown>
  } catch {
    return json({ error: 'Invalid JSON request body' }, 400)
  }

  const action = typeof payload.action === 'string' ? payload.action : ''

  // ------------------------------------------------------------------
  // 1. Password Login (no existing admin token required)
  // ------------------------------------------------------------------
  if (action === 'login') {
    const expectedPassword = Deno.env.get('ADMIN_PANEL_PASSWORD') ?? ''
    if (!expectedPassword) {
      return json(
        { error: 'Admin password is not configured on the server (set ADMIN_PANEL_PASSWORD secret).' },
        503
      )
    }
    if (!signingSecret) {
      return json({ error: 'Server signing secret is unavailable.' }, 503)
    }

    const candidate = typeof payload.password === 'string' ? payload.password : ''
    if (!candidate) {
      return json({ error: 'Enter the admin password' }, 400)
    }

    // Brute-force lockout check (5 failed attempts -> 15 min cooldown)
    const attemptScope = `ip:${clientIp}`
    const { data: attemptRow, error: attemptReadErr } = await supabaseAdmin
      .from('admin_login_attempts')
      .select('failed_count, locked_until')
      .eq('scope', attemptScope)
      .maybeSingle()

    if (!attemptReadErr && attemptRow?.locked_until) {
      const lockedUntilMs = new Date(attemptRow.locked_until).getTime()
      if (lockedUntilMs > Date.now()) {
        const minutesLeft = Math.max(1, Math.ceil((lockedUntilMs - Date.now()) / 60000))
        return json(
          { error: `Too many failed attempts. Try again in ${minutesLeft} minute${minutesLeft === 1 ? '' : 's'}.` },
          429
        )
      }
    }

    const matched = await verifyAdminPassword(candidate, expectedPassword)
    if (!matched) {
      const nextCount = (attemptRow?.failed_count ?? 0) + 1
      const lockedUntil =
        nextCount >= 5 ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null

      if (!attemptReadErr) {
        await supabaseAdmin.from('admin_login_attempts').upsert({
          scope: attemptScope,
          failed_count: nextCount >= 5 ? 0 : nextCount,
          locked_until: lockedUntil,
          updated_at: new Date().toISOString(),
        })
      }

      await writeAuditLog(supabaseAdmin, {
        action: 'login_failed',
        reason: 'Invalid admin password submitted',
        ip_address: clientIp,
      })

      return json({ error: 'Incorrect admin password' }, 401)
    }

    if (!attemptReadErr) {
      await supabaseAdmin.from('admin_login_attempts').upsert({
        scope: attemptScope,
        failed_count: 0,
        locked_until: null,
        updated_at: new Date().toISOString(),
      })
    }

    const session = await signAdminToken(signingSecret, 4 * 60 * 60)
    await writeAuditLog(supabaseAdmin, {
      action: 'login_success',
      reason: 'Admin console unlocked',
      ip_address: clientIp,
    })

    return json({ ok: true, token: session.token, expiresAt: session.expiresAt })
  }

  // ------------------------------------------------------------------
  // All other actions require a valid signed x-admin-token header
  // ------------------------------------------------------------------
  const adminToken = req.headers.get('x-admin-token')
  const verified = await verifyAdminToken(adminToken, signingSecret)
  if (!verified.valid) {
    return json({ error: 'Admin session expired or invalid. Unlock again.' }, 401)
  }

  if (action === 'verify') {
    return json({ ok: true, expiresAt: verified.expiresAt })
  }

  try {
    // ----------------------------------------------------------------
    // 2. Overview Dashboard (users, stats, activity, disputes, audit)
    // ----------------------------------------------------------------
    if (action === 'overview') {
      const currentHourIso = new Date(Math.floor(Date.now() / 3600000) * 3600000).toISOString()

      const [
        authUsersResult,
        profilesResult,
        friendTxResult,
        personalAggResult,
        groupFundsResult,
        groupMembersResult,
        groupTxResult,
        rateLimitsResult,
        auditLogsResult,
      ] = await Promise.all([
        supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 200 }),
        supabaseAdmin
          .from('profiles')
          .select('*')
          .order('created_at', { ascending: false }),
        supabaseAdmin
          .from('friend_transactions')
          .select('id, created_by, payer_id, payee_id, amount, remaining_amount, reason, category, status, created_at, updated_at')
          .order('updated_at', { ascending: false })
          .limit(300),
        supabaseAdmin
          .from('personal_expenses')
          .select('user_id, created_at')
          .limit(1000),
        supabaseAdmin
          .from('group_funds')
          .select('id, name, created_at')
          .order('created_at', { ascending: false }),
        supabaseAdmin
          .from('group_fund_members')
          .select('fund_id, user_id, role'),
        supabaseAdmin
          .from('group_fund_transactions')
          .select('id, fund_id, type, amount, reason, category, payment_mode, added_by, holder_id, created_at')
          .order('created_at', { ascending: false })
          .limit(60),
        supabaseAdmin
          .from('outbound_rate_limits')
          .select('user_id, channel, window_start, sent_count')
          .gte('window_start', currentHourIso),
        supabaseAdmin
          .from('admin_audit_logs')
          .select('id, action, target_user_id, target_table, target_id, reason, before_state, after_state, ip_address, created_at')
          .order('created_at', { ascending: false })
          .limit(60),
      ])

      if (authUsersResult.error) throw authUsersResult.error
      if (profilesResult.error) throw profilesResult.error
      if (friendTxResult.error) throw friendTxResult.error

      const authMap = new Map(authUsersResult.data.users.map((u) => [u.id, u]))
      const profileMap = new Map((profilesResult.data ?? []).map((p) => [p.id, p]))
      const fundNameMap = new Map((groupFundsResult.data ?? []).map((f) => [f.id, f.name]))

      const friendTxCountByUser = new Map<string, { count: number; disputed: number; lastAt: string | null }>()
      for (const tx of friendTxResult.data ?? []) {
        for (const uid of [tx.payer_id, tx.payee_id]) {
          const cur = friendTxCountByUser.get(uid) ?? { count: 0, disputed: 0, lastAt: null }
          cur.count += 1
          if (tx.status === 'disputed') cur.disputed += 1
          if (!cur.lastAt || tx.updated_at > cur.lastAt) cur.lastAt = tx.updated_at
          friendTxCountByUser.set(uid, cur)
        }
      }

      const personalCountByUser = new Map<string, { count: number; lastAt: string | null }>()
      for (const exp of personalAggResult.data ?? []) {
        const cur = personalCountByUser.get(exp.user_id) ?? { count: 0, lastAt: null }
        cur.count += 1
        if (!cur.lastAt || exp.created_at > cur.lastAt) cur.lastAt = exp.created_at
        personalCountByUser.set(exp.user_id, cur)
      }

      const fundCountByUser = new Map<string, number>()
      for (const m of groupMembersResult.data ?? []) {
        fundCountByUser.set(m.user_id, (fundCountByUser.get(m.user_id) ?? 0) + 1)
      }

      const quotaByUser = new Map<string, Record<string, number>>()
      for (const rl of rateLimitsResult.data ?? []) {
        const cur = quotaByUser.get(rl.user_id) ?? {}
        cur[rl.channel] = (cur[rl.channel] ?? 0) + rl.sent_count
        quotaByUser.set(rl.user_id, cur)
      }

      const nowMs = Date.now()
      const sevenDaysAgoMs = nowMs - 7 * 24 * 60 * 60 * 1000
      const allUserIds = new Set<string>([
        ...authUsersResult.data.users.map((u) => u.id),
        ...(profilesResult.data ?? []).map((p) => p.id),
      ])

      const users = Array.from(allUserIds).map((id) => {
        const authUser = authMap.get(id)
        const profile = profileMap.get(id)
        const fStats = friendTxCountByUser.get(id) ?? { count: 0, disputed: 0, lastAt: null }
        const pStats = personalCountByUser.get(id) ?? { count: 0, lastAt: null }
        const bannedUntil = authUser?.banned_until ?? null
        const authBanned = Boolean(bannedUntil && new Date(bannedUntil).getTime() > nowMs)
        const isSuspended = Boolean(profile?.is_suspended) || authBanned
        const lastSignInAt = authUser?.last_sign_in_at ?? null

        const activityCandidates = [lastSignInAt, fStats.lastAt, pStats.lastAt].filter(
          (v): v is string => Boolean(v)
        )
        activityCandidates.sort((a, b) => b.localeCompare(a))

        return {
          id,
          full_name: profile?.full_name || (authUser?.user_metadata?.full_name as string) || 'Unnamed User',
          email: profile?.email || authUser?.email || '',
          phone: profile?.phone ?? null,
          upi_id: profile?.upi_id ?? null,
          avatar_url: profile?.avatar_url ?? null,
          created_at: profile?.created_at || authUser?.created_at || '',
          last_sign_in_at: lastSignInAt,
          last_activity_at: activityCandidates[0] ?? null,
          email_confirmed: Boolean(authUser?.email_confirmed_at),
          is_suspended: isSuspended,
          suspended_reason: profile?.suspended_reason ?? null,
          suspended_at: profile?.suspended_at ?? null,
          banned_until: bannedUntil,
          friend_tx_count: fStats.count,
          disputed_count: fStats.disputed,
          personal_expense_count: pStats.count,
          group_fund_count: fundCountByUser.get(id) ?? 0,
          hourly_quotas: quotaByUser.get(id) ?? {},
        }
      })

      users.sort((a, b) => (b.last_activity_at || b.created_at).localeCompare(a.last_activity_at || a.created_at))

      const nameFor = (uid: string) => {
        const p = profileMap.get(uid)
        const a = authMap.get(uid)
        return p?.full_name || a?.email || uid.slice(0, 8)
      }

      const friendTransactions = (friendTxResult.data ?? []).map((tx) => ({
        ...tx,
        payer_name: nameFor(tx.payer_id),
        payee_name: nameFor(tx.payee_id),
        creator_name: nameFor(tx.created_by),
      }))

      const disputes = friendTransactions.filter((tx) => tx.status === 'disputed')

      const groupTransactions = (groupTxResult.data ?? []).map((tx) => ({
        ...tx,
        fund_name: fundNameMap.get(tx.fund_id) || 'Group Fund',
        actor_name: nameFor(tx.added_by),
      }))

      const stats = {
        totalUsers: users.length,
        active7d: users.filter(
          (u) => u.last_activity_at && new Date(u.last_activity_at).getTime() >= sevenDaysAgoMs
        ).length,
        suspendedUsers: users.filter((u) => u.is_suspended).length,
        totalFriendTransactions: friendTransactions.length,
        pendingFriendTransactions: friendTransactions.filter((tx) =>
          ['pending', 'pending_acceptance', 'partially_paid'].includes(tx.status)
        ).length,
        disputedTransactions: disputes.length,
        totalGroupFunds: (groupFundsResult.data ?? []).length,
        totalPersonalExpenses: (personalAggResult.data ?? []).length,
      }

      return json({
        ok: true,
        expiresAt: verified.expiresAt,
        stats,
        users,
        disputes,
        recentFriendTransactions: friendTransactions.slice(0, 50),
        recentGroupTransactions: groupTransactions,
        auditLogs: auditLogsResult.error ? [] : auditLogsResult.data ?? [],
        auditTableReady: !auditLogsResult.error,
      })
    }

    // ----------------------------------------------------------------
    // 3. Detailed User Inspection
    // ----------------------------------------------------------------
    if (action === 'user_detail') {
      const userId = payload.userId
      if (!isUuid(userId)) return json({ error: 'Invalid user ID' }, 400)

      const [
        authRes,
        profileRes,
        friendTxRes,
        membershipsRes,
        rateLimitsRes,
        notificationsRes,
      ] = await Promise.all([
        supabaseAdmin.auth.admin.getUserById(userId),
        supabaseAdmin.from('profiles').select('*').eq('id', userId).maybeSingle(),
        supabaseAdmin
          .from('friend_transactions')
          .select('id, created_by, payer_id, payee_id, amount, remaining_amount, reason, category, status, created_at, updated_at')
          .or(`payer_id.eq.${userId},payee_id.eq.${userId}`)
          .order('updated_at', { ascending: false })
          .limit(30),
        supabaseAdmin
          .from('group_fund_members')
          .select('fund_id, role, group_funds(id, name)')
          .eq('user_id', userId),
        supabaseAdmin
          .from('outbound_rate_limits')
          .select('channel, window_start, sent_count')
          .eq('user_id', userId)
          .order('window_start', { ascending: false })
          .limit(20),
        supabaseAdmin
          .from('notifications')
          .select('id, title, body, read, created_at')
          .eq('user_id', userId)
          .order('created_at', { ascending: false })
          .limit(15),
      ])

      if (authRes.error && !profileRes.data) {
        return json({ error: 'User not found' }, 404)
      }

      const relatedIds = new Set<string>()
      for (const tx of friendTxRes.data ?? []) {
        relatedIds.add(tx.payer_id)
        relatedIds.add(tx.payee_id)
      }
      const { data: relatedProfiles } = relatedIds.size
        ? await supabaseAdmin
            .from('profiles')
            .select('id, full_name, email')
            .in('id', Array.from(relatedIds))
        : { data: [] }

      const nameMap = new Map((relatedProfiles ?? []).map((p) => [p.id, p.full_name || p.email]))

      let toReceive = 0
      let toPay = 0
      for (const tx of friendTxRes.data ?? []) {
        if (tx.status === 'pending' || tx.status === 'partially_paid') {
          if (tx.payer_id === userId) toReceive += Number(tx.remaining_amount || 0)
          if (tx.payee_id === userId) toPay += Number(tx.remaining_amount || 0)
        }
      }

      const authUser = authRes.data?.user
      const bannedUntil = authUser?.banned_until ?? null
      const authBanned = Boolean(bannedUntil && new Date(bannedUntil).getTime() > Date.now())

      return json({
        ok: true,
        user: {
          id: userId,
          email: profileRes.data?.email || authUser?.email || '',
          full_name: profileRes.data?.full_name || '',
          phone: profileRes.data?.phone ?? null,
          upi_id: profileRes.data?.upi_id ?? null,
          avatar_url: profileRes.data?.avatar_url ?? null,
          created_at: profileRes.data?.created_at || authUser?.created_at || '',
          last_sign_in_at: authUser?.last_sign_in_at ?? null,
          email_confirmed_at: authUser?.email_confirmed_at ?? null,
          banned_until: bannedUntil,
          is_suspended: Boolean(profileRes.data?.is_suspended) || authBanned,
          suspended_reason: profileRes.data?.suspended_reason ?? null,
          suspended_at: profileRes.data?.suspended_at ?? null,
        },
        balances: {
          to_receive: Number(toReceive.toFixed(2)),
          to_pay: Number(toPay.toFixed(2)),
        },
        friendTransactions: (friendTxRes.data ?? []).map((tx) => ({
          ...tx,
          payer_name: nameMap.get(tx.payer_id) || tx.payer_id.slice(0, 8),
          payee_name: nameMap.get(tx.payee_id) || tx.payee_id.slice(0, 8),
        })),
        groupMemberships: membershipsRes.data ?? [],
        rateLimits: rateLimitsRes.data ?? [],
        notifications: notificationsRes.data ?? [],
      })
    }

    // ----------------------------------------------------------------
    // 4. Update Safe Profile Fields
    // ----------------------------------------------------------------
    if (action === 'update_profile') {
      const validated = validateProfileUpdateInput(payload)
      const { data: beforeProfile, error: readErr } = await supabaseAdmin
        .from('profiles')
        .select('id, full_name, phone, upi_id, email')
        .eq('id', validated.userId)
        .single()

      if (readErr || !beforeProfile) {
        return json({ error: 'Profile not found' }, 404)
      }

      const { data: afterProfile, error: updateErr } = await supabaseAdmin
        .from('profiles')
        .update({
          full_name: validated.full_name,
          phone: validated.phone,
          upi_id: validated.upi_id,
        })
        .eq('id', validated.userId)
        .select('id, full_name, phone, upi_id, email')
        .single()

      if (updateErr) throw updateErr

      await writeAuditLog(supabaseAdmin, {
        action: 'update_profile',
        target_user_id: validated.userId,
        target_table: 'profiles',
        target_id: validated.userId,
        reason: validated.reason,
        before_state: {
          full_name: beforeProfile.full_name,
          phone: beforeProfile.phone,
          upi_id: beforeProfile.upi_id,
        },
        after_state: {
          full_name: afterProfile.full_name,
          phone: afterProfile.phone,
          upi_id: afterProfile.upi_id,
        },
        ip_address: clientIp,
      })

      return json({ ok: true, profile: afterProfile })
    }

    // ----------------------------------------------------------------
    // 5. Suspend / Reactivate User (Read-only balance access + reason)
    // ----------------------------------------------------------------
    if (action === 'set_user_suspension') {
      const userId = payload.userId
      const suspended = payload.suspended
      if (!isUuid(userId) || typeof suspended !== 'boolean') {
        return json({ error: 'Invalid suspension request' }, 400)
      }
      const reason = validateReason(payload.reason)

      const [{ data: beforeProfile, error: profileReadErr }, { data: existingAuth, error: getErr }] =
        await Promise.all([
          supabaseAdmin
            .from('profiles')
            .select('id, is_suspended, suspended_reason, suspended_at')
            .eq('id', userId)
            .maybeSingle(),
          supabaseAdmin.auth.admin.getUserById(userId),
        ])

      if (profileReadErr) {
        if (profileReadErr.message.includes('is_suspended')) {
          return json(
            { error: 'Suspension columns missing. Apply migration 20261213000001_user_suspension_enforcement.sql first.' },
            500
          )
        }
        throw profileReadErr
      }
      if (!beforeProfile && (getErr || !existingAuth.user)) {
        return json({ error: 'User not found' }, 404)
      }

      // Ensure auth-level login is not blocked so the suspended user can still view balances
      if (existingAuth?.user?.banned_until) {
        const { error: unbanErr } = await supabaseAdmin.auth.admin.updateUserById(userId, {
          ban_duration: 'none',
        })
        if (unbanErr) throw unbanErr
      }

      const nowIso = new Date().toISOString()
      const { data: updatedProfile, error: updateErr } = await supabaseAdmin
        .from('profiles')
        .update({
          is_suspended: suspended,
          suspended_reason: suspended ? reason : null,
          suspended_at: suspended ? nowIso : null,
        })
        .eq('id', userId)
        .select('id, is_suspended, suspended_reason, suspended_at')
        .single()

      if (updateErr) throw updateErr

      await writeAuditLog(supabaseAdmin, {
        action: suspended ? 'suspend_user' : 'unsuspend_user',
        target_user_id: userId,
        target_table: 'profiles',
        target_id: userId,
        reason,
        before_state: {
          is_suspended: beforeProfile?.is_suspended ?? false,
          suspended_reason: beforeProfile?.suspended_reason ?? null,
        },
        after_state: {
          is_suspended: updatedProfile.is_suspended,
          suspended_reason: updatedProfile.suspended_reason,
        },
        ip_address: clientIp,
      })

      return json({
        ok: true,
        is_suspended: updatedProfile.is_suspended,
        suspended_reason: updatedProfile.suspended_reason,
        suspended_at: updatedProfile.suspended_at,
        banned_until: null,
      })
    }

    // ----------------------------------------------------------------
    // 6. Resolve Disputed Friend Transaction
    // ----------------------------------------------------------------
    if (action === 'resolve_dispute') {
      const validated = validateDisputeResolutionInput(payload)
      const { data: beforeTx, error: txErr } = await supabaseAdmin
        .from('friend_transactions')
        .select('id, payer_id, payee_id, amount, remaining_amount, status')
        .eq('id', validated.transactionId)
        .single()

      if (txErr || !beforeTx) {
        return json({ error: 'Transaction not found' }, 404)
      }
      if (beforeTx.status !== 'disputed') {
        return json({ error: 'Only disputed transactions can be mediated here' }, 400)
      }

      const nextValues =
        validated.resolution === 'settled'
          ? { status: 'settled', remaining_amount: 0, updated_at: new Date().toISOString() }
          : { status: 'pending', updated_at: new Date().toISOString() }

      const { data: afterTx, error: updateErr } = await supabaseAdmin
        .from('friend_transactions')
        .update(nextValues)
        .eq('id', validated.transactionId)
        .select('id, payer_id, payee_id, amount, remaining_amount, status')
        .single()

      if (updateErr) throw updateErr

      await writeAuditLog(supabaseAdmin, {
        action: 'resolve_dispute',
        target_table: 'friend_transactions',
        target_id: validated.transactionId,
        reason: validated.reason,
        before_state: { status: beforeTx.status, remaining_amount: beforeTx.remaining_amount },
        after_state: { status: afterTx.status, remaining_amount: afterTx.remaining_amount },
        ip_address: clientIp,
      })

      return json({ ok: true, transaction: afterTx })
    }

    // ----------------------------------------------------------------
    // 7. Reset User Outbound / AI Quotas
    // ----------------------------------------------------------------
    if (action === 'reset_quota') {
      const validated = validateQuotaResetInput(payload)
      let query = supabaseAdmin
        .from('outbound_rate_limits')
        .delete()
        .eq('user_id', validated.userId)

      if (validated.channel !== 'all') {
        query = query.eq('channel', validated.channel)
      }

      const { error: deleteErr } = await query
      if (deleteErr) throw deleteErr

      await writeAuditLog(supabaseAdmin, {
        action: 'reset_quota',
        target_user_id: validated.userId,
        target_table: 'outbound_rate_limits',
        reason: validated.reason,
        after_state: { channel: validated.channel },
        ip_address: clientIp,
      })

      return json({ ok: true })
    }

    // ----------------------------------------------------------------
    // 8. Send In-App Support Notification
    // ----------------------------------------------------------------
    if (action === 'send_notification') {
      const validated = validateAdminNotificationInput(payload)
      const { error: insertErr } = await supabaseAdmin.from('notifications').insert({
        user_id: validated.userId,
        title: validated.title,
        body: validated.body,
        type: 'transaction',
        read: false,
        action_url: '/updates',
      })
      if (insertErr) throw insertErr

      await writeAuditLog(supabaseAdmin, {
        action: 'send_notification',
        target_user_id: validated.userId,
        target_table: 'notifications',
        reason: validated.reason,
        after_state: { title: validated.title, body: validated.body },
        ip_address: clientIp,
      })

      return json({ ok: true })
    }

    return json({ error: 'Unknown admin action' }, 400)
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Admin request failed'
    const isValidation =
      /Invalid|must be|Enter a valid|Provide a short|Choose whether/.test(message)
    return json({ error: message }, isValidation ? 400 : 500)
  }
})
