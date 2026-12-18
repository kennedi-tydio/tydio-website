'use client'

import { useEffect, useRef, useState } from 'react'
import RecurringBookingOption from './RecurringBookingOption'
import { fitRecurrenceToDate, type RecurrenceFrequency } from '@/lib/recurrence'
import Link from 'next/link'
import posthog from 'posthog-js'
import { saveSchedule, searchAvailableCleaners, switchToTidyTasksAction, type CleanerSearchResult, type ScheduledLocation, type Schedule } from './actions'
import { useRouter } from '@/app/components/NavigationSpinner'
import { updateAddressSquareFootageAction, type SavedAddress } from '@/app/dashboard/profile/addresses/actions'
import AddressForm from '@/app/dashboard/profile/addresses/AddressForm'
import SquareFootageSelect from '@/app/components/form/SquareFootageSelect'
import type { SquareFootage } from '@/lib/squareFootage'
import TimeSelect from '@/app/components/form/TimeSelect'
import LoadingScreen from '@/app/components/LoadingSpinner'
import { VerifiedCheck } from '@/app/components/VerifiedCheck'
import { useLocalClock } from '@/app/components/useLocalClock'
import { MIN_BOOKING_LEAD_MINUTES } from '@/lib/bookingTime'
import { MAX_DATE_RANGE_DAYS, addDaysISO } from '@/lib/bookingSlots'

type Address = SavedAddress

type Field = 'location' | 'date' | 'time' | null
type DateMode = 'single' | 'range'
type TimeMode = 'exact' | 'window'

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']
const WEEKDAY_LABELS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']

function formatDateLabel(iso: string): string {
  const d = new Date(`${iso}T00:00:00`)
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()]
  return `${weekday}, ${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}`
}

