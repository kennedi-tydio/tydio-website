import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { findAvailableCleaners } from '@/lib/cleanerMatching'
import { loadRatesFor } from '@/lib/fullServiceRates'
import { FULL_SERVICE_CUSTOMER_ENABLED } from '@/lib/fullService'
import { loadUpfrontPriceContext } from '@/lib/upfrontPriceContext'
import { entireHomePrices, withCleanerExtras } from '@/lib/upfrontPrices'
import { squareFootageLabel } from '@/lib/squareFootage'
import BrowseTidyProsView, { type BrowseTidyPro } from './BrowseTidyProsView'

export const metadata: Metadata = { title: 'Browse Tidy Pros — Tydio' }

export default async function BrowseTidyProsPage() {
  const session = await getSession()
  if (!session || session.role !== 'USER') redirect('/login')

  const admin = createAdminClient()
  const ctx = await loadUpfrontPriceContext(admin, session.profileId)
  if (ctx.bookingAccessStatus !== 'booking_allowed') redirect('/dashboard')

  let pros: BrowseTidyPro[] = []
  if (ctx.location) {
    // Any day, any time, any service: everyone who could take a booking here.
    // findAvailableCleaners leaves out blocked and private Tidy Pros.
    const matches = await findAvailableCleaners(
      {
        ...ctx.location,
        date: null,
        time: null,
        durationMinutes: 0,
        requiredServices: [],
        customerId: session.profileId,
      },
      admin
    )
    const rates = FULL_SERVICE_CUSTOMER_ENABLED ? await loadRatesFor(admin, matches.map((m) => m.id)) : null
    // In findAvailableCleaners' order: nearest first, with Tidy Pros who respond poorly
    // or are rated low at the end (lib/responseStats).
    pros = matches.map((m) => ({
      ...m,
      prices: rates ? withCleanerExtras(entireHomePrices(rates.get(m.id)!, ctx.squareFootage), m) : {},
    }))
  }

  return (
    <BrowseTidyProsView
      pros={pros}
      hasLocation={ctx.location != null}
      showFullServicePrices={FULL_SERVICE_CUSTOMER_ENABLED}
      isStartingPrice={ctx.isStartingPrice}
      homeSizeLabel={squareFootageLabel(ctx.squareFootage)}
      taskRate={ctx.taskRate}
    />
  )
}
