'use client'

const WEEKDAYS_SHORT = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// In the viewer's own time zone: "3:15 PM" today, else "Wed 3:15 PM".
function formatDeadline(ms: number): string {
  const d = new Date(ms)
  const h = d.getHours()
  const time = `${h % 12 === 0 ? 12 : h % 12}:${String(d.getMinutes()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
  return d.toDateString() === new Date().toDateString() ? time : `${WEEKDAYS_SHORT[d.getDay()]} ${time}`
}

// When a pending request's Tidy Pro has to answer by (lib/requestResponseWindow).
// `handsBack`: at the deadline the customer can choose someone else; otherwise the
// deadline is the acceptance cutoff, and the booking is canceled and refunded then.
export default function RespondByNote({
  deadlineMs,
  handsBack,
  viewer,
  tidyProName,
}: {
  deadlineMs: number
  handsBack: boolean
  viewer: 'tidy_pro' | 'customer'
  tidyProName?: string | null
}) {
  const when = formatDeadline(deadlineMs)
  const text =
    viewer === 'tidy_pro'
      ? `Accept or decline by ${when}, or this request expires.`
      : handsBack
        ? `${tidyProName ?? 'Your Tidy Pro'} has until ${when} to respond. If they don’t, you can choose another Tidy Pro.`
        : `${tidyProName ?? 'Your Tidy Pro'} has until ${when} to respond. If no one accepts by then, your booking is canceled and refunded, minus the nonrefundable booking fees.`
  return (
    <p className="text-xs text-slate-500 mt-3" suppressHydrationWarning>
      {text}
    </p>
  )
}