function formatTimeLabel(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number)
  const period = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${period}`
}

function toISODate(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function toMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

function toHHMM(totalMinutes: number): string {
  return `${String(Math.floor(totalMinutes / 60)).padStart(2, '0')}:${String(totalMinutes % 60).padStart(2, '0')}`
}

// `date` of null means "Any day" — nothing specific to validate. A specific
// date in the past is always invalid; today alone is only invalid once the
// latest start time asked for (if any) is less than 1½ hours away. A date range
// starting today still has later days.
function validateDateTime(
  date: string | null,
  endDate: string | null,
  time: string | null,
  endTime: string | null,
  todayISO: string,
  nowMinutes: number
): string | null {
  if (time && endTime && endTime <= time) return 'The latest start time must be after the earliest start time.'
  if (!date) return null
  if (date < todayISO) return 'That date has already passed. Please choose a current or future date.'
  const latestStart = endTime ?? time
  if (date === todayISO && !endDate && latestStart && toMinutes(latestStart) < nowMinutes + MIN_BOOKING_LEAD_MINUTES) {
    return endTime
      ? 'That time window is less than 1½ hours away. Please choose a later window or another day.'
      : 'Please choose a time at least 1½ hours from now.'
  }
  return null
}

function addressLine(a: Address): string {
  const street = a.unit_number ? `${a.street_address} ${a.unit_number}` : a.street_address
  return `${street}, ${a.city}, ${a.state}, ${a.zip_code}`
}

// ── icons ────────────────────────────────────────────────────────────────────

function IconPin() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 21s7-6.5 7-12a7 7 0 10-14 0c0 5.5 7 12 7 12z" /><circle cx="12" cy="9" r="2.5" />
    </svg>
  )
}
function IconCalendar() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" />
    </svg>
  )
}
function IconClock() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="10" /><path d="M12 8v4l3 3" />
    </svg>
  )
}
function IconChevron({ open }: { open: boolean }) {
  return (
    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="var(--color-slate-400)" strokeWidth="2" strokeLinecap="round" style={{ transform: open ? 'rotate(180deg)' : undefined, transition: 'transform 0.15s' }}>
      <path d="M4 6l4 4 4-4" />
    </svg>
  )
}
function IconStar() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="var(--color-brand)" stroke="none">
      <path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.7 7-6.3-3.9L5.7 21l1.7-7L2 9.2l7.1-.6z" />
    </svg>
  )
}
function IconMessage() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#1a2332" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z" />
    </svg>
  )
}

// ── calendar ─────────────────────────────────────────────────────────────────

function CalendarGrid({
  selected,
  rangeEnd = null,
  onSelect,
  minDateISO,
  maxDateISO = null,
}: {
  selected: string | null
  // The last day of a date range starting at `selected`; days between are shaded.
  rangeEnd?: string | null
  onSelect: (iso: string) => void
  minDateISO: string
  maxDateISO?: string | null
}) {
  const initial = selected ? new Date(`${selected}T00:00:00`) : new Date()
  const [viewYear, setViewYear] = useState(initial.getFullYear())
  const [viewMonth, setViewMonth] = useState(initial.getMonth())

  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
  const startOffset = new Date(viewYear, viewMonth, 1).getDay()
  const cells: (number | null)[] = [...Array(startOffset).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)]

  function changeMonth(delta: number) {
    let m = viewMonth + delta
    let y = viewYear
    if (m < 0) { m = 11; y -= 1 }
    if (m > 11) { m = 0; y += 1 }
    setViewMonth(m)
    setViewYear(y)
  }

  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <button type="button" onClick={() => changeMonth(-1)} aria-label="Previous month" className="w-7 h-7 flex items-center justify-center text-slate-400">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M10 12L6 8l4-4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <span className="text-sm font-semibold text-slate-900">{MONTHS[viewMonth]} {viewYear}</span>
        <button type="button" onClick={() => changeMonth(1)} aria-label="Next month" className="w-7 h-7 flex items-center justify-center text-slate-400">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      <div className="grid grid-cols-7 gap-y-2 text-center">
        {WEEKDAY_LABELS.map((w) => <span key={w} className="text-[10px] font-semibold text-slate-400">{w}</span>)}
        {cells.map((day, i) => {
          if (day == null) return <span key={i} />
          const iso = toISODate(new Date(viewYear, viewMonth, day))
          const isSelected = iso === selected || iso === rangeEnd
          const inRange = !!selected && !!rangeEnd && iso > selected && iso < rangeEnd
          const isDisabled = iso < minDateISO || (maxDateISO != null && iso > maxDateISO)
          return (
            <button
              type="button"
              key={i}
              disabled={isDisabled}
              aria-pressed={isSelected || inRange}
              onClick={() => onSelect(iso)}
              className={`w-8 h-8 mx-auto rounded-full text-sm flex items-center justify-center ${
                isSelected ? 'text-white font-semibold' : isDisabled ? 'text-slate-300' : 'text-slate-700 hover:bg-slate-100'
              }`}
              style={
                isSelected
                  ? { backgroundColor: 'var(--color-brand)' }
                  : inRange
                    ? { backgroundColor: 'color-mix(in srgb, var(--color-brand) 15%, transparent)' }
                    : undefined
              }
            >
              {day}
            </button>
          )
        })}
      </div>
    </div>
  )
}

// ── single day / range toggle ────────────────────────────────────────────────

function ModeToggle<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: [T, string][]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="grid grid-cols-2 gap-1 p-1 mb-3 rounded-xl bg-slate-200/60">
      {options.map(([key, text]) => {
        const active = key === value
        return (
          <button
            type="button"
            key={key}
            aria-pressed={active}
            onClick={() => onChange(key)}
            className={`py-1.5 rounded-lg text-xs font-semibold transition-colors ${active ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
          >
            {text}
          </button>
        )
      })}
    </div>
  )
}

// ── component ────────────────────────────────────────────────────────────────

export default function SchedulePicker(props: {
  draftId: string
  addresses: Address[]
  initialSchedule: Schedule
  anyDaySelected: boolean
  // A Standard / Deep Cleaning: the results offer a Tidy Task instead.
  isFullService?: boolean
}) {
  const clock = useLocalClock()
  if (!clock) return <LoadingScreen />
  return <SchedulePickerForm {...props} todayISO={clock.todayISO} nowMinutes={clock.nowMinutes} />
}

