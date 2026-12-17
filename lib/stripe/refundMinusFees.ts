import type Stripe from 'stripe'
import { stripe } from '@/lib/stripe'
import { stripePercentageForCardCountry, stripeProcessingFee } from '@/lib/pricingRules'

// Booking fees are never refunded, except when a customer is charged twice (those
// duplicate payments are refunded whole where they're caught). Every other refund,
// whoever or whatever caused it, keeps them back.

// The nonrefundable part of a payment: the fee Stripe actually took on it, plus the Trust
// & Support fee when the payment carried one. Needs the intent retrieved with
// latest_charge.balance_transaction expanded; until Stripe's record appears, its fee is
// worked out from the card's country.
export function nonrefundableFeeCents(intent: Stripe.PaymentIntent): number {
  const charge = typeof intent.latest_charge === 'object' ? intent.latest_charge : null
  const balance = charge && typeof charge.balance_transaction === 'object' ? charge.balance_transaction : null
  const percentage = stripePercentageForCardCountry(charge?.payment_method_details?.card?.country)
  const stripeFeeCents = balance?.fee ?? Math.round(stripeProcessingFee(intent.amount_received / 100, percentage) * 100)
  const trustSupportFee = Number(intent.metadata?.trust_support_fee)
  return stripeFeeCents + (Number.isFinite(trustSupportFee) && trustSupportFee > 0 ? Math.round(trustSupportFee * 100) : 0)
}

// Refunds what's left of a payment minus its booking fees: for an extra charge (added
// tasks, a price difference) that's the card processing fee alone. Returns null when
// there's nothing left to refund.
export async function refundMinusFees(paymentIntentId: string, idempotencyKey: string): Promise<string | null> {
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['latest_charge.balance_transaction'] })
  const charge = typeof intent.latest_charge === 'object' ? intent.latest_charge : null
  const remainingCents = intent.amount_received - (charge?.amount_refunded ?? 0)
  const cents = Math.min(remainingCents, intent.amount_received - nonrefundableFeeCents(intent))
  if (cents <= 0) return null
  const refund = await stripe.refunds.create({ payment_intent: paymentIntentId, amount: cents }, { idempotencyKey })
  return refund.id
}
