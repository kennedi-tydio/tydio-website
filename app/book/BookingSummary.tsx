import Link from 'next/link'
import type { TidyTask } from '@/app/dashboard/types'
import PetTaskDetails from '@/app/components/PetTaskDetails'
import { isPetTask } from '@/lib/petTasks'
import { laundryDetailLabel } from '@/lib/laundry'
import FullServiceSummary from '@/app/components/FullServiceSummary'
import { FULL_SERVICE_LABEL, type FullServiceSelection } from '@/lib/fullService'
import { RoomIcon } from '@/app/components/RoomIcon'
import { WAITLISTED_BOOKING_MESSAGE } from '@/lib/waitlistMessage'
import { formatPrice } from '@/lib/upfrontPrices'
import { addOnQuantityLabel, taskAddOn } from '@/lib/taskAddOns'

// price: the starting price of one of these tasks; 'quote' when the Tidy Pro
// quotes it; 'pending' for an add-on (inside the refrigerator...), which each
// Tidy Pro prices at their own add-on rate; null when it has none to show.
type GroupedTask = { name: string; detail: string | null; count: number; price: number | 'quote' | 'pending' | null }
type RoomGroup = { room: string; tasks: GroupedTask[] }

// Tasks grouped by the room they'll be done in, in the order each room was
// first added. Identical tasks in the same room collapse into "× n".
function groupTasks(tasks: TidyTask[], startPrices: Record<string, number>): RoomGroup[] {
  const rooms: RoomGroup[] = []
  // Pet tasks are listed with their own details below.
  for (const task of tasks.filter((t) => !isPetTask(t))) {
    const roomName = task.room || 'Other'
    let group = rooms.find((r) => r.room === roomName)
    if (!group) {
      group = { room: roomName, tasks: [] }
      rooms.push(group)
    }
    const name = task.name || task.room
    // Laundry: service, baskets and machine loads. Add-ons: how many.
    const addOn = taskAddOn(task)
    const detail = addOn ? addOnQuantityLabel(addOn.addOn, addOn.quantity) : laundryDetailLabel(task)
    const price = task.needsQuote === true ? 'quote' : addOn ? 'pending' : (startPrices[task.id] ?? null)
    const same = group.tasks.find((t) => t.name === name && t.detail === detail && t.price === price)
    if (same) {
      same.count += 1
    } else {
      group.tasks.push({ name, detail, count: 1, price })
    }
  }
  return rooms
}

