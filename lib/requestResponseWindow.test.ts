import { describe, expect, it } from 'vitest'
import { durationLabel, nextResponseAction, respondWithinLabel, responseTimes, responseWindowMinutes } from './requestResponseWindow'

const HOUR = 60 * 60_000
const MIN = 60_000
const sent = new Date('2026-12-10T15:00:00Z') // 10 a.m. Eastern
const startIn = (ms: number) => new Date(sent.getTime() + ms)

// A pending request sent at `sent`, starting `leadMs` later (stored in Eastern time).
function request(leadMs: number, extra: Partial<{ response_reminder_sent_at: string; response_final_reminder_sent_at: string }> = {}) {
  const start = startIn(leadMs)
  const local = new Date(start.getTime() - 5 * HOUR) // EST is UTC-5 in December
  return {
    created_at: sent.toISOString(),
    scheduled_date: local.toISOString().slice(0, 10),
    scheduled_time: local.toISOString().slice(11, 16),
    time_zone: 'America/New_York',
    response_reminder_sent_at: null,
    response_final_reminder_sent_at: null,
    ...extra,
  }
}
const at = (ms: number) => new Date(sent.getTime() + ms)

describe('responseWindowMinutes', () => {
  it('gives 2 hours under 24 hours out, 6 hours for 24 to 48, and 12 hours beyond', () => {
    expect(responseWindowMinutes(sent, startIn(23 * HOUR + 59 * MIN))).toBe(120)
    expect(responseWindowMinutes(sent, startIn(24 * HOUR))).toBe(360)
    expect(responseWindowMinutes(sent, startIn(48 * HOUR))).toBe(360)
    expect(responseWindowMinutes(sent, startIn(48 * HOUR + MIN))).toBe(720)
  })
})

describe('responseTimes', () => {
  it('reminds halfway and 30 minutes before the end', () => {
    const t = responseTimes(sent, startIn(30 * HOUR))
    expect(t.deadline).toEqual(at(6 * HOUR))
    expect(t.expiresAtDeadline).toBe(true)
    expect(t.halfwayReminderAt).toEqual(at(3 * HOUR))
    expect(t.finalReminderAt).toEqual(at(5.5 * HOUR))
  })

  it('stops at the acceptance cutoff an hour before the start, which cancels instead', () => {
    // Sent 2.5 hours ahead: 2 hours would run past the cutoff 1.5 hours from now.
    const t = responseTimes(sent, startIn(2.5 * HOUR))
    expect(t.deadline).toEqual(at(1.5 * HOUR))
    expect(t.expiresAtDeadline).toBe(false)
    expect(t.halfwayReminderAt).toEqual(at(45 * MIN))
    // A quarter of the way from the end, since 90 minutes is short.
    expect(t.finalReminderAt).toEqual(at(67.5 * MIN))
  })
})

describe('nextResponseAction', () => {
  const lead = 3 * 24 * HOUR // 12 hour window

  it('waits, reminds halfway, reminds again near the end, then expires', () => {
    expect(nextResponseAction(request(lead), at(5 * HOUR))).toBe('wait')
    expect(nextResponseAction(request(lead), at(6 * HOUR))).toBe('halfway_reminder')
    const reminded = request(lead, { response_reminder_sent_at: at(6 * HOUR).toISOString() })
    expect(nextResponseAction(reminded, at(7 * HOUR))).toBe('wait')
    expect(nextResponseAction(reminded, at(11.5 * HOUR))).toBe('final_reminder')
    const both = request(lead, { response_reminder_sent_at: 'x', response_final_reminder_sent_at: 'y' })
    expect(nextResponseAction(both, at(11.9 * HOUR))).toBe('wait')
    expect(nextResponseAction(both, at(12 * HOUR))).toBe('expire')
  })

  it('skips the halfway reminder when the final one is already due', () => {
    expect(nextResponseAction(request(lead), at(11.6 * HOUR))).toBe('final_reminder')
  })

  it('leaves the acceptance cutoff to the existing expiry', () => {
    const late = request(2.5 * HOUR, { response_reminder_sent_at: 'x', response_final_reminder_sent_at: 'y' })
    expect(nextResponseAction(late, at(1.5 * HOUR))).toBe('wait')
    expect(nextResponseAction(late, at(3 * HOUR))).toBe('wait')
  })

  it('waits while the Tidy Pro’s suggested time is with the customer', () => {
    expect(nextResponseAction(request(lead), at(13 * HOUR), { hasPendingProposal: true })).toBe('wait')
    expect(nextResponseAction(request(lead), at(13 * HOUR))).toBe('expire')
  })

  it('counts a request already waiting at launch from launch, not from when it was sent', () => {
    const launched = { ...request(lead), response_window_started_at: at(20 * HOUR).toISOString() }
    expect(nextResponseAction(launched, at(21 * HOUR))).toBe('wait')
    expect(nextResponseAction(launched, at(26 * HOUR))).toBe('halfway_reminder')
  })

  it('waits on a request with no schedule', () => {
    expect(nextResponseAction({ ...request(lead), scheduled_date: null }, at(13 * HOUR))).toBe('wait')
  })
})

describe('labels', () => {
  it('reads naturally', () => {
    expect(durationLabel(6 * HOUR)).toBe('6 hours')
    expect(durationLabel(1 * HOUR)).toBe('1 hour')
    expect(durationLabel(5.5 * HOUR + 5 * MIN)).toBe('5.5 hours')
    expect(durationLabel(30 * MIN)).toBe('30 minutes')
    expect(durationLabel(58 * MIN)).toBe('1 hour')
    expect(durationLabel(MIN)).toBe('5 minutes')
    expect(respondWithinLabel(sent, startIn(30 * HOUR))).toBe('6 hours')
    expect(respondWithinLabel(sent, startIn(2.5 * HOUR))).toBe('1.5 hours')
  })
})
