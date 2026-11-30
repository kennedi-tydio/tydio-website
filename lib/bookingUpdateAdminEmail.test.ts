/* eslint-disable @typescript-eslint/no-explicit-any -- test-only chainable Supabase query mock */
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/email', () => ({
  sendEmail: vi.fn().mockResolvedValue(undefined),
  emailShell: (body: string) => body,
  escapeHtml: (value: string) => value,
  TYDIO_ADMIN_EMAIL: 'admin@example.com',
}))

vi.mock('@/lib/manualTextEmail', () => ({
  bookingDetails: vi.fn(async (_admin: unknown, booking: any) => ({
    html: `<details for ${booking.id}>`,
    customer: { name: 'Cara Customer' },
    tidyPro: booking.tidy_pro_id ? { name: 'Pat Pro' } : undefined,
  })),
}))

import { sendEmail } from '@/lib/email'
import { emailAdminBookingAccepted, emailAdminBookingDeclined, emailAdminCustomerCancel } from './bookingUpdateAdminEmail'

const email = vi.mocked(sendEmail)

type Row = Record<string, any>

// bookings rows, filtered by each .eq() in the chain.
function fakeAdmin(bookings: Row[]) {
  return {
    from: () => {
      const filters: [string, unknown][] = []
      const rows = () => bookings.filter((b) => filters.every(([k, v]) => b[k] === v))
      const chain: any = {
        select: () => chain,
        eq: (k: string, v: unknown) => {
          filters.push([k, v])
          return chain
        },
        maybeSingle: async () => ({ data: rows()[0] ?? null }),
        then: (resolve: (r: { data: Row[] }) => void) => resolve({ data: rows() }),
      }
      return chain
    },
  } as any
}

const booking = { id: 'b1', tidy_pro_id: 'p1', tidy_pro_name: 'Pat', request_group_id: null, status: 'scheduled' }

beforeEach(() => email.mockClear())

describe('emailAdminBookingAccepted', () => {
  it('emails the admin with the booking details', async () => {
    await emailAdminBookingAccepted(fakeAdmin([booking]), 'b1')
    expect(email).toHaveBeenCalledTimes(1)
    const sent = email.mock.calls[0][0]
    expect(sent.to).toEqual([{ email: 'admin@example.com' }])
    expect(sent.subject).toBe("Pat Pro accepted Cara Customer's booking")
    expect(sent.htmlContent).toContain('<details for b1>')
  })

  it('sends nothing when the booking is missing', async () => {
    await emailAdminBookingAccepted(fakeAdmin([]), 'b1')
    expect(email).not.toHaveBeenCalled()
  })
})

describe('emailAdminBookingDeclined', () => {
  it('shows the reason and note', async () => {
    await emailAdminBookingDeclined(fakeAdmin([{ ...booking, status: 'declined' }]), 'b1', { reason: 'other', note: 'Out of town' })
    const sent = email.mock.calls[0][0]
    expect(sent.subject).toBe("Pat Pro declined Cara Customer's request")
    expect(sent.htmlContent).toContain('Reason: Other')
    expect(sent.htmlContent).toContain('Note: Out of town')
    expect(sent.htmlContent).not.toContain('Still waiting on')
  })

  it('names the Tidy Pros still deciding on a group request', async () => {
    const group = [
      { ...booking, request_group_id: 'g1', status: 'declined' },
      { id: 'b2', tidy_pro_id: 'p2', tidy_pro_name: 'Sam', request_group_id: 'g1', status: 'pending' },
    ]
    await emailAdminBookingDeclined(fakeAdmin(group), 'b1', { reason: 'too_far', note: null })
    const html = email.mock.calls[0][0].htmlContent
    expect(html).toContain('Reason: The location is too far away')
    expect(html).toContain('Still waiting on: Sam')
  })

  it('says when nobody is left on a group request', async () => {
    await emailAdminBookingDeclined(fakeAdmin([{ ...booking, request_group_id: 'g1', status: 'declined' }]), 'b1', { reason: 'unavailable', note: null })
    expect(email.mock.calls[0][0].htmlContent).toContain('No other Tidy Pros are left on this request.')
  })
})

describe('emailAdminCustomerCancel', () => {
  it('reports a canceled accepted booking with the refund', async () => {
    await emailAdminCustomerCancel(fakeAdmin([booking]), 'b1', { reason: 'plans_changed', note: null, refund: 'minus_fee', wasAccepted: true })
    const sent = email.mock.calls[0][0]
    expect(sent.subject).toBe('Cara Customer canceled their booking')
    expect(sent.htmlContent).toContain('canceled their booking with Pat Pro')
    expect(sent.htmlContent).toContain('Reason: My plans changed')
    expect(sent.htmlContent).toContain('minus the fees')
  })

  it('reports a late cancel and a canceled request', async () => {
    await emailAdminCustomerCancel(fakeAdmin([booking]), 'b1', { reason: 'other', note: 'Sick', refund: 'late_cancel', wasAccepted: true })
    expect(email.mock.calls[0][0].htmlContent).toContain('refunded 50%')
    expect(email.mock.calls[0][0].htmlContent).toContain('Note: Sick')

    await emailAdminCustomerCancel(fakeAdmin([booking]), 'b1', { reason: 'no_longer_needed', note: null, refund: 'none', wasAccepted: false })
    expect(email.mock.calls[1][0].subject).toBe('Cara Customer canceled their request')
    expect(email.mock.calls[1][0].htmlContent).toContain('nothing to refund')
  })
})
