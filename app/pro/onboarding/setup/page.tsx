import { redirect } from 'next/navigation'
import { ONBOARDING_BACKGROUND_CHECK_PATH } from '@/lib/onboardingFlow'

// This used to show the background check and insurance together. They're separate
// steps now (see lib/onboardingFlow), and older emails and links still point here.
export default function OnboardingSetupPage() {
  redirect(ONBOARDING_BACKGROUND_CHECK_PATH)
}
