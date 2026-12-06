import { useEffect, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Calculator, Check, Copy, Delete, Divide, Equal, Minus, Plus, X } from 'lucide-react'
import { useCalculatorStore, type Operator } from '../store/calculatorStore'

function formatDisplayValue(raw: string): string {
  if (raw === 'Error' || raw === '') return raw
  const hasTrailingDot = raw.endsWith('.')
  const [intPart, decPart] = raw.split('.')
  const numericInt = Number(intPart)
  if (!Number.isFinite(numericInt)) return raw
  const formattedInt =
    intPart === '-0'
      ? '-0'
      : numericInt.toLocaleString('en-IN', { maximumFractionDigits: 0 })
  if (hasTrailingDot) return `${formattedInt}.`
  if (decPart !== undefined) return `${formattedInt}.${decPart}`
  return formattedInt
}

export default function CalculatorModal() {
  const {
    isOpen,
    display,
    operator,
    waitingForOperand,
    expression,
    error,
    close,
    inputDigit,
    inputDecimal,
    chooseOperator,
    evaluate,
    backspace,
    clear,
  } = useCalculatorStore()

  const [copied, setCopied] = useState(false)
  const { pathname } = useLocation()

  useEffect(() => {
    useCalculatorStore.getState().close()
  }, [pathname])

  useEffect(() => {
    if (!isOpen) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return

      const { key } = event
      if (key === 'Escape') {
        event.preventDefault()
        close()
        return
      }
      if (/^[0-9]$/.test(key)) {
        event.preventDefault()
        inputDigit(key)
        return
      }
      if (key === '.') {
        event.preventDefault()
        inputDecimal()
        return
      }
      if (key === '+' || key === '-' || key === '*' || key === '/') {
        event.preventDefault()
        chooseOperator(key as Operator)
        return
      }
      if (key === 'Enter' || key === '=') {
        event.preventDefault()
        evaluate()
        return
      }
      if (key === 'Backspace') {
        event.preventDefault()
        backspace()
        return
      }
      if (key === 'Delete' || key.toLowerCase() === 'c') {
        event.preventDefault()
        clear()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [isOpen, close, inputDigit, inputDecimal, chooseOperator, evaluate, backspace, clear])

  if (!isOpen) return null

  const handleCopyResult = () => {
    if (error || display === 'Error') return
    navigator.clipboard.writeText(display).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    }).catch(() => {})
  }

  const formattedDisplay = formatDisplayValue(display)
  const displaySizeClass =
    formattedDisplay.length > 13
      ? 'text-2xl'
      : formattedDisplay.length > 9
        ? 'text-3xl'
        : 'text-4xl'

  const isOpActive = (op: Operator) => operator === op && waitingForOperand

  const digitButtonClass =
    'h-13 rounded-xl border border-[var(--color-border)] bg-[var(--color-bg)] text-[var(--color-text)] text-lg font-semibold hover:bg-[var(--color-surface-muted)] active:scale-[0.98] transition-all flex items-center justify-center tabular-nums'

  const operatorButtonClass = (op: Operator) =>
    `h-13 rounded-xl border text-lg font-bold active:scale-[0.98] transition-all flex items-center justify-center ${
      isOpActive(op)
        ? 'bg-[var(--color-accent-soft)] border-[var(--color-primary)] text-[var(--color-primary)]'
        : 'bg-[var(--color-surface-muted)] border-[var(--color-border)] text-[var(--color-primary)] hover:brightness-95'
    }`

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Calculator"
      onClick={close}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[340px] rounded-2xl bg-[var(--color-bg)] border border-[var(--color-border)] shadow-2xl overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-2">
            <span className="w-8 h-8 rounded-lg bg-[var(--color-accent-soft)] text-[var(--color-primary)] flex items-center justify-center">
              <Calculator size={17} aria-hidden="true" />
            </span>
            <h2 className="text-sm font-bold text-[var(--color-text)]">Calculator</h2>
          </div>
          <button
            type="button"
            onClick={close}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] transition-colors"
            aria-label="Close calculator"
          >
            <X size={18} />
          </button>
        </div>

        {/* Display */}
        <div className="px-4 py-4 bg-[var(--color-bg-soft)] border-b border-[var(--color-border)]">
          <div className="flex items-center justify-between gap-2 min-h-[20px] mb-1">
            <button
              type="button"
              onClick={handleCopyResult}
              disabled={Boolean(error)}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--color-text-muted)] hover:text-[var(--color-primary)] disabled:opacity-40 transition-colors"
              aria-label="Copy calculated value"
              title="Copy result"
            >
              {copied ? (
                <>
                  <Check size={12} className="text-[var(--color-receive)]" />
                  <span className="text-[var(--color-receive)]">Copied</span>
                </>
              ) : (
                <>
                  <Copy size={12} />
                  <span>Copy</span>
                </>
              )}
            </button>
            <p className="text-xs text-[var(--color-text-muted)] tabular-nums truncate text-right">
              {error ? error : expression || '\u00A0'}
            </p>
          </div>
          <p
            className={`font-bold tracking-tight text-right tabular-nums truncate ${displaySizeClass} ${
              error ? 'text-[var(--color-owe)]' : 'text-[var(--color-text)]'
            }`}
            aria-live="polite"
          >
            {formattedDisplay}
          </p>
        </div>

        {/* Keypad */}
        <div
          className="p-3.5 grid grid-cols-4 gap-2"
          style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))' }}
        >
          <button
            type="button"
            onClick={clear}
            className="col-span-2 h-13 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] text-[var(--color-owe)] text-base font-bold hover:brightness-95 active:scale-[0.98] transition-all"
            aria-label="Clear"
          >
            C
          </button>
          <button
            type="button"
            onClick={backspace}
            className="h-13 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface-muted)] text-[var(--color-text)] hover:brightness-95 active:scale-[0.98] transition-all flex items-center justify-center"
            aria-label="Backspace"
          >
            <Delete size={19} />
          </button>
          <button
            type="button"
            onClick={() => chooseOperator('/')}
            className={operatorButtonClass('/')}
            aria-label="Divide"
          >
            <Divide size={19} />
          </button>

          {['7', '8', '9'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => inputDigit(digit)}
              className={digitButtonClass}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => chooseOperator('*')}
            className={operatorButtonClass('*')}
            aria-label="Multiply"
          >
            <X size={19} />
          </button>

          {['4', '5', '6'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => inputDigit(digit)}
              className={digitButtonClass}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => chooseOperator('-')}
            className={operatorButtonClass('-')}
            aria-label="Subtract"
          >
            <Minus size={19} />
          </button>

          {['1', '2', '3'].map((digit) => (
            <button
              key={digit}
              type="button"
              onClick={() => inputDigit(digit)}
              className={digitButtonClass}
            >
              {digit}
            </button>
          ))}
          <button
            type="button"
            onClick={() => chooseOperator('+')}
            className={operatorButtonClass('+')}
            aria-label="Add"
          >
            <Plus size={19} />
          </button>

          <button
            type="button"
            onClick={() => inputDigit('0')}
            className={`${digitButtonClass} col-span-2`}
          >
            0
          </button>
          <button
            type="button"
            onClick={inputDecimal}
            className={digitButtonClass}
            aria-label="Decimal point"
          >
            .
          </button>
          <button
            type="button"
            onClick={evaluate}
            className="h-13 rounded-xl bg-[var(--color-accent)] text-[#162438] text-lg font-bold hover:brightness-95 active:scale-[0.98] transition-all flex items-center justify-center"
            aria-label="Equals"
          >
            <Equal size={20} />
          </button>
        </div>
      </div>
    </div>
  )
}
