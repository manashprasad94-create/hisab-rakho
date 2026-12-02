import { useEffect, useMemo, useState } from 'react'
import {
  X,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  MoreHorizontal,
} from 'lucide-react'
import Button from './Button'
import {
  CATEGORY_ICONS,
  formatOrdinalDate,
  type ExpenseRecord,
} from '../lib/expenseDisplay'

function formatCompactRupees(amount: number): string {
  if (amount >= 100000) return `₹${(amount / 100000).toFixed(1).replace(/\.0$/, '')}L`
  if (amount >= 10000) return `₹${(amount / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `₹${Math.round(amount)}`
}

interface ExpenseSummaryModalProps {
  isOpen: boolean
  onClose: () => void
  selectedMonth: string
  monthLabel: string
  onChangeMonth: (delta: number) => void
  expenses: ExpenseRecord[]
  summary: {
    summary: Record<string, number>
    total: number
    count: number
  }
  loading?: boolean
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

export default function ExpenseSummaryModal({
  isOpen,
  onClose,
  selectedMonth,
  monthLabel,
  onChangeMonth,
  expenses,
  summary,
  loading = false,
}: ExpenseSummaryModalProps) {
  const [selectedDay, setSelectedDay] = useState<string | null>(null)

  useEffect(() => {
    setSelectedDay(null)
  }, [selectedMonth])

  useEffect(() => {
    if (!isOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, onClose])

  const dailyData = useMemo(() => {
    const map: Record<string, { total: number; items: ExpenseRecord[] }> = {}
    for (const expense of expenses) {
      if (!expense.spent_on.startsWith(selectedMonth)) continue
      if (!map[expense.spent_on]) {
        map[expense.spent_on] = { total: 0, items: [] }
      }
      map[expense.spent_on].total += Number(expense.amount)
      map[expense.spent_on].items.push(expense)
    }
    return map
  }, [expenses, selectedMonth])

  const calendarCells = useMemo(() => {
    const [year, month] = selectedMonth.split('-').map(Number)
    const firstDayWeekday = new Date(year, month - 1, 1).getDay()
    const daysInMonth = new Date(year, month, 0).getDate()

    const cells: Array<{ day: number; isoDate: string } | null> = []
    for (let i = 0; i < firstDayWeekday; i += 1) {
      cells.push(null)
    }
    for (let day = 1; day <= daysInMonth; day += 1) {
      const isoDate = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
      cells.push({ day, isoDate })
    }
    return cells
  }, [selectedMonth])

  if (!isOpen) return null

  const selectedDayInfo = selectedDay ? dailyData[selectedDay] : undefined
  const categoryEntries = Object.entries(summary.summary).sort((a, b) => b[1] - a[1])

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Expenses summary"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-2xl bg-[var(--color-bg)] border border-[var(--color-border)] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-[var(--color-border)] shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[var(--color-surface-muted)] flex items-center justify-center text-[var(--color-primary)] shrink-0">
              <CalendarDays size={18} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold leading-tight text-[var(--color-text)]">
                Spending Summary
              </h2>
              <p className="text-xs text-[var(--color-text-muted)]">
                Calendar &amp; category breakdown
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="icon-button text-[var(--color-text-muted)]"
            aria-label="Close summary"
          >
            <X size={18} />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="p-5 overflow-y-auto space-y-5">
          {/* Month Switcher + Total */}
          <div className="rounded-xl bg-[var(--color-surface-muted)] p-3.5 border border-[var(--color-border)]">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onChangeMonth(-1)}
                className="icon-button text-[var(--color-text)]"
                aria-label="Previous month"
              >
                <ChevronLeft size={18} />
              </button>
              <div className="text-center">
                <p className="text-sm font-semibold text-[var(--color-text)]">{monthLabel}</p>
                <p className="text-xs text-[var(--color-text-muted)] tabular-nums">
                  {loading
                    ? 'Loading...'
                    : `₹${summary.total.toFixed(2)} across ${summary.count} expense${summary.count === 1 ? '' : 's'}`}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onChangeMonth(1)}
                className="icon-button text-[var(--color-text)]"
                aria-label="Next month"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>

          {/* Monthly Calendar */}
          <div>
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)]">
                Daily Calendar
              </h3>
              <span className="text-[11px] text-[var(--color-text-muted)]">
                Tap a day for details
              </span>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center mb-1.5">
              {WEEKDAYS.map((dayName) => (
                <div
                  key={dayName}
                  className="text-[11px] font-semibold text-[var(--color-text-muted)] py-1"
                >
                  {dayName}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 gap-1">
              {calendarCells.map((cell, idx) => {
                if (!cell) {
                  return <div key={`empty-${idx}`} className="min-h-[48px]" />
                }

                const dayInfo = dailyData[cell.isoDate]
                const hasSpending = Boolean(dayInfo && dayInfo.total > 0)
                const isSelected = selectedDay === cell.isoDate

                return (
                  <button
                    key={cell.isoDate}
                    type="button"
                    onClick={() =>
                      setSelectedDay((cur) => (cur === cell.isoDate ? null : cell.isoDate))
                    }
                    aria-current={isSelected ? 'date' : undefined}
                    aria-label={`${formatOrdinalDate(cell.isoDate)}${hasSpending ? `, spent ₹${dayInfo.total.toFixed(2)}` : ', no expenses'}`}
                    className={`min-h-[48px] rounded-xl p-1 flex flex-col items-center justify-center border transition-colors ${
                      isSelected
                        ? 'bg-[var(--color-accent-soft)] border-[var(--color-primary)] text-[var(--color-primary)]'
                        : hasSpending
                          ? 'bg-[var(--color-surface-muted)] border-[var(--color-border)] text-[var(--color-text)] hover:border-[var(--color-primary)]'
                          : 'bg-transparent border-transparent text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)]'
                    }`}
                  >
                    <span className={`text-xs leading-none ${isSelected || hasSpending ? 'font-bold' : 'font-medium'}`}>
                      {cell.day}
                    </span>
                    {hasSpending && (
                      <span
                        className={`mt-1 text-[10px] leading-none font-semibold tabular-nums truncate max-w-full ${
                          isSelected ? 'text-[var(--color-primary)]' : 'text-[var(--color-receive)]'
                        }`}
                      >
                        {formatCompactRupees(dayInfo.total)}
                      </span>
                    )}
                  </button>
                )
              })}
            </div>
          </div>

          {/* Selected Day Expenses */}
          {selectedDay && (
            <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-soft)] p-3.5">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <p className="text-sm font-bold text-[var(--color-text)]">
                  {formatOrdinalDate(selectedDay)}
                </p>
                <span className="text-sm font-bold text-[var(--color-primary)] tabular-nums">
                  ₹{(selectedDayInfo?.total ?? 0).toFixed(2)}
                </span>
              </div>

              {!selectedDayInfo || selectedDayInfo.items.length === 0 ? (
                <p className="text-xs text-[var(--color-text-muted)]">
                  No expenses recorded on this day.
                </p>
              ) : (
                <div className="space-y-2">
                  {selectedDayInfo.items.map((item) => {
                    const Icon = CATEGORY_ICONS[item.category] || MoreHorizontal
                    return (
                      <div
                        key={item.id}
                        className="flex items-center justify-between gap-3 rounded-xl bg-[var(--color-bg)] border border-[var(--color-border)] px-3 py-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-8 h-8 rounded-full bg-primary/10 flex items-center justify-center shrink-0">
                            <Icon size={14} className="text-primary" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-[var(--color-text)] truncate">
                              {item.note || 'No reason'}
                            </p>
                            <p className="text-xs text-[var(--color-text-muted)] capitalize">
                              {item.category} · {item.payment_mode || 'online'}
                            </p>
                          </div>
                        </div>
                        <p className="text-sm font-semibold text-[var(--color-text)] tabular-nums shrink-0">
                          ₹{Number(item.amount).toFixed(2)}
                        </p>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}

          {/* Category-wise Distribution */}
          <div>
            <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-muted)] mb-2.5">
              By Category
            </h3>

            {categoryEntries.length === 0 ? (
              <div className="rounded-xl border border-[var(--color-border)] p-4 text-center">
                <p className="text-xs text-[var(--color-text-muted)]">
                  No category spending for {monthLabel}.
                </p>
              </div>
            ) : (
              <div className="rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] p-3.5 space-y-3">
                {categoryEntries.map(([cat, amt]) => {
                  const Icon = CATEGORY_ICONS[cat] || MoreHorizontal
                  const pct = summary.total > 0 ? (amt / summary.total) * 100 : 0
                  return (
                    <div key={cat}>
                      <div className="flex justify-between items-center text-sm mb-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <Icon size={14} className="text-primary shrink-0" />
                          <span className="capitalize font-medium text-[var(--color-text)]">
                            {cat}
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className="text-xs text-[var(--color-text-muted)]">
                            {Math.round(pct)}%
                          </span>
                          <span className="font-semibold text-[var(--color-text)]">
                            ₹{amt.toFixed(2)}
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 bg-bg-soft rounded-full overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[var(--color-border)] shrink-0">
          <Button type="button" variant="secondary" onClick={onClose} className="w-full text-sm">
            Close
          </Button>
        </div>
      </div>
    </div>
  )
}
