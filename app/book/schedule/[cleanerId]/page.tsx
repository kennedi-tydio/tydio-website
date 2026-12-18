import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import type { WeeklyAvailability } from '@/lib/cleanerMatching'
import CleanerDetailView from './CleanerDetailView'
import { loadPortfolio } from '@/lib/tidyProPortfolio'
import { getResponseStatsFor } from '@/lib/responseStats'
import { isHiddenFromCustomer } from '@/lib/privateTidyPros'
import { findAvailableCleaners } from '@/lib/cleanerMatching'
import { loadRates } from '@/lib/fullServiceRates'
import { FULL_SERVICE_CUSTOMER_ENABLED, FULL_SERVICE_TYPES, round2 } from '@/lib/fullService'
import { servicePriceForCleaner } from '@/lib/pricingRules'
import { squareFootageLabel } from '@/lib/squareFootage'
import { loadUpfrontPriceContext } from '@/lib/upfrontPriceContext'
import { servicePriceList, type ServicePriceList } from '@/lib/upfrontPrices'
import type { ProfilePrices } from './CleanerDetailView'

export const metadata: Metadata = { title: 'Tidy Pro — Tydio' }

export default async function CleanerDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ cleanerId: string }>
  // pick=1: opened from a list of Tidy Pros to check off (see TidyProPickList).
  // from=browse: opened from Browse Tidy Pros, before any booking is started.
  searchParams: Promise<{ pick?: string; from?: string }>
}) {
  const { pick, from } = await searchParams
  const session = await getSession()
  if (!session || session.role !== 'USER') redirect('/login')

  const { cleanerId } = await params
  if (isHiddenFromCustomer(cleanerId, session.profileId)) redirect('/book/schedule')
  const admin = createAdminClient()

  const { data: tidyPro, error } = await admin
    .from('tidypro_profiles')
    .select('bio, profile_photo_url, city, state, rating, review_count, is_verified, is_insured, availability, allergies, uses_organic_products')
    .eq('id', cleanerId)
    .maybeSingle()

  if (error) throw new Error(`Failed to load Tidy Pro: ${error.message}`)
  if (!tidyPro) redirect('/book/schedule')

  // Prices are only shown when browsing. In the booking flow the customer sees
  // the price for their actual booking instead.
  const fromBrowse = from === 'browse'
  const [{ data: profile }, portfolio, responseStats, prices] = await Promise.all([
    admin.from('profiles').select('first_name, last_name').eq('id', cleanerId).maybeSingle(),
    loadPortfolio(admin, cleanerId),
    getResponseStatsFor(admin, cleanerId),
    fromBrowse ? loadProfilePrices(admin, cleanerId, session.profileId) : Promise.resolve(undefined),
  ])

  const allergies = Array.isArray(tidyPro.allergies) ? (tidyPro.allergies as string[]) : []

  return (
    <CleanerDetailView
      cleanerId={cleanerId}
      name={[profile?.first_name, profile?.last_name].filter(Boolean).join(' ') || 'Tidy Pro'}
      photoUrl={tidyPro.profile_photo_url}
      bio={tidyPro.bio}
      city={tidyPro.city}
      state={tidyPro.state}
      rating={tidyPro.rating}
      reviewCount={tidyPro.review_count}
      isVerified={tidyPro.is_verified}
      isInsured={tidyPro.is_insured}
      responseStats={responseStats}
      availability={(tidyPro.availability as WeeklyAvailability | null) ?? {}}
      usesOrganicProducts={tidyPro.uses_organic_products ?? false}
      allergies={allergies}
      reviewsHref={`/book/schedule/${cleanerId}/reviews`}
      portfolio={portfolio}
      fromPickList={pick === '1'}
      fromBrowse={fromBrowse}
      prices={prices}
    />
  )
}

// This Tidy Pro's Standard / Deep Cleaning prices at the customer's home size,
// and their state's Tidy Task rate. Entire-home prices include the Tidy Pro's
// per-booking extras (Top Tidy Pro, distance), as on Browse Tidy Pros.
async function loadProfilePrices(
  admin: ReturnType<typeof createAdminClient>,
  cleanerId: string,
  customerId: string
): Promise<ProfilePrices> {
  const ctx = await loadUpfrontPriceContext(admin, customerId)
  let services: ServicePriceList[] = []
  let extras = 0
  if (FULL_SERVICE_CUSTOMER_ENABLED) {
    const [rates, match] = await Promise.all([
      loadRates(admin, cleanerId),
      ctx.location
        ? findAvailableCleaners(
            { ...ctx.location, date: null, time: null, durationMinutes: 0, requiredServices: [], onlyCleanerId: cleanerId, customerId },
            admin
          ).then((m) => m[0] ?? null)
        : Promise.resolve(null),
    ])
    extras = match ? round2(servicePriceForCleaner(0, match)) : 0
    services = FULL_SERVICE_TYPES.map((t) => servicePriceList(rates, t, ctx.squareFootage))
      .filter((l): l is ServicePriceList => l != null)
      .map((l) => ({ ...l, entireHome: round2(l.entireHome + extras) }))
  }
  return {
    services,
    extras,
    isStartingPrice: ctx.isStartingPrice,
    homeSizeLabel: squareFootageLabel(ctx.squareFootage),
    taskRate: ctx.taskRate,
  }
}
