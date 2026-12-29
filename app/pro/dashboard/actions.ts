'use server'

import { revalidatePath } from 'next/cache'
import { getSession } from '@/lib/auth/session'
import { createAdminClient } from '@/lib/supabase/admin'

// Insurance is optional, so skipping it on the onboarding card takes it off for good,
// on every device (migration 119). It can still be added any time from Profile → Insurance.
export async function skipInsuranceStepAction(): Promise<void> {
  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') return
  const { error } = await createAdminClient()
    .from('tidypro_profiles')
    .update({ insurance_step_skipped_at: new Date().toISOString() })
    .eq('id', session.profileId)
    .is('insurance_step_skipped_at', null)
  if (error) console.error('Skipping the insurance step failed', error)
  revalidatePath('/pro/dashboard')
}

// The "100% complete" card is shown once: this records that they've seen it, so the
// card is gone from then on (migration 120).
export async function markOnboardingCompleteSeenAction(): Promise<void> {
  const session = await getSession()
  if (!session || session.role !== 'TIDYPRO') return
  const { error } = await createAdminClient()
    .from('tidypro_profiles')
    .update({ onboarding_complete_seen_at: new Date().toISOString() })
    .eq('id', session.profileId)
    .is('onboarding_complete_seen_at', null)
  if (error) console.error('Recording the onboarding-complete card as seen failed', error)
}