function SchedulePickerForm({
  draftId,
  addresses: initialAddresses,
  initialSchedule,
  anyDaySelected,
  isFullService = false,
  todayISO,
  nowMinutes,
}: {
  draftId: string
  addresses: Address[]
  initialSchedule: Schedule
  anyDaySelected: boolean
  isFullService?: boolean
  todayISO: string
  nowMinutes: number
}) {
  const router = useRouter()
  const [addresses, setAddresses] = useState<Address[]>(initialAddresses)
  const [activeField, setActiveField] = useState<Field>(null)
  // A previously chosen saved address only carries over once it has a square footage.
  // Bookings need a full saved address, so an older draft's device location doesn't carry over.
  const [location, setLocation] = useState<ScheduledLocation | null>(() => {
    const loc = initialSchedule.location
    if (loc?.type !== 'address') return null
    if (!initialAddresses.find((a) => a.id === loc.addressId)?.square_footage) return null
    return loc
  })
  // Today, on the customer's own calendar, unless they've already chosen a date or "Any day".
  const [date, setDate] = useState<string | null>(initialSchedule.date ?? (anyDaySelected ? null : todayISO))
  const [endDate, setEndDate] = useState<string | null>(initialSchedule.endDate)
  const [dateMode, setDateMode] = useState<DateMode>(initialSchedule.endDate ? 'range' : 'single')
  // In a date range, whether the next tap on the calendar sets the last day.
  const [pickingEndDate, setPickingEndDate] = useState(false)
  const [time, setTime] = useState<string | null>(initialSchedule.time)
  const [endTime, setEndTime] = useState<string | null>(initialSchedule.endTime)
  const [recurrence, setRecurrence] = useState<RecurrenceFrequency | null>(initialSchedule.recurrence ?? null)
  // Recurring needs one specific date to repeat from.
  const canRecur = date != null && endDate == null
  // On the date picked: a week rule always includes its weekday.
  const recurrenceForDate = date != null && endDate == null && recurrence ? fitRecurrenceToDate(recurrence, date) : null
  const [timeMode, setTimeMode] = useState<TimeMode>(initialSchedule.endTime ? 'window' : 'exact')
  const [timePickerError, setTimePickerError] = useState<string | null>(null)
  const [locationError, setLocationError] = useState<string | null>(null)
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<CleanerSearchResult | null>(null)
  const [showAddressForm, setShowAddressForm] = useState(false)
  // An address saved before square footage was required can't be booked
  // until the customer picks one — this is the address being asked about.
  const [sqftAddressId, setSqftAddressId] = useState<string | null>(null)
  const [savingSqft, setSavingSqft] = useState(false)
  const [sqftError, setSqftError] = useState<string | null>(null)
  const [switchingToTidyTask, setSwitchingToTidyTask] = useState(false)

  const locationLabel = location?.type === 'address'
    ? location.label
    : addresses.length > 0 ? 'Choose an address' : 'Add an address'
  const dateLabel = date
    ? endDate ? `${formatDateLabel(date)} – ${formatDateLabel(endDate)}` : formatDateLabel(date)
    : 'Any day'
  const timeLabel = time
    ? endTime ? `Starts ${formatTimeLabel(time)} – ${formatTimeLabel(endTime)}` : formatTimeLabel(time)
    : 'Anytime'
  // A single day of today only offers start times at least 1½ hours away.
  const minStartMinutes = date === todayISO && !endDate ? nowMinutes + MIN_BOOKING_LEAD_MINUTES : undefined
  // The time the picker shows before one is chosen: the earliest one on offer today, else 8:30 AM.
  const earliestSlot = minStartMinutes != null ? Math.ceil(minStartMinutes / 30) * 30 : null
  const defaultTime = earliestSlot != null && earliestSlot <= 23 * 60 + 30 ? toHHMM(earliestSlot) : '08:30'
  const dateTimeError = validateDateTime(date, endDate, time, endTime, todayISO, nowMinutes)

  // Results only describe the exact values that were searched. Once the
  // customer changes any of them, clear the results until they search again.
  const searchKey = JSON.stringify([
    location?.type === 'address' ? location.addressId : null,
    date,
    endDate,
    time,
    endTime,
    recurrenceForDate,
  ])
  const [resultsKey, setResultsKey] = useState(searchKey)
  if (resultsKey !== searchKey) {
    setResultsKey(searchKey)
    setResults(null)
  }
  // Read after an in-flight search finishes, so a search whose values were
  // changed mid-request doesn't show stale results.
  const latestSearchKey = useRef(searchKey)
  useEffect(() => {
    latestSearchKey.current = searchKey
  }, [searchKey])

  function toggleField(field: Exclude<Field, null>) {
    if (field === 'time') setTimePickerError(null)
    // With no saved addresses there's nothing to pick from, so go straight to adding one.
    if (field === 'location' && addresses.length === 0) {
      setShowAddressForm(true)
      return
    }
    setActiveField((prev) => (prev === field ? null : field))
  }

  async function handleSquareFootage(a: Address, value: SquareFootage) {
    setSavingSqft(true)
    const result = await updateAddressSquareFootageAction(a.id, value)
    setSavingSqft(false)
    if ('error' in result) {
      setSqftError(result.error)
      return
    }
    setSqftError(null)
    setSqftAddressId(null)
    setAddresses((prev) => prev.map((p) => (p.id === result.id ? result : p)))
    handleSelectAddress(result)
  }

  function handleSelectAddress(a: Address) {
    if (!a.square_footage) {
      setSqftError(null)
      setSqftAddressId(a.id)
      return
    }
    setLocation({
      type: 'address',
      addressId: a.id,
      label: a.label,
      line: addressLine(a),
      latitude: a.latitude,
      longitude: a.longitude,
    })
    setLocationError(null)
    setActiveField(null)
  }

  function handleAddressSaved(a: Address) {
    setAddresses((prev) => [...prev, a])
    setShowAddressForm(false)
    handleSelectAddress(a)
  }

  function handleClearAll() {
    setLocation(null)
    setDate(null)
    setEndDate(null)
    setDateMode('single')
    setTime(null)
    setEndTime(null)
    setTimeMode('exact')
    setResults(null)
    setLocationError(null)
    setActiveField(null)
  }

  function handleClearLocation() {
    setLocation(null)
    setLocationError(null)
    setActiveField(null)
  }

  function handleClearDate() {
    setDate(null)
    setEndDate(null)
    setDateMode('single')
    setActiveField(null)
  }

  function handleClearTime() {
    setTime(null)
    setEndTime(null)
    setTimeMode('exact')
    setActiveField(null)
  }

  function handleDateMode(mode: DateMode) {
    setDateMode(mode)
    setEndDate(null)
    setPickingEndDate(false)
  }

  // One day: a tap picks it. A range: the first tap picks the first day, the next
  // the last; tapping on or before the first day starts over from there.
  function handlePickDate(iso: string) {
    if (dateMode === 'single') {
      setDate(iso)
      setEndDate(null)
      setActiveField(null)
      return
    }
    if (!pickingEndDate || !date || iso <= date) {
      setDate(iso)
      setEndDate(null)
      setPickingEndDate(true)
      return
    }
    setEndDate(iso)
    setPickingEndDate(false)
    setActiveField(null)
  }

  // A window opens on whatever start time was already chosen (or 9 AM) and runs
  // four hours from there, which the customer can then change.
  function handleTimeMode(mode: TimeMode) {
    setTimeMode(mode)
    setTimePickerError(null)
    if (mode === 'exact') {
      setEndTime(null)
      return
    }
    const lastSlot = 23 * 60 + 30
    let start = time && toMinutes(time) < lastSlot ? toMinutes(time) : 9 * 60
    // Today, the window can't open before the earliest time still on offer.
    if (minStartMinutes != null) start = Math.min(Math.max(start, Math.ceil(minStartMinutes / 30) * 30), lastSlot)
    setTime(toHHMM(start))
    setEndTime(toHHMM(Math.min(start + 240, lastSlot)))
  }

  // Commits immediately on pick, same as the date calendar — no separate
  // "Confirm" step, so the field's label updates the moment a time is chosen.
  function handleSelectTime(t: string) {
    if (minStartMinutes != null && toMinutes(t) < minStartMinutes) {
      setTimePickerError('Please choose a time at least 1½ hours from now.')
      return
    }
    setTimePickerError(null)
    setTime(t)
    setActiveField(null)
  }

  async function handleSearch() {
    if (dateTimeError) return
    setLocationError(null)
    const loc = location
    if (loc?.type !== 'address') {
      if (addresses.length === 0) {
        setLocationError('Add the full address of the home you want cleaned to search for Tidy Pros.')
        setShowAddressForm(true)
      } else {
        setLocationError('Choose the address you want cleaned to search for Tidy Pros.')
        setActiveField('location')
      }
      return
    }
    if (loc.latitude == null || loc.longitude == null) {
      setLocationError("We couldn't pinpoint that address. Please check it in your saved addresses or choose a different one.")
      return
    }

    const schedule: Schedule = { location: loc, date, endDate, time, endTime, recurrence: recurrenceForDate }
    const keyAtSearch = searchKey
    setSearching(true)
    try {
      await saveSchedule(draftId, schedule)
      const found = await searchAvailableCleaners(draftId, schedule, Intl.DateTimeFormat().resolvedOptions().timeZone)
      if (latestSearchKey.current === keyAtSearch) setResults(found)
    } finally {
      setSearching(false)
    }
  }

  const cleaners = results?.cleaners ?? null

  // "Get a Tidy Task quote": the address and date just searched carry over,
  // so they only have to add the task (see switchToTidyTasksAction).
  async function handleTidyTaskInstead() {
    setSwitchingToTidyTask(true)
    posthog.capture('tidy_task_instead_tapped', {
      cleaners_shown: cleaners?.length ?? 0,
      lowest_price: cleaners?.reduce<number | null>((min, c) => (c.quotePending ? min : min == null ? c.price : Math.min(min, c.price)), null) ?? null,
    })
    try {
      await switchToTidyTasksAction(draftId)
      router.push('/dashboard?tidyTask=1')
    } catch {
      setSwitchingToTidyTask(false)
    }
  }

  // Most abandoned cleaning quotes end on this screen, usually at the price:
  // offer the cheaper way to get just a few things cleaned.
  const showTidyTaskOffer = isFullService && cleaners !== null && results?.error?.code !== 'STATE_PRICING_NOT_CONFIGURED'
  const tidyTaskOffer = (
    <div
      className="rounded-2xl p-4"
      style={{ backgroundColor: 'color-mix(in srgb, var(--color-brand) 8%, white)' }}
    >
      <p className="text-sm font-bold text-slate-900">Save money: just get a few things cleaned</p>
      <p className="text-sm text-slate-600 mt-1 leading-relaxed">
        Don&apos;t need the whole home done? Book Tidy Tasks and pay only for the jobs you pick, like the kitchen
        counters or the shower. Your address and date come with you.
      </p>
      <button
        type="button"
        onClick={handleTidyTaskInstead}
        disabled={switchingToTidyTask}
        className="mt-2 min-h-11 text-sm font-semibold text-slate-900 underline underline-offset-2 disabled:opacity-60"
      >
        {switchingToTidyTask ? 'One moment…' : 'Book Tidy Tasks instead →'}
      </button>
    </div>
  )

  return (
    <main id="main-content" className="min-h-svh bg-white flex flex-col">
      <div className="flex-1 overflow-y-auto px-5 pt-6 pb-16 max-w-sm mx-auto w-full">
        {/* Header */}
        <div className="flex items-center justify-between mb-5">
          <button type="button" onClick={() => router.back()} aria-label="Back" className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-slate-100">
            <svg width="18" height="18" viewBox="0 0 16 16" fill="none"><path d="M10 12L6 8l4-4" stroke="#1a2332" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </button>
          <Link href="/dashboard" aria-label="Cancel booking and return to tasks" className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-slate-100">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M12 4L4 12M4 4l8 8" stroke="#1a2332" strokeWidth="2" strokeLinecap="round" /></svg>
          </Link>
        </div>

        <h1 className="text-2xl font-bold text-slate-900 mb-5">Plan your booking</h1>

        <div className="flex flex-col gap-3 mb-5">
          {/* Location */}
          <div className="rounded-2xl bg-slate-50 px-4 py-3.5">
            <div className="w-full flex items-center gap-2.5">
              <button type="button" onClick={() => toggleField('location')} className="flex-1 min-w-0 flex items-center gap-2.5 text-left">
                <IconPin />
                <span className={`text-sm flex-1 text-left truncate ${location ? 'text-slate-800' : 'text-slate-500'}`}>{locationLabel}</span>
              </button>
              {location && (
                <button type="button" onClick={handleClearLocation} className="flex-shrink-0 text-xs font-medium text-slate-400 underline">
                  Clear
                </button>
              )}
              <button type="button" onClick={() => toggleField('location')} aria-label={activeField === 'location' ? 'Collapse location' : 'Expand location'} className="flex-shrink-0">
                <IconChevron open={activeField === 'location'} />
              </button>
            </div>
            {activeField === 'location' && (
              <div className="mt-3 pt-3 border-t border-slate-200">
                {addresses.length > 0 && (
                  <div className="flex flex-col divide-y divide-slate-200">
                    {addresses.map((a) => (
                      <div key={a.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectAddress(a)}
                          className="w-full text-left py-2.5 px-1"
                        >
                          <p className="text-sm font-semibold text-slate-900">{a.label}</p>
                          <p className="text-xs text-slate-400 mt-0.5">{addressLine(a)}</p>
                        </button>
                        {sqftAddressId === a.id && (
                          <div className="flex flex-col gap-2 px-1 pb-3">
                            <p className="text-xs font-medium text-slate-700">
                              What&apos;s the square footage of this address?
                            </p>
                            <SquareFootageSelect value={null} onChange={(v) => handleSquareFootage(a, v)} disabled={savingSqft} />
                            {sqftError && <p role="alert" className="text-xs text-red-600">{sqftError}</p>}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setShowAddressForm(true)}
                  className="flex items-center gap-2 text-sm text-slate-400 mt-2 px-1 py-1.5"
                >
                  <span className="text-lg leading-none">+</span> Add new address
                </button>
              </div>
            )}
          </div>

          {/* Date */}
          <div className="rounded-2xl bg-slate-50 px-4 py-3.5">
            <div className="w-full flex items-center gap-2.5">
              <button type="button" onClick={() => toggleField('date')} className="flex-1 min-w-0 flex items-center gap-2.5 text-left">
                <IconCalendar />
                <span className="text-sm text-slate-800 flex-1 text-left">{dateLabel}</span>
              </button>
              {date && (
                <button type="button" onClick={handleClearDate} className="flex-shrink-0 text-xs font-medium text-slate-400 underline">
                  Clear
                </button>
              )}
              <button type="button" onClick={() => toggleField('date')} aria-label={activeField === 'date' ? 'Collapse date' : 'Expand date'} className="flex-shrink-0">
                <IconChevron open={activeField === 'date'} />
              </button>
            </div>
            {activeField === 'date' && (
              <div className="mt-3 pt-3 border-t border-slate-200">
                <ModeToggle
                  label="Date type"
                  options={[['single', 'Single day'], ['range', 'Date range']]}
                  value={dateMode}
                  onChange={handleDateMode}
                />
                {dateMode === 'range' && (
                  <p className="text-xs text-slate-500 mb-3">
                    {pickingEndDate && date
                      ? `Now pick the last day that works (up to ${MAX_DATE_RANGE_DAYS} days).`
                      : 'Pick the first day that works for you.'}
                  </p>
                )}
                <CalendarGrid
                  selected={date}
                  rangeEnd={dateMode === 'range' ? endDate : null}
                  minDateISO={todayISO}
                  maxDateISO={dateMode === 'range' && pickingEndDate && date ? addDaysISO(date, MAX_DATE_RANGE_DAYS - 1) : null}
                  onSelect={handlePickDate}
                />
              </div>
            )}
          </div>

          {canRecur && date && <RecurringBookingOption date={date} value={recurrenceForDate} onChange={setRecurrence} />}

          {/* Time */}
          <div className="rounded-2xl bg-slate-50 px-4 py-3.5">
            <div className="w-full flex items-center gap-2.5">
              <button type="button" onClick={() => toggleField('time')} className="flex-1 min-w-0 flex items-center gap-2.5 text-left">
                <IconClock />
                <span className="text-sm text-slate-800 flex-1 text-left">{timeLabel}</span>
              </button>
              {time && (
                <button type="button" onClick={handleClearTime} className="flex-shrink-0 text-xs font-medium text-slate-400 underline">
                  Clear
                </button>
              )}
              <button type="button" onClick={() => toggleField('time')} aria-label={activeField === 'time' ? 'Collapse time' : 'Expand time'} className="flex-shrink-0">
                <IconChevron open={activeField === 'time'} />
              </button>
            </div>
            {activeField === 'time' && (
              <div className="mt-3 pt-3 border-t border-slate-200">
                <ModeToggle
                  label="Time type"
                  options={[['exact', 'Exact time'], ['window', 'Time window']]}
                  value={timeMode}
                  onChange={handleTimeMode}
                />
                {timeMode === 'exact' ? (
                  <TimeSelect
                    value={time ?? defaultTime}
                    onChange={handleSelectTime}
                    ariaLabel="Select time"
                    minMinutes={minStartMinutes}
                  />
                ) : (
                  <div className="flex flex-col gap-3">
                    <p className="text-xs text-slate-500">Your Tidy Pro will start at some point in this window.</p>
                    <div>
                      <p className="text-xs font-medium text-slate-700 mb-1.5">Earliest start</p>
                      <TimeSelect value={time ?? '09:00'} onChange={setTime} ariaLabel="Earliest start time" minMinutes={minStartMinutes} />
                    </div>
                    <div>
                      <p className="text-xs font-medium text-slate-700 mb-1.5">Latest start</p>
                      <TimeSelect value={endTime ?? '13:00'} onChange={setEndTime} ariaLabel="Latest start time" minMinutes={minStartMinutes} />
                    </div>
                    <button
                      type="button"
                      onClick={() => setActiveField(null)}
                      className="self-end text-sm font-semibold px-4 py-2 rounded-xl text-white"
                      style={{ backgroundColor: 'var(--color-brand)' }}
                    >
                      Done
                    </button>
                  </div>
                )}
                {timePickerError && (
                  <p role="alert" className="text-xs text-red-600 mt-2">{timePickerError}</p>
                )}
              </div>
            )}
          </div>
        </div>

        {(dateTimeError || locationError) && (
          <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 mb-4 leading-relaxed">
            {dateTimeError || locationError}
          </p>
        )}

        <button
          type="button"
          onClick={handleSearch}
          disabled={searching || !!dateTimeError}
          className="w-full py-4 rounded-2xl text-white font-semibold text-base tracking-wide disabled:opacity-60"
          style={{ backgroundColor: 'var(--color-brand)' }}
        >
          {searching ? 'Searching…' : 'Search'}
        </button>
        <button type="button" onClick={handleClearAll} className="mt-3 text-sm text-slate-400 underline">
          Clear all
        </button>

        {/* Results */}
        {cleaners === null ? null : results?.error?.code === 'STATE_PRICING_NOT_CONFIGURED' ? (
          <div className="rounded-2xl border border-slate-100 bg-white p-8 text-center shadow-sm mt-6">
            <p className="font-semibold text-slate-900 mb-1">Pricing isn&apos;t available here yet</p>
            <p className="text-sm text-slate-400">{results.error.message}</p>
          </div>
        ) : cleaners.length === 0 ? (
          <div className="rounded-2xl border border-slate-100 bg-white p-8 text-center shadow-sm mt-6">
            <p className="font-semibold text-slate-900 mb-1">There are no cleaners available</p>
            <p className="text-sm text-slate-400">Try a wider date range or time window, or choose Any day / Anytime.</p>
            {results?.notifyWhenAvailable && (
              <p className="text-sm text-slate-600 mt-3">
                We&apos;ll let you know as soon as a Tidy Pro becomes available for this booking.
              </p>
            )}
          </div>
        ) : (
          <div className="flex flex-col gap-3 mt-6">
            {/* Above the prices, so a customer put off by them sees the cheaper option first. */}
            {showTidyTaskOffer && tidyTaskOffer}
            {cleaners.map((cleaner) => (
              <div key={cleaner.id} className="rounded-2xl bg-slate-50 p-4">
                <Link href={`/book/schedule/${cleaner.id}`} className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="relative flex-shrink-0">
                      <div className="w-12 h-12 rounded-full overflow-hidden bg-slate-200">
                        {cleaner.photoUrl && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={cleaner.photoUrl} alt="" className="w-full h-full object-cover" />
                        )}
                      </div>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-semibold text-slate-900 truncate">{cleaner.name}</p>
                        {/* Beside the name, not on the photo, where it read as an "online" dot. */}
                        {cleaner.isVerified && <VerifiedCheck size={16} />}
                        {cleaner.isTopTidyPro && (
                          <span
                            className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full flex-shrink-0"
                            style={{ color: 'var(--color-brand)', backgroundColor: 'color-mix(in srgb, var(--color-brand) 10%, transparent)' }}
                          >
                            Top Tidy Pro
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-0.5">
                        {cleaner.reviewCount > 0 ? (
                          <>
                            <IconStar />
                            <span className="text-xs text-slate-600">{cleaner.rating.toFixed(1)}</span>
                            <span className="text-xs text-slate-400">{cleaner.reviewCount} review{cleaner.reviewCount === 1 ? '' : 's'}</span>
                          </>
                        ) : (
                          <span className="text-xs text-slate-400">No reviews yet</span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 mt-0.5">
                        <IconPin />
                        <span className="text-xs text-slate-400">{cleaner.distanceMiles} miles</span>
                      </div>
                    </div>
                  </div>
                  <span className="text-right flex-shrink-0">
                    {/* Automatic pricing was down: no price until the Tidy Pro sends their quote. */}
                    <span className="block text-base font-bold text-slate-900">
                      {cleaner.quotePending ? 'Quote' : `$${cleaner.price}`}
                    </span>
                  </span>
                </Link>
                <div className="flex items-center gap-2 mt-3">
                  <button
                    type="button"
                    // A direct chat with this Tidy Pro, no booking needed (lib/directMessages).
                    onClick={() => router.push(`/dashboard/messages/chat/${cleaner.id}?back=${encodeURIComponent(window.location.pathname + window.location.search)}`)}
                    className="w-11 h-11 flex-shrink-0 flex items-center justify-center rounded-xl bg-white border border-slate-200"
                    aria-label={`Message ${cleaner.name}`}
                  >
                    <IconMessage />
                  </button>
                  <Link
                    href={`/book/schedule/${cleaner.id}/time`}
                    className="flex-1 h-11 rounded-xl text-white font-semibold text-sm flex items-center justify-center"
                    style={{ backgroundColor: 'var(--color-brand)' }}
                  >
                    Book
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* No Tidy Pros free: the offer follows the empty state instead of leading the list. */}
        {showTidyTaskOffer && cleaners.length === 0 && tidyTaskOffer}
      </div>

      {showAddressForm && (
        <AddressForm onSaved={handleAddressSaved} onClose={() => setShowAddressForm(false)} />
      )}
    </main>
  )
}
