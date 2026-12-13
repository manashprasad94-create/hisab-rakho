import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  signAdminToken,
  validateAdminNotificationInput,
  validateDisputeResolutionInput,
  validateProfileUpdateInput,
  validateQuotaResetInput,
  verifyAdminPassword,
  verifyAdminToken,
} from '../supabase/functions/_shared/adminAuth.ts'

const TEST_SECRET = 'unit-test-signing-secret-123'
const TEST_UUID = '123e4567-e89b-12d3-a456-426614174000'

test('verifies matching admin password and rejects mismatches or empty values', async () => {
  assert.equal(await verifyAdminPassword('super-secret-pass', 'super-secret-pass'), true)
  assert.equal(await verifyAdminPassword('super-secret-pas', 'super-secret-pass'), false)
  assert.equal(await verifyAdminPassword('wrong', 'super-secret-pass'), false)
  assert.equal(await verifyAdminPassword('', 'super-secret-pass'), false)
  assert.equal(await verifyAdminPassword('super-secret-pass', ''), false)
})

test('signs and verifies HMAC admin session token and rejects tampering or expiry', async () => {
  const now = 1_700_000_000_000
  const { token, expiresAt } = await signAdminToken(TEST_SECRET, 3600, now)
  assert.ok(token.includes('.'))
  assert.equal(expiresAt, new Date(now + 3600 * 1000).toISOString())

  const validResult = await verifyAdminToken(token, TEST_SECRET, now + 1000)
  assert.equal(validResult.valid, true)

  const expiredResult = await verifyAdminToken(token, TEST_SECRET, now + 3600 * 1000 + 1000)
  assert.equal(expiredResult.valid, false)

  const wrongSecret = await verifyAdminToken(token, 'different-secret', now + 1000)
  assert.equal(wrongSecret.valid, false)

  const [payloadPart, sigPart] = token.split('.')
  const tampered = `${payloadPart}.${sigPart.slice(0, -1)}${sigPart.endsWith('a') ? 'b' : 'a'}`
  assert.equal((await verifyAdminToken(tampered, TEST_SECRET, now + 1000)).valid, false)
})

test('validates profile updates and enforces mandatory audit reasons', () => {
  const valid = validateProfileUpdateInput({
    userId: TEST_UUID,
    full_name: '  Manash Prasad ',
    phone: '+91 9876543210',
    upi_id: 'manash@okaxis',
    reason: 'Corrected UPI ID per user ticket',
  })
  assert.equal(valid.full_name, 'Manash Prasad')
  assert.equal(valid.upi_id, 'manash@okaxis')

  assert.throws(() =>
    validateProfileUpdateInput({
      userId: TEST_UUID,
      full_name: 'Manash',
      upi_id: 'not-a-upi',
      reason: 'Update UPI',
    })
  )

  assert.throws(() =>
    validateProfileUpdateInput({
      userId: TEST_UUID,
      full_name: 'Manash',
      reason: 'ok',
    })
  )
})

test('validates dispute resolution, quota reset, and support notifications', () => {
  assert.deepEqual(
    validateDisputeResolutionInput({
      transactionId: TEST_UUID,
      resolution: 'settled',
      reason: 'Confirmed settlement via UPI screenshot',
    }),
    {
      transactionId: TEST_UUID,
      resolution: 'settled',
      reason: 'Confirmed settlement via UPI screenshot',
    }
  )

  assert.throws(() =>
    validateDisputeResolutionInput({
      transactionId: TEST_UUID,
      resolution: 'deleted',
      reason: 'Invalid status',
    })
  )

  assert.equal(
    validateQuotaResetInput({
      userId: TEST_UUID,
      channel: 'transaction_draft',
      reason: 'User hit hourly limit testing drafts',
    }).channel,
    'transaction_draft'
  )

  assert.throws(() =>
    validateQuotaResetInput({
      userId: TEST_UUID,
      channel: 'unknown_channel',
      reason: 'Testing',
    })
  )

  const notice = validateAdminNotificationInput({
    userId: TEST_UUID,
    title: 'Support Update',
    body: 'Your dispute has been reviewed.',
    reason: 'Notifying user after dispute mediation',
  })
  assert.equal(notice.title, 'Support Update')
})
