'use client'

import { useId, useState } from 'react'
import type { AddOn } from '@/lib/fullService'
import { ADD_ON_UNIT_HINT, addOnQuantityLabel } from '@/lib/taskAddOns'

// How many of an add-on task (refrigerators, windows, sink loads...). Each
// Tidy Pro charges their own price per one (lib/taskAddOns).
export default function AddOnQuantityPicker({
  addOn,
  quantity,
  onChange,
}: {
  addOn: AddOn
  quantity: number
  onChange: (quantity: number) => void
}) {
  const questionId = useId()
  const hintId = useId()
  // What's typed while the box has focus, so it can be cleared mid-edit.
  const [draft, setDraft] = useState<string | null>(null)
  const max = addOn.maxQty
  // What one means, where it isn't obvious ("One sink load is…").
  const unitHint = ADD_ON_UNIT_HINT[addOn.key]

  function onType(raw: string) {
    const digits = raw.replace(/\D/g, '').slice(0, String(max).length)
    setDraft(digits)
    const n = Number(digits)
    if (digits && n >= 1) onChange(Math.min(max, n))
  }

  return (
    <div className="mb-6">
      <p id={questionId} className="text-sm font-semibold text-slate-900 mb-1">
        How many {addOn.unitPlural}?<span className="text-brand">*</span>
      </p>
      {unitHint && <p id={`${questionId}-unit`} className="text-xs text-slate-600 mb-1.5 leading-relaxed">{unitHint}</p>}
      <p id={hintId} className="text-xs text-slate-400 mb-3 leading-relaxed">
        {addOn.label} is an add-on. Each Tidy Pro sets their own price per {addOn.unit}, so its price shows when you choose a Tidy Pro.
      </p>
      <div className="flex items-center justify-between rounded-xl border border-slate-200 px-4 py-3">
        <span className="text-sm text-slate-700 capitalize">{addOn.unitPlural}</span>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onChange(Math.max(1, quantity - 1))}
            disabled={quantity <= 1}
            className="w-11 h-11 rounded-full bg-slate-100 text-slate-600 text-lg font-semibold flex items-center justify-center disabled:opacity-40"
            aria-label={`Fewer ${addOn.unitPlural}`}
          >
            −
          </button>
          <input
            type="text"
            inputMode="numeric"
            pattern="[0-9]*"
            value={draft ?? String(quantity)}
            onFocus={(e) => {
              setDraft(String(quantity))
              e.currentTarget.select()
            }}
            onChange={(e) => onType(e.target.value)}
            onBlur={() => setDraft(null)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              }
            }}
            aria-labelledby={questionId}
            aria-describedby={`${unitHint ? `${questionId}-unit ` : ''}${hintId} ${questionId}-range`}
            className="w-16 h-11 rounded-lg border border-slate-200 text-center text-base font-semibold text-slate-900 focus:outline-none focus:border-brand focus:ring-2 focus:ring-brand/30"
          />
          <span id={`${questionId}-range`} className="sr-only">
            Enter a number from 1 to {max}. Currently {addOnQuantityLabel(addOn, quantity)}.
          </span>
          <button
            type="button"
            onClick={() => onChange(Math.min(max, quantity + 1))}
            disabled={quantity >= max}
            className="w-11 h-11 rounded-full bg-slate-100 text-slate-600 text-lg font-semibold flex items-center justify-center disabled:opacity-40"
            aria-label={`More ${addOn.unitPlural}`}
          >
            +
          </button>
        </div>
      </div>
    </div>
  )
}
