import { describe, expect, it } from 'vitest'
import { bookingChargeTotal } from './pricingRules'
import { cardPriceLabel, cardPriceParts, cardPricesFromQuotes, entireHomeService, type AbandonedQuote } from './fullServiceCardPrices'

const q = (name: string, low: number | string | null, high: number | string | null = low, extra: Partial<AbandonedQuote> = {}): AbandonedQuote => ({
  task_names: [name],
  lowest_price: low,
  highest_price: high,
  ...extra,
})

describe('entireHomeService', () => {
  it('reads the service from an entire-home cleaning on its own', () => {
    expect(entireHomeService(q('Standard Cleaning · Entire home', 200))).toBe('standard')
    expect(entireHomeService(q('Deep Cleaning · Entire home', 300))).toBe('deep')
  })

  it('leaves out chosen rooms, added Tidy Tasks and task-only carts', () => {
    expect(entireHomeService(q('Deep Cleaning · 1 kitchen, 1 full bathroom', 171))).toBeNull()
    expect(entireHomeService({ ...q('Standard Cleaning · Entire home', 200), task_names: ['Standard Cleaning · Entire home', 'Laundry'] })).toBeNull()
    expect(entireHomeService(q('Standard Cleaning · Entire home', 200, 200, { details: { tasks: [{ name: 'Laundry' }] } }))).toBeNull()
    expect(entireHomeService(q('Mop floors (Kitchen)', 40))).toBeNull()
  })
})

describe('cardPricesFromQuotes', () => {
  it('averages the lowest and highest prices shown, with booking fees added', () => {
    const prices = cardPricesFromQuotes([
      q('Standard Cleaning · Entire home', '200.00', '260.00'),
      q('Standard Cleaning · Entire home', '220.00', '240.00'),
      q('Deep Cleaning · Entire home', 300, 400),
      q('Deep Cleaning · Entire home', 340, 340),
    ])
    expect(prices.standard).toEqual({ low: Math.floor(bookingChargeTotal(210)), high: Math.ceil(bookingChargeTotal(250)) })
    expect(prices.deep?.low).toBe(Math.floor(bookingChargeTotal(320)))
  })

  it('treats a missing highest price as the lowest', () => {
    expect(cardPricesFromQuotes([q('Standard Cleaning · Entire home', 200, null)]).standard).toEqual({
      low: Math.floor(bookingChargeTotal(200)),
      high: Math.ceil(bookingChargeTotal(200)),
    })
  })

  it('moves with the averages as new carts come in', () => {
    const before = [q('Deep Cleaning · Entire home', 300), q('Standard Cleaning · Entire home', 200, 240)]
    const after = [...before, q('Deep Cleaning · Entire home', 400), q('Standard Cleaning · Entire home', 300, 340)]
    expect(cardPricesFromQuotes(before).deep?.low).toBe(Math.floor(bookingChargeTotal(300)))
    expect(cardPricesFromQuotes(after).deep?.low).toBe(Math.floor(bookingChargeTotal(350)))
    expect(cardPricesFromQuotes(after).standard).toEqual({
      low: Math.floor(bookingChargeTotal(250)),
      high: Math.ceil(bookingChargeTotal(290)),
    })
  })

  it("leaves out the founder's test accounts", () => {
    const real = q('Deep Cleaning · Entire home', 300)
    const test = q('Deep Cleaning · Entire home', 500, 500, { customer_user_id: 'df53cdfe-4ccf-4e13-a52f-19af0727ea33' })
    expect(cardPricesFromQuotes([real, test]).deep?.low).toBe(Math.floor(bookingChargeTotal(300)))
  })

  it('leaves a service out when no cart counts', () => {
    const prices = cardPricesFromQuotes([q('Deep Cleaning · 1 kitchen', 150), q('Standard Cleaning · Entire home', null)])
    expect(prices).toEqual({})
  })
})

describe('cardPriceLabel', () => {
  it('shows an estimated range for Standard Cleaning and an average price for Deep Cleaning', () => {
    expect(cardPriceParts('standard', { low: 270, high: 281 })).toEqual({ caption: 'Estimated price', amount: '$270–$281' })
    expect(cardPriceLabel('standard', { low: 270, high: 281 })).toBe('Estimated price $270–$281')
    expect(cardPriceLabel('standard', { low: 270, high: 270 })).toBe('Estimated price $270')
    expect(cardPriceParts('deep', { low: 408, high: 420 })).toEqual({ caption: 'Average price', amount: '$408' })
    expect(cardPriceLabel('deep', { low: 408, high: 420 })).toBe('Average price $408')
  })
})
