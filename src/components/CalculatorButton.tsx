import { Calculator } from 'lucide-react'
import Button from './Button'
import { useCalculatorStore } from '../store/calculatorStore'

type CalculatorButtonProps = {
  variant?: 'icon' | 'toolbar'
  className?: string
}

export default function CalculatorButton({
  variant = 'icon',
  className = '',
}: CalculatorButtonProps) {
  const openCalculator = useCalculatorStore((s) => s.open)

  if (variant === 'toolbar') {
    return (
      <Button
        type="button"
        variant="secondary"
        onClick={openCalculator}
        aria-label="Open calculator"
        title="Calculator"
        className={`flex items-center justify-center gap-2 px-4 ${className}`.trim()}
      >
        <Calculator size={18} aria-hidden="true" />
      </Button>
    )
  }

  return (
    <button
      type="button"
      onClick={openCalculator}
      className={`dashboard-notifications transition-colors ${className}`.trim()}
      aria-label="Open calculator"
      title="Calculator"
    >
      <Calculator size={21} aria-hidden="true" />
    </button>
  )
}
