import { createPortal } from 'react-dom'
import type { ComponentProps } from 'react'
import UpiPaymentModal from './UpiPaymentModal'
import { useState } from 'react'
import Button from './Button'
import { Input } from './FormControls'

type Props = {
  balance: number
  hasOpposingDues: boolean
  friend: string
  upiFriend?: ComponentProps<typeof UpiPaymentModal>['friend']
  pending: boolean
  adjustedAmount?: number
  onUndo: () => Promise<boolean>
  onRecord: (amount: number, offsetOnly: boolean) => Promise<boolean>
}

export default function BalancePayment({ balance, friend, upiFriend, pending, hasOpposingDues, adjustedAmount, onUndo, onRecord }: Props) {
  const [mode, setMode] = useState<'payment' | 'offset' | null>(null)
  const [raw, setRaw] = useState('')
  const [busy, setBusy] = useState(false)
  const [partial, setPartial] = useState(false)
  const [upiOpen, setUpiOpen] = useState(false)
  const limit = Math.round(Math.abs(balance) * 100)
  const cents = partial ? Math.round(Number(raw) * 100) : limit
  const valid = !partial || (/^\d+(?:\.\d{1,2})?$/.test(raw) && cents > 0 && cents <= limit)
  const receiving = balance > 0
  const offset = mode === 'offset'
  const remaining = ((limit - cents) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })

  if (!mode) return (
    <div className="basis-full flex flex-wrap items-center gap-2">
      {limit > 0 && (pending
        ? <span role="status" className="text-xs">Awaiting payment confirmation</span>
        : <Button size="sm" disabled={busy} onClick={() => { setPartial(false); setMode('payment') }}>Settle Up</Button>)}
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

  const record = async () => {
    if (busy || (!offset && (!valid || pending))) return
    setBusy(true)
    try {
      if (await onRecord(offset ? 0 : cents / 100, offset)) {
        setMode(null)
        setRaw('')
      }
    } finally { setBusy(false) }
  }

  const canPay = !offset && !receiving && upiFriend
  return (
    <form className="basis-full border-t border-border pt-2 space-y-2 text-sm"
      onSubmit={event => { event.preventDefault(); void record() }}>
      {canPay && upiOpen && createPortal(
        <UpiPaymentModal isOpen friend={upiFriend} amount={cents / 100} reason="Settle Up"
          onClose={() => setUpiOpen(false)} onMarkPaid={record} />, document.body)}
      {offset ? (
        <p>We’ll match the newest unpaid expenses first. Your net balance stays the same.
          You can undo your last adjustment here.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={busy} aria-pressed={!partial}
              variant={partial ? 'secondary' : 'primary'} onClick={() => setPartial(false)}>
              {receiving ? 'Full amount' : 'Pay Full'} ₹{(limit / 100).toLocaleString('en-IN')}
            </Button>
            <Button type="button" size="sm" disabled={busy} aria-pressed={partial}
              variant={partial ? 'primary' : 'secondary'} onClick={() => setPartial(true)}>Partial Payment</Button>
          </div>
          {partial && <div>
          <label className="block font-semibold" htmlFor="balance-payment">
            {receiving ? `Received from ${friend}` : `Paid to ${friend}`} (₹)
          </label>
          <Input id="balance-payment" inputMode="decimal" placeholder="0.00" autoComplete="off"
            aria-describedby="payment-preview" value={raw} disabled={busy}
            onChange={e => setRaw(e.target.value)} />
          </div>}
          <p className="text-text-muted text-xs" id="payment-preview" aria-live="polite">
            {raw && !valid ? 'Enter a positive amount up to the balance, with at most two decimal places.'
              : <>{valid && <strong>₹{remaining} left{receiving ? '' : ' after confirmation'}. </strong>}
                Newest unpaid expense first. {receiving ? 'Only record money already received.' : `${friend} must confirm receipt.`}</>}
          </p>
        </>
      )}
      <div className="flex gap-2 flex-wrap">
        {canPay && <Button type="button" size="sm" disabled={busy || !valid}
          onClick={() => setUpiOpen(true)}>Pay via UPI</Button>}
        <Button size="sm" variant={canPay ? 'secondary' : 'primary'} type="submit" loading={busy} disabled={!offset && !valid}>
          {offset ? 'Adjust Dues' : receiving ? 'Confirm receipt' : 'Already Paid'}
        </Button>
        <Button size="sm" variant="secondary" type="button" disabled={busy}
          onClick={() => { setMode(null); setRaw('') }}>Cancel</Button>
      </div>
    </form>
  )
}
