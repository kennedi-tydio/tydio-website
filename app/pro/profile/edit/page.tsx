import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'
import { getUnreadMessageCountForTidyPro } from '@/lib/bookings'
import { loadPortfolio, PORTFOLIO_MAX_ITEMS } from '@/lib/tidyProPortfolio'
import { localPhone } from '@/lib/phoneParts'
import EditProfileView from './EditProfileView'
import { isFromOnboarding } from '@/lib/onboardingFlow'

export const metadata: Metadata = { title: 'Your Profile — Tydio' }

export default async function ProEditProfilePage({ searchParams }: { searchParams: Promise<{ from?: string }> }) {
  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') redirect('/login')

  const admin = createAdminClient()

  const [{ data: profile, error }, { data: tidyPro }, unreadMessageCount, cleaningPhotos] = await Promise.all([
    admin.from('profiles').select('first_name, last_name, phone').eq('id', session.profileId).maybeSingle(),
    admin
      .from('tidypro_profiles')
      .select('bio, profile_photo_url, city, state, phone, allergies, uses_organic_products')
      .eq('id', session.profileId)
      .maybeSingle(),
    getUnreadMessageCountForTidyPro(admin, session.profileId),
    loadPortfolio(admin, session.profileId, PORTFOLIO_MAX_ITEMS),
  ])

  if (error) throw new Error(`Failed to load profile: ${error.message}`)
  if (!profile) redirect('/login')

  const values = {
    firstName: profile.first_name ?? '',
    lastName: profile.last_name ?? '',
    bio: tidyPro?.bio ?? '',
    phone: localPhone(tidyPro?.phone ?? profile.phone),
    location: [tidyPro?.city, tidyPro?.state].filter(Boolean).join(', '),
    photoUrl: tidyPro?.profile_photo_url ?? null,
    allergies: Array.isArray(tidyPro?.allergies) ? (tidyPro.allergies as string[]) : [],
    usesOrganicProducts: tidyPro?.uses_organic_products ?? false,
  }

  // Keyed on the saved values so the form starts over when they change. The
  // browser's back button brings this page back as it was first loaded (e.g.
  // after the profile was saved on the way to the address page); the view
  // refreshes on mount, and the new key swaps in what's actually saved instead
  // of letting a later Save write the old bio back.
  return (
    <EditProfileView
      key={JSON.stringify(values)}
      {...values}
      cleaningPhotos={cleaningPhotos}
      unreadMessageCount={unreadMessageCount}
      fromOnboarding={isFromOnboarding((await searchParams).from)}
    />
  )
}
