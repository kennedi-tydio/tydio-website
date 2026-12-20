'use client'

import { useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from '@/app/components/NavigationSpinner'
import { saveTasks, deleteDraft, removeTaskPhotoAction, setAsideCleaningForTasks } from './actions'
import AddTaskModal from './AddTaskModal'
import TidyTaskList from './TidyTaskList'
import SplitTasksNotice from './SplitTasksNotice'
import FullServiceCards from './FullServiceCards'
import type { FullServiceCardPrices } from '@/lib/fullServiceCardPrices'
import { FULL_SERVICE_CUSTOMER_ENABLED, canPrepareFullService, type FullServiceSelection } from '@/lib/fullService'
import type { TidyTask } from './types'
import ModalShell from '@/app/components/ModalShell'
import { LAUNDRY_ADDED_MESSAGE, type LaundryService } from '@/lib/laundry'
import { isPetTask } from '@/lib/petTasks'
import { WAITLISTED_BOOKING_MESSAGE } from '@/lib/waitlistMessage'

// ── icons ────────────────────────────────────────────────────────────────────

function IconHome({ active }: { active?: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill={active ? 'var(--color-brand)' : 'none'} stroke={active ? 'var(--color-brand)' : 'var(--color-slate-400)'} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 9.5L12 3l9 6.5V20a1 1 0 01-1 1H4a1 1 0 01-1-1V9.5z"/>
      <path d="M9 21V12h6v9"/>
    </svg>
  )
}

function IconCalendar() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--color-slate-400)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="18" rx="2"/>
      <path d="M16 2v4M8 2v4M3 10h18"/>
    </svg>
  )
}

function IconMessage() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--color-slate-400)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 15a2 2 0 01-2 2H7l-4 4V5a2 2 0 012-2h14a2 2 0 012 2z"/>
    </svg>
  )
}

function IconUser() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="var(--color-slate-400)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="4"/>
      <path d="M4 20c0-4 3.6-7 8-7s8 3 8 7"/>
    </svg>
  )
}

function IconArrowRight() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#1e2837" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 8h10M9 4l4 4-4 4"/>
    </svg>
  )
}

function IconBadgeCheck() {
  return (
    <svg width="10" height="10" viewBox="0 0 10 10" fill="none">
      <path d="M2 5l2 2 4-4" stroke="white" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  )
}

// ── helpers ──────────────────────────────────────────────────────────────────

