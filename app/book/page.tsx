import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { dropUnmatchedLaundryLinks } from '@/lib/laundry'
import { resolveStatePricing, ensurePriceableTasks } from '@/app/dashboard/taskPricing'
import { priceTasksPart } from '@/lib/bookingPricing'
import { bookableSelection } from '@/lib/fullServiceBooking'
import { canPrepareFullService } from '@/lib/fullService'
import { canAddWithCleaning } from '@/lib/fullServiceScope'
import type { TidyTask } from '@/app/dashboard/types'
import BookingSummary from './BookingSummary'
import { signedTaskPhotoUrls } from '@/lib/customerTaskPhotos'
import { taskAddOn } from '@/lib/taskAddOns'

export const metadata: Metadata = { title: 'Book a Cleaning — Tydio' }

export default async function BookPage() {
  const session = await getSession()
  if (!session || session.role !== 'USER') redirect('/login')

  const admin = createAdminClient()

  // Independent reads — run in parallel instead of one-after-another.
  const [
    { data: profile, error: profileError },
    { data: draft, error: draftError },
  ] = await Promise.all([
    admin
      .from('profiles')
      .select('first_name, booking_access_status, service_area_id, city, state')
      .eq('id', session.profileId)
      .single(),
    admin
      .from('booking_drafts')
      .select('id, task_list, full_service')
      .eq('customer_user_id', session.profileId)
      .order('updated_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])

  if (profileError) throw new Error(`Failed to load booking profile: ${profileError.message}`)
  if (!profile) redirect('/login')
  // Waitlisted / paused customers can see their booking summary, but its
  // Continue (finding Tidy Pros on /book/schedule) stays off until they can book.
  if (!canPrepareFullService(profile.booking_access_status)) redirect('/dashboard')
  const canBook = profile.booking_access_status === 'booking_allowed'
  if (draftError) throw new Error(`Failed to load booking draft: ${draftError.message}`)

  // `completed` marks a task as checked/selected in the dashboard list —
  // only selected tasks are included in the booking.
  const allTasks = (draft?.task_list as TidyTask[] | null) ?? []
  let tasks = dropUnmatchedLaundryLinks(allTasks.filter((t) => t.completed))
  const fullService = bookableSelection(draft?.full_service)
  if (tasks.length === 0 && !fullService) redirect('/dashboard')

  const statePricing = await resolveStatePricing(admin, profile.service_area_id, profile)
  if (!statePricing.configured) redirect('/dashboard?priceError=state_pricing_not_configured')

  // Backfill any task that's missing a price estimate (e.g. saved before an
  // earlier estimate attempt was interrupted) instead of failing the whole
  // booking over it.
  if (draft?.id) {
    const repaired = await ensurePriceableTasks(admin, draft.id, allTasks)
    tasks = dropUnmatchedLaundryLinks(repaired.filter((t) => t.completed))
  }

  let breakdown
  try {
    // Tidy Tasks only: Standard / Deep Cleaning is priced by each Tidy Pro once one is chosen.
    breakdown = priceTasksPart(tasks, statePricing.state, statePricing.medianFourHourPrice, null)
  } catch {
    redirect('/dashboard?priceError=1')
  }

  if (draft?.id) {
    // Persist the pricing snapshot in the background — it isn't needed to
    // render this page, so don't make navigation wait on it.
    admin
      .from('booking_drafts')
      .update({ pricing_breakdown: breakdown as never })
      .eq('id', draft.id)
      .then(({ error }) => {
        if (error) console.error('Failed to persist pricing snapshot', error)
      })
  }

  const photoUrls = await signedTaskPhotoUrls(admin, tasks)

  // Each task's starting price: booked on its own, at the smallest home size
  // (unknown size prices the same), before a Tidy Pro's distance or Top Tidy
  // Pro charge. Home size only raises Entire home and floor tasks, and the
  // address may not be picked yet, so it's "From". Quote tasks have no price,
  // and add-on tasks (inside the refrigerator...) none until a Tidy Pro is picked.
  const taskStartPrices: Record<string, number> = {}
  for (const task of tasks) {
    if (task.needsQuote === true || taskAddOn(task)) continue
    try {
      taskStartPrices[task.id] = priceTasksPart([task], statePricing.state, statePricing.medianFourHourPrice, null).total_customer_charge
    } catch {
      // Unpriceable on its own: the line just shows no price.
    }
  }

  // Standard / Deep Cleaning with no Tidy Tasks because every saved task is
  // one the cleaning already covers (the Tidy Tasks step hides those). A
  // customer with no saved tasks at all doesn't get this note.
  const allTasksIncluded =
    !!fullService &&
    tasks.length === 0 &&
    allTasks.length > 0 &&
    allTasks.every((t) => !canAddWithCleaning(t, fullService))

  return (
    <BookingSummary
      tasks={tasks}
      fullService={fullService}
      firstName={profile.first_name ?? 'Your'}
      photoUrls={photoUrls}
      canBook={canBook}
      bookingAccessStatus={profile.booking_access_status}
      allTasksIncluded={allTasksIncluded}
      taskStartPrices={taskStartPrices}
    />
  )
}
