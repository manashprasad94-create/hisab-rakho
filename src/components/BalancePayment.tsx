import { useState } from 'react'
import Button from './Button'
import { Input } from './FormControls'

type Props = {
  balance: number
  hasOpposingDues: boolean
  friend: string
  adjustedAmount?: number
  onUndo: () => Promise<boolean>
  onRecord: (amount: number, offsetOnly: boolean) => Promise<boolean>
}

export default function BalancePayment({ balance, friend, hasOpposingDues, adjustedAmount, onUndo, onRecord }: Props) {
  const [mode, setMode] = useState<'payment' | 'offset' | null>(null)
  const [raw, setRaw] = useState('')
  const [busy, setBusy] = useState(false)
  const cents = Math.round(Number(raw) * 100)
  const limit = Math.round(Math.abs(balance) * 100)
  const valid = /^\d+(?:\.\d{1,2})?$/.test(raw) && cents > 0 && cents <= limit
  const receiving = balance > 0
  const offset = mode === 'offset'
  const remaining = ((limit - cents) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })

  if (!mode) return (
    <div className="basis-full flex flex-wrap items-center gap-2">
      {limit > 0 && <Button size="sm" disabled={busy} onClick={() => setMode('payment')}>Partial payment</Button>}
      {hasOpposingDues && (
        <>
          <Button size="sm" variant="secondary" disabled={busy} aria-describedby="dues-help"
            onClick={() => setMode('offset')}>Adjust Dues</Button>
          <p id="dues-help" className="basis-full text-xs text-text-muted">
            Cancel out what you owe each other. No money moves.
          </p>
        </>
      )}
      {adjustedAmount != null && (
        <div className="basis-full flex items-center justify-between gap-2 border-t border-border pt-2">
          <span role="status" className="text-sm">
            ₹{Number(adjustedAmount).toLocaleString('en-IN')} adjusted against mutual dues
          </span>
          <Button size="sm" variant="ghost" loading={busy} aria-label="Undo last dues adjustment"
            onClick={async () => {
              if (busy) return
              setBusy(true)
              try { await onUndo() } finally { setBusy(false) }
            }}>Undo</Button>
        </div>
      )}
    </div>
  )

  return (
    <form className="basis-full border-t border-border pt-3 space-y-3 text-sm"
      onSubmit={async event => {
        event.preventDefault()
        if (busy || (!offset && !valid)) return
        setBusy(true)
        try {
          if (await onRecord(offset ? 0 : cents / 100, offset)) {
            setMode(null)
            setRaw('')
          }
        } finally { setBusy(false) }
      }}>
      {offset ? (
        <p>We’ll match the newest unpaid expenses first. Your net balance stays the same.
          You can undo your last adjustment here.</p>
      ) : (
        <>
          <label className="block font-semibold" htmlFor="balance-payment">
            {receiving ? `Received from ${friend}` : `Paid to ${friend}`} (₹)
          </label>
          <Input id="balance-payment" inputMode="decimal" placeholder="0.00" autoComplete="off"
            aria-describedby="payment-preview" value={raw} disabled={busy}
            onChange={e => setRaw(e.target.value)} />
          <p className="text-text-muted text-xs" id="payment-preview" aria-live="polite">
            {raw && !valid ? 'Enter a positive amount up to the balance, with at most two decimal places.'
              : <>{valid && <strong>₹{remaining} left{receiving ? '' : ' after confirmation'}. </strong>}
                Newest unpaid expense first. {receiving ? 'Only record money already received.' : `${friend} must confirm receipt.`}</>}
          </p>
        </>
      )}
      <div className="flex gap-2 flex-wrap">
        <Button size="sm" type="submit" loading={busy} disabled={!offset && !valid}>
          {offset ? 'Adjust Dues' : receiving ? 'Confirm receipt' : 'I’ve paid'}
        </Button>
        <Button size="sm" variant="secondary" type="button" disabled={busy}
          onClick={() => { setMode(null); setRaw('') }}>Cancel</Button>
      </div>
    </form>
  )
}
