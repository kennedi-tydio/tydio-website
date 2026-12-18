import type { BackgroundCheckStage } from '@/lib/backgroundCheck'
import { NOTIFICATION_STEP_LABEL } from '@/lib/pushRequirement'

// The Tidy Pro dashboard shows onboarding one step at a time under a progress bar,
// rather than as a long list, so a Tidy Pro who has just paid for their background
// check sees how close they are instead of everything that's left.
//
// The percentage counts every step from signup to bookable, the ones they've already
// done included: signing the agreement and starting the background check are always
// done by the time they reach the dashboard. The background check's approval counts
// as a step too (customers can't book them until it's through), but it's Tydio's to
// finish, so it's never shown as the step to do.

export type StepperStep = { label: string; href: string; fullServiceOnly?: boolean }

export type OnboardingStepperInput = {
  approved: boolean
  checkStage: BackgroundCheckStage
  // missingOnboardingSteps, in order.
  profileSteps: StepperStep[]
  // How many steps missingOnboardingSteps can ever list (see PROFILE_STEP_COUNT).
  profileStepTotal: number
  // fullServicePricingSteps: counted only while outstanding, since it only applies
  // to Tidy Pros who offer Standard or Deep Cleaning.
  pricingSteps: StepperStep[]
}

export type OnboardingStepper = {
  percent: number
  doneCount: number
  totalCount: number
  // Steps the Tidy Pro can do now, in order. The first is the one shown.
  todo: StepperStep[]
  // Their part is done and the background check is still waiting on Tydio / Checkr.
  waitingOnCheck: boolean
}

export const FILL_OUT_CHECK_STEP: StepperStep = {
  label: 'Fill out your background check form',
  href: '/pro/onboarding/almost-there',
}

export function onboardingStepper(input: OnboardingStepperInput): OnboardingStepper {
  const { approved, checkStage, profileSteps, profileStepTotal, pricingSteps } = input

  // Signing the agreement and paying for (or requesting) the background check.
  const alreadyDone = 2
  const formFilled = approved || checkStage === 'pending' || checkStage === 'passed'
  const formActionable = !approved && checkStage === 'link_sent'

  const totalCount = alreadyDone + 1 /* form */ + 1 /* approval */ + profileStepTotal + pricingSteps.length
  const doneCount =
    alreadyDone + (formFilled ? 1 : 0) + (approved ? 1 : 0) + (profileStepTotal - Math.min(profileSteps.length, profileStepTotal))

  const todo = [...(formActionable ? [FILL_OUT_CHECK_STEP] : []), ...profileSteps, ...pricingSteps]

  return {
    // Rounded down, so it never says 100% while something is still left.
    percent: Math.floor((doneCount / totalCount) * 100),
    doneCount,
    totalCount,
    todo,
    waitingOnCheck: !approved && !formActionable,
  }
}

// What each step is for, in a line, so the one step on screen explains itself.
const STEP_BLURBS: Record<string, string> = {
  [FILL_OUT_CHECK_STEP.label]: 'Checkr emailed you a link. It only takes about 6 minutes.',
  'Set up your payout method': 'Tell us where to send your earnings. You get paid after every completed job.',
  'Choose your availability': 'Pick the days and times you want to work. Customers can only book you then.',
  'Add a profile picture': 'Customers are more likely to book a Tidy Pro they can put a face to.',
  'Write your bio': 'A few friendly sentences about you and your cleaning experience.',
  'Add your address': 'We use it to match you with customers nearby.',
  'Set your travel distance': 'How far you’re willing to go for a job.',
  'Choose the services you provide': 'Pick the kinds of cleaning you want requests for.',
  [NOTIFICATION_STEP_LABEL]: 'So you hear about new requests right away. You only have a few hours to answer each one.',
}

export function stepBlurb(step: StepperStep): string | null {
  if (step.fullServiceOnly) {
    return 'You can already get task requests. Set your prices to also get Standard and Deep Cleaning requests, or remove them from Services Provided.'
  }
  return STEP_BLURBS[step.label] ?? null
}
