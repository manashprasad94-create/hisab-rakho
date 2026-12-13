import { useEffect } from 'react'
import { ShieldAlert, X } from 'lucide-react'
import { useAuthStore } from '../store/authStore'
import Button from './Button'

export default function SuspendedModal() {
  const { suspendedPopupOpen, suspendedPopupReason, profile, closeSuspendedPopup } = useAuthStore()

  useEffect(() => {
    if (!suspendedPopupOpen) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSuspendedPopup()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [suspendedPopupOpen, closeSuspendedPopup])

  if (!suspendedPopupOpen) return null

  const reason = suspendedPopupReason || profile?.suspended_reason || 'Suspended by administrator'

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="suspended-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeSuspendedPopup()
      }}
    >
      <div className="w-full max-w-md rounded-2xl border border-border bg-bg p-5 sm:p-6 shadow-md space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="inline-grid place-items-center w-11 h-11 rounded-xl bg-error-soft text-owe shrink-0">
              <ShieldAlert size={22} aria-hidden="true" />
            </span>
            <div>
              <h2 id="suspended-modal-title" className="text-lg font-bold">
                Account Suspended
              </h2>
              <p className="text-xs text-text-muted">Read-only balance access</p>
            </div>
          </div>

          <button
            type="button"
            onClick={closeSuspendedPopup}
            className="icon-button text-text-muted"
            aria-label="Close suspension notice"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <p className="text-sm leading-relaxed text-text">
          Your account has been suspended. You can still view your balances, but you cannot add or modify transactions.
        </p>

        <div className="rounded-xl border border-border bg-error-soft p-3.5 text-sm">
          <p className="text-xs font-semibold uppercase tracking-wide text-owe mb-1">
            Reason from Admin
          </p>
          <p className="font-medium text-text">{reason}</p>
        </div>

        <Button onClick={closeSuspendedPopup} className="w-full">
          Okay, view balances only
        </Button>
      </div>
    </div>
  )
}
