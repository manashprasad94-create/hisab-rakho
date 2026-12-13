const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const QUOTA_CHANNELS = ['notification', 'reminder', 'ocr', 'transaction_draft'] as const
export type QuotaChannel = (typeof QUOTA_CHANNELS)[number]

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i])
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function fromBase64Url(value: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) return null
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4)
  try {
    const binary = atob(padded)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i)
    }
    return bytes
  } catch {
    return null
  }
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i]
  }
  return diff === 0
}

async function importHmacKey(secret: string): Promise<CryptoKey> {
  const keyBytes = encoder.encode(secret)
  return crypto.subtle.importKey(
    'raw',
    keyBytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify']
  )
}

export async function verifyAdminPassword(candidate: string, expected: string): Promise<boolean> {
  if (!candidate || !expected) return false
  const [candHash, expHash] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(candidate)),
    crypto.subtle.digest('SHA-256', encoder.encode(expected)),
  ])
  return timingSafeEqualBytes(new Uint8Array(candHash), new Uint8Array(expHash))
}

export async function signAdminToken(
  secret: string,
  ttlSeconds = 4 * 60 * 60,
  nowMs = Date.now()
): Promise<{ token: string; expiresAt: string }> {
  if (!secret) throw new Error('Missing admin signing secret')
  const iat = Math.floor(nowMs / 1000)
  const exp = iat + ttlSeconds
  const nonceBytes = new Uint8Array(16)
  crypto.getRandomValues(nonceBytes)
  const payload = {
    role: 'app_admin',
    iat,
    exp,
    nonce: toBase64Url(nonceBytes),
  }
  const payloadB64 = toBase64Url(encoder.encode(JSON.stringify(payload)))
  const key = await importHmacKey(secret)
  const sigBuffer = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64))
  const sigB64 = toBase64Url(new Uint8Array(sigBuffer))
  return {
    token: `${payloadB64}.${sigB64}`,
    expiresAt: new Date(exp * 1000).toISOString(),
  }
}

export async function verifyAdminToken(
  token: string | null | undefined,
  secret: string,
  nowMs = Date.now()
): Promise<{ valid: boolean; expiresAt?: string }> {
  if (!token || !secret) return { valid: false }
  const parts = token.split('.')
  if (parts.length !== 2) return { valid: false }
  const [payloadB64, sigB64] = parts
  const sigBytes = fromBase64Url(sigB64)
  const payloadBytes = fromBase64Url(payloadB64)
  if (!sigBytes || !payloadBytes) return { valid: false }

  try {
    const key = await importHmacKey(secret)
    const expectedSig = new Uint8Array(
      await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64))
    )
    if (!timingSafeEqualBytes(sigBytes, expectedSig)) {
      return { valid: false }
    }
    const parsed = JSON.parse(decoder.decode(payloadBytes)) as {
      role?: unknown
      exp?: unknown
    }
    if (parsed.role !== 'app_admin' || typeof parsed.exp !== 'number') {
      return { valid: false }
    }
    const nowSec = Math.floor(nowMs / 1000)
    if (parsed.exp <= nowSec) {
      return { valid: false }
    }
    return { valid: true, expiresAt: new Date(parsed.exp * 1000).toISOString() }
  } catch {
    return { valid: false }
  }
}

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
}

export function validateReason(value: unknown): string {
  if (typeof value !== 'string') throw new Error('Provide a short audit reason (at least 3 characters)')
  const trimmed = value.trim()
  if (trimmed.length < 3 || trimmed.length > 240) {
    throw new Error('Audit reason must be between 3 and 240 characters')
  }
  return trimmed
}

export function validateProfileUpdateInput(input: {
  userId?: unknown
  full_name?: unknown
  phone?: unknown
  upi_id?: unknown
  reason?: unknown
}) {
  if (!isUuid(input.userId)) throw new Error('Invalid user ID')
  const fullName = typeof input.full_name === 'string' ? input.full_name.trim() : ''
  const phone = typeof input.phone === 'string' && input.phone.trim() ? input.phone.trim() : null
  const upiId = typeof input.upi_id === 'string' && input.upi_id.trim() ? input.upi_id.trim() : null

  if (!fullName || fullName.length > 100) {
    throw new Error('Full name must be between 1 and 100 characters')
  }
  if (phone) {
    const digits = phone.replace(/\D/g, '')
    if (digits.length < 7 || digits.length > 15 || !/^\+?[\d\s()-]+$/.test(phone)) {
      throw new Error('Enter a valid phone number')
    }
  }
  if (upiId && !/^[\w.-]{2,256}@[\w.-]{2,64}$/.test(upiId)) {
    throw new Error('Enter a valid UPI ID')
  }
  const reason = validateReason(input.reason)
  return {
    userId: input.userId,
    full_name: fullName,
    phone,
    upi_id: upiId,
    reason,
  }
}

export function validateDisputeResolutionInput(input: {
  transactionId?: unknown
  resolution?: unknown
  reason?: unknown
}) {
  if (!isUuid(input.transactionId)) throw new Error('Invalid transaction ID')
  if (input.resolution !== 'pending' && input.resolution !== 'settled') {
    throw new Error('Choose whether to restore as pending or mark settled')
  }
  const reason = validateReason(input.reason)
  return {
    transactionId: input.transactionId,
    resolution: input.resolution,
    reason,
  }
}

export function validateQuotaResetInput(input: {
  userId?: unknown
  channel?: unknown
  reason?: unknown
}) {
  if (!isUuid(input.userId)) throw new Error('Invalid user ID')
  const channel = input.channel ?? 'all'
  if (channel !== 'all' && !QUOTA_CHANNELS.includes(channel as QuotaChannel)) {
    throw new Error('Invalid quota channel')
  }
  const reason = validateReason(input.reason)
  return {
    userId: input.userId,
    channel: channel as 'all' | QuotaChannel,
    reason,
  }
}

export function validateAdminNotificationInput(input: {
  userId?: unknown
  title?: unknown
  body?: unknown
  reason?: unknown
}) {
  if (!isUuid(input.userId)) throw new Error('Invalid user ID')
  const title = typeof input.title === 'string' ? input.title.trim() : ''
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (!title || title.length > 80) throw new Error('Notification title must be 1–80 characters')
  if (!body || body.length > 300) throw new Error('Notification message must be 1–300 characters')
  const reason = validateReason(input.reason)
  return {
    userId: input.userId,
    title,
    body,
    reason,
  }
}
