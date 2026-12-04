import { describe, expect, it } from 'vitest'
import { bookingChargeTotal } from './pricingRules'
import { cardPriceLabel, cardPriceParts, cardPricesFromRates, type ProBaseRates } from './fullServiceCardPrices'

const row = (id: string, standard: number | string | null, deep: number | string | null): ProBaseRates => ({
  tidy_pro_id: id,
  standard_base_take_home: standard,
  deep_base_take_home: deep,
})

// Kennedi Coats, Tidy Pro (lib/testAccounts)
const TEST_PRO = '26c6fa0a-3fff-4d86-97b5-340400c8d93d'

describe('cardPricesFromRates', () => {
  it('averages Tidy Pro base prices as customer prices, with booking fees, to the nearest dollar', () => {
    const prices = cardPricesFromRates([row('a', 150, 250), row('b', '160.00', '350.00')])
    // Take-home 150 and 160 → customer 187.50 and 200 → average 193.75 → $201.90 with fees
    expect(prices.standard).toBe(Math.round(bookingChargeTotal(193.75)))
    expect(prices.standard).toBe(202)
    // 312.50 and 437.50 → 375 → $388.56 with fees
    expect(prices.deep).toBe(389)
  })

  it('counts only Tidy Pros with a valid base price for that service', () => {
    const prices = cardPricesFromRates([row('a', 160, null), row('b', null, null), row('c', 5, 320)])
    expect(prices.standard).toBe(Math.round(bookingChargeTotal(200)))
    expect(prices.deep).toBe(Math.round(bookingChargeTotal(400)))
  })

  it("leaves out the founder's test Tidy Pros and shows no price without any rates", () => {
    expect(cardPricesFromRates([row('a', 160, 320), row(TEST_PRO, 400, 800)]).standard).toBe(Math.round(bookingChargeTotal(200)))
    expect(cardPricesFromRates([row(TEST_PRO, 400, 800)])).toEqual({})
    expect(cardPricesFromRates([])).toEqual({})
  })
})

describe('cardPriceLabel', () => {
  it('captions the price as the average starting price', () => {
    expect(cardPriceParts(202)).toEqual({ caption: 'Average starting price', amount: '$202' })
    expect(cardPriceLabel(389)).toBe('Average starting price $389')
  })
})
