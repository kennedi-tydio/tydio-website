import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/stripe', () => ({
  stripe: { paymentIntents: { retrieve: vi.fn() }, refunds: { create: vi.fn() } },
}))

import { stripe } from '@/lib/stripe'
import { refundMinusFees } from './refundMinusFees'

const retrieve = vi.mocked(stripe.paymentIntents.retrieve)
const create = vi.mocked(stripe.refunds.create)

beforeEach(() => {
  retrieve.mockReset()
  create.mockReset().mockResolvedValue({ id: 're_1' } as any)
})

describe('refundMinusFees', () => {
  it('keeps back the card processing fee Stripe took', async () => {
    retrieve.mockResolvedValue({ amount_received: 2090, metadata: {}, latest_charge: { amount_refunded: 0, balance_transaction: { fee: 91 } } } as any)
    expect(await refundMinusFees('pi_1', 'key')).toBe('re_1')
    expect(create).toHaveBeenCalledWith({ payment_intent: 'pi_1', amount: 1999 }, { idempotencyKey: 'key' })
  })

  it('also keeps the Trust & Support fee when the payment carried one', async () => {
    retrieve.mockResolvedValue({ amount_received: 6393, metadata: { trust_support_fee: '1.99' }, latest_charge: { amount_refunded: 0, balance_transaction: { fee: 215 } } } as any)
    await refundMinusFees('pi_1', 'key')
    expect(create).toHaveBeenCalledWith({ payment_intent: 'pi_1', amount: 6393 - 215 - 199 }, { idempotencyKey: 'key' })
  })

  it('never refunds more than is left, and nothing when nothing is', async () => {
    retrieve.mockResolvedValue({ amount_received: 2090, metadata: {}, latest_charge: { amount_refunded: 2090, balance_transaction: { fee: 91 } } } as any)
    expect(await refundMinusFees('pi_1', 'key')).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })
})
