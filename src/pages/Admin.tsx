import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Eye,
  EyeOff,
  FileClock,
  IndianRupee,
  Lock,
  LogOut,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react'
import Avatar from '../components/Avatar'
import Badge from '../components/Badge'
import Button from '../components/Button'
import Card from '../components/card'
import EmptyState from '../components/EmptyState'
import { Input, Select, Textarea } from '../components/FormControls'
import LoadingState from '../components/LoadingState'
import StatusMessage from '../components/StatusMessage'
import {
  AdminAuthError,
  type AdminOverviewResponse,
  type AdminUserDetailResponse,
  adminResetQuota,
  adminResolveDispute,
  adminSendNotification,
  adminSetUserSuspension,
  adminUpdateProfile,
  fetchAdminOverview,
  fetchAdminUserDetail,
  getStoredAdminToken,
  loginAdmin,
  setStoredAdminToken,
  verifyAdminSession,
} from '../lib/admin'

type AdminTab = 'users' | 'activity' | 'audit'
type UserFilter = 'all' | 'active' | 'suspended' | 'unverified'

function formatDateTime(value: string | null | undefined): string {
  if (!value) return 'Never'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return 'Unknown'
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function formatInr(value: number | string | null | undefined): string {
  const num = Number(value ?? 0)
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`
}

function txStatusTone(status: string): 'neutral' | 'success' | 'error' | 'pending' {
  if (status === 'settled') return 'success'
  if (status === 'disputed') return 'error'
  if (status === 'pending' || status === 'pending_acceptance' || status === 'partially_paid') return 'pending'
  return 'neutral'
}

export default function Admin() {
  const [token, setToken] = useState<string | null>(() => getStoredAdminToken())
  const [checkingSession, setCheckingSession] = useState<boolean>(() => Boolean(getStoredAdminToken()))
  const [expiresAt, setExpiresAt] = useState<string | null>(null)

  // Password gate state
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loginLoading, setLoginLoading] = useState(false)
  const [loginError, setLoginError] = useState('')

  // Console state
  const [tab, setTab] = useState<AdminTab>('users')
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null)
  const [overviewLoading, setOverviewLoading] = useState(false)
  const [consoleError, setConsoleError] = useState('')
  const [consoleSuccess, setConsoleSuccess] = useState('')

  // Users filter + selection
  const [searchQuery, setSearchQuery] = useState('')
  const [userFilter, setUserFilter] = useState<UserFilter>('all')
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false)
  const [userDetail, setUserDetail] = useState<AdminUserDetailResponse | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)

  // Edit profile form
  const [editName, setEditName] = useState('')
  const [editPhone, setEditPhone] = useState('')
  const [editUpi, setEditUpi] = useState('')
  const [editReason, setEditReason] = useState('')
  const [savingProfile, setSavingProfile] = useState(false)

  // Suspension / Quota / Notification controls
  const [actionReason, setActionReason] = useState('')
  const [quotaChannel, setQuotaChannel] = useState<'all' | 'notification' | 'reminder' | 'ocr' | 'transaction_draft'>('all')
  const [actionBusy, setActionBusy] = useState(false)
  const [notifyTitle, setNotifyTitle] = useState('')
  const [notifyBody, setNotifyBody] = useState('')
  const [notifyReason, setNotifyReason] = useState('')
  const [sendingNotice, setSendingNotice] = useState(false)

  // Dispute mediation state
  const [disputeReasons, setDisputeReasons] = useState<Record<string, string>>({})
  const [resolvingTxId, setResolvingTxId] = useState<string | null>(null)

  const handleLock = useCallback((message = '') => {
    setStoredAdminToken(null)
    setToken(null)
    setExpiresAt(null)
    setOverview(null)
    setUserDetail(null)
    setSelectedUserId(null)
    setMobileDetailOpen(false)
    if (message) setLoginError(message)
  }, [])

  const loadOverview = useCallback(
    async (activeToken: string) => {
      setOverviewLoading(true)
      setConsoleError('')
      try {
        const data = await fetchAdminOverview(activeToken)
        setOverview(data)
        setExpiresAt(data.expiresAt)
        setSelectedUserId((prev) => {
          if (prev && data.users.some((u) => u.id === prev)) return prev
          return data.users[0]?.id ?? null
        })
      } catch (err) {
        if (err instanceof AdminAuthError) {
          handleLock(err.message)
          return
        }
        setConsoleError(err instanceof Error ? err.message : 'Could not load admin overview')
      } finally {
        setOverviewLoading(false)
      }
    },
    [handleLock]
  )

  const loadUserDetail = useCallback(
    async (activeToken: string, userId: string) => {
      setDetailLoading(true)
      try {
        const detail = await fetchAdminUserDetail(activeToken, userId)
        setUserDetail(detail)
        setEditName(detail.user.full_name || '')
        setEditPhone(detail.user.phone || '')
        setEditUpi(detail.user.upi_id || '')
        setEditReason('')
        setActionReason('')
      } catch (err) {
        if (err instanceof AdminAuthError) {
          handleLock(err.message)
          return
        }
        setConsoleError(err instanceof Error ? err.message : 'Could not load user details')
      } finally {
        setDetailLoading(false)
      }
    },
    [handleLock]
  )

  // Verify stored token on mount
  useEffect(() => {
    if (!token) {
      setCheckingSession(false)
      return
    }
    let cancelled = false
    verifyAdminSession(token)
      .then((res) => {
        if (cancelled) return
        setExpiresAt(res.expiresAt)
        setCheckingSession(false)
        void loadOverview(token)
      })
      .catch(() => {
        if (cancelled) return
        setCheckingSession(false)
        handleLock('Admin session expired. Enter password to unlock.')
      })
    return () => {
      cancelled = true
    }
  }, [token, handleLock, loadOverview])

  useEffect(() => {
    if (token && selectedUserId && !checkingSession) {
      void loadUserDetail(token, selectedUserId)
    }
  }, [token, selectedUserId, checkingSession, loadUserDetail])

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoginError('')
    setLoginLoading(true)
    try {
      const res = await loginAdmin(password)
      setPassword('')
      setExpiresAt(res.expiresAt)
      setToken(res.token)
      await loadOverview(res.token)
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Could not verify admin password')
    } finally {
      setLoginLoading(false)
    }
  }

  const filteredUsers = useMemo(() => {
    const list = overview?.users ?? []
    const q = searchQuery.trim().toLowerCase()
    return list.filter((u) => {
      if (userFilter === 'active' && u.is_suspended) return false
      if (userFilter === 'suspended' && !u.is_suspended) return false
      if (userFilter === 'unverified' && u.email_confirmed) return false
      if (!q) return true
      return (
        u.full_name.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        (u.phone || '').toLowerCase().includes(q) ||
        (u.upi_id || '').toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q)
      )
    })
  }, [overview?.users, searchQuery, userFilter])

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!token || !userDetail) return
    setConsoleError('')
    setConsoleSuccess('')
    setSavingProfile(true)
    try {
      await adminUpdateProfile(token, {
        userId: userDetail.user.id,
        full_name: editName,
        phone: editPhone,
        upi_id: editUpi,
        reason: editReason,
      })
      setConsoleSuccess(`Updated profile for ${editName.trim()}`)
      setEditReason('')
      await Promise.all([loadOverview(token), loadUserDetail(token, userDetail.user.id)])
    } catch (err) {
      if (err instanceof AdminAuthError) {
        handleLock(err.message)
        return
      }
      setConsoleError(err instanceof Error ? err.message : 'Failed to update profile')
    } finally {
      setSavingProfile(false)
    }
  }

  const handleToggleSuspension = async (suspend: boolean) => {
    if (!token || !userDetail) return
    setConsoleError('')
    setConsoleSuccess('')
    setActionBusy(true)
    try {
      await adminSetUserSuspension(token, {
        userId: userDetail.user.id,
        suspended: suspend,
        reason: actionReason,
      })
      setConsoleSuccess(
        suspend
          ? `Suspended ${userDetail.user.full_name || userDetail.user.email}`
          : `Reactivated ${userDetail.user.full_name || userDetail.user.email}`
      )
      setActionReason('')
      await Promise.all([loadOverview(token), loadUserDetail(token, userDetail.user.id)])
    } catch (err) {
      if (err instanceof AdminAuthError) {
        handleLock(err.message)
        return
      }
      setConsoleError(err instanceof Error ? err.message : 'Could not update user suspension')
    } finally {
      setActionBusy(false)
    }
  }

  const handleResetQuota = async () => {
    if (!token || !userDetail) return
    setConsoleError('')
    setConsoleSuccess('')
    setActionBusy(true)
    try {
      await adminResetQuota(token, {
        userId: userDetail.user.id,
        channel: quotaChannel,
        reason: actionReason,
      })
      setConsoleSuccess(`Reset ${quotaChannel} quota for ${userDetail.user.full_name || userDetail.user.email}`)
      setActionReason('')
      await Promise.all([loadOverview(token), loadUserDetail(token, userDetail.user.id)])
    } catch (err) {
      if (err instanceof AdminAuthError) {
        handleLock(err.message)
        return
      }
      setConsoleError(err instanceof Error ? err.message : 'Could not reset quota')
    } finally {
      setActionBusy(false)
    }
  }

  const handleSendNotification = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!token || !userDetail) return
    setConsoleError('')
    setConsoleSuccess('')
    setSendingNotice(true)
    try {
      await adminSendNotification(token, {
        userId: userDetail.user.id,
        title: notifyTitle,
        body: notifyBody,
        reason: notifyReason,
      })
      setConsoleSuccess(`Sent notification to ${userDetail.user.full_name || userDetail.user.email}`)
      setNotifyTitle('')
      setNotifyBody('')
      setNotifyReason('')
      await Promise.all([loadOverview(token), loadUserDetail(token, userDetail.user.id)])
    } catch (err) {
      if (err instanceof AdminAuthError) {
        handleLock(err.message)
        return
      }
      setConsoleError(err instanceof Error ? err.message : 'Could not send notification')
    } finally {
      setSendingNotice(false)
    }
  }

  const handleResolveDispute = async (transactionId: string, resolution: 'pending' | 'settled') => {
    if (!token) return
    setConsoleError('')
    setConsoleSuccess('')
    setResolvingTxId(transactionId)
    try {
      await adminResolveDispute(token, {
        transactionId,
        resolution,
        reason: disputeReasons[transactionId] || '',
      })
      setConsoleSuccess(
        resolution === 'settled'
          ? 'Disputed transaction marked settled'
          : 'Disputed transaction restored to pending'
      )
      setDisputeReasons((prev) => ({ ...prev, [transactionId]: '' }))
      await loadOverview(token)
    } catch (err) {
      if (err instanceof AdminAuthError) {
        handleLock(err.message)
        return
      }
      setConsoleError(err instanceof Error ? err.message : 'Could not resolve dispute')
    } finally {
      setResolvingTxId(null)
    }
  }

  // =========================================================================
  // LOCKED VIEW (Password Gate)
  // =========================================================================
  if (checkingSession) {
    return (
      <div className="auth-page">
        <div className="auth-container">
          <LoadingState label="Checking admin session" />
        </div>
      </div>
    )
  }

  if (!token) {
    return (
      <div className="auth-page">
        <div className="auth-container">
          <Link to="/" className="auth-brand">
            <span className="navigation-brand-icon">
              <IndianRupee size={21} aria-hidden="true" />
            </span>
            Hisab Kitab
          </Link>

          <Card className="auth-card">
            <div className="flex items-center gap-2 mb-3">
              <Badge tone="pending">
                <ShieldCheck size={13} aria-hidden="true" />
                Restricted Route
              </Badge>
            </div>
            <h1>Admin Console</h1>
            <p className="auth-description">
              Enter the server-configured admin password to inspect users, live activity, disputes, and audit logs.
            </p>

            <form onSubmit={handleUnlock}>
              {loginError && <StatusMessage>{loginError}</StatusMessage>}

              <div className="auth-field">
                <label htmlFor="admin-password">Admin password</label>
                <div className="relative">
                  <Lock size={18} className="auth-field-icon" aria-hidden="true" />
                  <Input
                    id="admin-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter admin password"
                    className="pl-11 pr-12"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="password-toggle"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    aria-pressed={showPassword}
                  >
                    {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <Button type="submit" loading={loginLoading} className="w-full">
                {loginLoading ? 'Verifying...' : 'Unlock Admin Console'}
              </Button>
            </form>
          </Card>

          <p className="text-sm text-text-muted flex items-center justify-center gap-2 mt-5 text-center">
            <ShieldAlert size={16} className="text-primary shrink-0" aria-hidden="true" />
            Verified server-side with rate-limited attempts &amp; audit logging.
          </p>

          <Link to="/" className="auth-back">
            <ArrowLeft size={16} className="mr-1.5" aria-hidden="true" />
            Back to Hisab Kitab
          </Link>
        </div>
      </div>
    )
  }

  // =========================================================================
  // UNLOCKED ADMIN CONSOLE
  // =========================================================================
  const stats = overview?.stats

  return (
    <div className="admin-console min-h-screen bg-bg-soft pb-[calc(24px+env(safe-area-inset-bottom))]">
      {/* Top Bar */}
      <header className="border-b border-border bg-bg sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2.5 sm:py-3 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <span className="navigation-brand-icon">
              <IndianRupee size={20} aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-bold text-sm sm:text-base">Hisab Kitab</span>
                <Badge tone="pending">Admin</Badge>
              </div>
              <p className="text-[11px] sm:text-xs text-text-muted truncate">
                {expiresAt ? `Until ${formatDateTime(expiresAt)}` : 'Authenticated admin session'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <Button
              variant="secondary"
              className="hk-button-sm"
              aria-label="Refresh admin data"
              onClick={() => {
                if (token) void loadOverview(token)
                if (token && selectedUserId) void loadUserDetail(token, selectedUserId)
              }}
              disabled={overviewLoading}
            >
              <RefreshCw size={15} className={overviewLoading ? 'animate-spin' : ''} aria-hidden="true" />
              <span className="hidden sm:inline">Refresh</span>
            </Button>
            <Link to="/" className="hk-button hk-button-ghost hk-button-sm">
              <ArrowLeft size={15} aria-hidden="true" />
              <span>App</span>
            </Link>
            <Button
              variant="danger"
              className="hk-button-sm"
              onClick={() => handleLock()}
            >
              <LogOut size={15} aria-hidden="true" />
              <span>Lock</span>
            </Button>
          </div>
        </div>
      </header>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 space-y-5 sm:space-y-6">
        {consoleError && <StatusMessage tone="error">{consoleError}</StatusMessage>}
        {consoleSuccess && <StatusMessage tone="success">{consoleSuccess}</StatusMessage>}
        {overview && !overview.auditTableReady && (
          <StatusMessage tone="info">
            Audit table <code>admin_audit_logs</code> is not applied yet. Run migration{' '}
            <code>supabase/migrations/20261213000000_admin_console.sql</code> to persist audit history and login lockouts.
          </StatusMessage>
        )}

        {/* KPI Cards */}
        <section aria-label="Platform summary" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <Card className="p-4">
            <p className="text-xs font-semibold text-text-muted">Total Users</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{stats?.totalUsers ?? '—'}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-semibold text-text-muted">Active (7d)</p>
            <p className="text-2xl font-bold mt-1 text-receive tabular-nums">{stats?.active7d ?? '—'}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-semibold text-text-muted">Suspended</p>
            <p className="text-2xl font-bold mt-1 text-owe tabular-nums">{stats?.suspendedUsers ?? '—'}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-semibold text-text-muted">Disputed Txns</p>
            <p className="text-2xl font-bold mt-1 text-owe tabular-nums">{stats?.disputedTransactions ?? '—'}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-semibold text-text-muted">Pending Friend Txns</p>
            <p className="text-2xl font-bold mt-1 text-pending tabular-nums">{stats?.pendingFriendTransactions ?? '—'}</p>
          </Card>
          <Card className="p-4">
            <p className="text-xs font-semibold text-text-muted">Group Funds</p>
            <p className="text-2xl font-bold mt-1 tabular-nums">{stats?.totalGroupFunds ?? '—'}</p>
          </Card>
        </section>

        {/* Tab Bar */}
        <div
          className="flex items-center gap-2 overflow-x-auto border-b border-border pb-3 -mx-4 px-4 sm:mx-0 sm:px-0"
          role="tablist"
          aria-label="Admin sections"
        >
          <Button
            variant={tab === 'users' ? 'primary' : 'secondary'}
            className="hk-button-sm shrink-0 whitespace-nowrap"
            role="tab"
            aria-selected={tab === 'users'}
            onClick={() => setTab('users')}
          >
            <Users size={15} aria-hidden="true" />
            Users ({overview?.users.length ?? 0})
          </Button>
          <Button
            variant={tab === 'activity' ? 'primary' : 'secondary'}
            className="hk-button-sm shrink-0 whitespace-nowrap"
            role="tab"
            aria-selected={tab === 'activity'}
            onClick={() => {
              setTab('activity')
              setMobileDetailOpen(false)
            }}
          >
            <Activity size={15} aria-hidden="true" />
            Activity &amp; Disputes
            {(overview?.disputes.length ?? 0) > 0 && (
              <Badge tone="error">{overview?.disputes.length}</Badge>
            )}
          </Button>
          <Button
            variant={tab === 'audit' ? 'primary' : 'secondary'}
            className="hk-button-sm shrink-0 whitespace-nowrap"
            role="tab"
            aria-selected={tab === 'audit'}
            onClick={() => {
              setTab('audit')
              setMobileDetailOpen(false)
            }}
          >
            <FileClock size={15} aria-hidden="true" />
            Audit Log ({overview?.auditLogs.length ?? 0})
          </Button>
        </div>

        {overviewLoading && !overview ? (
          <LoadingState label="Loading admin console data" />
        ) : (
          <>
            {/* ============================================================
                TAB 1: USERS & MANAGEMENT
                ============================================================ */}
            {tab === 'users' && (
              <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-6 items-start">
                {/* User Directory */}
                <Card className={`p-4 sm:p-5 space-y-4 ${mobileDetailOpen ? 'hidden lg:block' : ''}`}>
                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className="relative flex-1">
                      <Search size={16} className="auth-field-icon" aria-hidden="true" />
                      <Input
                        aria-label="Search users"
                        placeholder="Search name, email, phone, UPI, or ID..."
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        className="pl-10"
                      />
                    </div>
                    <Select
                      aria-label="Filter user status"
                      value={userFilter}
                      onChange={(e) => setUserFilter(e.target.value as UserFilter)}
                      className="sm:w-44"
                    >
                      <option value="all">All users</option>
                      <option value="active">Active only</option>
                      <option value="suspended">Suspended</option>
                      <option value="unverified">Unverified email</option>
                    </Select>
                  </div>

                  {filteredUsers.length === 0 ? (
                    <EmptyState
                      icon={Users}
                      title="No matching users"
                      subtitle="Try clearing your search or changing the status filter."
                    />
                  ) : (
                    <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
                      {filteredUsers.map((u) => {
                        const selected = u.id === selectedUserId
                        const quotaTotal = Object.values(u.hourly_quotas).reduce((sum, n) => sum + n, 0)
                        return (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() => {
                              setSelectedUserId(u.id)
                              setMobileDetailOpen(true)
                              window.scrollTo({ top: 0, behavior: 'smooth' })
                            }}
                            className={`w-full text-left p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 sm:gap-3 transition-colors ${
                              selected ? 'bg-accent-soft/70' : 'bg-bg hover:bg-surface-muted'
                            }`}
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <Avatar name={u.full_name} src={u.avatar_url || undefined} />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-2 flex-wrap min-w-0">
                                    <span className="font-semibold text-sm truncate">{u.full_name}</span>
                                    {u.is_suspended ? (
                                      <Badge tone="error">Suspended</Badge>
                                    ) : u.email_confirmed ? (
                                      <Badge tone="success">Active</Badge>
                                    ) : (
                                      <Badge tone="pending">Unverified</Badge>
                                    )}
                                    {u.disputed_count > 0 && (
                                      <Badge tone="error">{u.disputed_count} disputed</Badge>
                                    )}
                                  </div>
                                  <ChevronRight size={16} className="text-text-muted shrink-0 lg:hidden" aria-hidden="true" />
                                </div>
                                <p className="text-xs text-text-muted truncate mt-0.5">{u.email || 'No email'}</p>
                                <p className="text-xs text-text-muted mt-1">
                                  Last active: {formatDateTime(u.last_activity_at)}
                                </p>
                              </div>
                            </div>

                            <div className="flex flex-wrap sm:block sm:text-right shrink-0 gap-x-3 gap-y-1 pl-12 sm:pl-0 text-xs text-text-muted sm:space-y-1 tabular-nums">
                              <p>{u.friend_tx_count} friend txns</p>
                              <p>{u.group_fund_count} funds · {u.personal_expense_count} exp</p>
                              {quotaTotal > 0 && <p className="text-pending font-semibold">{quotaTotal} calls/hr</p>}
                            </div>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </Card>

                {/* Selected User Inspector & Actions */}
                <Card className={`p-4 sm:p-5 space-y-5 ${!mobileDetailOpen ? 'hidden lg:block' : ''}`}>
                  <div className="lg:hidden -mt-1 -mx-1">
                    <Button
                      variant="ghost"
                      className="hk-button-sm px-2"
                      onClick={() => setMobileDetailOpen(false)}
                    >
                      <ArrowLeft size={16} aria-hidden="true" />
                      Back to users
                    </Button>
                  </div>
                  {!selectedUserId ? (
                    <EmptyState
                      icon={UserCheck}
                      title="Select a user"
                      subtitle="Choose any user on the left to inspect their activity, edit profile fields, or manage access."
                    />
                  ) : detailLoading || !userDetail ? (
                    <LoadingState label="Loading user details" />
                  ) : (
                    <>
                      {/* User Header */}
                      <div className="flex items-start justify-between gap-3 border-b border-border pb-4">
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar name={userDetail.user.full_name || userDetail.user.email} src={userDetail.user.avatar_url || undefined} />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h2 className="text-lg font-bold truncate">
                                {userDetail.user.full_name || 'Unnamed User'}
                              </h2>
                              {userDetail.user.is_suspended ? (
                                <Badge tone="error">Suspended</Badge>
                              ) : (
                                <Badge tone="success">Active</Badge>
                              )}
                            </div>
                            <p className="text-xs text-text-muted truncate">{userDetail.user.email}</p>
                            <p className="text-[11px] text-text-muted font-mono mt-0.5 truncate">{userDetail.user.id}</p>
                          </div>
                        </div>
                      </div>

                      {/* Account Telemetry & Balances */}
                      <div className="grid grid-cols-2 gap-3 text-sm">
                        <div className="p-3 rounded-xl bg-success-soft">
                          <p className="text-xs text-text-muted font-semibold">Friend To Receive</p>
                          <p className="text-lg font-bold text-receive tabular-nums mt-0.5">
                            {formatInr(userDetail.balances.to_receive)}
                          </p>
                        </div>
                        <div className="p-3 rounded-xl bg-error-soft">
                          <p className="text-xs text-text-muted font-semibold">Friend To Pay</p>
                          <p className="text-lg font-bold text-owe tabular-nums mt-0.5">
                            {formatInr(userDetail.balances.to_pay)}
                          </p>
                        </div>
                      </div>

                      <div className="text-xs text-text-muted grid grid-cols-1 sm:grid-cols-2 gap-2 bg-bg-soft p-3 rounded-xl border border-border">
                        <p><strong>Joined:</strong> {formatDateTime(userDetail.user.created_at)}</p>
                        <p><strong>Last Sign-In:</strong> {formatDateTime(userDetail.user.last_sign_in_at)}</p>
                        <p><strong>Email Verified:</strong> {userDetail.user.email_confirmed_at ? 'Yes' : 'No'}</p>
                        <p><strong>Group Funds:</strong> {userDetail.groupMemberships.length}</p>
                      </div>

                      {/* Safe Profile Editor */}
                      <form onSubmit={handleSaveProfile} className="space-y-3 border-t border-border pt-4">
                        <h3 className="text-sm font-bold">Edit Profile Details</h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div>
                            <label htmlFor="admin-edit-name" className="block text-xs font-semibold mb-1">Full name</label>
                            <Input
                              id="admin-edit-name"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              required
                            />
                          </div>
                          <div>
                            <label htmlFor="admin-edit-phone" className="block text-xs font-semibold mb-1">Phone</label>
                            <Input
                              id="admin-edit-phone"
                              value={editPhone}
                              onChange={(e) => setEditPhone(e.target.value)}
                              placeholder="+91 98765 43210"
                            />
                          </div>
                        </div>
                        <div>
                          <label htmlFor="admin-edit-upi" className="block text-xs font-semibold mb-1">UPI ID</label>
                          <Input
                            id="admin-edit-upi"
                            value={editUpi}
                            onChange={(e) => setEditUpi(e.target.value)}
                            placeholder="name@upi"
                          />
                        </div>
                        <div>
                          <label htmlFor="admin-edit-reason" className="block text-xs font-semibold mb-1">
                            Audit reason <span className="text-owe">*</span>
                          </label>
                          <Input
                            id="admin-edit-reason"
                            value={editReason}
                            onChange={(e) => setEditReason(e.target.value)}
                            placeholder="e.g. User requested UPI ID fix via support"
                            required
                          />
                        </div>
                        <Button type="submit" loading={savingProfile} className="hk-button-sm w-full sm:w-auto">
                          Save Profile Changes
                        </Button>
                      </form>

                      {/* Account Status & Quota Actions */}
                      <div className="space-y-3 border-t border-border pt-4">
                        <h3 className="text-sm font-bold">Account Access &amp; Quotas</h3>
                        <div>
                          <label htmlFor="admin-action-reason" className="block text-xs font-semibold mb-1">
                            Audit reason for suspension / quota reset <span className="text-owe">*</span>
                          </label>
                          <Input
                            id="admin-action-reason"
                            value={actionReason}
                            onChange={(e) => setActionReason(e.target.value)}
                            placeholder="Required reason logged to admin_audit_logs"
                          />
                        </div>

                        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2.5">
                          {userDetail.user.is_suspended ? (
                            <Button
                              variant="secondary"
                              className="hk-button-sm w-full sm:w-auto"
                              disabled={actionBusy}
                              onClick={() => void handleToggleSuspension(false)}
                            >
                              <UserCheck size={15} aria-hidden="true" />
                              Reactivate User
                            </Button>
                          ) : (
                            <Button
                              variant="danger"
                              className="hk-button-sm w-full sm:w-auto"
                              disabled={actionBusy}
                              onClick={() => void handleToggleSuspension(true)}
                            >
                              <UserX size={15} aria-hidden="true" />
                              Suspend User
                            </Button>
                          )}

                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 sm:ml-auto">
                            <Select
                              aria-label="Quota channel to reset"
                              value={quotaChannel}
                              onChange={(e) =>
                                setQuotaChannel(
                                  e.target.value as 'all' | 'notification' | 'reminder' | 'ocr' | 'transaction_draft'
                                )
                              }
                              className="sm:w-40"
                            >
                              <option value="all">All quotas</option>
                              <option value="transaction_draft">AI Draft</option>
                              <option value="ocr">OCR Receipt</option>
                              <option value="reminder">Email Reminder</option>
                              <option value="notification">Push Notice</option>
                            </Select>
                            <Button
                              variant="secondary"
                              className="hk-button-sm w-full sm:w-auto shrink-0"
                              disabled={actionBusy}
                              onClick={() => void handleResetQuota()}
                            >
                              Reset Quota
                            </Button>
                          </div>
                        </div>

                        {userDetail.rateLimits.length > 0 && (
                          <div className="text-xs bg-bg-soft p-2.5 rounded-xl border border-border space-y-1.5">
                            <p className="font-semibold text-text-muted">Recent Hourly Quota Usage</p>
                            {userDetail.rateLimits.slice(0, 5).map((rl, idx) => (
                              <div key={`${rl.channel}-${rl.window_start}-${idx}`} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
                                <span className="font-medium">{rl.channel}</span>
                                <span className="tabular-nums text-text-muted">
                                  {rl.sent_count} calls · {formatDateTime(rl.window_start)}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {/* Send Support Notification */}
                      <form onSubmit={handleSendNotification} className="space-y-3 border-t border-border pt-4">
                        <h3 className="text-sm font-bold">Send In-App Support Notice</h3>
                        <Input
                          aria-label="Notification title"
                          placeholder="Title (e.g. Support update)"
                          value={notifyTitle}
                          onChange={(e) => setNotifyTitle(e.target.value)}
                          required
                        />
                        <Textarea
                          aria-label="Notification message"
                          placeholder="Message shown in the user's Updates feed"
                          value={notifyBody}
                          onChange={(e) => setNotifyBody(e.target.value)}
                          className="min-h-20"
                          required
                        />
                        <Input
                          aria-label="Notification audit reason"
                          placeholder="Audit reason (e.g. Follow-up on disputed expense)"
                          value={notifyReason}
                          onChange={(e) => setNotifyReason(e.target.value)}
                          required
                        />
                        <Button type="submit" variant="secondary" loading={sendingNotice} className="hk-button-sm w-full sm:w-auto">
                          <Send size={14} aria-hidden="true" />
                          Send Notice
                        </Button>
                      </form>

                      {/* User Recent Friend Activity */}
                      <div className="border-t border-border pt-4 space-y-2">
                        <h3 className="text-sm font-bold">Recent Friend Transactions ({userDetail.friendTransactions.length})</h3>
                        {userDetail.friendTransactions.length === 0 ? (
                          <p className="text-xs text-text-muted">No friend transactions recorded yet.</p>
                        ) : (
                          <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                            {userDetail.friendTransactions.slice(0, 10).map((tx) => (
                              <div key={tx.id} className="p-2.5 rounded-xl border border-border bg-bg-soft text-xs flex justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="font-semibold truncate">
                                    {tx.payer_name} → {tx.payee_name}
                                  </p>
                                  <p className="text-text-muted truncate">{tx.reason || tx.category || 'Expense'}</p>
                                  <div className="mt-1">
                                    <Badge tone={txStatusTone(tx.status)}>{tx.status}</Badge>
                                  </div>
                                </div>
                                <div className="text-right shrink-0 tabular-nums">
                                  <p className="font-bold">{formatInr(tx.amount)}</p>
                                  <p className="text-text-muted">rem {formatInr(tx.remaining_amount)}</p>
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </Card>
              </div>
            )}

            {/* ============================================================
                TAB 2: ACTIVITY & DISPUTES
                ============================================================ */}
            {tab === 'activity' && (
              <div className="space-y-6">
                {/* Disputes Queue */}
                <Card className="p-4 sm:p-5 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold flex items-center gap-2">
                        <AlertTriangle size={18} className="text-owe" aria-hidden="true" />
                        Disputed Transactions ({overview?.disputes.length ?? 0})
                      </h2>
                      <p className="text-xs text-text-muted mt-0.5">
                        Resolve disputed friend transactions safely with a mandatory audit reason.
                      </p>
                    </div>
                  </div>

                  {!overview?.disputes.length ? (
                    <EmptyState
                      icon={CheckCircle2}
                      title="No active disputes"
                      subtitle="All friend transactions are clear of disputes right now."
                    />
                  ) : (
                    <div className="space-y-3">
                      {overview.disputes.map((tx) => (
                        <div key={tx.id} className="p-4 rounded-xl border border-border bg-bg-soft space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-bold text-sm">
                                  {tx.payer_name} ← {tx.payee_name}
                                </span>
                                <Badge tone="error">disputed</Badge>
                              </div>
                              <p className="text-xs text-text-muted mt-1">
                                {tx.reason || 'No description'} · Category: {tx.category || 'general'} · Updated {formatDateTime(tx.updated_at)}
                              </p>
                            </div>
                            <div className="text-right tabular-nums">
                              <p className="text-base font-bold">{formatInr(tx.amount)}</p>
                              <p className="text-xs text-text-muted">Remaining: {formatInr(tx.remaining_amount)}</p>
                            </div>
                          </div>

                          <div className="flex flex-col sm:flex-row gap-2">
                            <Input
                              aria-label={`Audit reason for transaction ${tx.id}`}
                              placeholder="Resolution reason (logged to audit trail)..."
                              value={disputeReasons[tx.id] || ''}
                              onChange={(e) =>
                                setDisputeReasons((prev) => ({ ...prev, [tx.id]: e.target.value }))
                              }
                            />
                            <div className="grid grid-cols-2 sm:flex gap-2 shrink-0">
                              <Button
                                variant="secondary"
                                className="hk-button-sm w-full sm:w-auto"
                                disabled={resolvingTxId === tx.id}
                                onClick={() => void handleResolveDispute(tx.id, 'pending')}
                              >
                                Restore Pending
                              </Button>
                              <Button
                                variant="primary"
                                className="hk-button-sm w-full sm:w-auto"
                                disabled={resolvingTxId === tx.id}
                                onClick={() => void handleResolveDispute(tx.id, 'settled')}
                              >
                                Mark Settled
                              </Button>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                {/* Live Activity Feeds */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  <Card className="p-4 sm:p-5 space-y-3">
                    <h2 className="text-base font-bold">Recent Friend Ledger Activity</h2>
                    {!overview?.recentFriendTransactions.length ? (
                      <p className="text-xs text-text-muted">No friend transactions found.</p>
                    ) : (
                      <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
                        {overview.recentFriendTransactions.slice(0, 20).map((tx) => (
                          <div key={tx.id} className="p-3 bg-bg flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold truncate">
                                {tx.payer_name} ↔ {tx.payee_name}
                              </p>
                              <p className="text-text-muted truncate">{tx.reason || tx.category || 'Transaction'}</p>
                              <div className="flex items-center gap-2 mt-1">
                                <Badge tone={txStatusTone(tx.status)}>{tx.status}</Badge>
                                <span className="text-text-muted">{formatDateTime(tx.updated_at)}</span>
                              </div>
                            </div>
                            <div className="text-right shrink-0 tabular-nums">
                              <p className="font-bold text-sm">{formatInr(tx.amount)}</p>
                              <p className="text-text-muted">rem {formatInr(tx.remaining_amount)}</p>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>

                  <Card className="p-4 sm:p-5 space-y-3">
                    <h2 className="text-base font-bold">Recent Group Fund Activity</h2>
                    {!overview?.recentGroupTransactions.length ? (
                      <p className="text-xs text-text-muted">No group fund transactions found.</p>
                    ) : (
                      <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
                        {overview.recentGroupTransactions.slice(0, 20).map((tx) => (
                          <div key={tx.id} className="p-3 bg-bg flex items-center justify-between gap-3 text-xs">
                            <div className="min-w-0">
                              <p className="font-semibold truncate">
                                {tx.fund_name} · {tx.actor_name}
                              </p>
                              <p className="text-text-muted truncate">{tx.reason || tx.category || 'Fund entry'}</p>
                              <div className="flex items-center gap-2 mt-1">
                                <Badge tone={tx.type === 'deposit' ? 'success' : 'neutral'}>
                                  {tx.type}
                                </Badge>
                                {tx.payment_mode && <Badge tone="neutral">{tx.payment_mode}</Badge>}
                                <span className="text-text-muted">{formatDateTime(tx.created_at)}</span>
                              </div>
                            </div>
                            <p className="font-bold text-sm shrink-0 tabular-nums">{formatInr(tx.amount)}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </Card>
                </div>
              </div>
            )}

            {/* ============================================================
                TAB 3: AUDIT LOG
                ============================================================ */}
            {tab === 'audit' && (
              <Card className="p-4 sm:p-5 space-y-4">
                <div>
                  <h2 className="text-base font-bold">Admin Audit Log</h2>
                  <p className="text-xs text-text-muted mt-0.5">
                    Every unlock attempt and administrative mutation is recorded server-side.
                  </p>
                </div>

                {!overview?.auditLogs.length ? (
                  <EmptyState
                    icon={FileClock}
                    title="No audit events yet"
                    subtitle="Admin logins and changes will appear here once recorded."
                  />
                ) : (
                  <div className="divide-y divide-border border border-border rounded-xl overflow-hidden">
                    {overview.auditLogs.map((log) => (
                      <div key={log.id} className="p-3.5 bg-bg text-xs space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge
                              tone={
                                log.action === 'login_failed' || log.action === 'suspend_user'
                                  ? 'error'
                                  : log.action === 'login_success' || log.action === 'unsuspend_user'
                                    ? 'success'
                                    : 'pending'
                              }
                            >
                              {log.action}
                            </Badge>
                            {log.target_table && (
                              <span className="font-mono text-text-muted">{log.target_table}</span>
                            )}
                          </div>
                          <span className="text-text-muted">
                            {formatDateTime(log.created_at)} · IP: {log.ip_address || 'unknown'}
                          </span>
                        </div>
                        {log.reason && <p className="text-sm">{log.reason}</p>}
                        {(log.before_state || log.after_state) && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 font-mono text-[11px] text-text-muted">
                            {log.before_state && (
                              <div className="p-2 rounded bg-bg-soft border border-border overflow-x-auto">
                                <span className="font-sans font-semibold block mb-0.5">Before</span>
                                {JSON.stringify(log.before_state)}
                              </div>
                            )}
                            {log.after_state && (
                              <div className="p-2 rounded bg-bg-soft border border-border overflow-x-auto">
                                <span className="font-sans font-semibold block mb-0.5">After</span>
                                {JSON.stringify(log.after_state)}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            )}
          </>
        )}
      </div>
    </div>
  )
}
