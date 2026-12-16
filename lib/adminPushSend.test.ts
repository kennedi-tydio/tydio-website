import { describe, expect, it } from 'vitest'
import { parsePushSendAt } from '@/lib/adminPushSend'

const NOW = new Date('2026-12-15T15:00:00Z') // 10:00 AM ET

describe('parsePushSendAt', () => {
  it('reads the date and time as Eastern time', () => {
    const result = parsePushSendAt('2026-12-20', '09:30', NOW)
    expect('sendAt' in result && result.sendAt.toISOString()).toBe('2026-12-20T14:30:00.000Z')
  })

  it('uses daylight time in summer', () => {
    const result = parsePushSendAt('2027-07-04', '09:30', NOW)
    expect('sendAt' in result && result.sendAt.toISOString()).toBe('2027-07-04T13:30:00.000Z')
  })

  it('refuses a time that has passed', () => {
    expect(parsePushSendAt('2026-12-15', '09:59', NOW)).toEqual({
      error: 'That time has already passed. Pick a later time, or send it now.',
    })
  })

  it('accepts later today', () => {
    expect('sendAt' in parsePushSendAt('2026-12-15', '10:05', NOW)).toBe(true)
  })

  it('refuses a missing date or time', () => {
    expect('error' in parsePushSendAt('', '09:00', NOW)).toBe(true)
    expect('error' in parsePushSendAt('2026-12-20', '', NOW)).toBe(true)
  })

  it('refuses more than a year ahead', () => {
    expect('error' in parsePushSendAt('2028-01-01', '09:00', NOW)).toBe(true)
  })
})
