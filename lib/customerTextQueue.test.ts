import { describe, expect, it } from 'vitest'
import { latestPerBooking, shouldSendQueuedText } from './customerTextQueue'
import { REPLACEMENT_CHOICE_TEXT } from './customerNotifications'

const now = new Date('2026-12-10T14:00:00Z') // 9 a.m. Eastern
const declined = {
  status: 'declined',
  request_group_id: null,
  cancelled_reason: 'response_expired',
  scheduled_date: '2026-12-12',
  scheduled_time: '10:00',
  time_zone: 'America/New_York',
  stripe_payment_intent_id: 'pi_1',
  stripe_refund_id: null,
}

describe('shouldSendQueuedText', () => {
  it('sends while the customer still needs to choose a replacement', () => {
    expect(shouldSendQueuedText(REPLACEMENT_CHOICE_TEXT, declined, false, now)).toBe(true)
  })

  it('drops it once they’ve chosen, canceled, or the cutoff has passed', () => {
    expect(shouldSendQueuedText(REPLACEMENT_CHOICE_TEXT, declined, true, now)).toBe(false)
    expect(shouldSendQueuedText(REPLACEMENT_CHOICE_TEXT, { ...declined, status: 'cancelled', stripe_refund_id: 're_1' }, false, now)).toBe(false)
    expect(shouldSendQueuedText(REPLACEMENT_CHOICE_TEXT, { ...declined, scheduled_date: '2026-12-10', scheduled_time: '09:30' }, false, now)).toBe(false)
    expect(shouldSendQueuedText(REPLACEMENT_CHOICE_TEXT, null, false, now)).toBe(false)
  })

  it('sends nothing of a kind it doesn’t know', () => {
    expect(shouldSendQueuedText('other', declined, false, now)).toBe(false)
  })
})

describe('latestPerBooking', () => {
  it('keeps only the newest text for each booking', () => {
    const rows = [
      { id: '1', booking_id: 'b1', created_at: '2026-12-10T03:00:00Z' },
      { id: '2', booking_id: 'b1', created_at: '2026-12-10T05:00:00Z' },
      { id: '3', booking_id: 'b2', created_at: '2026-12-10T04:00:00Z' },
    ]
    const { send, superseded } = latestPerBooking(rows)
    expect(send.map((r) => r.id).sort()).toEqual(['2', '3'])
    expect(superseded.map((r) => r.id)).toEqual(['1'])
  })
})