export default function BookingSummary({
  tasks,
  fullService,
  firstName,
  photoUrls,
  canBook,
  bookingAccessStatus,
  allTasksIncluded,
  taskStartPrices,
}: {
  tasks: TidyTask[]
  fullService: FullServiceSelection | null
  firstName: string
  photoUrls: Record<string, string>
  // False while waitlisted / paused: they can't go on to find Tidy Pros yet.
  canBook: boolean
  bookingAccessStatus: string | null
  // Every saved Tidy Task is already covered by the Standard / Deep Cleaning.
  allTasksIncluded: boolean
  // Each task's starting price by task id (none for a quote task).
  taskStartPrices: Record<string, number>
}) {
  const lines = groupTasks(tasks, taskStartPrices)
  const hasQuoteTasks = tasks.some((t) => t.needsQuote === true)
  const hasAddOns = tasks.some((t) => taskAddOn(t) != null)
  const petStartPrices = Object.fromEntries(
    tasks.filter(isPetTask).map((t) => [t.id, t.needsQuote === true ? 'Quote' : t.id in taskStartPrices ? `From ${formatPrice(taskStartPrices[t.id])}` : null]),
  )

  return (
    <main id="main-content" className="min-h-svh bg-white flex flex-col">
      <div className="flex-1 overflow-y-auto px-5 pt-10 pb-36 max-w-sm mx-auto w-full safe-area-inset-bottom">
        <Link href={fullService ? '/book/full-service/notes' : '/dashboard'} className="flex items-center gap-1.5 mb-6 text-sm text-slate-500">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path d="M10 12L6 8l4-4" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {fullService ? 'Back' : <>Back to {firstName}&apos;s Home</>}
        </Link>

        <h1 className="text-2xl font-bold text-slate-900 mb-1">Your Booking</h1>
        <p className="text-sm text-slate-400 mb-6">Review your tasks before choosing a Tidy Pro.</p>

        {fullService && (
          <>
            <FullServiceSummary selection={fullService} editHref="/book/full-service/scope" className="mb-2" />
            <p className="text-xs text-slate-500 mb-6">
              Each Tidy Pro sets their own price for this cleaning. You&apos;ll see each one&apos;s total on the next step.
            </p>
          </>
        )}

        {fullService && (lines.length > 0 || allTasksIncluded) && (
          <h2 className="text-sm font-bold text-slate-900 mb-2">Tidy Tasks</h2>
        )}

        {fullService && allTasksIncluded && (
          <p className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-sm text-slate-600 mb-6">
            No Tidy Tasks to add. Your saved tasks are already included in your {FULL_SERVICE_LABEL[fullService.type]}.
          </p>
        )}

        {lines.length > 0 && (
        <div className="rounded-2xl border border-slate-100 bg-white shadow-sm divide-y divide-slate-100 overflow-hidden mb-6">
          {lines.map((group) => (
            <div key={group.room} className="px-4 py-3">
              <div className="flex items-center gap-2.5 mb-1.5">
                <RoomIcon room={group.room} />
                <h3 className="text-sm font-semibold text-slate-900 truncate">{group.room}</h3>
              </div>
              <ul className="flex flex-col gap-1.5 pl-7">
                {group.tasks.map((item, i) => (
                  <li key={i}>
                    <div className="flex items-baseline justify-between gap-3">
                      <p className="text-sm text-slate-700 truncate">
                        {item.name}
                        {item.count > 1 ? ` × ${item.count}` : ''}
                      </p>
                      {item.price != null && (
                        <p className="text-sm font-semibold text-slate-900 flex-shrink-0">
                          {item.price === 'quote'
                            ? 'Quote'
                            : item.price === 'pending'
                              ? <span className="font-medium text-slate-500">Price pending</span>
                              : `From ${formatPrice(item.price)}${item.count > 1 ? ' each' : ''}`}
                        </p>
                      )}
                    </div>
                    {item.detail && <p className="text-xs text-slate-400 mt-0.5">{item.detail}</p>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
        )}

        <PetTaskDetails tasks={tasks} photoUrls={photoUrls} showPrepNotice priceLabels={petStartPrices} className="mb-6" />

        {tasks.length > 0 && (
          <p className="text-xs text-slate-500 leading-relaxed mb-6">
            Starting prices. Entire home and floor tasks cost more in a bigger home, and Top Tidy Pros and Tidy Pros farther
            away cost a little more. You&apos;ll see each Tidy Pro&apos;s total on the next step.
            {hasQuoteTasks && ' Tasks marked Quote are priced by your Tidy Pro before you pay.'}
            {hasAddOns &&
              ' Tasks marked Price pending, like inside the refrigerator or interior windows, are add-ons each Tidy Pro sets their own price for. You’ll see it in each Tidy Pro’s total on the next step.'}
          </p>
        )}
      </div>

      <div className="fixed bottom-0 inset-x-0 bg-white border-t border-slate-100 px-5 py-4 safe-area-inset-bottom">
        <div className="max-w-sm mx-auto">
          {canBook ? (
            <Link
              href="/book/schedule"
              className="block w-full py-4 rounded-2xl text-white font-semibold text-base tracking-wide text-center"
              style={{ backgroundColor: '#1a2332' }}
            >
              Continue
            </Link>
          ) : (
            <>
              <p role="alert" className="text-sm font-medium text-red-600 text-center leading-relaxed mb-3">
                {bookingAccessStatus === 'waitlisted' ? WAITLISTED_BOOKING_MESSAGE : 'Booking isn’t available for your account right now.'}
                {' '}Your booking is saved on your Home page.
              </p>
              <button
                type="button"
                disabled
                aria-disabled="true"
                className="block w-full py-4 rounded-2xl text-white font-semibold text-base tracking-wide text-center opacity-50 cursor-not-allowed"
                style={{ backgroundColor: 'var(--color-slate-400)' }}
              >
                Continue
              </button>
            </>
          )}
        </div>
      </div>
    </main>
  )
}
