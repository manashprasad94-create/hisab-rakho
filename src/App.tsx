import AppNavigation from './components/AppNavigation'
import { mobileTabPaths } from './lib/navigation'
import PageHeader from './components/PageHeader'
import StatusMessage from './components/StatusMessage'
import LoadingState from './components/LoadingState'
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import type { TouchEvent } from 'react'
import { BrowserRouter, Routes, Route, Navigate, useNavigate, useLocation, Link } from 'react-router-dom'
import { getFriendBalanceTotals } from './lib/transactions'
import { registerPushNotifications } from './lib/firebase'
import { Wallet, Plus, ArrowDownLeft, ArrowUpRight, ChevronRight } from 'lucide-react'

import Card from './components/card'
import Button from './components/Button'
import EmptyState from './components/EmptyState'
import { supabase } from './lib/supabase'
import { useAuthStore } from './store/authStore'
import Signup from './pages/auth/Signup'
import Login from './pages/auth/Login'
import ForgotPassword from './pages/auth/ForgotPassword'
import ResetPassword from './pages/auth/ResetPassword'
import LandingPage from './pages/LandingPage'
import Friends from './pages/Friends'
import AddTransaction from './pages/AddTransaction'
import FriendDetail from './pages/FriendDetail'
import Profile from './pages/Profile'
import Expenses from './pages/Expenses'
import AddExpense from './pages/AddExpense'
import BalanceBreakdown from './pages/BalanceBreakdown'
import PersonalNotes from './pages/PersonalNotes'
import GroupFundsList from './pages/GroupFundsList'
import GroupFund from './pages/GroupFund'
import AddFundExpense from './pages/AddFundExpense'
import DepositFund from './pages/DepositFund'
import GroupFundHistory from './pages/GroupFundHistory'
import FundMembers from './pages/FundMembers'
import { PiggyBank } from 'lucide-react'
import ShareTarget from './pages/ShareTarget'
import { listArchivedChats, listFriends } from './lib/friends'
import ArchivedChats from './components/ArchivedChats'
import Avatar from './components/Avatar'
import { getUnreadCount } from './lib/updates'
import { Bell } from 'lucide-react'
import Updates from './pages/Updates'
import CalculatorButton from './components/CalculatorButton'
import CalculatorModal from './components/CalculatorModal'
import SuspendedModal from './components/SuspendedModal'
import { guardNotSuspended } from './lib/suspension'
import type { Profile as UserProfile } from './types/database'

const Admin = lazy(() => import('./pages/Admin'))


function RootRoute() {
  const { user, loading } = useAuthStore()

  if (loading) {
    return <div className="app-page"><LoadingState label="Loading your account" /></div>
  }

  if (user) {
    return <Navigate to="/dashboard" replace />
  }

  return <LandingPage />
}


/* =========================================================
   PROTECTED ROUTE
   ========================================================= */

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuthStore()
  const location = useLocation()

  if (loading) {
    return (
      <div className="app-page"><LoadingState label="Loading your account" /></div>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ returnTo: location.pathname + location.search + location.hash }} />
  }

  return <>{children}</>
}


/* =========================================================
   BOTTOM NAVIGATION
   ========================================================= */

function GlobalCalculator() {
  const { user } = useAuthStore()
  const { pathname } = useLocation()
  if (!user || pathname === '/admin') return null
  return <CalculatorModal />
}

