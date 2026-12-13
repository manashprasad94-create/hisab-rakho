import LoadingState from '../components/LoadingState'
import StatusMessage from '../components/StatusMessage'
import { Input } from '../components/FormControls'
import { useCallback, useEffect, useState } from 'react'
import { useParams, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  CheckCircle2,
  Pencil,
  Plus,
  Receipt,
  X,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { useAuthStore } from '../store/authStore'
import {
  listTransactionsWithFriend,
  markAsPaid,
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
  const navigate = useNavigate()
  const { user } = useAuthStore()
  const [searchParams] = useSearchParams()
  const targetId = searchParams.get('transaction')
  const [linkedTransaction, setLinkedTransaction] = useState<any>(null)
  const [friend, setFriend] = useState<any>(null)
  const [showFullImage, setShowFullImage] = useState(false)
  const [transactions, setTransactions] = useState<any[]>([])
  const [pendingByTxn, setPendingByTxn] = useState<Record<string, any[]>>({})
  const [confirmedByTxn, setConfirmedByTxn] = useState<Record<string, any[]>>({})
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')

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
    return { pendingMap, confirmedMap }
  }

  const loadData = useCallback(async () => {
    if (!friendId) return
    setError('')
    try {
      const { data: friendProfile, error: profileError } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', friendId)
        .single()
      if (profileError) throw profileError
      setFriend(friendProfile)

      const txns = await listTransactionsWithFriend(friendId)
      setTransactions(txns)
      setHasMore(txns.length === 50)

      let target = null
      if (targetId && /^[0-9a-f-]{36}$/i.test(targetId) && user && !txns.some((t) => t.id === targetId)) {
        const { data, error: targetError } = await supabase
          .from('friend_transactions')
          .select('*')
          .eq('id', targetId)
          .or(`and(payer_id.eq.${user.id},payee_id.eq.${friendId}),and(payer_id.eq.${friendId},payee_id.eq.${user.id})`)
          .maybeSingle()
        if (targetError) throw targetError
        target = data
      }
      setLinkedTransaction(target)
      if (targetId && !target && !txns.some((t) => t.id === targetId)) {
        setActionError('The linked transaction is unavailable or has been removed.')
      }
      const visible = target ? [...txns, target] : txns
      const ids = visible.filter((t) => t.status !== 'pending_acceptance').map((t) => t.id)
      const records = await getTransactionPaymentRecords(ids)
      const { pendingMap, confirmedMap } = bucketPaymentRecords(records)
      setPendingByTxn(pendingMap)
      setConfirmedByTxn(confirmedMap)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load friend details')
    } finally {
      setLoading(false)
    }
  }, [friendId, targetId, user])

  useEffect(() => {
    if (!loading && targetId) {
      document.getElementById(`transaction-${targetId}`)?.scrollIntoView({ block: 'center' })
    }
  }, [loading, targetId, transactions, linkedTransaction])

  useEffect(() => {
    if (!showFullImage) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowFullImage(false)
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [showFullImage])

  const loadMore = async () => {
    if (!friendId || loadingMore) return
    setLoadingMore(true)
    try {
      const next = await listTransactionsWithFriend(friendId, transactions.length)
      const ids = next.filter((t) => t.status !== 'pending_acceptance').map((t) => t.id)
      const records = await getTransactionPaymentRecords(ids)
      const { pendingMap, confirmedMap } = bucketPaymentRecords(records)
      setTransactions((current) => [...current, ...next])
      setPendingByTxn((current) => ({ ...current, ...pendingMap }))
      setConfirmedByTxn((current) => ({ ...current, ...confirmedMap }))
      setHasMore(next.length === 50)
    } catch (err) {
      setActionError(errorMessage(err, 'Could not load more transactions'))
    } finally {
      setLoadingMore(false)
    }
  }

  useEffect(() => {
    loadData()

    const channel = supabase
      .channel(`friend-detail-${friendId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friend_transactions' }, () => {
        loadData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_records' }, () => {
        loadData()
      })
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [friendId, loadData])

  const netBalance = transactions.reduce((sum, t) => {
    if (t.status === 'settled' || t.status === 'pending_acceptance') return sum
    if (t.payer_id === user?.id) return sum + Number(t.remaining_amount)
    return sum - Number(t.remaining_amount)
  }, 0)

  const visibleTransactions = linkedTransaction && !transactions.some((t) => t.id === linkedTransaction.id)
    ? [...transactions, linkedTransaction] : transactions

  const groupedByDate = visibleTransactions.reduce((groups: Record<string, any[]>, t) => {
    const dateKey = new Date(t.created_at).toLocaleDateString('en-IN', {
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

  if (!friend) {
    return (
      <div className="app-page">
        <StatusMessage>{error || 'Friend not found'}</StatusMessage>
        <Button variant="secondary" onClick={() => navigate('/friends')}>Back to Friends</Button>
      </div>
    )
  }

  const friendFirstName = friend.full_name?.trim().split(/\s+/)[0] || 'Friend'

  return (
    <div className="app-page">
      {error && <StatusMessage>{error}</StatusMessage>}
      {actionError && <StatusMessage>{actionError}</StatusMessage>}

      <button onClick={() => navigate(-1)} className="flex items-center gap-1 text-text-muted mb-3 text-sm">
        <ArrowLeft size={16} /> Back
      </button>

      {/* Top Friend Header + Compact Net Balance Pill */}
      <Card className="p-4 mb-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-3 min-w-0">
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
              <h1 className="text-xl sm:text-2xl font-bold leading-tight truncate">{friend.full_name}</h1>
              <p className="text-xs sm:text-sm text-text-muted truncate">{friend.email}</p>
            </div>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <div
              className={`px-3 py-1.5 rounded-full text-xs sm:text-sm font-bold tabular-nums ${
                netBalance > 0
                  ? 'bg-success-soft text-receive'
                  : netBalance < 0
                    ? 'bg-error-soft text-owe'
                    : 'bg-surface-muted text-text-muted'
              }`}
            >
              {netBalance > 0
                ? `+ ₹${formatAmount(netBalance)} You get`
                : netBalance < 0
                  ? `- ₹${formatAmount(Math.abs(netBalance))} You pay`
                  : 'All settled'}
            </div>
            <CalculatorButton />
          </div>
        </div>
      </Card>

      {/* Conversational Split Timeline */}
      {visibleTransactions.length === 0 ? (
        <Card className="p-2 mb-6">
          <EmptyState icon={Receipt} title="No transactions yet" subtitle="Add one to start tracking with this friend" />
        </Card>
      ) : (
        <div className="space-y-6">
          {Object.entries(groupedByDate).map(([dateLabel, txnsOnDate]) => (
            <section key={dateLabel} aria-label={dateLabel} className="space-y-3">
              <div className="flex justify-center">
                <span className="inline-flex items-center px-3 py-1 rounded-full bg-bg border border-border text-xs font-semibold text-text-muted">
                  {dateLabel}
                </span>
              </div>

              <div className="flex flex-col gap-3">
                {txnsOnDate.map((t) => {
                  const iAmPayee = t.payee_id === user?.id
                  const iCreatedIt = t.created_by === user?.id
                  const pending = pendingByTxn[t.id] || []
                  const confirmed = confirmedByTxn[t.id] || []
                  const needsMyAcceptance = t.status === 'pending_acceptance' && !iCreatedIt
                  const isSettled = t.status === 'settled'
                  const isDisputed = t.status === 'disputed'
                  const totalAmount = Number(t.amount || 0)
                  const remainingAmount = Number(t.remaining_amount || 0)
                  const paidAmount = Math.max(0, Number((totalAmount - remainingAmount).toFixed(2)))
                  const senderName = iAmPayee ? 'You' : friendFirstName
                  const receiverName = iAmPayee ? friendFirstName : 'You'
                  const flowLabel = `${senderName} → ${receiverName}`
                  const creatorLabel = iCreatedIt ? 'Added by You' : `Added by ${friendFirstName}`
                  const lastConfirmedAt = confirmed[0]?.confirmed_at || confirmed[0]?.marked_paid_at || t.updated_at

                  return (
                    <div
                      key={t.id}
                      id={`transaction-${t.id}`}
                      className={`w-full max-w-[92%] sm:max-w-[78%] ${
                        iCreatedIt ? 'ml-auto' : 'mr-auto'
                      } ${t.id === targetId ? 'rounded-2xl ring-2 ring-primary scroll-mt-4' : ''}`}
                    >
                      <Card
                        className={`p-4 space-y-2.5 ${
                          iCreatedIt ? 'rounded-2xl rounded-br-md' : 'rounded-2xl rounded-bl-md'
                        } ${
                          needsMyAcceptance
                            ? 'border-primary border-2 bg-bg'
                            : isSettled
                              ? 'bg-success-soft border-border'
                              : 'bg-bg'
                        }`}
                      >
                        {/* Direction Flow Header: explicitly shows From -> To & Creator */}
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <div className="flex items-center gap-1.5 flex-wrap text-xs">
                            <span
                              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md font-bold ${
                                isSettled || !iAmPayee
                                  ? 'bg-success-soft text-receive'
                                  : 'bg-error-soft text-owe'
                              }`}
                            >
                              {iAmPayee ? (
                                <ArrowUpRight size={13} aria-hidden="true" />
                              ) : (
                                <ArrowDownLeft size={13} aria-hidden="true" />
                              )}
                              {flowLabel}
                            </span>
                            <span className="text-text-muted">· {creatorLabel}</span>
                          </div>
                          <span className="text-[11px] text-text-muted tabular-nums">
                            {formatTime(t.created_at)}
                          </span>
                        </div>

                        {/* Amount + Reason */}
                        <div className="flex items-baseline justify-between gap-3 flex-wrap">
                          <p
                            className={`text-2xl font-bold tabular-nums tracking-tight ${
                              isSettled ? 'text-receive' : iAmPayee ? 'text-owe' : 'text-receive'
                            }`}
                          >
                            {isSettled ? (
                              <span className="inline-flex items-center gap-1.5">
                                ₹{formatAmount(totalAmount)}
                                <CheckCircle2 size={18} aria-hidden="true" />
                              </span>
                            ) : (
                              `₹${formatAmount(remainingAmount)}`
                            )}
                          </p>
                          {t.category && (
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-text-muted bg-surface-muted px-2 py-0.5 rounded-md">
                              {t.category}
                            </span>
                          )}
                        </div>

                        <p className="text-sm font-semibold text-text leading-snug">
                          {t.reason || 'No reason'}
                        </p>

                        {/* Status & Receipt Line */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <Badge tone={isSettled ? 'success' : isDisputed ? 'error' : 'pending'}>
                            {t.status === 'pending_acceptance'
                              ? needsMyAcceptance
                                ? 'Awaiting your response'
                                : `Waiting for ${friendFirstName}`
                              : isSettled
                                ? `Settled · Paid by ${flowLabel}`
                                : isDisputed
                                  ? `Disputed · ${flowLabel}`
                                  : t.status === 'partially_paid'
                                    ? `Partially paid · ₹${formatAmount(paidAmount)} of ₹${formatAmount(totalAmount)} paid`
                                    : `Pending · ${iAmPayee ? `You pay ${friendFirstName}` : `${friendFirstName} pays You`}`}
                          </Badge>
                        </div>

                        {isSettled && (
                          <p className="text-xs font-medium text-receive">
                            Paid by {senderName} to {receiverName} · Confirmed {formatShortDate(lastConfirmedAt)}
                          </p>
                        )}

                        {!isSettled && confirmed.length > 0 && (
                          <p className="text-xs text-text-muted">
                            {confirmed.length} confirmed payment{confirmed.length === 1 ? '' : 's'} (₹{formatAmount(paidAmount)} received) · ₹{formatAmount(remainingAmount)} left
                          </p>
                        )}

                        {/* Incoming request needing accept/reject */}
                        {needsMyAcceptance && (
                          <div className="pt-1 flex gap-2">
                            <Button onClick={() => handleAcceptTxn(t.id)} className="text-xs py-2 px-3 flex-1">
                              Accept
                            </Button>
                            <Button variant="danger" onClick={() => handleRejectTxn(t.id)} className="text-xs py-2 px-3 flex-1">
                              Reject
                            </Button>
                          </div>
                        )}

                        {/* Outgoing request awaiting friend's acceptance */}
                        {t.status === 'pending_acceptance' && iCreatedIt && editingId !== t.id && (
                          <div className="pt-1 flex items-center justify-between gap-2 text-xs">
                            <span className="text-text-muted">Waiting for {friendFirstName} to accept</span>
                            <div className="flex items-center gap-3">
                              <button onClick={() => startEdit(t)} className="text-primary font-semibold flex items-center gap-1 min-h-[36px]">
                                <Pencil size={12} /> Edit
                              </button>
                              <button
                                onClick={() => handleRemind(t.id)}
                                disabled={remindedIds.has(t.id) || remindingIds.has(t.id)}
                                className="text-primary font-semibold disabled:text-text-muted disabled:opacity-70 min-h-[36px]"
                              >
                                {remindingIds.has(t.id) ? 'Sending...' : remindedIds.has(t.id) ? 'Reminded ✓' : 'Remind'}
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Inline editor for pending_acceptance */}
                        {t.status === 'pending_acceptance' && iCreatedIt && editingId === t.id && (
                          <div className="mt-2 p-3 bg-bg-soft rounded-xl border border-border">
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
                        {t.status !== 'settled' && t.status !== 'pending_acceptance' && (
                          <div className="pt-1 flex gap-2 flex-wrap">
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
                                    {friendFirstName} claims paid ₹{formatAmount(p.amount)} → You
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
                                  Sent ₹{formatAmount(pending[0]?.amount)} → {friendFirstName} · Waiting confirmation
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
                      </Card>
                    </div>
                  )
                })}
              </div>
            </section>
          ))}

          {hasMore && (
            <Button variant="secondary" onClick={loadMore} loading={loadingMore} className="w-full">
              {loadingMore ? 'Loading...' : 'Load more'}
            </Button>
          )}
        </div>
      )}

      {/* Sticky Bottom Add Transaction Bar */}
      <div className="sticky bottom-[calc(76px+env(safe-area-inset-bottom))] min-[900px]:bottom-4 z-20 mt-6">
        <div className="bg-bg/95 backdrop-blur-sm border border-border rounded-2xl p-2 shadow-md">
          <Button
            onClick={() => { if (guardNotSuspended()) navigate(`/add-transaction?friendId=${friendId}`) }}
            className="w-full flex items-center justify-center gap-2"
          >
            <Plus size={18} aria-hidden="true" /> Add Transaction
          </Button>
        </div>
      </div>

      {friend && (
        <UpiPaymentModal
          isOpen={upiModalState.isOpen}
          onClose={() => setUpiModalState((prev) => ({ ...prev, isOpen: false }))}
          friend={friend}
          amount={upiModalState.amount}
          reason={upiModalState.reason}
          transactionId={upiModalState.transactionId}
          onMarkPaid={handleMarkPaid}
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
