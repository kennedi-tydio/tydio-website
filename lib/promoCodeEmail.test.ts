import { describe, expect, it } from 'vitest'
import { promoEmailHtml, promoTermsHtml } from '@/lib/promoCodeEmail'

describe('promoTermsHtml', () => {
  it('states the expiration date and a single use', () => {
    // Stored as end of day Eastern, like the admin form saves it.
    const html = promoTermsHtml('2026-12-15T04:59:59.000Z', 1)
    expect(html).toContain('Monday, December 14, 2026')
    expect(html).toContain('11:59 PM ET')
    expect(html).toContain('one time')
  })

  it('covers other limits and no expiry', () => {
    expect(promoTermsHtml(null, null)).toContain('doesn&rsquo;t expire')
    expect(promoTermsHtml(null, null)).toContain('as many times as you like')
    expect(promoTermsHtml(null, 2)).toContain('twice')
    expect(promoTermsHtml(null, 5)).toContain('up to 5 times')
  })

  it('appears in the email', () => {
    const html = promoEmailHtml({
      code: 'TEST10', discount_type: 'percent', discount_value: 10, firstName: 'Sam',
      expiresAt: '2026-12-15T04:59:59.000Z', maxUsesPerCustomer: 1, message: '',
    })
    expect(html).toContain('December 14, 2026')
    expect(html).toContain('one time')
  })
})