function RouteFrame({ children }: { children: React.ReactNode }) {
  const { user } = useAuthStore()
  const { key, pathname } = useLocation()
  const navigate = useNavigate()
  const gesture = useRef<{ id: number; x: number; y: number; routeKey: string } | null>(null)
  const tabIndex = mobileTabPaths.indexOf(pathname)
  const canSwipe = Boolean(user) && tabIndex >= 0
  const publicRoute = ["/", "/login", "/signup", "/forgot-password", "/reset-password", "/admin"].includes(pathname)

  function cancelSwipe() {
    gesture.current = null
  }

  function startSwipe(event: TouchEvent<HTMLElement>) {
    cancelSwipe()
    if (!canSwipe || event.touches.length !== 1 || !(event.target instanceof Element)) return
    if (!event.currentTarget.contains(event.target)) return
    if (event.target.closest('input, textarea, select, [contenteditable], [role="slider"], [role="dialog"], dialog')) return

    const { identifier, clientX, clientY } = event.touches[0]

    // Leave the screen edges available for system and browser navigation.
    if (clientX < 24 || clientX > window.innerWidth - 24) return
    gesture.current = { id: identifier, x: clientX, y: clientY, routeKey: key }
  }

  function finishSwipe(event: TouchEvent<HTMLElement>) {
    const start = gesture.current
    cancelSwipe()
    if (!canSwipe || !start || start.routeKey !== key || event.touches.length !== 0) return
    if (window.getSelection()?.type === 'Range') return

    const touch = event.changedTouches[0]
    if (!touch || touch.identifier !== start.id) return
    const dx = touch.clientX - start.x
    const dy = touch.clientY - start.y
    if (Math.abs(dx) < 56 || Math.abs(dx) < 1.5 * Math.abs(dy)) return

    const nextTab = mobileTabPaths[tabIndex + (dx < 0 ? 1 : -1)]
    if (nextTab) navigate(nextTab)
  }

  return (
    <main
      id="main-content"
      tabIndex={-1}
      className={user && !publicRoute ? 'app-workspace' : 'public-workspace'}
      data-swipe-tabs={canSwipe || undefined}
      onTouchStart={startSwipe}
      onTouchEnd={finishSwipe}
      onTouchCancel={cancelSwipe}
    >
      {children}
    </main>
  )
}


/* =========================================================
   DASHBOARD
   ========================================================= */

