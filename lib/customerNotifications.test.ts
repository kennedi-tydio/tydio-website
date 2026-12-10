/* eslint-disable @typescript-eslint/no-explicit-any -- test-only Supabase mock */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/email', () => ({
  sendEmail: vi.fn(),
  emailShell: (body: string) => body,
  escapeHtml: (value: string) => value.replace(/</g, '&lt;'),
}))
vi.mock('@/lib/sms', () => ({
  canSendSms: (consent: string | null, phone: string | null) => consent === 'opted_in' && !!phone,
  sendSmsForPayload: vi.fn(),
}))
vi.mock('@/lib/push', () => ({ sendPushForPayload: vi.fn() }))

import { sendEmail } from '@/lib/email'
import { sendSmsForPayload } from '@/lib/sms'
import { sendPushForPayload } from '@/lib/push'
import { notifyCustomer } from './customerNotifications'

const email = vi.mocked(sendEmail)
const sms = vi.mocked(sendSmsForPayload)
const push = vi.mocked(sendPushForPayload)

const payload = { title: 'Booking declined', body: 'Choose <3> others', url: 'https://tydio.test/x' }
const customer = { email: 'c@example.com', first_name: 'Ana', phone: '+15551234567', sms_consent: 'opted_in', email_notifications_enabled: true }

function adminWith(data: any) {
  const chain: any = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data }) }
  return { from: () => chain } as any
}

beforeEach(() => {
  email.mockReset()
  email.mockResolvedValue(null)
  for (const mock of [sms, push]) {
    mock.mockReset()
    mock.mockResolvedValue(undefined)
  }
})

describe('notifyCustomer', () => {
  it('sends by text, push, and email', async () => {
    await notifyCustomer(adminWith(customer), 'c1', payload)
    expect(sms).toHaveBeenCalledWith('+15551234567', payload)
    expect(push).toHaveBeenCalledWith('c1', payload)
    expect(email).toHaveBeenCalledOnce()
    const sent = email.mock.calls[0][0]
    expect(sent.to[0].email).toBe('c@example.com')
    expect(sent.subject).toBe('Booking declined')
    expect(sent.htmlContent).toContain('https://tydio.test/x')
  })

  it('escapes the message in the email', async () => {
    await notifyCustomer(adminWith(customer), 'c1', payload)
    expect(email.mock.calls[0][0].htmlContent).toContain('Choose &lt;3>')
  })

  it('still emails someone who has not opted in to texts', async () => {
    await notifyCustomer(adminWith({ ...customer, sms_consent: null }), 'c1', payload)
    expect(sms).not.toHaveBeenCalled()
    expect(email).toHaveBeenCalledOnce()
  })

  it('respects email being turned off', async () => {
    await notifyCustomer(adminWith({ ...customer, email_notifications_enabled: false }), 'c1', payload)
    expect(email).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledOnce()
  })

  it('still emails when another channel fails', async () => {
    sms.mockRejectedValue(new Error('twilio down'))
    push.mockRejectedValue(new Error('push down'))
    await notifyCustomer(adminWith(customer), 'c1', payload)
    expect(email).toHaveBeenCalledOnce()
  })

  it('skips the text for confirmations of the customer’s own cancel, but still pushes and emails', async () => {
    await notifyCustomer(adminWith(customer), 'c1', payload, { sms: false })
    expect(sms).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledOnce()
    expect(email).toHaveBeenCalledOnce()
  })

  it('skips email for chat messages, but still sends the text and push', async () => {
    await notifyCustomer(adminWith(customer), 'c1', payload, { email: false })
    expect(email).not.toHaveBeenCalled()
    expect(sms).toHaveBeenCalledOnce()
    expect(push).toHaveBeenCalledOnce()
  })

  it('does not throw when email fails', async () => {
    email.mockRejectedValue(new Error('brevo down'))
    await expect(notifyCustomer(adminWith(customer), 'c1', payload)).resolves.toBeUndefined()
  })
})

describe('notifyCustomer holding a replacement text in quiet hours', () => {
  const hold = { holdTextInQuietHours: { bookingId: 'b1', timeZone: 'America/New_York' } }

  function adminRecordingInserts() {
    const inserts: any[] = []
    const chain: any = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: customer }) }
    const admin = {
      from: (table: string) => (table === 'customer_text_queue' ? { insert: async (row: any) => (inserts.push(row), { error: null }) } : chain),
    } as any
    return { admin, inserts }
  }

  afterEach(() => vi.useRealTimers())

  it('queues the text for 9 a.m. at night, but pushes and emails now', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-10T04:00:00Z')) // 11 p.m. Eastern
    const { admin, inserts } = adminRecordingInserts()
    await notifyCustomer(admin, 'c1', payload, hold)
    expect(sms).not.toHaveBeenCalled()
    expect(push).toHaveBeenCalledOnce()
    expect(email).toHaveBeenCalledOnce()
    expect(inserts).toHaveLength(1)
    expect(inserts[0]).toMatchObject({ user_id: 'c1', booking_id: 'b1', kind: 'replacement_choice', payload })
    expect(inserts[0].send_after).toBe('2026-12-10T14:00:00.000Z') // 9 a.m. Eastern
  })

  it('texts straight away in the daytime', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-10T17:00:00Z')) // noon Eastern
    const { admin, inserts } = adminRecordingInserts()
    await notifyCustomer(admin, 'c1', payload, hold)
    expect(sms).toHaveBeenCalledOnce()
    expect(inserts).toHaveLength(0)
  })

  it('queues nothing for someone who hasn’t opted in to texts', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-10T04:00:00Z'))
    const inserts: any[] = []
    const chain: any = { select: () => chain, eq: () => chain, maybeSingle: async () => ({ data: { ...customer, sms_consent: null } }) }
    const admin = { from: (table: string) => (table === 'customer_text_queue' ? { insert: async (r: any) => (inserts.push(r), { error: null }) } : chain) } as any
    await notifyCustomer(admin, 'c1', payload, hold)
    expect(inserts).toHaveLength(0)
    expect(push).toHaveBeenCalledOnce()
  })
})
