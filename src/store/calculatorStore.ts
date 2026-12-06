import { create } from 'zustand'

export type Operator = '+' | '-' | '*' | '/'

type CalculatorState = {
  isOpen: boolean
  display: string
  previousValue: number | null
  operator: Operator | null
  waitingForOperand: boolean
  lastOperator: Operator | null
  lastOperand: number | null
  expression: string
  error: string | null
  open: () => void
  close: () => void
  inputDigit: (digit: string) => void
  inputDecimal: () => void
  chooseOperator: (nextOp: Operator) => void
  evaluate: () => void
  backspace: () => void
  clear: () => void
}

const OPERATOR_SYMBOLS: Record<Operator, string> = {
  '+': '+',
  '-': '−',
  '*': '×',
  '/': '÷',
}

function formatNumber(value: number): string {
  if (!Number.isFinite(value)) return 'Error'
  // Avoid IEEE-754 artifacts like 0.1 + 0.2 = 0.30000000000000004
  const rounded = Number(value.toPrecision(12))
  if (Object.is(rounded, -0)) return '0'
  return String(rounded)
}

function compute(left: number, right: number, operator: Operator): number | null {
  switch (operator) {
    case '+':
      return left + right
    case '-':
      return left - right
    case '*':
      return left * right
    case '/':
      if (right === 0) return null
      return left / right
  }
}

export const useCalculatorStore = create<CalculatorState>((set, get) => ({
  isOpen: false,
  display: '0',
  previousValue: null,
  operator: null,
  waitingForOperand: false,
  lastOperator: null,
  lastOperand: null,
  expression: '',
  error: null,

  open: () => set({ isOpen: true }),
  close: () => set({ isOpen: false }),

  clear: () =>
    set({
      display: '0',
      previousValue: null,
      operator: null,
      waitingForOperand: false,
      lastOperator: null,
      lastOperand: null,
      expression: '',
      error: null,
    }),

  inputDigit: (digit) => {
    const state = get()
    if (state.error) {
      set({
        display: digit,
        previousValue: null,
        operator: null,
        waitingForOperand: false,
        lastOperator: null,
        lastOperand: null,
        expression: '',
        error: null,
      })
      return
    }

    if (state.waitingForOperand) {
      set({
        display: digit,
        waitingForOperand: false,
        // Starting a fresh calculation after "=" if no pending operator
        ...(state.operator === null ? { expression: '', lastOperator: null, lastOperand: null } : {}),
      })
      return
    }

    if (state.display.replace('-', '').replace('.', '').length >= 14) return

    set({
      display: state.display === '0' ? digit : state.display + digit,
    })
  },

  inputDecimal: () => {
    const state = get()
    if (state.error) {
      set({
        display: '0.',
        previousValue: null,
        operator: null,
        waitingForOperand: false,
        lastOperator: null,
        lastOperand: null,
        expression: '',
        error: null,
      })
      return
    }

    if (state.waitingForOperand) {
      set({
        display: '0.',
        waitingForOperand: false,
        ...(state.operator === null ? { expression: '', lastOperator: null, lastOperand: null } : {}),
      })
      return
    }

    if (!state.display.includes('.')) {
      set({ display: state.display + '.' })
    }
  },

  chooseOperator: (nextOp) => {
    const state = get()
    if (state.error) return

    const currentValue = Number(state.display)
    if (!Number.isFinite(currentValue)) return

    // User pressed an operator right after another operator: swap operator
    if (state.operator !== null && state.waitingForOperand) {
      set({
        operator: nextOp,
        expression: `${formatNumber(state.previousValue ?? currentValue)} ${OPERATOR_SYMBOLS[nextOp]}`,
      })
      return
    }

    if (state.previousValue !== null && state.operator !== null) {
      const result = compute(state.previousValue, currentValue, state.operator)
      if (result === null || !Number.isFinite(result)) {
        set({
          display: 'Error',
          error: 'Cannot divide by zero',
          previousValue: null,
          operator: null,
          waitingForOperand: true,
          expression: '',
        })
        return
      }
      const formatted = formatNumber(result)
      set({
        display: formatted,
        previousValue: Number(formatted),
        operator: nextOp,
        waitingForOperand: true,
        lastOperator: null,
        lastOperand: null,
        expression: `${formatted} ${OPERATOR_SYMBOLS[nextOp]}`,
      })
      return
    }

    set({
      previousValue: currentValue,
      operator: nextOp,
      waitingForOperand: true,
      lastOperator: null,
      lastOperand: null,
      expression: `${formatNumber(currentValue)} ${OPERATOR_SYMBOLS[nextOp]}`,
    })
  },

  evaluate: () => {
    const state = get()
    if (state.error) return

    const currentValue = Number(state.display)
    if (!Number.isFinite(currentValue)) return

    if (state.operator !== null && state.previousValue !== null) {
      const rightOperand = currentValue
      const result = compute(state.previousValue, rightOperand, state.operator)
      if (result === null || !Number.isFinite(result)) {
        set({
          display: 'Error',
          error: 'Cannot divide by zero',
          previousValue: null,
          operator: null,
          waitingForOperand: true,
          expression: `${formatNumber(state.previousValue)} ${OPERATOR_SYMBOLS[state.operator]} ${formatNumber(rightOperand)} =`,
        })
        return
      }
      const formatted = formatNumber(result)
      set({
        display: formatted,
        previousValue: null,
        operator: null,
        waitingForOperand: true,
        lastOperator: state.operator,
        lastOperand: rightOperand,
        expression: `${formatNumber(state.previousValue)} ${OPERATOR_SYMBOLS[state.operator]} ${formatNumber(rightOperand)} =`,
      })
      return
    }

    // Repeat last operation when pressing "=" again
    if (state.lastOperator !== null && state.lastOperand !== null) {
      const result = compute(currentValue, state.lastOperand, state.lastOperator)
      if (result === null || !Number.isFinite(result)) {
        set({
          display: 'Error',
          error: 'Cannot divide by zero',
          previousValue: null,
          operator: null,
          waitingForOperand: true,
          expression: '',
        })
        return
      }
      const formatted = formatNumber(result)
      set({
        display: formatted,
        waitingForOperand: true,
        expression: `${formatNumber(currentValue)} ${OPERATOR_SYMBOLS[state.lastOperator]} ${formatNumber(state.lastOperand)} =`,
      })
    }
  },

  backspace: () => {
    const state = get()
    if (state.error) {
      state.clear()
      return
    }
    if (state.waitingForOperand) return

    if (state.display.length <= 1 || (state.display.length === 2 && state.display.startsWith('-'))) {
      set({ display: '0' })
      return
    }

    set({ display: state.display.slice(0, -1) })
  },
}))
