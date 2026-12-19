import './FriendDetail.css'
import LoadingState from '../components/LoadingState'
import StatusMessage from '../components/StatusMessage'
import { Input } from '../components/FormControls'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowLeft,
  ArrowDown,
  Clock3,
  CircleAlert,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  EllipsisVertical,
  Pencil,
  Plus,
  Receipt,
  Trash2,
  UserMinus,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import {
  deleteFriendChatHistory, getFriendChatMode, readArchivedChat,
  type FriendChatAction, type FriendChatMode,
} from '../lib/friends'
import { useAuthStore } from '../store/authStore'
import {
  listTransactionsWithFriend,
  listFriendBalances,
  markAsPaid,
  recordBalancePayment,
  manageFriendDues,
  type DuesAdjustment,
  confirmPayment,
  rejectPayment,
  getTransactionPaymentRecords,
  acceptTransaction,
  rejectTransaction,
  editPendingTransaction,
} from '../lib/transactions'
import UpiPaymentModal from '../components/UpiPaymentModal'
import CalculatorButton from '../components/CalculatorButton'
import Card from '../components/card'
import Badge from '../components/Badge'
import Button from '../components/Button'
import BalancePayment from '../components/BalancePayment'
import Avatar from '../components/Avatar'
import EmptyState from '../components/EmptyState'
import { sendEmailReminder } from '../lib/notify'
import { errorMessage } from '../lib/errorMessage'
import { guardNotSuspended } from '../lib/suspension'

function formatAmount(value: number | string): string {
  return Number(value || 0).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
}

function formatTime(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' })
}

function formatShortDate(value: string | null | undefined): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

export default function FriendDetail() {
  const { friendId } = useParams<{ friendId: string }>()
  const [params] = useSearchParams()
  const archiveRequested = params.get('archive') === '1'
  if (!friendId) return null
  return <FriendChat key={`${friendId}:${archiveRequested}`} friendId={friendId} archiveRequested={archiveRequested} />
}

