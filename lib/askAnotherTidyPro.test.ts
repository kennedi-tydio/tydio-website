import { describe, expect, it } from 'vitest'
import { MAX_PENDING_REQUESTS, canAskAnother } from './askAnotherTidyPro'
import { replacementOutcome } from './replacementOffer'

const now = new Date('2026-12-10T17:00:00Z') // noon Eastern
const pending = {
  id: 'b1',
  status: 'pending',
  request_group_id: null,
  recurring_booking_id: null,
  stripe_payment_intent_id: 'pi_1',
  stripe_refund_id: null,
  scheduled_date: '2026-12-18',
  scheduled_time: '10:00',
  time_zone: 'America/New_York',
}
const ownGroup = { original_booking_id: null, primary_booking_id: 'b1', chain: false, status: 'open' }

describe('canAskAnother', () => {
  it('allows a paid request still waiting for an answer', () => {
    expect(canAskAnother(pending, null, 1, now)).toBe(true)
  })

  it('allows more from a group it started, up to the limit', () => {
    const grouped = { ...pending, request_group_id: 'g1' }
    expect(canAskAnother(grouped, ownGroup, 2, now)).toBe(true)
    expect(canAskAnother(grouped, ownGroup, MAX_PENDING_REQUESTS, now)).toBe(false)
  })

  it('refuses once answered, refunded, recurring, or past the cutoff', () => {
    expect(canAskAnother({ ...pending, status: 'scheduled' }, null, 1, now)).toBe(false)
    expect(canAskAnother({ ...pending, status: 'declined' }, null, 1, now)).toBe(false)
    expect(canAskAnother({ ...pending, stripe_refund_id: 're_1' }, null, 1, now)).toBe(false)
    expect(canAskAnother({ ...pending, stripe_payment_intent_id: null }, null, 1, now)).toBe(false)
    expect(canAskAnother({ ...pending, recurring_booking_id: 's1' }, null, 1, now)).toBe(false)
    expect(canAskAnother({ ...pending, scheduled_date: '2026-12-10', scheduled_time: '12:30' }, null, 1, now)).toBe(false)
  })

  it('refuses requests that belong to a replacement round or a group it doesn’t lead', () => {
    const grouped = { ...pending, request_group_id: 'g1' }
    expect(canAskAnother(grouped, null, 1, now)).toBe(false)
    expect(canAskAnother(grouped, { ...ownGroup, chain: true }, 1, now)).toBe(false)
    expect(canAskAnother(grouped, { ...ownGroup, original_booking_id: 'b0' }, 1, now)).toBe(false)
    expect(canAskAnother(grouped, { ...ownGroup, primary_booking_id: 'b9' }, 1, now)).toBe(false)
    expect(canAskAnother(grouped, { ...ownGroup, status: 'filled' }, 1, now)).toBe(false)
  })
})

describe('replacementOutcome', () => {
  it('only asks the customer to choose when someone is available', () => {
    expect(replacementOutcome(2)).toBe('offer')
    expect(replacementOutcome(0)).toBe('cancel')
  })

  it('still asks when availability couldn’t be checked, rather than cancel on a guess', () => {
    expect(replacementOutcome(null)).toBe('offer')
  })
})