function Dashboard() {
  const { profile, user } = useAuthStore()

  const [toReceive, setToReceive] = useState(0)
  const [toPay, setToPay] = useState(0)
  const [friends, setFriends] = useState<any[]>([])
  const [archives, setArchives] = useState<Awaited<ReturnType<typeof listArchivedChats>>>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [dashboardError, setDashboardError] = useState('')

  const navigate = useNavigate()

  const refreshDashboard = useCallback(() => {
    if (!user) return
    setDashboardError('')

    getFriendBalanceTotals().then((totals) => {
      setToReceive(Number(totals.to_receive))
      setToPay(Number(totals.to_pay))
    }).catch((err) => {
      setDashboardError(err instanceof Error ? err.message : 'Could not load balances')
    }).finally(() => setLoading(false))

    listFriends().then((f) => {
      setFriends(f.slice(0, 5))
    }).catch((err) => setDashboardError(err instanceof Error ? err.message : 'Could not load friends'))

    listArchivedChats().then(setArchives).catch(() => setDashboardError('Could not load archived chats.'))
    getUnreadCount().then(setUnreadCount)
  }, [user])


  /* =======================================================
     DASHBOARD REALTIME UPDATES
     ======================================================= */

  useEffect(() => {
    refreshDashboard()
    window.addEventListener('focus', refreshDashboard)

    const channel = supabase
      .channel('dashboard-updates')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'friend_transactions',
        },
        () => {
          refreshDashboard()
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
        },
        () => {
          getUnreadCount().then(setUnreadCount)
        }
      )
      .subscribe()

    return () => {
      window.removeEventListener('focus', refreshDashboard)
      supabase.removeChannel(channel)
    }
  }, [user, refreshDashboard])

  return (
    <div className="app-page">
      <PageHeader title={<>Hello, {profile?.full_name?.split(' ')[0] || 'there'}</>} description="Your money, all in one place.">
        <div className="flex items-center gap-2 shrink-0">
          <CalculatorButton />
          <Link to="/updates" className="dashboard-notifications" aria-label={unreadCount ? 'Updates, ' + unreadCount + ' unread' : 'Updates'}>
            <Bell size={21} aria-hidden="true" />
            {unreadCount > 0 && <span className="notification-count">{unreadCount > 9 ? '9+' : unreadCount}</span>}
          </Link>
        </div>
      </PageHeader>
      {dashboardError && <StatusMessage>{dashboardError}</StatusMessage>}
      {profile?.is_suspended && (
        <StatusMessage tone="error">
          <strong>Account suspended (read-only balance mode).</strong>{' '}
          {profile.suspended_reason ? `Reason: ${profile.suspended_reason}` : 'Suspended by administrator.'}
        </StatusMessage>
      )}
      <div className="dashboard-balances">
        <Card onClick={() => navigate('/balance/receive')} className="dashboard-balance">
          <div className="dashboard-balance-title"><ArrowDownLeft size={18} className="text-receive" aria-hidden="true" />You'll Get</div>
          {loading ? <div className="skeleton h-9 w-3/4 rounded" aria-label="Loading balance" /> : <p className="balance-value text-receive">₹{toReceive.toFixed(0)}</p>}
        </Card>
        <Card onClick={() => navigate('/balance/pay')} className="dashboard-balance">
          <div className="dashboard-balance-title"><ArrowUpRight size={18} className="text-owe" aria-hidden="true" />You'll Pay</div>
          {loading ? <div className="skeleton h-9 w-3/4 rounded" aria-label="Loading balance" /> : <p className="balance-value text-owe">₹{toPay.toFixed(0)}</p>}
        </Card>
      </div>
      <Button
        onClick={() => {
          if (!guardNotSuspended()) return
          navigate('/add-transaction')
        }}
        className="w-full sm:w-auto"
      >
        <Plus size={18} aria-hidden="true" />
        Add Transaction
      </Button>
      <div className="dashboard-tools">
        <Card onClick={() => navigate('/group-funds')}>
          <span className="tool-icon"><PiggyBank size={22} aria-hidden="true" /></span>
          <div className="flex-1 min-w-0"><p className="font-semibold">Group Fund</p><p className="text-sm text-text-muted mt-1">View shared fund balance</p></div>
          <ChevronRight size={18} className="text-text-muted" aria-hidden="true" />
        </Card>
        {unreadCount > 0 && <Card onClick={() => navigate('/updates')}>
          <span className="tool-icon"><Bell size={22} aria-hidden="true" /></span>
          <div className="flex-1 min-w-0"><p className="font-semibold">New updates received</p><p className="text-sm text-text-muted mt-1">{unreadCount} unseen {unreadCount === 1 ? 'update' : 'updates'}</p></div>
          <ChevronRight size={18} className="text-text-muted" aria-hidden="true" />
        </Card>}
      </div>
      <ArchivedChats chats={archives} />
      <div className="section-heading"><h2>Friends</h2><Link to="/friends">See all <ChevronRight size={16} aria-hidden="true" /></Link></div>
      {loading ? <LoadingState label="Loading friends" /> : friends.length === 0 ? (
        <Card><EmptyState icon={Wallet} title="No friends yet" subtitle="Add a friend to start tracking money together" /></Card>
      ) : <div className="record-list">{friends.map((f) => (
        <Card key={f.friendshipId} onClick={() => navigate('/friends/' + f.friend.id)} className="p-4 flex items-center gap-4">
          <Avatar name={f.friend.full_name} src={f.friend?.avatar_url || undefined} /><span className="font-semibold flex-1 min-w-0">{f.friend.full_name}</span><ChevronRight size={18} className="text-text-muted" aria-hidden="true" />
        </Card>
      ))}</div>}
    </div>
  )
}


/* =========================================================
   MAIN APP
   ========================================================= */