function FriendChat({ friendId, archiveRequested }: { friendId: string; archiveRequested: boolean }) {
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const [searchParams, setSearchParams] = useSearchParams()
  const targetId = searchParams.get('transaction')
  const [mode, setMode] = useState<FriendChatMode>('request')
  const archived = mode === 'archive'
  const [linkedTransaction, setLinkedTransaction] = useState<any>(null)
  const [friend, setFriend] = useState<any>(null)
  const [showFullImage, setShowFullImage] = useState(false)
  const [transactions, setTransactions] = useState<any[]>([])
  const [pendingByTxn, setPendingByTxn] = useState<Record<string, any[]>>({})
  const [confirmedByTxn, setConfirmedByTxn] = useState<Record<string, any[]>>({})
  const [paymentPending, setPaymentPending] = useState(false)
  const [openOnly, setOpenOnly] = useState(false)
  const [adjustment, setAdjustment] = useState<DuesAdjustment | null>(null)
  const [balances, setBalances] = useState<Awaited<ReturnType<typeof listFriendBalances>>>([])
  const [loading, setLoading] = useState(true)
  const timeline = useRef<HTMLDivElement>(null)
  const pageSize = useRef(50)
  const reading = useRef<{ id: string; top: number } | null>(null)
  const request = useRef(0)
  const followLatest = useRef(true)
  const focusedTarget = useRef<string | null>(null)
  const [showLatest, setShowLatest] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [chatAction, setChatAction] = useState<FriendChatAction | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [clearNotice, setClearNotice] = useState('')
  const confirmation = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (chatAction) confirmation.current?.showModal()
  }, [chatAction])
  // Both views start compact, except for a directly linked entry.
  const [toggledIds, setToggledIds] = useState<Set<string>>(() =>
    targetId ? new Set([targetId]) : new Set()
  )

  const toggleExpanded = (id: string) => {
    setToggledIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const bucketPaymentRecords = (records: any[]) => {
    const pendingMap: Record<string, any[]> = {}
    const confirmedMap: Record<string, any[]> = {}
    for (const record of records) {
      if (record.confirmed) {
        if (!confirmedMap[record.transaction_id]) confirmedMap[record.transaction_id] = []
        confirmedMap[record.transaction_id].push(record)
      } else if (!record.rejected) {
        if (!pendingMap[record.transaction_id]) pendingMap[record.transaction_id] = []
        pendingMap[record.transaction_id].push(record)
      }
    }
    for (const rows of Object.values(confirmedMap)) {
      rows.sort((a, b) => Date.parse(b.confirmed_at ?? b.marked_paid_at) - Date.parse(a.confirmed_at ?? a.marked_paid_at))
    }
    return { pendingMap, confirmedMap }
  }

  // Preserve the first visible bubble even when a prepend changes a date group.
  const rememberPosition = useCallback(() => {
    const pane = timeline.current
    reading.current = null
    if (!pane || followLatest.current) return
    const top = pane.getBoundingClientRect().top
    for (const item of pane.querySelectorAll<HTMLElement>('.thread-bubble')) {
      const rect = item.getBoundingClientRect()
      if (rect.bottom > top) {
        reading.current = { id: item.id, top: rect.top - top }
        break
      }
    }
  }, [])

  const loadData = useCallback(async (older = false) => {
    const token = ++request.current
    if (!friendId) return
    setError('')
    try {
      const [chatMode, { data: friendProfile, error: profileError }] = await Promise.all([
        archiveRequested ? 'archive' as const : getFriendChatMode(friendId),
        supabase.from('profiles').select('*').eq('id', friendId).single(),
      ])
      if (token !== request.current) return
      if (profileError && chatMode !== 'archive') throw profileError
      if (chatMode === 'removed') {
        navigate('/friends', { replace: true })
        return
      }
      setChatAction(action => chatMode === 'archive'
        ? action === 'remove_archive' ? action : null
        : chatMode === 'active' && action !== 'remove_archive' ? action : null)
      setMode(chatMode)
      setFriend(friendProfile ?? { id: friendId, full_name: 'Former friend' })

      if (chatMode === 'archive') {
        const history = await readArchivedChat(friendId)
        if (token !== request.current) return
        const { pendingMap, confirmedMap } = bucketPaymentRecords(history.flatMap(t => t.payments))
        setPendingByTxn(pendingMap)
        setConfirmedByTxn(confirmedMap)
        rememberPosition()
        setTransactions(history)
        setBalances([])
        setHasMore(false)
        setLinkedTransaction(null)
        setOpenOnly(false)
        setEditingId(null)
        return
      }

      const limit = pageSize.current
      const [pages, totals, latest, pendingResult] = await Promise.all([
        Promise.all(Array.from({ length: limit / 50 }, (_, page) =>
          listTransactionsWithFriend(friendId, page * 50, 50, openOnly))),
        listFriendBalances(),
        manageFriendDues(friendId, 'latest').catch(() => null),
        // Check the entire ledger, including expenses outside the current page.
        supabase.from('friend_transactions').select('id,payment_records!inner(id)')
          .or(`and(payer_id.eq.${user?.id},payee_id.eq.${friendId}),and(payer_id.eq.${friendId},payee_id.eq.${user?.id})`)
          .in('status', ['pending', 'partially_paid'])
          .eq('payment_records.confirmed', false).eq('payment_records.rejected', false).limit(1),
      ])
      if (token !== request.current) return
      const txns = Array.from(new Map(pages.flat().map(t => [t.id, t])).values())

      let target = null
      if (!openOnly && targetId && /^[0-9a-f-]{36}$/i.test(targetId) && user && !txns.some((t) => t.id === targetId)) {
        const { data, error: targetError } = await supabase
          .from('friend_transactions')
          .select('*')
          .eq('id', targetId)
          .or(`and(payer_id.eq.${user.id},payee_id.eq.${friendId}),and(payer_id.eq.${friendId},payee_id.eq.${user.id})`)
          .maybeSingle()
        if (targetError) throw targetError
        target = data
      }
      const visible = target ? [...txns, target] : txns
      const ids = visible.filter((t) => t.status !== 'pending_acceptance').map((t) => t.id)
      const chunks = await Promise.all(Array.from({ length: Math.ceil(ids.length / 50) }, (_, i) =>
        getTransactionPaymentRecords(ids.slice(i * 50, i * 50 + 50))))
      if (token !== request.current) return
      const { pendingMap, confirmedMap } = bucketPaymentRecords(chunks.flat())
      if (pendingResult.error) throw pendingResult.error
      setPaymentPending(Boolean(pendingResult.data?.length))
      setAdjustment(latest)
      setBalances(totals.filter((row) => row.friend_id === friendId))
      rememberPosition()
      setTransactions(txns)
      setHasMore(pages.at(-1)?.length === 50)
      setLinkedTransaction(target)
      if (!openOnly && targetId && !target && !txns.some((t) => t.id === targetId)) {
        setActionError('The linked transaction is unavailable or has been removed.')
      }
      setPendingByTxn(pendingMap)
      setConfirmedByTxn(confirmedMap)
    } catch (err) {
      if (token !== request.current) return
      if (older) {
        pageSize.current -= 50
        setActionError(errorMessage(err, 'Could not load older entries'))
      } else setError(errorMessage(err, 'Could not load friend details'))
    } finally {
      if (token === request.current) {
        setLoadingMore(false)
        setLoading(false)
      }
    }
  }, [friendId, targetId, user, openOnly, archiveRequested, navigate, rememberPosition])

  const trackPosition = useCallback(() => {
    const pane = timeline.current
    if (!pane) return
    const distance = pane.scrollHeight - pane.clientHeight - pane.scrollTop
    followLatest.current = distance < 36
    setShowLatest(distance > 72)
  }, [])

  const jumpToLatest = useCallback(() => {
    const pane = timeline.current
    if (!pane) return
    pane.scrollTop = pane.scrollHeight
    trackPosition()
  }, [trackPosition])

  useLayoutEffect(() => {
    const pane = timeline.current
    if (!pane || loading) return
    if (!targetId) focusedTarget.current = null
    const target = !openOnly && targetId ? document.getElementById(`transaction-${targetId}`) : null
    if (target && focusedTarget.current !== targetId) {
      focusedTarget.current = targetId
      target.scrollIntoView({ block: 'center' })
      trackPosition()
    } else if (followLatest.current) jumpToLatest()
    else if (reading.current) {
      const item = document.getElementById(reading.current.id)
      if (item) pane.scrollTop += item.getBoundingClientRect().top - pane.getBoundingClientRect().top - reading.current.top
      trackPosition()
    }
    reading.current = null
    // Keep the newest bubble visible as details expand or the keyboard resizes.
    const observer = new ResizeObserver(() => {
      if (followLatest.current) jumpToLatest()
      else trackPosition()
    })
    observer.observe(pane)
    if (pane.firstElementChild) observer.observe(pane.firstElementChild)
    return () => observer.disconnect()
  }, [loading, targetId, transactions, openOnly, jumpToLatest, trackPosition])

  useEffect(() => {
    if (!showFullImage) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowFullImage(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showFullImage])

  const loadMore = () => {
    if (loadingMore) return
    pageSize.current += 50
    setLoadingMore(true)
    void loadData(true)
  }

  useEffect(() => {
    loadData()
    if (archiveRequested) return
    const refresh = () => { void loadData() }
    window.addEventListener('focus', refresh)

    const channel = supabase
      .channel(`friend-detail-${friendId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friend_transactions' }, () => {
        loadData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_records' }, () => {
        loadData()
      })
      .subscribe()

    return () => {
      window.removeEventListener('focus', refresh)
      supabase.removeChannel(channel)
    }
  }, [friendId, loadData, archiveRequested])

  const netBalance = balances.reduce((sum, row) =>
    sum + (row.direction === 'receive' ? 1 : -1) * Math.round(Number(row.amount) * 100), 0) / 100

  const changeView = (onlyOpen: boolean) => {
    pageSize.current = 50
    followLatest.current = true
    focusedTarget.current = null
    setShowLatest(false)
    reading.current = null
    setLoading(true)
    setOpenOnly(onlyOpen)
    setEditingId(null)
    setActionError('')
    setToggledIds(new Set(!onlyOpen && targetId ? [targetId] : []))
  }

  const visibleTransactions = linkedTransaction && !transactions.some((t) => t.id === linkedTransaction.id)
    ? [...transactions, linkedTransaction] : transactions

  const ordered = visibleTransactions.map(t => {
    const activity = [t.created_at, t.updated_at,
      ...(pendingByTxn[t.id] ?? []).map(p => p.marked_paid_at),
      ...(confirmedByTxn[t.id] ?? []).map(p => p.confirmed_at ?? p.marked_paid_at)]
      .filter(Boolean).sort((a, b) => Date.parse(b) - Date.parse(a))[0]
    return { ...t, activity }
  }).sort((a, b) => Date.parse(a.activity) - Date.parse(b.activity) || a.id.localeCompare(b.id))

  const groupedByDate = ordered.reduce((groups: Record<string, any[]>, t) => {
    const dateKey = new Date(t.activity).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
    if (!groups[dateKey]) groups[dateKey] = []
    groups[dateKey].push(t)
    return groups
  }, {})

  const runAction = async (action: () => Promise<unknown>) => {
    setActionError('')
    try {
      await action()
      await loadData()
      return true
    } catch (err) {
      setActionError(errorMessage(err, 'Could not update the transaction'))
      return false
    }
  }

  const handleMarkPaid = async (transactionId: string, amount: number) => {
    await runAction(() => markAsPaid(transactionId, amount))
  }

  const handleConfirm = async (paymentRecordId: string) => {
    await runAction(() => confirmPayment(paymentRecordId))
  }

  const handleReject = async (paymentRecordId: string) => {
    await runAction(() => rejectPayment(paymentRecordId))
  }

  const handleAcceptTxn = async (transactionId: string) => {
    await runAction(() => acceptTransaction(transactionId))
  }

  const handleRejectTxn = async (transactionId: string) => {
    await runAction(() => rejectTransaction(transactionId))
  }

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editAmount, setEditAmount] = useState('')
  const [editReason, setEditReason] = useState('')

  const startEdit = (t: any) => {
    setEditingId(t.id)
    setEditAmount(String(t.amount))
    setEditReason(t.reason || '')
  }

  const saveEdit = async (t: any) => {
    if (!editAmount || Number(editAmount) <= 0) return
    if (await runAction(() => editPendingTransaction(t.id, Number(editAmount), editReason, t.category))) {
      setEditingId(null)
    }
  }

  const [remindedIds, setRemindedIds] = useState<Set<string>>(new Set())
  const [remindingIds, setRemindingIds] = useState<Set<string>>(new Set())

  const handleRemind = async (id: string) => {
    if (remindingIds.has(id) || remindedIds.has(id)) return
    setActionError('')
    setRemindingIds((prev) => new Set(prev).add(id))
    try {
      await sendEmailReminder(id)
      setRemindedIds((prev) => new Set(prev).add(id))
    } catch (err) {
      setActionError(errorMessage(err, 'Could not send reminder'))
    } finally {
      setRemindingIds((prev) => {
        const next = new Set(prev)
        next.delete(id)
        return next
      })
    }
  }

  const [upiModalState, setUpiModalState] = useState<{
    isOpen: boolean
    amount: number
    reason: string
    transactionId: string
  }>({
    isOpen: false,
    amount: 0,
    reason: '',
    transactionId: '',
  })

  if (loading) {
    return (
      <div className="app-page">
        <LoadingState label="Loading transactions" />
      </div>
    )
  }

  if (error || !friend) {
    return (
      <div className="app-page">
        <StatusMessage>{error || 'Friend not found'}</StatusMessage>
        {error && <Button onClick={() => { setLoading(true); void loadData() }}>Retry</Button>}
        <Button variant="secondary" onClick={() => navigate('/friends')}>Back to Friends</Button>
      </div>
    )
  }

  const friendFirstName = friend.full_name?.trim().split(/\s+/)[0] || 'Friend'

  const requestDeletion = (action: FriendChatAction) => {
    if (!guardNotSuspended()) return
    setDeleteError('')
    setClearNotice('')
    setChatAction(action)
  }

  const confirmDeletion = async () => {
    if (!friendId || !chatAction || deleting) return
    setDeleting(true)
    try {
      const count = await deleteFriendChatHistory(friendId, chatAction)
      setChatAction(null)
      if (chatAction !== 'clear_settled') {
        navigate('/friends', { replace: true })
        return
      }
      setActionError('')
      setClearNotice(count ? `Cleared ${count} settled transaction${count === 1 ? '' : 's'}.` : 'No settled transactions to clear.')
      if (targetId && (linkedTransaction || transactions.find(t => t.id === targetId))?.status === 'settled') {
        const next = new URLSearchParams(searchParams)
        next.delete('transaction')
        setSearchParams(next, { replace: true })
      } else {
        await loadData()
      }
    } catch (err) {
      setDeleteError(errorMessage(err, 'Could not update this chat. Please try again.'))
    } finally {
      setDeleting(false)
    }
  }

  return (
    <div className="app-page friend-thread">
      {actionError && <StatusMessage>{actionError}</StatusMessage>}
      {clearNotice && <StatusMessage tone="success">{clearNotice}</StatusMessage>}

      <header className="thread-header">
        <button className="icon-button" aria-label="Back to friends" onClick={() => navigate('/friends')}><ArrowLeft /></button>
        {friend.avatar_url ? (
          <button
            type="button"
            onClick={() => setShowFullImage(true)}
            className="relative group cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--color-primary)] rounded-xl shrink-0 transition-transform active:scale-95"
            title="Click to view full photo"
            aria-label={`View ${friend.full_name}'s profile photo`}
          >
            <Avatar name={friend.full_name} size="lg" src={friend.avatar_url} />
            <span className="absolute inset-0 bg-black/30 opacity-0 group-hover:opacity-100 transition-opacity rounded-xl flex items-center justify-center text-white text-[11px] font-medium backdrop-blur-[1px]">
              View
            </span>
          </button>
        ) : (
          <Avatar name={friend.full_name} size="lg" />
        )}
        <div className="min-w-0">
          <h1 title={friend.email} className="text-xl font-bold leading-tight truncate">{friend.full_name}</h1>
          <p className="thread-due" aria-label="Net balance" aria-live="polite">
            {archived ? 'Archived chat' : netBalance === 0 ? (
              <><CheckCircle2 size={15} /> {balances.length ? 'Net balance ₹0' : 'All settled'}</>
            ) : netBalance > 0 ? (
              <span className="text-receive"><ArrowDownLeft size={16} /> Owes you <strong>₹{formatAmount(netBalance)}</strong></span>
            ) : (
              <span className="text-owe"><ArrowUpRight size={16} /> You owe <strong>₹{formatAmount(-netBalance)}</strong></span>
            )}
          </p>
        </div>
        <details className="thread-options"
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') event.currentTarget.open = false
          }}>
          <summary className="icon-button" aria-label="Transaction options"><EllipsisVertical /></summary>
          <div onClick={(event) => { event.currentTarget.closest('details')!.open = false }}>
            <button onClick={() => {
              setToggledIds(new Set(visibleTransactions.map((t) => t.id)))
            }}>Expand all</button>
            <button onClick={() => {
              setToggledIds(new Set())
            }}>Collapse all</button>
            {mode === 'active' && <>
              <button className="border-t border-border" onClick={() => requestDeletion('clear_settled')}>
                <Trash2 size={16} aria-hidden="true" /> Clear transactions
              </button>
              <button className="text-owe" onClick={() => requestDeletion('unfriend')}>
                <UserMinus size={16} aria-hidden="true" /> Unfriend
              </button>
            </>}
            {archived && (
              <button className="border-t border-border text-owe" onClick={() => requestDeletion('remove_archive')}>
                <Trash2 size={16} aria-hidden="true" /> Remove chat
              </button>
            )}
            <p className="border-t border-border px-3 py-2 text-xs text-text-muted">
              Settled entries are deleted for both friends after 30 days. Unpaid and pending entries stay.
            </p>
          </div>
        </details>
      </header>

      {chatAction && (
        <dialog
          ref={confirmation}
          className="thread-confirm hk-card"
          aria-labelledby="chat-confirm-title"
          aria-describedby="chat-confirm-description"
          onCancel={(event) => {
            if (deleting) event.preventDefault()
            else setChatAction(null)
          }}
        >
          <h2 id="chat-confirm-title">
            {chatAction === 'unfriend' ? `Unfriend ${friend.full_name}?`
              : archived ? 'Remove archived chat?' : 'Clear settled transactions?'}
          </h2>
          <p id="chat-confirm-description" className="my-4 text-sm text-text-muted">
            {chatAction === 'unfriend'
              ? `Your entire chat will be permanently removed. ${friendFirstName} will keep a read-only copy until they remove it. Outstanding amounts will leave both dashboards. This does not mark them paid.`
              : archived ? 'This permanently deletes your read-only copy of this chat, including unpaid transactions.'
                : `This permanently removes settled transactions from your view only. Unpaid, partially paid, pending and disputed transactions stay in the chat.`}
          </p>
          {deleteError && <StatusMessage>{deleteError}</StatusMessage>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="secondary" disabled={deleting} onClick={() => setChatAction(null)}>Cancel</Button>
            <Button variant="danger" loading={deleting} onClick={confirmDeletion}>
              {chatAction === 'unfriend' ? 'Unfriend' : archived ? 'Remove chat' : 'Clear settled'}
            </Button>
          </div>
        </dialog>
      )}

      {archived ? (
        <StatusMessage tone="info">Archived chat · Read-only. You can remove this copy from the three-dot menu.</StatusMessage>
      ) : (
      <section className="thread-tools" aria-label="Ledger actions">
        {(openOnly || balances.length > 0) && (
          <Button size="sm" variant="secondary" onClick={() => changeView(!openOnly)}>
            {openOnly ? 'Show all' : 'Show unpaid'}
          </Button>
        )}
        {friendId && (balances.length > 0 || adjustment) && (
          <BalancePayment
            key={friendId + '/' + netBalance + '/' + paymentPending}
            pending={paymentPending}
            upiFriend={friend.upi_id || friend.phone ? friend : undefined}
            balance={netBalance}
            friend={friendFirstName}
            hasOpposingDues={balances.some(b => b.direction === 'pay') && balances.some(b => b.direction === 'receive')}
            adjustedAmount={adjustment?.amount}
            onUndo={() => runAction(() => manageFriendDues(friendId, 'undo', undefined, adjustment?.id))}
            onRecord={(amount, offsetOnly) => runAction(() => offsetOnly
              ? manageFriendDues(friendId, 'adjust', netBalance)
              : recordBalancePayment(friendId, amount, netBalance))}
          />
        )}
      </section>
      )}
      <div className="thread-window">
      <div className="thread-scroll" ref={timeline} onScroll={trackPosition} role="region" aria-label="Payment history" tabIndex={0}>
      <div className="thread-messages">
      {hasMore && (
        <div className="thread-older">
          <Button variant="secondary" size="sm" onClick={loadMore} loading={loadingMore}>
            {loadingMore ? 'Loading…' : 'Load older entries'}
          </Button>
        </div>
      )}

      {/* Conversational Split Timeline */}
      {visibleTransactions.length === 0 ? (
        <Card className="p-2 mb-6">
          <EmptyState icon={Receipt} title={openOnly ? 'No unpaid expenses' : 'No transactions yet'} subtitle={openOnly ? 'Show all to see your history' : 'Add one to start tracking with this friend'} />
        </Card>
      ) : (
        <div className="space-y-5">
          {Object.entries(groupedByDate).map(([dateLabel, txnsOnDate]) => (
            <section key={dateLabel} aria-label={dateLabel} className="space-y-3">
              <div className="thread-date"><span>{dateLabel}</span></div>

              <div className="flex flex-col gap-2.5">
                {txnsOnDate.map((t) => {
                  const iAmPayee = t.payee_id === user?.id
                  const iCreatedIt = t.created_by === user?.id
                  const pending = pendingByTxn[t.id] || []
                  const confirmed = confirmedByTxn[t.id] || []
                  const needsMyAcceptance = t.status === 'pending_acceptance' && !iCreatedIt
                  const needsMyConfirmation = !iAmPayee && pending.length > 0
                  const needsAction = !archived && (needsMyAcceptance || needsMyConfirmation)
                  const isSettled = t.status === 'settled'
                  const isDisputed = t.status === 'disputed'
                  const totalAmount = Number(t.amount || 0)
                  const remainingAmount = Number(t.remaining_amount || 0)
                  const offset = Number(t.offset_amount || 0)
                  const creatorLabel = iCreatedIt ? 'Added by you' : `Added by ${friendFirstName}`
                  const metadata = [creatorLabel, t.category, formatShortDate(t.created_at), formatTime(t.created_at)].filter(Boolean).join(' · ')
                  const waiting = t.status === 'pending_acceptance' || pending.length > 0
                  const isExpanded = toggledIds.has(t.id) || editingId === t.id

                  return (
                    <div
                      key={t.id}
                      id={`transaction-${t.id}`}
                      className={`thread-bubble ${iCreatedIt ? 'mine' : ''} ${t.id === targetId ? 'ring-2 ring-primary' : ''}`}
                    >
                      <div>
                        <button
                          type="button"
                          onClick={() => toggleExpanded(t.id)}
                          aria-expanded={isExpanded}
                          className="thread-summary"
                        >
                          <span className="min-w-0">
                            <span className={isExpanded ? 'block' : 'block truncate'}>{t.reason || 'No reason'}</span>
                          </span>
                          <span className="thread-amount">
                            {isSettled ? <CheckCircle2 size={15} className="text-receive" aria-label="Settled" />
                              : needsAction || isDisputed
                                ? <CircleAlert size={16} className="text-pending" aria-label={isDisputed ? 'Disputed' : 'Action needed'} />
                                : waiting
                                  ? <Clock3 size={15} className="text-pending" aria-label="Waiting for confirmation" />
                                  : iAmPayee
                                    ? <ArrowUpRight size={15} className="text-owe" aria-label="You owe" />
                                    : <ArrowDownLeft size={15} className="text-receive" aria-label="Owed to you" />}
                            <span className={isSettled || waiting || isDisputed ? 'text-text' : iAmPayee ? 'text-owe' : 'text-receive'}>
                              &#8377;{formatAmount(isSettled ? totalAmount : remainingAmount)}
                            </span>
                          </span>
                          <ChevronDown size={19} aria-hidden="true"
                            className={`text-text-muted transition-transform ${isExpanded ? 'rotate-180' : ''}`} />
                        </button>

                        {isExpanded && (
                          <div className="thread-details">
                            <p className="text-text-muted">{metadata}</p>
                            {isSettled && <p className="font-semibold text-receive">Settled</p>}
                            {offset > 0 && <p>₹{formatAmount(offset)} adjusted against outstanding dues</p>}
                            {confirmed.map((payment) => {
                              const when = payment.confirmed_at || payment.marked_paid_at
                              return (
                                <div key={payment.id} className="thread-payment">
                                  <span>{iAmPayee ? 'You paid' : 'Received'} ₹{formatAmount(payment.amount)}</span>
                                  {when && <time dateTime={when}>{formatShortDate(when)} · {formatTime(when)}</time>}
                                </div>
                              )
                            })}
                          </div>
                        )}
                        {isExpanded && !isSettled && (
                          <div className="mt-2 space-y-2.5">
                            <div className="flex items-center justify-between gap-2 flex-wrap text-xs">
                              <Badge tone={isDisputed ? 'error' : 'pending'}>
                                {archived ? `${iAmPayee ? 'You owed ' + friendFirstName : friendFirstName + ' owed you'} · ${t.status.replaceAll('_', ' ')}`
                                  : t.status === 'pending_acceptance'
                                  ? needsMyAcceptance
                                    ? 'Awaiting your response'
                                    : `Waiting for ${friendFirstName}`
                                  : isDisputed
                                    ? 'Disputed'
                                    : t.status === 'partially_paid'
                                      ? `₹${formatAmount(remainingAmount)} left of ₹${formatAmount(totalAmount)}`
                                      : iAmPayee
                                        ? `You need to pay ${friendFirstName}`
                                        : `${friendFirstName} needs to pay you`}
                              </Badge>
                            </div>

                            {/* Incoming request needing accept/reject */}
                            {!archived && needsMyAcceptance && (
                              <div className="flex gap-2">
                                <Button onClick={() => handleAcceptTxn(t.id)} className="text-xs py-2 px-3 flex-1">
                                  Accept
                                </Button>
                                <Button variant="danger" onClick={() => handleRejectTxn(t.id)} className="text-xs py-2 px-3 flex-1">
                                  Reject
                                </Button>
                              </div>
                            )}

                            {/* Outgoing request awaiting friend's acceptance */}
                            {!archived && t.status === 'pending_acceptance' && iCreatedIt && editingId !== t.id && (
                              <div className="flex items-center justify-between gap-2 text-xs">
                                <span className="text-text-muted">Waiting for {friendFirstName} to accept</span>
                                <div className="flex items-center gap-3">
                                  <button onClick={() => startEdit(t)} className="text-primary font-semibold flex items-center gap-1">
                                    <Pencil size={12} /> Edit
                                  </button>
                                  <button
                                    onClick={() => handleRemind(t.id)}
                                    disabled={remindedIds.has(t.id) || remindingIds.has(t.id)}
                                    className="text-primary font-semibold disabled:text-text-muted disabled:opacity-70"
                                  >
                                    {remindingIds.has(t.id) ? 'Sending...' : remindedIds.has(t.id) ? 'Reminded ✓' : 'Remind'}
                                  </button>
                                </div>
                              </div>
                            )}

                            {/* Inline editor for pending_acceptance */}
                            {!archived && t.status === 'pending_acceptance' && iCreatedIt && editingId === t.id && (
                              <div className="p-3 bg-bg-soft rounded-xl border border-border">
                                <label htmlFor={`edit-amount-${t.id}`} className="block text-xs mb-1 text-text-muted font-medium">Amount</label>
                                <Input
                                  id={`edit-amount-${t.id}`}
                                  type="number"
                                  value={editAmount}
                                  onChange={(e) => setEditAmount(e.target.value)}
                                  className="w-full mb-2"
                                />
                                <label htmlFor={`edit-reason-${t.id}`} className="block text-xs mb-1 text-text-muted font-medium">Reason</label>
                                <Input
                                  id={`edit-reason-${t.id}`}
                                  type="text"
                                  value={editReason}
                                  onChange={(e) => setEditReason(e.target.value)}
                                  className="w-full mb-3"
                                />
                                <div className="flex gap-2">
                                  <Button onClick={() => saveEdit(t)} className="text-xs py-2 px-3 flex-1">Save</Button>
                                  <Button variant="secondary" onClick={() => setEditingId(null)} className="text-xs py-2 px-3 flex-1">Cancel</Button>
                                </div>
                              </div>
                            )}

                            {/* Active payment & confirmation actions */}
                            {!archived && !isDisputed && remainingAmount > 0 && t.status !== 'pending_acceptance' && (
                              <div className="flex gap-2 flex-wrap">
                                {iAmPayee && pending.length === 0 && (
                                  <>
                                    {(friend.upi_id || friend.phone) && (
                                      <Button
                                        onClick={() => setUpiModalState({
                                          isOpen: true,
                                          amount: remainingAmount,
                                          reason: t.reason || 'Payment',
                                          transactionId: t.id,
                                        })}
                                        className="text-xs py-2 px-3 flex-1"
                                      >
                                        Pay via UPI
                                      </Button>
                                    )}
                                    <Button
                                      variant="secondary"
                                      onClick={() => handleMarkPaid(t.id, remainingAmount)}
                                      className="text-xs py-2 px-3 flex-1"
                                    >
                                      I've Paid
                                    </Button>
                                  </>
                                )}

                                {!iAmPayee &&
                                  pending.map((p) => (
                                    <div key={p.id} className="w-full rounded-xl bg-accent-soft/70 border border-border p-2.5 space-y-2 text-xs">
                                      <p className="font-semibold text-text">
                                        {friendFirstName} paid ₹{formatAmount(p.amount)} — please confirm
                                      </p>
                                      <div className="flex gap-2">
                                        <Button onClick={() => handleConfirm(p.id)} className="text-xs py-1.5 px-3 flex-1">
                                          Confirm
                                        </Button>
                                        <Button variant="danger" onClick={() => handleReject(p.id)} className="text-xs py-1.5 px-3 flex-1">
                                          Reject
                                        </Button>
                                      </div>
                                    </div>
                                  ))}

                                {iAmPayee && pending.length > 0 && (
                                  <div className="flex items-center justify-between gap-2 w-full text-xs rounded-xl bg-accent-soft/70 border border-border px-3 py-2">
                                    <span className="text-text font-medium">
                                      Sent ₹{formatAmount(pending[0]?.amount)} · Waiting confirmation
                                    </span>
                                    <button
                                      onClick={() => handleRemind(t.id)}
                                      disabled={remindedIds.has(t.id) || remindingIds.has(t.id)}
                                      className="text-primary font-semibold disabled:text-text-muted disabled:opacity-70 shrink-0"
                                    >
                                      {remindingIds.has(t.id) ? 'Sending...' : remindedIds.has(t.id) ? 'Reminded ✓' : 'Remind'}
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}

        </div>
      )}

      </div>
      </div>
      {showLatest && (
        <button type="button" className="thread-latest" aria-label="Jump to latest payment" onClick={jumpToLatest}>
          <ArrowDown size={20} aria-hidden="true" />
        </button>
      )}
      </div>

      {!archived && <footer className="thread-actions">
        <CalculatorButton />
        <Button className="flex-1" onClick={() => { if (guardNotSuspended()) navigate(`/add-transaction?friendId=${friendId}`) }}>
          <Plus size={18} aria-hidden="true" /> Add expense
        </Button>
      </footer>}

      {!archived && friend && (
        <UpiPaymentModal
          isOpen={upiModalState.isOpen}
          onClose={() => setUpiModalState((prev) => ({ ...prev, isOpen: false }))}
          friend={friend}
          amount={upiModalState.amount}
          reason={upiModalState.reason}
          onMarkPaid={() => handleMarkPaid(upiModalState.transactionId, upiModalState.amount)}
        />
      )}

      {showFullImage && friend?.avatar_url && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${friend.full_name}'s profile photo`}
          onClick={() => setShowFullImage(false)}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative max-w-sm w-full bg-[var(--color-bg)] rounded-2xl border border-[var(--color-border)] shadow-2xl overflow-hidden flex flex-col items-center p-4"
          >
            <div className="w-full flex items-center justify-between pb-3 border-b border-[var(--color-border)] mb-3">
              <div className="min-w-0 pr-2">
                <h3 className="font-bold text-base leading-tight truncate">{friend.full_name}</h3>
                <p className="text-xs text-[var(--color-text-muted)]">Profile Picture</p>
              </div>
              <button
                type="button"
                onClick={() => setShowFullImage(false)}
                className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] transition-colors"
                aria-label="Close"
              >
                <X size={20} />
              </button>
            </div>

            <div className="w-full aspect-square rounded-xl overflow-hidden bg-neutral-950 flex items-center justify-center border border-[var(--color-border)]">
              <img
                src={friend.avatar_url}
                alt={friend.full_name}
                className="w-full h-full object-cover rounded-xl select-none"
              />
            </div>

            <div className="w-full mt-3">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setShowFullImage(false)}
                className="w-full text-xs py-2"
              >
                Close
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
