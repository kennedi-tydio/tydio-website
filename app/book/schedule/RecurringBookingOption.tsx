'use client'

import {
  MAX_DAY_INTERVAL,
  MAX_WEEK_INTERVAL,
  encodeRecurrence,
  parseRecurrence,
  recurrenceScheduleLabel,
  weekdayOfDate,
  type RecurrenceFrequency,
  type RecurrenceRule,
} from '@/lib/recurrence'

function IconRepeat() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M17 1l4 4-4 4" />
      <path d="M3 11V9a4 4 0 014-4h14" />
      <path d="M7 23l-4-4 4-4" />
      <path d="M21 13v2a4 4 0 01-4 4H3" />
    </svg>
  )
}

const DAY_LETTERS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']
const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const SELECTED_STYLE = { backgroundColor: '#e8f9fa' }

// Shown once a specific date is picked: repeat the booking on chosen weekdays every N
// weeks, or every N days, at the same time. `value` already includes the picked date's
// weekday (fitRecurrenceToDate), which can't be turned off.
export default function RecurringBookingOption({
  date,
  value,
  onChange,
}: {
  date: string
  value: RecurrenceFrequency | null
  onChange: (value: RecurrenceFrequency | null) => void
}) {
  const on = value != null
  const firstWeekday = weekdayOfDate(date)
  const rule: RecurrenceRule = value ? parseRecurrence(value, date) : { unit: 'week', interval: 1, weekdays: [firstWeekday] }
  const max = rule.unit === 'week' ? MAX_WEEK_INTERVAL : MAX_DAY_INTERVAL

  const set = (next: RecurrenceRule) => onChange(encodeRecurrence(next))
  const setUnit = (unit: 'week' | 'day') => {
    if (unit === rule.unit) return
    set(unit === 'week' ? { unit, interval: 1, weekdays: [firstWeekday] } : { unit, interval: 1 })
  }
  const setInterval = (interval: number) => set({ ...rule, interval: Math.min(max, Math.max(1, interval)) })
  const toggleDay = (day: number) => {
    if (rule.unit !== 'week' || day === firstWeekday) return
    const weekdays = rule.weekdays.includes(day) ? rule.weekdays.filter((d) => d !== day) : [...rule.weekdays, day]
    set({ ...rule, weekdays })
  }

  const unitWord = rule.unit === 'week' ? (rule.interval === 1 ? 'week' : 'weeks') : rule.interval === 1 ? 'day' : 'days'

  return (
    <div className="rounded-2xl bg-slate-50 px-4 py-3.5">
      <label className="w-full flex items-center gap-2.5 cursor-pointer">
        <IconRepeat />
        <span className="text-sm text-slate-800 flex-1">Recurring booking</span>
        <input
          type="checkbox"
          role="switch"
          checked={on}
          onChange={(e) => onChange(e.target.checked ? `w1:${firstWeekday}` : null)}
          className="sr-only peer"
        />
        <span
          aria-hidden="true"
          className="relative w-10 h-6 rounded-full transition-colors flex-shrink-0 peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2"
          style={{ backgroundColor: on ? 'var(--color-brand)' : '#cbd5e1' }}
        >
          <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-4' : ''}`} />
        </span>
      </label>
      {on && (
        <div className="mt-3 pt-3 border-t border-slate-200 space-y-3">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 w-16">Repeat by</span>
            <div role="radiogroup" aria-label="Repeat by" className="flex gap-2">
              {(['week', 'day'] as const).map((unit) => (
                <button
                  key={unit}
                  type="button"
                  role="radio"
                  aria-checked={rule.unit === unit}
                  onClick={() => setUnit(unit)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors ${
                    rule.unit === unit ? 'border-brand text-brand' : 'border-slate-200 text-slate-600 bg-white'
                  }`}
                  style={rule.unit === unit ? SELECTED_STYLE : undefined}
                >
                  {unit === 'week' ? 'Week' : 'Day'}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 w-16">Every</span>
            <div className="flex items-center rounded-xl border border-slate-200 bg-white">
              <button
                type="button"
                aria-label="Fewer"
                disabled={rule.interval <= 1}
                onClick={() => setInterval(rule.interval - 1)}
                className="w-8 h-8 text-slate-600 disabled:text-slate-300"
              >
                −
              </button>
              <span className="w-6 text-center text-sm font-semibold text-slate-800" aria-live="polite">
                {rule.interval}
              </span>
              <button
                type="button"
                aria-label="More"
                disabled={rule.interval >= max}
                onClick={() => setInterval(rule.interval + 1)}
                className="w-8 h-8 text-slate-600 disabled:text-slate-300"
              >
                +
              </button>
            </div>
            <span className="text-sm text-slate-700">{unitWord}</span>
          </div>

          {rule.unit === 'week' && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold text-slate-500 w-16">On</span>
              <div role="group" aria-label="Days of the week" className="flex gap-1.5">
                {DAY_LETTERS.map((letter, day) => {
                  const selected = rule.weekdays.includes(day)
                  const locked = day === firstWeekday
                  return (
                    <button
                      key={day}
                      type="button"
                      aria-pressed={selected}
                      aria-label={locked ? `${DAY_NAMES[day]} (your first visit)` : DAY_NAMES[day]}
                      disabled={locked}
                      onClick={() => toggleDay(day)}
                      className={`w-8 h-8 rounded-full text-xs font-semibold border transition-colors ${
                        selected ? 'border-brand text-brand' : 'border-slate-200 text-slate-600 bg-white'
                      } ${locked ? 'cursor-default' : ''}`}
                      style={selected ? SELECTED_STYLE : undefined}
                    >
                      {letter}
                    </button>
                  )
                })}
              </div>
            </div>
          )}

          <p className="text-xs font-semibold text-slate-700">{value ? recurrenceScheduleLabel(value, date, null) : null}</p>
          <p className="text-xs text-slate-400 leading-relaxed">
            Same time and Tidy Pro for every visit. When your Tidy Pro accepts, they&apos;re booked for every visit. Each visit is charged separately, 3 days before it starts, at its price when it&apos;s booked a week ahead, plus booking fees. Cancel future visits anytime from Bookings; a visit already charged follows the refund policy.
          </p>
        </div>
      )}
    </div>
  )
}
