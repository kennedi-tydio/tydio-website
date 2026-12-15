import { describe, expect, it } from 'vitest'
import { parsePromoSendAt, promoSendBlocker } from '@/lib/promoCodeSend'
import type { PromoCode } from '@/lib/promoCodes'

const NOW = new Date('2026-12-15T15:00:00Z') // 10:00 AM ET

describe('parsePromoSendAt', () => {
  const promo = { code: 'SPRING20', expires_at: null }

  it('reads the date and time as Eastern time', () => {
    const result = parsePromoSendAt('2026-12-20', '09:30', promo, NOW)
    expect('sendAt' in result && result.sendAt.toISOString()).toBe('2026-12-20T14:30:00.000Z')
  })

  it('uses daylight time in summer', () => {
    const result = parsePromoSendAt('2027-07-04', '09:30', promo, NOW)
    expect('sendAt' in result && result.sendAt.toISOString()).toBe('2027-07-04T13:30:00.000Z')
  })

  it('refuses a time that has passed', () => {
    expect(parsePromoSendAt('2026-12-15', '09:59', promo, NOW)).toEqual({
      error: 'That time has already passed. Pick a later time, or send it now.',
    })
  })

  it('refuses a missing date or time', () => {
    expect('error' in parsePromoSendAt('', '09:00', promo, NOW)).toBe(true)
    expect('error' in parsePromoSendAt('2026-12-20', '', promo, NOW)).toBe(true)
  })

  it('refuses a time after the code expires', () => {
    const expiring = { code: 'SPRING20', expires_at: '2026-12-20T04:59:59Z' }
    expect(parsePromoSendAt('2026-12-20', '09:00', expiring, NOW)).toEqual({
      error: 'SPRING20 expires before then. Pick an earlier time or extend the code.',
    })
    expect('sendAt' in parsePromoSendAt('2026-12-19', '20:00', expiring, NOW)).toBe(true)
  })

  it('refuses a time more than a year out', () => {
    expect('error' in parsePromoSendAt('2028-01-01', '09:00', promo, NOW)).toBe(true)
  })
})

describe('promoSendBlocker', () => {
  const base: PromoCode = {
    id: 'p1',
    code: 'SPRING20',
    active: true,
    discount_type: 'percent',
    discount_value: 20,
    expires_at: null,
    max_redemptions: null,
    max_uses_per_customer: 1,
    recipients_only: true,
  }

  it('allows an active, unexpired code', () => {
    expect(promoSendBlocker(base, NOW)).toBeNull()
  })

  it('blocks a missing, turned off or expired code', () => {
    expect(promoSendBlocker(null, NOW)).toBe('That promo code no longer exists.')
    expect(promoSendBlocker({ ...base, active: false }, NOW)).toMatch(/turned off/)
    expect(promoSendBlocker({ ...base, expires_at: '2026-12-15T14:00:00Z' }, NOW)).toBe('SPRING20 has expired.')
  })
})
