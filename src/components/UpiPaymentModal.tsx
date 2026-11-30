import { useState } from 'react'
import {
  X,
  Copy,
  Check,
  Smartphone,
  AtSign,
  ShieldCheck,
  Layers,
} from 'lucide-react'
import Avatar from './Avatar'
import Button from './Button'
import {
  openUpiApp,
  openNativeUpiPicker,
  UPI_APPS,
  type UpiAppId,
} from '../lib/upi'

interface UpiPaymentModalProps {
  isOpen: boolean
  onClose: () => void
  friend: {
    id: string
    full_name: string
    upi_id?: string | null
    phone?: string | null
    avatar_url?: string | null
  }
  amount: number
  reason?: string
  transactionId?: string
  onMarkPaid?: (transactionId: string, amount: number) => void
}

export default function UpiPaymentModal({
  isOpen,
  onClose,
  friend,
  amount,
  reason,
  transactionId,
  onMarkPaid,
}: UpiPaymentModalProps) {
  const [copiedField, setCopiedField] = useState<string | null>(null)
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null)

  if (!isOpen) return null

  const cleanPhone = friend.phone?.replace(/\D/g, '').slice(-10)

  const handleCopy = (text: string, field: string, label: string) => {
    navigator.clipboard.writeText(text).catch(() => {})
    setCopiedField(field)
    setFeedbackMessage(`${label} copied!`)
    setTimeout(() => {
      setCopiedField(null)
      setFeedbackMessage(null)
    }, 2500)
  }

  const handleLaunchApp = (appId: UpiAppId, appName: string) => {
    const toCopy = friend.upi_id?.trim() || cleanPhone || friend.phone || ''
    if (toCopy) {
      navigator.clipboard.writeText(toCopy).catch(() => {})
      const detailType = friend.upi_id ? 'UPI ID' : 'Phone number'
      setFeedbackMessage(`Copied ${detailType}! Opening ${appName}...`)
    } else {
      setFeedbackMessage(`Opening ${appName}...`)
    }

    openUpiApp(appId)

    setTimeout(() => {
      setFeedbackMessage(null)
    }, 3500)
  }

  const handleNativePicker = () => {
    const toCopy = friend.upi_id?.trim() || cleanPhone || friend.phone || ''
    if (toCopy) {
      navigator.clipboard.writeText(toCopy).catch(() => {})
      const detailType = friend.upi_id ? 'UPI ID' : 'Phone number'
      setFeedbackMessage(`Copied ${detailType}! Opening UPI app picker...`)
    } else {
      setFeedbackMessage('Opening your phone\'s UPI app picker...')
    }

    openNativeUpiPicker(friend.upi_id, friend.full_name)

    setTimeout(() => {
      setFeedbackMessage(null)
    }, 3500)
  }

  const handleMarkAsPaidClick = () => {
    if (transactionId && onMarkPaid) {
      onMarkPaid(transactionId, amount)
    }
    onClose()
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Pay via UPI"
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-2xl bg-[var(--color-bg)] border border-[var(--color-border)] shadow-2xl overflow-hidden p-5 flex flex-col max-h-[90vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-[var(--color-border)]">
          <div className="flex items-center gap-2.5 min-w-0">
            <Avatar name={friend.full_name} size="sm" src={friend.avatar_url || undefined} />
            <div className="min-w-0">
              <p className="text-sm font-bold leading-tight truncate">{friend.full_name}</p>
              <p className="text-xs text-[var(--color-text-muted)]">Pay via UPI App</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[var(--color-text-muted)] hover:bg-[var(--color-surface-muted)] transition-colors shrink-0"
            aria-label="Close"
          >
            <X size={18} />
          </button>
        </div>

        {/* Amount Banner */}
        <div className="my-3.5 p-3 rounded-xl bg-[var(--color-surface-muted)] flex items-center justify-between">
          <div>
            <p className="text-xs text-[var(--color-text-muted)] font-medium">Amount to Pay</p>
            <p className="text-2xl font-bold tracking-tight text-[var(--color-text)] mt-0.5">
              ₹{amount.toFixed(2)}
            </p>
            {reason && (
              <p className="text-xs text-[var(--color-text-muted)] mt-0.5 truncate max-w-[200px]">
                For: {reason}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => handleCopy(amount.toFixed(2), 'amount', 'Amount')}
            className="p-2 rounded-lg hover:bg-[var(--color-bg)] transition-colors text-xs font-semibold flex items-center gap-1.5 text-[var(--color-primary)] border border-[var(--color-border)] shadow-xs"
            title="Copy exact amount"
          >
            {copiedField === 'amount' ? <Check size={14} className="text-receive" /> : <Copy size={14} />}
            <span>{copiedField === 'amount' ? 'Copied' : 'Copy'}</span>
          </button>
        </div>

        {/* Temporary Feedback Notification */}
        {feedbackMessage && (
          <div className="mb-3 px-3 py-1.5 rounded-lg bg-receive/10 text-receive text-xs font-medium flex items-center gap-1.5 animate-in fade-in slide-in-from-top-1 duration-150">
            <Check size={14} className="shrink-0" />
            <span className="truncate">{feedbackMessage}</span>
          </div>
        )}

        {/* Payee Details Section */}
        <div className="space-y-2 mb-4">
          <p className="text-xs font-semibold text-[var(--color-text-muted)]">
            Recipient Details (Tap to copy)
          </p>

          {/* UPI ID Card */}
          {friend.upi_id && (
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--color-surface-muted)] text-xs border border-[var(--color-border)]">
              <div className="min-w-0 pr-2">
                <span className="text-[var(--color-text-muted)] text-[10px] flex items-center gap-1">
                  <AtSign size={11} /> UPI ID / VPA
                </span>
                <span className="font-mono font-semibold truncate block mt-0.5 text-[var(--color-text)]">
                  {friend.upi_id}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(friend.upi_id!, 'upi', 'UPI ID')}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[var(--color-bg)] hover:bg-[var(--color-border)] transition-colors font-medium flex items-center gap-1.5 text-[var(--color-primary)] border border-[var(--color-border)] shadow-xs"
                title="Copy UPI ID"
              >
                {copiedField === 'upi' ? <Check size={14} className="text-receive" /> : <Copy size={14} />}
                <span>{copiedField === 'upi' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}

          {/* Phone Number Card */}
          {friend.phone && (
            <div className="flex items-center justify-between p-2.5 rounded-xl bg-[var(--color-surface-muted)] text-xs border border-[var(--color-border)]">
              <div className="min-w-0 pr-2">
                <span className="text-[var(--color-text-muted)] text-[10px] flex items-center gap-1">
                  <Smartphone size={11} /> Mobile Number
                </span>
                <span className="font-medium truncate block mt-0.5 text-[var(--color-text)]">
                  {friend.phone}
                </span>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(cleanPhone || friend.phone!, 'phone', 'Phone number')}
                className="shrink-0 px-2.5 py-1.5 rounded-lg bg-[var(--color-bg)] hover:bg-[var(--color-border)] transition-colors font-medium flex items-center gap-1.5 text-[var(--color-primary)] border border-[var(--color-border)] shadow-xs"
                title="Copy phone number"
              >
                {copiedField === 'phone' ? <Check size={14} className="text-receive" /> : <Copy size={14} />}
                <span>{copiedField === 'phone' ? 'Copied' : 'Copy'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Direct App Launchers */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <p className="text-xs font-semibold text-[var(--color-text-muted)]">
              Open Desired UPI App
            </p>
            <span className="text-[10px] text-receive flex items-center gap-1 font-medium">
              <ShieldCheck size={12} /> Safe & Direct
            </span>
          </div>

          {/* 4 App buttons: GPay, PhonePe, Paytm, Other UPI Apps */}
          <div className="grid grid-cols-4 gap-2">
            {UPI_APPS.map((app) => (
              <button
                key={app.id}
                type="button"
                onClick={() => handleLaunchApp(app.id, app.shortName)}
                className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-xl border border-[var(--color-border)] hover:bg-[var(--color-surface-muted)] active:scale-95 transition-all text-xs font-semibold group"
                title={`Open ${app.name}`}
              >
                <span
                  className="w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shadow-xs transition-transform group-hover:scale-105"
                  style={{ backgroundColor: app.bgLight, color: app.textColor }}
                >
                  {app.logoText}
                </span>
                <span className="text-[11px] truncate">{app.shortName}</span>
              </button>
            ))}

            {/* 4th button: Other UPI Apps (opens native phone UPI picker) */}
            <button
              type="button"
              onClick={handleNativePicker}
              className="flex flex-col items-center justify-center gap-1.5 py-2.5 px-1 rounded-xl border border-[var(--color-border)] hover:bg-[var(--color-surface-muted)] active:scale-95 transition-all text-xs font-semibold group bg-[var(--color-surface-muted)]/40"
              title="Open your phone's UPI app picker (FamPay, BHIM, etc.)"
            >
              <span className="w-7 h-7 rounded-full flex items-center justify-center font-bold text-xs shadow-xs bg-[var(--color-primary)]/10 text-[var(--color-primary)] transition-transform group-hover:scale-105">
                <Layers size={13} />
              </span>
              <span className="text-[11px] truncate">Other Apps</span>
            </button>
          </div>

          <p className="mt-2 text-[11px] text-[var(--color-text-muted)] leading-relaxed">
            Choose GPay, PhonePe, Paytm, or tap <strong>Other Apps</strong> to open your phone&apos;s UPI chooser (FamPay, BHIM, etc.).
          </p>
        </div>

        {/* Footer actions */}
        <div className="pt-3 border-t border-[var(--color-border)] flex gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            className="flex-1 text-xs py-2"
          >
            Close
          </Button>
          {transactionId && onMarkPaid && (
            <Button
              type="button"
              onClick={handleMarkAsPaidClick}
              className="flex-1 text-xs py-2 font-semibold"
            >
              I've Paid
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
