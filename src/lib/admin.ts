import { FunctionsFetchError, FunctionsHttpError, FunctionsRelayError } from '@supabase/supabase-js'
import { supabase } from './supabase'

const ADMIN_TOKEN_STORAGE_KEY = 'hk_admin_session_token'

export type AdminStats = {
  totalUsers: number
  active7d: number
  suspendedUsers: number
  totalFriendTransactions: number
  pendingFriendTransactions: number
  disputedTransactions: number
  totalGroupFunds: number
  totalPersonalExpenses: number
}

export type AdminUserSummary = {
  id: string
  full_name: string
  email: string
  phone: string | null
  upi_id: string | null
  avatar_url: string | null
  created_at: string
  last_sign_in_at: string | null
  last_activity_at: string | null
  email_confirmed: boolean
  is_suspended: boolean
  banned_until: string | null
  friend_tx_count: number
  disputed_count: number
  personal_expense_count: number
  group_fund_count: number
  hourly_quotas: Record<string, number>
}

export type AdminFriendTx = {
  id: string
  created_by: string
  payer_id: string
  payee_id: string
  payer_name: string
  payee_name: string
  creator_name?: string
  amount: number
  remaining_amount: number
  reason: string | null
  category: string | null
  status: string
  created_at: string
  updated_at: string
}

export type AdminGroupTx = {
  id: string
  fund_id: string
  fund_name: string
  type: string
  amount: number
  reason: string | null
  category: string | null
  payment_mode: string | null
  added_by: string
  actor_name: string
  created_at: string
}

export type AdminAuditLog = {
  id: string
  action: string
  target_user_id: string | null
  target_table: string | null
  target_id: string | null
  reason: string | null
  before_state: Record<string, unknown> | null
  after_state: Record<string, unknown> | null
  ip_address: string | null
  created_at: string
}

export type AdminOverviewResponse = {
  ok: true
  expiresAt: string
  stats: AdminStats
  users: AdminUserSummary[]
  disputes: AdminFriendTx[]
  recentFriendTransactions: AdminFriendTx[]
  recentGroupTransactions: AdminGroupTx[]
  auditLogs: AdminAuditLog[]
  auditTableReady: boolean
}

export type AdminUserDetailResponse = {
  ok: true
  user: {
    id: string
    email: string
    full_name: string
    phone: string | null
    upi_id: string | null
    avatar_url: string | null
    created_at: string
    last_sign_in_at: string | null
    email_confirmed_at: string | null
    banned_until: string | null
    is_suspended: boolean
  }
  balances: {
    to_receive: number
    to_pay: number
  }
  friendTransactions: AdminFriendTx[]
  groupMemberships: Array<{
    fund_id: string
    role: string
    group_funds: { id: string; name: string } | null
  }>
  rateLimits: Array<{
    channel: string
    window_start: string
    sent_count: number
  }>
  notifications: Array<{
    id: string
    title: string
    body: string
    read: boolean
    created_at: string
  }>
}

export class AdminAuthError extends Error {}

export function getStoredAdminToken(): string | null {
  try {
    return sessionStorage.getItem(ADMIN_TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

export function setStoredAdminToken(token: string | null) {
  try {
    if (token) {
      sessionStorage.setItem(ADMIN_TOKEN_STORAGE_KEY, token)
    } else {
      sessionStorage.removeItem(ADMIN_TOKEN_STORAGE_KEY)
    }
  } catch {
    // Ignore storage unavailability
  }
}

async function invokeAdmin<T>(body: Record<string, unknown>, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {}
  if (token) headers['x-admin-token'] = token

  const { data, error } = await supabase.functions.invoke('admin-console', {
    body,
    headers,
  })

  if (error instanceof FunctionsHttpError) {
    const response = error.context as Response
    const parsed = await response.json().catch(() => null)
    const msg =
      typeof parsed?.error === 'string'
        ? parsed.error
        : `Admin request failed (HTTP ${response.status})`

    if (response.status === 401) {
      throw new AdminAuthError(msg)
    }
    if (response.status === 404) {
      throw new Error('The admin-console Edge Function is not deployed in Supabase yet.')
    }
    throw new Error(msg)
  }

  if (error instanceof FunctionsFetchError || error instanceof FunctionsRelayError) {
    throw new Error('Could not reach the admin-console service. Check your connection and Supabase deployment.')
  }

  if (error) throw error
  return data as T
}

export async function loginAdmin(password: string): Promise<{ token: string; expiresAt: string }> {
  const data = await invokeAdmin<{ ok: boolean; token: string; expiresAt: string }>({
    action: 'login',
    password,
  })
  setStoredAdminToken(data.token)
  return { token: data.token, expiresAt: data.expiresAt }
}

export async function verifyAdminSession(token: string): Promise<{ expiresAt: string }> {
  return invokeAdmin<{ ok: boolean; expiresAt: string }>({ action: 'verify' }, token)
}

export async function fetchAdminOverview(token: string): Promise<AdminOverviewResponse> {
  return invokeAdmin<AdminOverviewResponse>({ action: 'overview' }, token)
}

export async function fetchAdminUserDetail(token: string, userId: string): Promise<AdminUserDetailResponse> {
  return invokeAdmin<AdminUserDetailResponse>({ action: 'user_detail', userId }, token)
}

export async function adminUpdateProfile(
  token: string,
  payload: {
    userId: string
    full_name: string
    phone: string
    upi_id: string
    reason: string
  }
) {
  return invokeAdmin<{ ok: true }>({ action: 'update_profile', ...payload }, token)
}

export async function adminSetUserSuspension(
  token: string,
  payload: { userId: string; suspended: boolean; reason: string }
) {
  return invokeAdmin<{ ok: true; is_suspended: boolean; banned_until: string | null }>(
    { action: 'set_user_suspension', ...payload },
    token
  )
}

export async function adminResolveDispute(
  token: string,
  payload: { transactionId: string; resolution: 'pending' | 'settled'; reason: string }
) {
  return invokeAdmin<{ ok: true }>({ action: 'resolve_dispute', ...payload }, token)
}

export async function adminResetQuota(
  token: string,
  payload: {
    userId: string
    channel: 'all' | 'notification' | 'reminder' | 'ocr' | 'transaction_draft'
    reason: string
  }
) {
  return invokeAdmin<{ ok: true }>({ action: 'reset_quota', ...payload }, token)
}

export async function adminSendNotification(
  token: string,
  payload: { userId: string; title: string; body: string; reason: string }
) {
  return invokeAdmin<{ ok: true }>({ action: 'send_notification', ...payload }, token)
}
