import { useAuthStore } from '../store/authStore'

const SUSPENDED_PREFIX = 'ACCOUNT_SUSPENDED:'

export class SuspendedAccountError extends Error {
  reason: string
  constructor(reason: string) {
    super(`User suspended: ${reason}`)
    this.name = 'SuspendedAccountError'
    this.reason = reason
  }
}

export function extractSuspendedReason(error: unknown): string | null {
  if (error instanceof SuspendedAccountError) return error.reason
  if (error && typeof error === 'object' && 'message' in error && typeof error.message === 'string') {
    const idx = error.message.indexOf(SUSPENDED_PREFIX)
    if (idx !== -1) {
      const extracted = error.message.slice(idx + SUSPENDED_PREFIX.length).trim()
      return extracted || 'Suspended by administrator'
    }
  }
  return null
}

/**
 * Checks whether the current user is suspended.
 * If suspended, opens the suspension popup with the admin's reason and returns false.
 */
export function guardNotSuspended(): boolean {
  const { profile, openSuspendedPopup } = useAuthStore.getState()
  if (profile?.is_suspended) {
    openSuspendedPopup(profile.suspended_reason || 'Suspended by administrator')
    return false
  }
  return true
}

/**
 * Use at the start of any transaction / write service function.
 * Opens the suspension popup and throws SuspendedAccountError if suspended.
 */
export function assertAccountActive(): void {
  const { profile, openSuspendedPopup } = useAuthStore.getState()
  if (profile?.is_suspended) {
    const reason = profile.suspended_reason || 'Suspended by administrator'
    openSuspendedPopup(reason)
    throw new SuspendedAccountError(reason)
  }
}

/**
 * Use when a Supabase RPC/query returns an error on write.
 * If the database trigger blocked the write due to suspension, opens the popup.
 */
export function throwWithSuspensionCheck(error: unknown): never {
  const reason = extractSuspendedReason(error)
  if (reason !== null) {
    useAuthStore.getState().openSuspendedPopup(reason)
    throw new SuspendedAccountError(reason)
  }
  throw error
}
