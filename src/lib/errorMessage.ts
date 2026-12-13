import { extractSuspendedReason } from './suspension'

export function errorMessage(error: unknown, fallback: string): string {
  const suspendedReason = extractSuspendedReason(error)
  if (suspendedReason !== null) {
    return `Account suspended: ${suspendedReason}`
  }
  if (error && typeof error === 'object' && 'message' in error &&
      typeof error.message === 'string') return error.message
  return fallback
}