function formatClockTime(minutesSinceMidnight: number): string {
  const h = Math.floor(minutesSinceMidnight / 60) % 24
  const m = minutesSinceMidnight % 60
  const period = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(m).padStart(2, '0')} ${period}`
}

function formatTimeRange(time: string, durationMinutes: number): string {
  const [h, m] = time.split(':').map(Number)
  const start = h * 60 + m
  return `${formatClockTime(start)} - ${formatClockTime(start + durationMinutes)}`
}

export type UpcomingBooking = {
  id: string
  cleanerName: string
  cleanerPhotoUrl: string | null
  scheduledDate: string | null
  scheduledTime: string | null
  durationMinutes: number
  // needs_attention: suspended until the customer pays an upcharge.
  // pending: a request no Tidy Pro has accepted yet. Once accepted it becomes 'upcoming'.
  // active: its start time has come, but the Tidy Pro hasn't tapped "I'm on the way" yet
  // (after that it's 'tracking').
  // tidy_pro_dropped: the Tidy Pro canceled (or declined) it and the payment is held until
  // the customer chooses other Tidy Pros or cancels.
  kind: 'upcoming' | 'active' | 'pending' | 'tracking' | 'review_prompt' | 'needs_attention' | 'tidy_pro_dropped'
  // tidy_pro_dropped only: canceled after accepting, rather than declined.
  cleanerCancelled?: boolean
  // The Tidy Pro didn't answer the request in time (lib/requestResponseWindow).
  responseExpired?: boolean
  // pending only: the request went to more than one Tidy Pro.
  sentToSeveral?: boolean
  // needs_attention only: an unpaid upcharge, or a recurring visit's failed charge.
  attentionReason?: 'upcharge' | 'payment'
  progressStatus: 'on_the_way' | 'arrived' | 'cleaning' | null
}

function BookingAvatar({ name, photoUrl, confirmed = true }: { name: string; photoUrl: string | null; confirmed?: boolean }) {
  return (
    <div className="relative flex-shrink-0">
      {photoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={photoUrl} alt={name} className="w-12 h-12 rounded-full object-cover" />
      ) : (
        <div className="w-12 h-12 rounded-full flex items-center justify-center bg-slate-100 text-slate-500 font-semibold">
          {name.charAt(0).toUpperCase()}
        </div>
      )}
      {confirmed && (
        <span
          className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full flex items-center justify-center border-2 border-white"
          style={{ backgroundColor: 'var(--color-brand)' }}
        >
          <IconBadgeCheck />
        </span>
      )}
    </div>
  )
}

function BookingCard({ booking }: { booking: UpcomingBooking }) {
  const firstName = booking.cleanerName.split(' ')[0]
  // A pending request opens its message thread, the place to follow it and
  // cancel it. Accepted bookings open the booking page.
  // A dropped booking opens its chat too, where the customer chooses other Tidy Pros or cancels.
  const href =
    booking.kind === 'pending' || booking.kind === 'tidy_pro_dropped' ? `/dashboard/messages/${booking.id}` : `/dashboard/bookings/${booking.id}`
  const dropped = booking.kind === 'tidy_pro_dropped'

  return (
    <Link
      href={href}
      className={`flex items-center gap-3 rounded-2xl bg-white shadow-sm px-4 py-3.5 ${dropped ? 'border-2 border-red-500' : 'border border-slate-100'}`}
    >
      <BookingAvatar name={booking.cleanerName} photoUrl={booking.cleanerPhotoUrl} confirmed={booking.kind !== 'pending' && !dropped} />
      <div className="min-w-0 flex-1">
        {dropped ? (
          <>
            <p className="inline-block text-[11px] font-semibold text-red-700 bg-red-50 rounded-full px-2 py-0.5 mb-0.5">
              {booking.cleanerCancelled ? 'Booking canceled by Tidy Pro' : booking.responseExpired ? 'Tidy Pro didn’t respond' : 'Booking declined by Tidy Pro'}
            </p>
            <p className="text-sm font-bold text-slate-900 truncate">
              {firstName} {booking.cleanerCancelled ? 'canceled' : booking.responseExpired ? 'didn’t respond to' : 'declined'}
              {booking.scheduledTime ? ` your ${formatTimeRange(booking.scheduledTime, booking.durationMinutes)} booking` : ' your booking'}
            </p>
            <p className="text-xs text-slate-500">Tap to choose a replacement Tidy Pro, or cancel for a refund</p>
          </>
        ) : booking.kind === 'pending' ? (
          <>
            <p className="inline-block text-[11px] font-semibold text-slate-600 bg-slate-100 rounded-full px-2 py-0.5 mb-0.5">Awaiting response</p>
            <p className="text-sm font-bold text-slate-900 truncate">
              {booking.sentToSeveral ? 'Pending booking request' : `Pending booking with ${firstName}`}
            </p>
            <p className="text-xs text-slate-400 truncate">
              {booking.scheduledTime ? `${formatTimeRange(booking.scheduledTime, booking.durationMinutes)} · ` : ''}
              {booking.sentToSeveral ? 'Waiting for a Tidy Pro to accept' : `Waiting for ${firstName} to accept`}
            </p>
          </>
        ) : booking.kind === 'needs_attention' ? (
          <>
            <p className="inline-block text-[11px] font-semibold text-amber-800 bg-amber-100 rounded-full px-2 py-0.5 mb-0.5">Needs attention</p>
            <p className="text-sm font-bold text-slate-900 truncate">
              {booking.attentionReason === 'payment' ? `Payment needed for your visit with ${firstName}` : `Your booking with ${firstName} is on hold`}
            </p>
            <p className="text-xs text-slate-400">
              {booking.attentionReason === 'payment' ? 'Your card was declined. Tap to pay for this visit' : 'Tap to pay the extra charge'}
            </p>
          </>
        ) : booking.kind === 'review_prompt' ? (
          <>
            <p className="text-sm font-bold text-slate-900 truncate">Rate your cleaning with {firstName}</p>
            <p className="text-xs text-slate-400">Let us know how it went</p>
          </>
        ) : booking.kind === 'active' ? (
          <>
            <p className="inline-block text-[11px] font-semibold text-white bg-brand rounded-full px-2 py-0.5 mb-0.5">Active</p>
            <p className="text-sm font-bold text-slate-900 truncate">Active booking with {firstName}</p>
            {booking.scheduledTime && (
              <p className="text-xs text-slate-400">{formatTimeRange(booking.scheduledTime, booking.durationMinutes)}</p>
            )}
          </>
        ) : booking.kind === 'tracking' ? (
          <>
            <p className="text-sm font-bold text-slate-900 truncate">
              {firstName}{' '}
              {booking.progressStatus === 'cleaning'
                ? 'is cleaning your home'
                : booking.progressStatus === 'arrived'
                ? 'has arrived'
                : 'is on the way'}
            </p>
            <p className="text-xs text-slate-400">Tap to see live progress</p>
          </>
        ) : (
          <>
            <p className="text-sm font-bold text-slate-900 truncate">Upcoming booking with {firstName}</p>
            {booking.scheduledTime && (
              <p className="text-xs text-slate-400">{formatTimeRange(booking.scheduledTime, booking.durationMinutes)}</p>
            )}
          </>
        )}
      </div>
      <span className="w-9 h-9 rounded-full border border-slate-200 flex items-center justify-center flex-shrink-0">
        <IconArrowRight />
      </span>
    </Link>
  )
}

// ── component ────────────────────────────────────────────────────────────────

export default function DashboardHome({
  firstName,
  initialTasks,
  draftId: initialDraftId,
  fullService = null,
  fullServiceCardPrices = {},
  typicalChoreDollars = null,
  bookingAccessStatus,
  savedRooms,
  priceError,
  startTidyTask = false,
  keepSelections = false,
  upcomingBookings,
  unreadMessageCount,
}: {
  firstName: string
  initialTasks: TidyTask[]
  draftId: string | null
  // A Standard / Deep Cleaning the customer is part-way through booking.
  fullService?: FullServiceSelection | null
  // Price estimates for the Standard / Deep Cleaning cards (lib/fullServiceCardPrices).
  fullServiceCardPrices?: FullServiceCardPrices
  // "Most tasks are about $X": what a typical Standard cleaning chore costs in their state, in whole
  // dollars (lib/upfrontPrices typicalTaskDollars); null when not priced.
  typicalChoreDollars?: number | null
  bookingAccessStatus: string
  savedRooms: string[]
  priceError?: string
  // Arrived from "Book Tidy Tasks instead" on a cleaning's Choose a Tidy Pro
  // results: say their address and date are saved.
  startTidyTask?: boolean
  // The draft changed in the last hour, so ticked tasks are a booking still
  // being put together (e.g. they went Back to add one): keep them ticked.
  keepSelections?: boolean
  upcomingBookings: UpcomingBooking[]
  unreadMessageCount: number
}) {
  const router = useRouter()

  // If the draft arrived with tasks still marked selected — left over from a
  // prior, abandoned booking attempt (over an hour old) — clear that on this
  // fresh mount. Kept
  // client-side (rather than in the server page component) deliberately:
  // toggling a task calls saveTasks(), which revalidates '/dashboard' and
  // makes Next.js silently re-run the server page in the background while
  // the customer is still on it. Resetting there would wipe a selection
  // within moments of them making it. A mount-only effect only fires on an
  // actual navigation back to this page, not on those background refreshes.
  const [resetSelectionsOnMount] = useState(() => !keepSelections && initialTasks.some((t) => t.completed))
  const didResetSelectionsRef = useRef(false)
  const [tasks, setTasks] = useState<TidyTask[]>(() =>
    resetSelectionsOnMount ? initialTasks.map((t) => ({ ...t, completed: false })) : initialTasks
  )
  const [draftId, setDraftId] = useState<string | null>(initialDraftId)
  // Not opened for them on arriving from a cleaning (startTidyTask): they may
  // pick from tasks they've already saved instead of adding one.
  const [showModal, setShowModal] = useState(false)
  // "Save & add another": a fresh Add Task (new key) in the room just used,
  // saying what was just added.
  const [modalKey, setModalKey] = useState(0)
  const [modalRoom, setModalRoom] = useState<string | undefined>(undefined)
  const [modalNotice, setModalNotice] = useState<string | null>(null)
  // A split task needing review, opened with Edit to finish it.
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null)
  const editingTask = editingTaskId ? tasks.find(t => t.id === editingTaskId) ?? null : null
  const [confirmDelete, setConfirmDelete] = useState(false)
  // Rooms saved in Add Task during this visit. savedRooms is only read when
  // the page loads, so without this a new room would vanish from the next
  // Add Task (if the task was cancelled or later deleted) until a reload.
  const [roomsSavedThisVisit, setRoomsSavedThisVisit] = useState<string[]>([])
  const [showPriceError, setShowPriceError] = useState(!!priceError)
  const [noTasksError, setNoTasksError] = useState(false)
  // Set when someone without booking access (e.g. waitlisted) taps Book.
  const [bookingBlockedError, setBookingBlockedError] = useState<string | null>(null)
  const [laundryAddedNotice, setLaundryAddedNotice] = useState<LaundryService | null>(null)
  const priceErrorMessage =
    priceError === 'state_pricing_not_configured'
      ? "We can't price bookings in your area yet — we've let our team know."
      : "We couldn't calculate a price for one of your tasks. Try removing and re-adding it."
  const [, startTransition] = useTransition()

  function persist(updated: TidyTask[]) {
    startTransition(async () => {
      const id = await saveTasks(updated, draftId)
      if (id && !draftId) setDraftId(id)
    })
  }

  useEffect(() => {
    if (resetSelectionsOnMount && !didResetSelectionsRef.current) {
      didResetSelectionsRef.current = true
      persist(tasks)
    }
    // Intentionally mount-only — see comment above the `tasks` state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleBook() {
    if (bookingAccessStatus !== 'booking_allowed') {
      setNoTasksError(false)
      setBookingBlockedError(
        bookingAccessStatus === 'waitlisted' ? WAITLISTED_BOOKING_MESSAGE : 'Booking isn’t available for your account right now.',
      )
      return
    }
    if (!tasks.some((t) => t.completed)) {
      setNoTasksError(true)
      return
    }
    setNoTasksError(false)
    // The selected tasks book on their own. A Standard / Deep Cleaning in
    // progress is set aside first, so it isn't bundled in; it stays on Home.
    if (fullService && draftId) {
      startTransition(async () => {
        await setAsideCleaningForTasks(draftId)
        router.push('/book')
      })
      return
    }
    router.push('/book')
  }

  function handleDeleteSelected() {
    setConfirmDelete(false)
    const deletedIds = new Set(tasks.filter(t => t.completed).map(t => t.id))
    // A Wash/Dry task whose same-laundry partner is deleted isn't linked anymore.
    const remaining = tasks
      .filter(t => !t.completed)
      .map(t => (t.sameLaundryAsTaskId && deletedIds.has(t.sameLaundryAsTaskId) ? { ...t, sameLaundryAsTaskId: null } : t))
    // A deleted pet task's photos aren't needed anymore.
    for (const t of tasks) {
      if (t.completed && isPetTask(t)) t.pet.photos.forEach(path => void removeTaskPhotoAction(path))
    }
    setTasks(remaining)
    startTransition(async () => {
      if (remaining.length === 0 && draftId) {
        await deleteDraft(draftId)
        setDraftId(null)
      } else {
        const id = await saveTasks(remaining, draftId)
        if (id && !draftId) setDraftId(id)
      }
    })
  }

  // Home never asks whether a task is already part of a Standard / Deep
  // Cleaning: ticking a task here only selects it (to book or delete). That
  // question is asked on the cleaning's Tidy Tasks step instead.
  // A task just added is one they want done, so it comes in ticked.
  function addTask(task: TidyTask, { another = false }: { another?: boolean } = {}) {
    // A new Wash/Dry task for the same laundry as an existing one links both ways.
    const linked = tasks.map(t => (task.sameLaundryAsTaskId === t.id ? { ...t, sameLaundryAsTaskId: task.id } : t))
    const updated = [...linked, { ...task, completed: true }]
    setTasks(updated)
    setNoTasksError(false)
    persist(updated)
    if (another) {
      // Laundry's "booked separately" note goes on the next Add Task rather
      // than a second dialog on top of it.
      const added = `Added “${task.name || task.room}”.`
      setModalNotice(task.laundryService ? `${added} ${LAUNDRY_ADDED_MESSAGE[task.laundryService]}` : added)
      setModalRoom(task.room)
      setModalKey(k => k + 1)
      return
    }
    closeModal()
    // Shown once per laundry task added — set here, on the add itself, so it
    // never reappears on a rerender or any later change to the task list.
    if (task.laundryService) setLaundryAddedNotice(task.laundryService)
  }

  // Tasks split from one line can't be picked until each is edited and saved
  // with its own details, so they come in unticked.
  function addSplitTasks(newTasks: TidyTask[]) {
    const updated = [...tasks, ...newTasks]
    setTasks(updated)
    persist(updated)
    closeModal()
  }

  // A split task, finished with its own details: it replaces the one needing
  // review and comes in ticked, like any task just added.
  function finishTask(task: TidyTask) {
    const updated = tasks
      .map(t => (task.sameLaundryAsTaskId === t.id ? { ...t, sameLaundryAsTaskId: task.id } : t))
      .map(t => (t.id === task.id ? { ...task, completed: true } : t))
    setTasks(updated)
    setNoTasksError(false)
    persist(updated)
    closeModal()
    if (task.laundryService) setLaundryAddedNotice(task.laundryService)
  }

  function openEdit(taskId: string) {
    setEditingTaskId(taskId)
    setModalNotice(null)
    setModalRoom(undefined)
    setModalKey(k => k + 1)
    setShowModal(true)
  }

  function openModal() {
    setEditingTaskId(null)
    setModalNotice(null)
    setModalRoom(undefined)
    setModalKey(k => k + 1)
    setShowModal(true)
  }

  function closeModal() {
    setShowModal(false)
    setEditingTaskId(null)
    setModalNotice(null)
  }

  // Removes one task (a Wash/Dry task replaced by a Wash & dry task in Add
  // Task); its same-laundry partner isn't linked anymore.
  function handleRemoveTask(taskId: string) {
    const updated = tasks
      .filter(t => t.id !== taskId)
      .map(t => (t.sameLaundryAsTaskId === taskId ? { ...t, sameLaundryAsTaskId: null } : t))
    setTasks(updated)
    if (updated.length === 0 && draftId) {
      startTransition(async () => {
        await deleteDraft(draftId)
        setDraftId(null)
      })
    } else {
      persist(updated)
    }
  }

  function handleToggle(taskId: string) {
    const updated = tasks.map(t => (t.id !== taskId ? t : { ...t, completed: !t.completed }))
    setTasks(updated)
    setNoTasksError(false)
    persist(updated)
  }

  const roomList = Array.from(new Set(tasks.map(t => t.room)))
  const selectedCount = tasks.filter(t => t.completed).length
  // Always "Hire Tidy Pro", matching step 3 of the how-to-book steps.
  const bookLabel = 'Hire Tidy Pro'

  return (
    <main id="main-content" className="min-h-svh bg-white flex flex-col">
      <h1 className="sr-only">Home</h1>
      {/* ── scrollable content ── */}
      <div className="flex-1 overflow-y-auto px-5 pt-10 pb-36 max-w-sm mx-auto w-full safe-area-inset-bottom">

        {bookingAccessStatus === 'waitlisted' && (
          <div role="alert" className="rounded-xl bg-red-50 border border-red-100 px-4 py-3 mb-5 flex items-start gap-3">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="flex-shrink-0 text-red-500 mt-0.5" aria-hidden="true">
              <circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/>
            </svg>
            <div>
              <p className="text-sm font-semibold text-red-700">You&apos;re on the waitlist</p>
              <p className="text-xs text-red-600 leading-relaxed mt-0.5">
                You can&apos;t book Tidy Pros right now. You can still set up your profile and add Tidy Tasks, and we&apos;ll notify you as soon as you can book.
              </p>
            </div>
          </div>
        )}

        {showPriceError && (
          <div className="rounded-xl bg-red-50 border border-red-100 px-4 py-3 mb-5 flex items-start justify-between gap-3">
            <p role="alert" className="text-xs text-red-600 leading-relaxed">{priceErrorMessage}</p>
            <button
              onClick={() => setShowPriceError(false)}
              className="flex-shrink-0 text-red-400"
              aria-label="Dismiss"
            >
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                <path d="M12 4L4 12M4 4l8 8" stroke="currentColor" strokeWidth="2" strokeLinecap="round"/>
              </svg>
            </button>
          </div>
        )}

        {/* Location header */}
        <p className="text-sm font-semibold text-slate-900 mb-7">{firstName}&apos;s Home</p>

        {/* Prices up front, before a booking is started. */}
        {bookingAccessStatus === 'booking_allowed' && (
          <Link
            href="/dashboard/tidy-pros"
            className="flex items-center justify-between gap-3 rounded-2xl bg-brand px-4 py-3.5 mb-8"
          >
            <span>
              <span className="block text-base font-semibold text-white">Browse Tidy Pros</span>
              <span className="block text-xs text-white/90 mt-0.5">See Tidy Pros near you and their prices</span>
            </span>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 18l6-6-6-6" />
            </svg>
          </Link>
        )}

        {/* ── Bookings ── */}
        <h2 className="text-2xl font-bold text-slate-900 mb-3">Bookings</h2>

        {bookingAccessStatus === 'booking_allowed' ? (
          upcomingBookings.length > 0 ? (
            <div className="flex flex-col gap-3 mb-8">
              {upcomingBookings.map((booking) => (
                <BookingCard key={booking.id} booking={booking} />
              ))}
            </div>
          ) : (
          // Just a message: bookings start from Tidy Tasks or the cleaning cards below.
          <div className="relative rounded-2xl overflow-hidden h-36 mb-8">
            <div className="absolute inset-0" style={{ backgroundColor: '#c8cdd2' }}>
              <svg className="absolute inset-0 w-full h-full" viewBox="0 0 400 150" preserveAspectRatio="xMidYMid slice">
                <line x1="0" y1="55" x2="400" y2="45" stroke="white" strokeWidth="10" opacity="0.55"/>
                <line x1="0" y1="110" x2="400" y2="100" stroke="white" strokeWidth="6" opacity="0.45"/>
                <line x1="90" y1="0" x2="75" y2="150" stroke="white" strokeWidth="10" opacity="0.55"/>
                <line x1="195" y1="0" x2="210" y2="150" stroke="white" strokeWidth="6" opacity="0.4"/>
                <line x1="310" y1="0" x2="330" y2="150" stroke="white" strokeWidth="8" opacity="0.5"/>
                <line x1="0" y1="130" x2="400" y2="20" stroke="white" strokeWidth="5" opacity="0.35"/>
              </svg>
              <div className="absolute inset-0" style={{ background: 'rgba(30,40,55,0.38)' }} />
            </div>
            <div className="absolute inset-0 flex items-center px-5">
              <p className="text-white text-sm font-medium leading-snug drop-shadow max-w-[80%]">
                You have no upcoming bookings.
                <br />
                {FULL_SERVICE_CUSTOMER_ENABLED
                  ? 'Book help with a chore or a Standard or Deep Cleaning below.'
                  : 'Add Tidy Tasks below to book a Tidy Pro.'}
              </p>
            </div>
          </div>
          )
        ) : bookingAccessStatus === 'waitlisted' ? (
          <div className="rounded-2xl border border-slate-100 bg-white p-6 mb-8 text-center shadow-sm">
            <p className="text-sm text-slate-400">You have no upcoming bookings.</p>
          </div>
        ) : (
          <div className="rounded-2xl overflow-hidden h-36 mb-8 flex items-center px-5 gap-4" style={{ backgroundColor: '#e8f9fa' }}>
            <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0" style={{ backgroundColor: 'var(--color-brand)' }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round">
                <circle cx="12" cy="12" r="10"/><path d="M12 8v4l3 3"/>
              </svg>
            </div>
            <div>
              <p className="font-semibold text-slate-900 text-sm leading-snug">
                {bookingAccessStatus === 'paused'
                  ? 'Booking paused in your area'
                  : "You're on the Tydio waitlist"}
              </p>
              <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
                {bookingAccessStatus === 'paused'
                  ? "We're adding more cleaners in your area. You'll be notified when booking reopens."
                  : "We're growing our cleaner network in your area and will notify you when booking opens."}
              </p>
            </div>
          </div>
        )}

        {/* ── Tidy Tasks: first, as the quickest thing to book ── */}
        <h2 id="tidy-tasks" className="text-2xl font-bold text-slate-900 mb-1">Book help with a chore</h2>
        <p className="text-sm text-slate-500 mb-3">
          Pick one or more tasks, like folding laundry, mopping the kitchen, or making the bed.
        </p>
        {typicalChoreDollars != null && (
          <p className="text-sm font-semibold -mt-1 mb-3" style={{ color: '#1a2332' }}>Most tasks are about ${typicalChoreDollars}</p>
        )}
        {startTidyTask && (
          <p className="text-sm text-slate-700 bg-slate-50 rounded-xl px-3 py-2 mb-3 leading-relaxed">
            Your address and date are saved. Select the tasks you need done or add new ones, then tap{' '}
            <span className="font-semibold">{bookLabel}</span> to see your price.
          </p>
        )}

        {/* How to book Tidy Tasks, with numbered bubbles. */}
        <ol aria-label="How to book" className="flex flex-col gap-2 mb-4 text-sm text-slate-600 leading-snug">
          {[
            <>Tap <span className="font-semibold text-slate-900">+ Add One Task</span></>,
            <>Fill out the task info</>,
            <>Select tasks and tap <span className="font-semibold text-slate-900">Hire Tidy Pro</span> to find a Tidy Pro</>,
          ].map((step, i) => (
            <li key={i} className="flex items-start gap-2">
              <span aria-hidden="true" className="w-5 h-5 mt-px rounded-full text-white text-[11px] font-bold flex items-center justify-center flex-shrink-0" style={{ backgroundColor: '#1a2332' }}>
                {i + 1}
              </span>
              <span>{step}</span>
            </li>
          ))}
        </ol>

        {/* No empty-state card here: the button below is the way in. */}
        <SplitTasksNotice tasks={tasks} />
        {tasks.length > 0 && <TidyTaskList tasks={tasks} onToggle={handleToggle} onEdit={openEdit} onRemove={handleRemoveTask} />}

        <button
          onClick={openModal}
          className={`${tasks.length > 0 ? 'mt-4' : 'mt-1'} mb-8 w-full py-4 rounded-2xl text-white font-semibold text-base tracking-wide`}
          style={{ backgroundColor: '#1a2332' }}
        >
          + Add One Task
        </button>

        {FULL_SERVICE_CUSTOMER_ENABLED && canPrepareFullService(bookingAccessStatus) && (
          <>
            <h2 className="text-2xl font-bold text-slate-900 mb-3">Book a full cleaning</h2>
            <FullServiceCards selection={fullService} prices={fullServiceCardPrices} />
          </>
        )}
      </div>

      {/* ── FAB row ── */}
      <div className="fixed above-bottom-nav inset-x-4 sm:inset-x-auto sm:left-[calc(50%-176px)] sm:right-[calc(50%-176px)]">
        {noTasksError && (
          <p role="alert" className="pointer-events-none w-fit max-w-full mx-auto mb-2 text-center text-xs font-medium text-red-600 bg-white rounded-lg px-3 py-1.5 shadow-md">
            Select at least one task to book
          </p>
        )}
        {bookingBlockedError && (
          <p role="alert" className="pointer-events-none w-fit max-w-full mx-auto mb-2 text-center text-xs font-medium text-red-600 bg-white rounded-lg px-3 py-1.5 shadow-md">
            {bookingBlockedError}
          </p>
        )}
        <div className="flex items-center justify-between gap-3 pointer-events-none">
          {/* Delete selected — hidden when nothing is selected */}
          <button
            onClick={() => setConfirmDelete(true)}
            disabled={selectedCount === 0}
            className="pointer-events-auto px-5 py-3 rounded-full text-white font-semibold text-sm shadow-lg flex items-center gap-2 transition-opacity disabled:opacity-0 disabled:pointer-events-none"
            style={{ backgroundColor: '#ef4444' }}
            aria-label="Delete selected tasks"
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6"/>
              <path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/>
              <path d="M10 11v6M14 11v6"/>
              <path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/>
            </svg>
            Delete
          </button>

          {/* Booking button: only once at least one task is selected. */}
          {selectedCount === 0 ? null : bookingAccessStatus === 'booking_allowed' ? (
            <button
              type="button"
              onClick={handleBook}
              className="pointer-events-auto px-5 py-3 rounded-full text-white font-semibold text-sm shadow-lg block"
              style={{ backgroundColor: 'var(--color-brand)' }}
            >
              {bookLabel}
            </button>
          ) : (
            // Looks unavailable but stays tappable, so tapping explains why
            // (e.g. they're on the waitlist) instead of doing nothing.
            <button
              type="button"
              onClick={handleBook}
              aria-disabled="true"
              className="pointer-events-auto px-5 py-3 rounded-full text-white font-semibold text-sm shadow-lg block opacity-50 cursor-not-allowed"
              style={{ backgroundColor: 'var(--color-slate-400)' }}
            >
              {bookLabel}
            </button>
          )}
        </div>
      </div>

      {/* ── Bottom navigation ── */}
      <nav aria-label="Main" className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-100 safe-area-inset-bottom">
        <div className="flex justify-around items-center py-2 max-w-sm mx-auto px-2">
          {[
            { icon: <IconHome active />, label: 'Home', active: true, href: '/dashboard', badge: 0 },
            { icon: <IconCalendar />, label: 'Bookings', active: false, href: '/dashboard/bookings', badge: 0 },
            { icon: <IconMessage />, label: 'Messages', active: false, href: '/dashboard/messages', badge: unreadMessageCount },
            { icon: <IconUser />, label: 'Profile', active: false, href: '/dashboard/profile', badge: 0 },
          ].map(item => (
            <Link key={item.label} href={item.href} aria-current={item.active ? 'page' : undefined} className="flex flex-col items-center gap-0.5 px-3 py-1 relative">
              <span className="relative">
                {item.icon}
                {item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2 min-w-[16px] h-4 px-1 rounded-full bg-brand text-white text-[10px] font-bold flex items-center justify-center leading-none">
                    {item.badge}
                  </span>
                )}
              </span>
              <span className={`text-[10px] font-medium ${item.active ? 'text-brand' : 'text-slate-400'}`}>
                {item.label}
              </span>
              {item.active && (
                <span className="absolute bottom-0.5 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-brand" />
              )}
            </Link>
          ))}
        </div>
      </nav>

      {/* ── Add Task Modal ── */}
      {showModal && (
        <AddTaskModal
          key={modalKey}
          initialRoom={modalRoom}
          notice={modalNotice}
          savedRooms={[...savedRooms, ...roomsSavedThisVisit]}
          existingRooms={roomList}
          existingTasks={tasks}
          onRoomSaved={room => setRoomsSavedThisVisit(prev => (prev.includes(room) ? prev : [...prev, room]))}
          onRemoveTask={handleRemoveTask}
          editTask={editingTask}
          onSave={task => (editingTask ? finishTask(task) : addTask(task))}
          onSaveAndAddAnother={task => addTask(task, { another: true })}
          onSaveSplit={addSplitTasks}
          onClose={closeModal}
        />
      )}

      {/* ── Delete ticked tasks ── */}
      {confirmDelete && (
        <ModalShell
          className="fixed inset-0 z-50 flex items-center justify-center px-4"
          panelClassName="w-full max-w-sm bg-white rounded-3xl px-6 pt-6 pb-6 shadow-2xl"
          onClose={() => setConfirmDelete(false)}
          labelledBy="delete-tasks-title"
        >
          <h2 id="delete-tasks-title" className="text-lg font-bold text-slate-900 mb-2">
            Delete {selectedCount === 1 ? 'this task' : `these ${selectedCount} tasks`}?
          </h2>
          <ul className="text-sm text-slate-600 leading-relaxed mb-2 list-disc list-inside max-h-40 overflow-y-auto">
            {tasks.filter(t => t.completed).map(t => (
              <li key={t.id} className="truncate">{t.name || t.room}</li>
            ))}
          </ul>
          <p className="text-xs text-slate-500 mb-5">They&apos;ll be removed from your list. To book them later, you&apos;ll need to add them again.</p>
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => setConfirmDelete(false)}
              className="flex-1 py-3 rounded-xl bg-slate-100 text-sm font-semibold text-slate-600"
            >
              Keep
            </button>
            <button
              type="button"
              onClick={handleDeleteSelected}
              className="flex-1 py-3 rounded-xl text-sm font-semibold text-white"
              style={{ backgroundColor: '#ef4444' }}
            >
              Delete
            </button>
          </div>
        </ModalShell>
      )}

      {/* ── Laundry task added ── */}
      {laundryAddedNotice && (
        <ModalShell
          className="fixed inset-0 z-50 flex items-center justify-center px-4"
          panelClassName="w-full max-w-sm bg-white rounded-3xl px-6 pt-6 pb-6 shadow-2xl"
          onClose={() => setLaundryAddedNotice(null)}
          labelledBy="laundry-added-title"
        >
          <h2 id="laundry-added-title" className="text-lg font-bold text-slate-900 mb-2">
            Laundry tasks are booked separately
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed mb-5">{LAUNDRY_ADDED_MESSAGE[laundryAddedNotice]}</p>
          <button
            type="button"
            onClick={() => setLaundryAddedNotice(null)}
            className="w-full py-3 rounded-xl text-sm font-semibold text-white"
            style={{ backgroundColor: '#1a2332' }}
          >
            Got it
          </button>
        </ModalShell>
      )}
    </main>
  )
}
