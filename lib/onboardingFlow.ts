// Tidy Pro onboarding after the contractor agreement happens on the dashboard: the
// onboarding progress card ("You've completed X% of onboarding") shows one step at a
// time, every one skippable. The profile steps come first, then the background check,
// then liability insurance, which is optional: skipping it takes it off the card.
// Each page opened from the card returns to the dashboard when it's done.
//
// No imports, so client components can use it.

export const ONBOARDING_HOME_PATH = '/pro/dashboard'
export const ONBOARDING_BACKGROUND_CHECK_PATH = '/pro/onboarding/setup/background-check'

// Pages opened from the onboarding card carry ?from=onboarding, so saving or going
// back returns to the dashboard instead of to the Profile tab.
export const FROM_ONBOARDING = 'onboarding'

export function isFromOnboarding(from: unknown): boolean {
  return from === FROM_ONBOARDING
}

export function withFromOnboarding(href: string): string {
  return `${href}${href.includes('?') ? '&' : '?'}from=${FROM_ONBOARDING}`
}
