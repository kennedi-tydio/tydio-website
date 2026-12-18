'use client'

import {
  ENTRY_METHODS,
  MAX_ENTRY_METHOD_DETAILS_LENGTH,
  OCCUPANCY_OPTIONS,
  needsDetails,
  type EntryMethod,
  type EntryMethodDetails,
  type HomeAccessProblems,
  type Occupancy,
} from '@/lib/homeAccess'

export interface EntryMethodsValue {
  methods: EntryMethod[]
  details: EntryMethodDetails
}

interface Props {
  // Prefix for element ids, so two of these can share a page.
  idPrefix: string
  value: EntryMethodsValue
  onChange: (next: EntryMethodsValue) => void
  onDetailsBlur?: () => void
  // Leave out on a saved address: whether someone's home is asked per booking.
  occupancy?: Occupancy | null
  onOccupancyChange?: (next: Occupancy) => void
  // Shown once the customer has tried to continue (or the field has been touched).
  problems?: HomeAccessProblems | null
}

// The ways in (one or more, with instructions where needed) and, on a booking, whether
// someone will be home. See lib/homeAccess.ts. Checkboxes and radios take the global
// teal style from globals.css.
export default function HomeAccessFields({
  idPrefix,
  value,
  onChange,
  onDetailsBlur,
  occupancy,
  onOccupancyChange,
  problems,
}: Props) {
  const askOccupancy = onOccupancyChange !== undefined

  function toggle(method: EntryMethod, checked: boolean) {
    const picked = new Set(value.methods)
    if (checked) picked.add(method)
    else picked.delete(method)
    // Keep the offered order; details stay so a quick untick/retick doesn't lose a code.
    onChange({ ...value, methods: ENTRY_METHODS.map((m) => m.key).filter((k) => picked.has(k)) })
  }

  return (
    <div>
      <fieldset aria-describedby={problems?.methods ? `${idPrefix}-methods-error` : undefined}>
        <legend className="text-sm font-semibold text-slate-900 mb-0.5">
          How should your Tidy Pro get in? <span className="sr-only">(required, choose one or more)</span>
        </legend>
        <p className="text-xs text-slate-500 mb-2">Choose all that apply.</p>
        <div className="space-y-1">
          {ENTRY_METHODS.map((m) => {
            const checked = value.methods.includes(m.key)
            const id = `${idPrefix}-method-${m.key}`
            const detailsId = `${idPrefix}-details-${m.key}`
            const detailsError = problems?.details[m.key]
            return (
              <div key={m.key}>
                <label htmlFor={id} className="flex items-center gap-3 py-1.5 cursor-pointer">
                  <input
                    id={id}
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => toggle(m.key, e.target.checked)}
                    className="w-4 h-4 flex-shrink-0"
                  />
                  <span className="text-sm text-slate-700">{m.label}</span>
                </label>
                {checked && needsDetails(m.key) && 'detailsLabel' in m && (
                  <div className="ml-7 mb-2">
                    <label htmlFor={detailsId} className="block text-xs font-semibold text-slate-700 mb-1">
                      {m.detailsLabel} <span className="sr-only">(required)</span>
                    </label>
                    <textarea
                      id={detailsId}
                      rows={2}
                      maxLength={MAX_ENTRY_METHOD_DETAILS_LENGTH}
                      value={value.details[m.key] ?? ''}
                      placeholder={m.placeholder}
                      aria-invalid={detailsError ? true : undefined}
                      aria-describedby={detailsError ? `${detailsId}-error` : undefined}
                      onChange={(e) => onChange({ ...value, details: { ...value.details, [m.key]: e.target.value } })}
                      onBlur={onDetailsBlur}
                      className={`w-full rounded-xl border px-3 py-2 text-sm text-slate-700 placeholder-slate-400 focus:outline-none focus:border-brand resize-none ${detailsError ? 'border-red-400' : 'border-slate-200'}`}
                    />
                    {detailsError && (
                      <p id={`${detailsId}-error`} className="text-xs text-red-600 mt-0.5">{detailsError}</p>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
        {problems?.methods && (
          <p id={`${idPrefix}-methods-error`} role="alert" className="text-xs text-red-600 mt-1">{problems.methods}</p>
        )}
      </fieldset>

      {value.methods.some(needsDetails) && (
        <p className="text-xs text-slate-500 mt-2 flex items-start gap-1.5">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="mt-0.5 flex-shrink-0">
            <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
            <path d="M5 7V5a3 3 0 016 0v2" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          Codes and key locations are only shown to your confirmed Tidy Pro, starting 2 hours before your booking.
        </p>
      )}

      {askOccupancy && (
        <fieldset className="mt-4" aria-describedby={problems?.occupancy ? `${idPrefix}-occupancy-error` : undefined}>
          <legend className="text-sm font-semibold text-slate-900 mb-2">
            Will someone be home during the cleaning? <span className="sr-only">(required)</span>
          </legend>
          <div className="grid grid-cols-2 gap-2">
            {OCCUPANCY_OPTIONS.map((o) => {
              const id = `${idPrefix}-occupancy-${o.key}`
              const selected = occupancy === o.key
              return (
                <label
                  key={o.key}
                  htmlFor={id}
                  className={`flex items-center gap-2 rounded-xl border px-3 py-2.5 cursor-pointer ${selected ? 'border-brand' : 'border-slate-200'}`}
                >
                  <input
                    id={id}
                    type="radio"
                    name={`${idPrefix}-occupancy`}
                    checked={selected}
                    onChange={() => onOccupancyChange?.(o.key)}
                    className="w-4 h-4 flex-shrink-0"
                  />
                  <span className="text-sm text-slate-700">{o.label}</span>
                </label>
              )
            })}
          </div>
          {problems?.occupancy && (
            <p id={`${idPrefix}-occupancy-error`} role="alert" className="text-xs text-red-600 mt-1">{problems.occupancy}</p>
          )}
        </fieldset>
      )}
    </div>
  )
}
