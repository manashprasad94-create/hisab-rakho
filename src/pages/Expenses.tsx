import LoadingState from '../components/LoadingState'
import StatusMessage from '../components/StatusMessage'
import PageHeader from '../components/PageHeader'
import { Input } from '../components/FormControls'
import { useCallback, useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Plus,
  Wallet,
  Trash2,
  MoreHorizontal,
  Search,
  Download,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  Pencil,
  CalendarDays,
  Check,
} from 'lucide-react'
import { listExpenses, deleteExpense, updateExpense, getCategorySummary } from '../lib/expenses'
import Card from '../components/card'
import Button from '../components/Button'
import EmptyState from '../components/EmptyState'
import ExpenseSummaryModal from '../components/ExpenseSummaryModal'
import CalculatorButton from '../components/CalculatorButton'
import {
  CATEGORY_ICONS,
  formatOrdinalDate,
  type ExpenseRecord,
} from '../lib/expenseDisplay'
import { exportToCsv } from '../lib/exportCsv'
import { localDate } from '../lib/localDate'
import { guardNotSuspended } from '../lib/suspension'

export default function Expenses() {
  const navigate = useNavigate()
  const [expenses, setExpenses] = useState<ExpenseRecord[]>([])
  const [summary, setSummary] = useState<{ summary: Record<string, number>; total: number; count: number }>({
    summary: {},
    total: 0,
    count: 0,
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [filterQuery, setFilterQuery] = useState('')
  const [selectedMonth, setSelectedMonth] = useState(() => localDate(true))
  const [expandedDates, setExpandedDates] = useState<Set<string>>(() => new Set())
  const [editingDateKey, setEditingDateKey] = useState<string | null>(null)
  const [summaryOpen, setSummaryOpen] = useState(false)

  const loadData = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const list = await listExpenses(selectedMonth)
      const sum = await getCategorySummary(selectedMonth, list)
      setExpenses(list)
      setSummary(sum)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load expenses')
    } finally {
      setLoading(false)
    }
  }, [selectedMonth])

  useEffect(() => {
    loadData()
  }, [loadData])

  const changeMonth = (delta: number) => {
    let [year, month] = selectedMonth.split('-').map(Number)
    month += delta
    if (month > 12) {
      month = 1
      year += 1
    }
    if (month < 1) {
      month = 12
      year -= 1
    }
    setSelectedMonth(`${year}-${String(month).padStart(2, '0')}`)
    setExpandedDates(new Set())
    setEditingDateKey(null)
    setEditingId(null)
    setConfirmDeleteId(null)
  }

  const toggleDate = (dateKey: string) => {
    setExpandedDates((prev) => {
      const next = new Set(prev)
      if (next.has(dateKey)) {
        next.delete(dateKey)
        if (editingDateKey === dateKey) {
          setEditingDateKey(null)
          setEditingId(null)
          setConfirmDeleteId(null)
        }
      } else {
        next.add(dateKey)
      }
      return next
    })
  }

  const toggleDateEditMode = (dateKey: string) => {
    if (editingDateKey === dateKey) {
      setEditingDateKey(null)
      setEditingId(null)
      setConfirmDeleteId(null)
    } else {
      setEditingDateKey(dateKey)
      setEditingId(null)
      setConfirmDeleteId(null)
    }
  }

  const monthLabel = new Date(selectedMonth + '-01T12:00:00').toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  })

  // Filter the expense list to the selected month too, so history matches the summary
  const monthFilteredExpenses = expenses.filter((e) => e.spent_on.startsWith(selectedMonth))

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const filteredExpenses = monthFilteredExpenses.filter(
    (e) =>
      e.note?.toLowerCase().includes(filterQuery.toLowerCase()) ||
      e.category?.toLowerCase().includes(filterQuery.toLowerCase())
  )

  const groupedByDate = filteredExpenses.reduce((groups: Record<string, ExpenseRecord[]>, e) => {
    const dateKey = e.spent_on
    if (!groups[dateKey]) groups[dateKey] = []
    groups[dateKey].push(e)
    return groups
  }, {})

  const [editingId, setEditingId] = useState<string | null>(null)
  const [editAmount, setEditAmount] = useState('')
  const [editNote, setEditNote] = useState('')
  const [editMode, setEditMode] = useState<'cash' | 'online'>('online')

  const startEdit = (e: ExpenseRecord) => {
    setEditingId(e.id)
    setEditAmount(String(e.amount))
    setEditNote(e.note || '')
    setEditMode(e.payment_mode === 'cash' ? 'cash' : 'online')
    setConfirmDeleteId(null)
  }

  const saveEdit = async (id: string) => {
    if (!editAmount || Number(editAmount) <= 0) return
    try {
      await updateExpense(id, { amount: Number(editAmount), note: editNote, payment_mode: editMode })
      setEditingId(null)
      loadData()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update expense')
    }
  }

  const handleDeleteClick = (id: string) => {
    if (confirmDeleteId === id) {
      deleteExpense(id)
        .then(() => {
          setEditingId(null)
          loadData()
        })
        .catch((err) => {
          setError(err instanceof Error ? err.message : 'Could not delete expense')
        })
      setConfirmDeleteId(null)
    } else {
      setConfirmDeleteId(id)
      setTimeout(() => setConfirmDeleteId((cur) => (cur === id ? null : cur)), 3000)
    }
  }

  const isSearching = filterQuery.trim().length > 0

  return (
    <div className="app-page">
      <PageHeader title={<> Expenses </>} />

      <div className="bg-primary text-white rounded-2xl p-6 mb-4 shadow-sm">
        <div className="flex items-center justify-between mb-2">
          <button onClick={() => changeMonth(-1)} className="icon-button" aria-label="Previous month">
            <ChevronLeft size={18} />
          </button>
          <p className="text-sm font-medium">{monthLabel}</p>
          <button onClick={() => changeMonth(1)} className="icon-button" aria-label="Next month">
            <ChevronRight size={18} />
          </button>
        </div>
        <p className="text-3xl font-semibold mt-1">₹{summary.total.toFixed(2)}</p>
        <p className="text-xs opacity-70 mt-1">{summary.count} expenses</p>
      </div>

      <div className="flex gap-2 mb-5">
        <Button onClick={() => { if (guardNotSuspended()) navigate('/add-expense') }} className="flex-1 min-w-[140px] flex items-center justify-center gap-2">
          <Plus size={18} /> Add Expense
        </Button>
        <Button
          variant="secondary"
          onClick={() => setSummaryOpen(true)}
          className="flex items-center justify-center gap-2 px-4"
        >
          <CalendarDays size={18} /> Summary
        </Button>
        {expenses.length > 0 && (
          <Button
            variant="secondary"
            onClick={() =>
              exportToCsv(
                'hisab-kitab-expenses.csv',
                expenses.map((e) => ({
                  date: e.spent_on,
                  category: e.category,
                  amount: e.amount,
                  note: e.note,
                }))
              )
            }
            aria-label="Export expenses"
            title="Export expenses"
            className="flex items-center justify-center gap-2 px-4"
          >
            <Download size={18} />
          </Button>
        )}
        <CalculatorButton variant="toolbar" />
      </div>

      <h2 className="text-sm font-semibold text-text-muted mb-3">Expenses this month</h2>

      {error && <StatusMessage>{error}</StatusMessage>}

      {expenses.length > 3 && (
        <div className="relative mb-3">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-text-muted" />
          <Input
            aria-label="Search records"
            type="text"
            value={filterQuery}
            onChange={(e) => setFilterQuery(e.target.value)}
            placeholder="Search by note or category..."
            className="w-full pl-8 pr-3 py-2 border border-border rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : filteredExpenses.length === 0 ? (
        <Card className="p-2">
          <EmptyState
            icon={Wallet}
            title={filterQuery ? 'No matching expenses' : 'No expenses this month'}
            subtitle={
              filterQuery
                ? 'Try another search or clear the search field.'
                : 'Add an expense to start tracking spending for this month.'
            }
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {Object.entries(groupedByDate).map(([dateKey, items]) => {
            const dayTotal = items.reduce((sum, item) => sum + Number(item.amount), 0)
            const isExpanded = isSearching || expandedDates.has(dateKey)
            const isDateEditing = editingDateKey === dateKey
            const formattedDate = formatOrdinalDate(dateKey)

            return (
              <Card key={dateKey} className="overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleDate(dateKey)}
                  aria-expanded={isExpanded}
                  className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--color-surface-muted)] transition-colors"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text">{formattedDate}</p>
                    <p className="text-xs text-text-muted mt-0.5">
                      {items.length} expense{items.length > 1 ? 's' : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <p className="font-semibold text-sm text-text tabular-nums">
                      ₹{dayTotal.toFixed(2)}
                    </p>
                    {isExpanded ? (
                      <ChevronUp size={16} className="text-text-muted" />
                    ) : (
                      <ChevronDown size={16} className="text-text-muted" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="border-t border-border">
                    <div className="px-4 py-2 bg-[var(--color-surface-muted)]/50 border-b border-border flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-text-muted">
                        {isDateEditing ? 'Select an item to edit' : 'Details'}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleDateEditMode(dateKey)}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-primary px-2.5 py-1 rounded-lg hover:bg-[var(--color-surface-muted)] transition-colors"
                      >
                        {isDateEditing ? (
                          <>
                            <Check size={13} /> Done
                          </>
                        ) : (
                          <>
                            <Pencil size={13} /> Edit
                          </>
                        )}
                      </button>
                    </div>

                    <ul className="divide-y divide-border m-0 p-0 list-none">
                      {items.map((e) => {
                        const Icon = CATEGORY_ICONS[e.category] || MoreHorizontal
                        const isEditingThisItem = isDateEditing && editingId === e.id

                        if (isEditingThisItem) {
                          return (
                            <li key={e.id} className="p-4 bg-[var(--color-bg-soft)]">
                              <label
                                htmlFor={`expense-amount-${e.id}`}
                                className="block text-xs mb-1 text-text-muted font-medium"
                              >
                                Amount
                              </label>
                              <Input
                                id={`expense-amount-${e.id}`}
                                type="number"
                                value={editAmount}
                                onChange={(ev) => setEditAmount(ev.target.value)}
                                className="w-full mb-2 px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                              />
                              <label
                                htmlFor={`expense-note-${e.id}`}
                                className="block text-xs mb-1 text-text-muted font-medium"
                              >
                                Reason / Details
                              </label>
                              <Input
                                id={`expense-note-${e.id}`}
                                type="text"
                                value={editNote}
                                onChange={(ev) => setEditNote(ev.target.value)}
                                className="w-full mb-2 px-3 py-2 border border-border rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary"
                              />
                              <div className="flex gap-2 mb-3">
                                <button
                                  aria-pressed={editMode === 'cash'}
                                  type="button"
                                  onClick={() => setEditMode('cash')}
                                  className={`flex-1 py-1.5 rounded-lg text-xs font-medium border ${
                                    editMode === 'cash'
                                      ? 'bg-primary text-white border-primary'
                                      : 'border-border text-text-muted'
                                  }`}
                                >
                                  Cash
                                </button>
                                <button
                                  aria-pressed={editMode === 'online'}
                                  type="button"
                                  onClick={() => setEditMode('online')}
                                  className={`flex-1 py-1.5 rounded-lg text-xs font-medium border ${
                                    editMode === 'online'
                                      ? 'bg-primary text-white border-primary'
                                      : 'border-border text-text-muted'
                                  }`}
                                >
                                  Online
                                </button>
                              </div>
                              <div className="flex gap-2">
                                <Button onClick={() => saveEdit(e.id)} size="sm" className="flex-1">
                                  Save
                                </Button>
                                <Button
                                  variant="secondary"
                                  size="sm"
                                  onClick={() => {
                                    setEditingId(null)
                                    setConfirmDeleteId(null)
                                  }}
                                  className="flex-1"
                                >
                                  Cancel
                                </Button>
                                <Button
                                  variant="danger"
                                  size="sm"
                                  onClick={() => handleDeleteClick(e.id)}
                                  aria-label={confirmDeleteId === e.id ? 'Confirm deleting expense' : 'Delete expense'}
                                >
                                  {confirmDeleteId === e.id ? 'Confirm?' : <Trash2 size={14} />}
                                </Button>
                              </div>
                            </li>
                          )
                        }

                        if (isDateEditing) {
                          return (
                            <li key={e.id}>
                              <button
                                type="button"
                                onClick={() => startEdit(e)}
                                className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-[var(--color-surface-muted)] transition-colors"
                              >
                                <div className="flex items-center gap-3 min-w-0">
                                  <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                                    <Icon size={14} className="text-primary" />
                                  </div>
                                  <div className="min-w-0">
                                    <p className="text-sm font-semibold text-text truncate">
                                      {e.note || 'No reason'}
                                    </p>
                                    <p className="text-xs text-text-muted capitalize">
                                      {e.category} · {e.payment_mode || 'online'}
                                    </p>
                                  </div>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <p className="font-semibold text-sm text-text tabular-nums">
                                    ₹{Number(e.amount).toFixed(2)}
                                  </p>
                                  <Pencil size={14} className="text-primary" />
                                </div>
                              </button>
                            </li>
                          )
                        }

                        return (
                          <li
                            key={e.id}
                            className="px-4 py-3 flex items-center justify-between gap-3"
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                                <Icon size={14} className="text-primary" />
                              </div>
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-text truncate">
                                  {e.note || 'No reason'}
                                </p>
                                <p className="text-xs text-text-muted capitalize">
                                  {e.category} · {e.payment_mode || 'online'}
                                </p>
                              </div>
                            </div>
                            <p className="font-semibold text-sm text-text tabular-nums shrink-0">
                              ₹{Number(e.amount).toFixed(2)}
                            </p>
                          </li>
                        )
                      })}
                    </ul>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}

      <ExpenseSummaryModal
        isOpen={summaryOpen}
        onClose={() => setSummaryOpen(false)}
        selectedMonth={selectedMonth}
        monthLabel={monthLabel}
        onChangeMonth={changeMonth}
        expenses={monthFilteredExpenses}
        summary={summary}
        loading={loading}
      />
    </div>
  )
}
