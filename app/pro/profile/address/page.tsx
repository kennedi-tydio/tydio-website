import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import AddressView from './AddressView'
import { ONBOARDING_HOME_PATH, isFromOnboarding, withFromOnboarding } from '@/lib/onboardingFlow'

export const metadata: Metadata = { title: 'Manage Address — Tydio' }

export default async function ProAddressPage({
  searchParams,
}: {
  searchParams: Promise<{ returnTo?: string; from?: string }>
}) {
  // Only a known page, so the param can't be used to send someone off-site.
  const { returnTo, from } = await searchParams
  const fromOnboarding = isFromOnboarding(from)
  const returnHref =
    returnTo === 'edit'
      ? fromOnboarding
        ? withFromOnboarding('/pro/profile/edit')
        : '/pro/profile/edit'
      : fromOnboarding
        ? ONBOARDING_HOME_PATH
        : '/pro/profile'

  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') redirect('/login')

  const admin = createAdminClient()

  const { data: tidyPro, error } = await admin
    .from('tidypro_profiles')
    .select('street_address, unit_number, city, state, zip_code, latitude, longitude')
    .eq('id', session.profileId)
    .single()

  if (error) throw new Error(`Failed to load address: ${error.message}`)

  const address =
    tidyPro?.street_address && tidyPro.city && tidyPro.state && tidyPro.zip_code
      ? {
          street_address: tidyPro.street_address,
          unit_number: tidyPro.unit_number,
          city: tidyPro.city,
          state: tidyPro.state,
          zip_code: tidyPro.zip_code,
          latitude: tidyPro.latitude,
          longitude: tidyPro.longitude,
        }
      : null

  return <AddressView initialAddress={address} returnHref={returnHref} />
}
