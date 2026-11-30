'use client'

import { useId, useState } from 'react'

function dollars(value: number): string {
  return `$${value.toFixed(2)}`
}

// The cleaning itself is the rest of the amount: the tasks and/or Standard / Deep
// Cleaning, before the Tidy Pro's own charges.
export type BookingPriceParts = {
  // distanceSurcharge for this Tidy Pro (0 within 5 miles).
  travelFee: number
  // TOP_TIDY_PRO_SURCHARGE, or 0.
  topTidyPro: number
}

// The "Booking price" line at checkout, with an ⓘ toggle that splits it into the
// cleaning itself, the travel fee and the Top Tidy Pro charge (servicePriceForCleaner).
// Styled like BookingFeesRow so the two sit together.
export default function BookingPriceRow({
  amount,
  parts,
  className = '',
  labelClassName = '',
  valueClassName = '',
}: {
  amount: number
  parts: BookingPriceParts
  className?: string
  labelClassName?: string
  valueClassName?: string
}) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  // Worked out as the remainder so the lines always add up to the amount shown.
  const cleaning = Math.round((amount - parts.travelFee - parts.topTidyPro) * 100) / 100

  return (
    <div className={`grid grid-cols-[1fr_auto] items-baseline gap-x-4 ${className}`}>
      <span className={labelClassName}>
        Booking price{' '}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-controls={panelId}
          aria-label="What the booking price includes"
          title="What the booking price includes"
          className="inline-flex items-center justify-center align-middle -my-1.5 w-6 h-6 rounded-full text-slate-400 hover:text-slate-700"
        >
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16" fill="none" className="shrink-0">
            <circle cx="8" cy="8" r="7" stroke="currentColor" strokeWidth="1.5" />
            <path d="M8 7v4.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            <circle cx="8" cy="4.75" r="0.9" fill="currentColor" />
          </svg>
        </button>
      </span>
      <span className={`tabular-nums ${valueClassName}`}>{dollars(amount)}</span>
      <div
        id={panelId}
        hidden={!open}
        className="col-span-2 mt-2 rounded-lg bg-white border border-slate-200 px-3 py-2.5 text-xs text-slate-600 leading-relaxed font-normal"
      >
        <p className="font-semibold text-slate-800 mb-1">Booking price includes:</p>
        <ul className="flex flex-col gap-1.5">
          <li className="flex justify-between gap-3">
            <span>
              <span className="font-medium text-slate-800">Your cleaning.</span> The tasks and cleaning you chose.
            </span>
            <span className="tabular-nums shrink-0">{dollars(cleaning)}</span>
          </li>
          <li className="flex justify-between gap-3">
            <span>
              <span className="font-medium text-slate-800">Travel fee.</span> $5 to $20 for a Tidy Pro more than 5 miles
              away; free within 5 miles.
            </span>
            <span className="tabular-nums shrink-0">{dollars(parts.travelFee)}</span>
          </li>
          <li className="flex justify-between gap-3">
            <span>
              <span className="font-medium text-slate-800">Top Tidy Pro.</span> $5 for a Tidy Pro with Top Tidy Pro
              status.
            </span>
            <span className="tabular-nums shrink-0">{dollars(parts.topTidyPro)}</span>
          </li>
        </ul>
      </div>
    </div>
  )
}
