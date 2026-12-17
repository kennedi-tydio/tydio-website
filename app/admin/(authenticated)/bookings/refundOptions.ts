import { ADMIN_REFUND_LABELS } from '@/lib/bookingRequestGroups'
import { halfRefund, netOfStripeFee, trustSupportFeeOf } from '@/lib/pricingRules'
import type { RefundOption } from './CancelBookingButton'

function money(value: number): string {
  return `$${value.toFixed(2)}`
}

// The refunds an admin can choose when canceling a booking. Nothing charged, nothing to refund.
export function refundOptions(b: {
  stripe_payment_intent_id: string | null
  total_customer_charge: number | null
  pricing_breakdown?: unknown
}): RefundOption[] {
  if (!b.stripe_payment_intent_id) return []
  const total = b.total_customer_charge ?? 0
  // Booking fees are never refunded unless the customer was charged twice, so that
  // refund comes after the usual ones. The others leave out the booking fees. An estimate at a US card's
  // rate; the real amount uses the fee Stripe actually took.
  const afterFees = Math.max(0, Math.round((netOfStripeFee(total) - trustSupportFeeOf(b.pricing_breakdown)) * 100) / 100)
  return [
    { value: 'minus_fee', label: `${ADMIN_REFUND_LABELS.minus_fee} (about ${money(afterFees)})` },
    { value: 'half', label: `${ADMIN_REFUND_LABELS.half} (about ${money(halfRefund(afterFees))}, booking fees kept)` },
    { value: 'full', label: `${ADMIN_REFUND_LABELS.full} (${money(total)})` },
    { value: 'custom', label: `${ADMIN_REFUND_LABELS.custom}…`, max: total },
    { value: 'none', label: ADMIN_REFUND_LABELS.none },
  ]
}