function App() {

  const {
    setUser,
    setProfile,
    setLoading,
    user,
  } = useAuthStore()


  /* =======================================================
     INITIAL AUTH SESSION
     ======================================================= */

  useEffect(() => {

    // Get initial session

    supabase.auth.getSession().then(
      ({ data: { session } }) => {

        setUser(session?.user ?? null)

        setLoading(false)
      }
    )


    // Listen for auth changes

    const { data: listener } =
      supabase.auth.onAuthStateChange(
        (_event, session) => {

          setUser(session?.user ?? null)
        }
      )


    return () => {
      listener.subscription.unsubscribe()
    }

  }, [setUser, setLoading])


  /* =======================================================
     LOAD USER PROFILE
     ======================================================= */

  useEffect(() => {

    if (!user) {

      setProfile(null)

      return
    }


    supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .single()
      .then(({ data }) => {

        setProfile(data)
      })


    // Register push notifications

    registerPushNotifications().catch(() => {})

    // Listen for real-time profile updates (e.g. account suspension / reactivation)
    const profileChannel = supabase
      .channel(`profile-status-${user.id}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'profiles',
          filter: `id=eq.${user.id}`,
        },
        (payload) => {
          setProfile(payload.new as UserProfile)
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(profileChannel)
    }

  }, [user, setProfile])


  /* =======================================================
     ROUTER
     ======================================================= */

  return (

    <BrowserRouter>

      {/* Bottom navigation is hidden automatically
          when user is not logged in */}

      <a className="skip-link" href="#main-content">Skip to content</a>
      <AppNavigation />
      <RouteFrame>


      <Routes>

        {/* =================================================
            PUBLIC ROUTES
            ================================================= */}

        {/* Landing page — redirects to Dashboard if already logged in */}

        <Route
          path="/"
          element={<RootRoute />}
        />


        {/* Login */}

        <Route
          path="/login"
          element={<Login />}
        />


        {/* Signup */}

        <Route
          path="/signup"
          element={<Signup />}
        />


        {/* Forgot Password */}

        <Route
          path="/forgot-password"
          element={<ForgotPassword />}
        />


        {/* Reset Password */}

        <Route
          path="/reset-password"
          element={<ResetPassword />}
        />


        {/* =================================================
            PROTECTED ROUTES
            ================================================= */}

        {/* Dashboard */}

        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <Dashboard />
            </ProtectedRoute>
          }
        />


        {/* Friends */}

        <Route
          path="/friends"
          element={
            <ProtectedRoute>
              <Friends />
            </ProtectedRoute>
          }
        />


        {/* Friend Details */}

        <Route
          path="/friends/:friendId"
          element={
            <ProtectedRoute>
              <FriendDetail />
            </ProtectedRoute>
          }
        />


        {/* Add Transaction */}

        <Route
          path="/add-transaction"
          element={
            <ProtectedRoute>
              <AddTransaction />
            </ProtectedRoute>
          }
        />


        {/* Profile */}

        <Route
          path="/profile"
          element={
            <ProtectedRoute>
              <Profile />
            </ProtectedRoute>
          }
        />


        {/* Expenses */}

        <Route
          path="/expenses"
          element={
            <ProtectedRoute>
              <Expenses />
            </ProtectedRoute>
          }
        />


        {/* Add Expense */}

        <Route
          path="/add-expense"
          element={
            <ProtectedRoute>
              <AddExpense />
            </ProtectedRoute>
          }
        />


        {/* Balance Breakdown */}

        <Route
          path="/balance/:type"
          element={
            <ProtectedRoute>
              <BalanceBreakdown />
            </ProtectedRoute>
          }
        />
        <Route
          path="/personal-notes"
          element={
            <ProtectedRoute>
              <PersonalNotes />
            </ProtectedRoute>
          }
        />
        <Route
          path="/group-funds"
          element={
            <ProtectedRoute>
              <GroupFundsList />
            </ProtectedRoute>
          }
        />
                <Route
          path="/updates"
          element={
            <ProtectedRoute>
              <Updates />
            </ProtectedRoute>
          }
        />
        <Route
          path="/group-fund/:fundId"
          element={
            <ProtectedRoute>
              <GroupFund />
            </ProtectedRoute>
          }
        />
        <Route
          path="/group-fund/:fundId/add-expense"
          element={
            <ProtectedRoute>
              <AddFundExpense />
            </ProtectedRoute>
          }
        />
        <Route
          path="/group-fund/:fundId/deposit"
          element={
            <ProtectedRoute>
              <DepositFund />
            </ProtectedRoute>
          }
        />
        <Route
          path="/group-fund/:fundId/history"
          element={
            <ProtectedRoute>
              <GroupFundHistory />
            </ProtectedRoute>
          }
        />
        <Route
          path="/group-fund/:fundId/members"
          element={
            <ProtectedRoute>
              <FundMembers />
            </ProtectedRoute>
          }
        />
        <Route
          path="/share-target"
          element={
            <ProtectedRoute>
              <ShareTarget />
            </ProtectedRoute>
          }
        />

        {/* =================================================
            ADMIN CONSOLE (Password-gated via /admin)
            ================================================= */}
        <Route
          path="/admin"
          element={
            <Suspense fallback={<div className="auth-page"><LoadingState label="Loading admin console" /></div>}>
              <Admin />
            </Suspense>
          }
        />

      </Routes>
      </RouteFrame>
      <GlobalCalculator />
      {user && <SuspendedModal />}

    </BrowserRouter>
  )
}


export default App
