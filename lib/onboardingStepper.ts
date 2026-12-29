import type { BackgroundCheckStage } from '@/lib/backgroundCheck'
import { NOTIFICATION_STEP_LABEL } from '@/lib/pushRequirement'
import { ONBOARDING_BACKGROUND_CHECK_PATH } from '@/lib/onboardingFlow'

// The Tidy Pro dashboard shows onboarding one step at a time under a progress bar,
// rather than as a long list, so a Tidy Pro sees how close they are instead of
// everything that's left. They land there straight after signing the agreement, and
// the background check is the card's last step (see lib/onboardingFlow).
//
// The percentage counts every step from signup to bookable, the ones they've already
// done included, so a new Tidy Pro starts well along. The background check's approval counts
// as a step too (customers can't book them until it's through), but it's Tydio's to
// finish, so it's never shown as the step to do.

// optional: offered but never needed to be booked (insurance). Not counted in the
// percentage, and skipping it takes it off the card for good.
export type StepperStep = { label: string; href: string; fullServiceOnly?: boolean; optional?: true }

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
  // Offer the optional insurance step: they haven't uploaded proof or skipped it.
  offerInsurance?: boolean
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
  href: ONBOARDING_BACKGROUND_CHECK_PATH,
}

// The background check comes after every profile step until it's paid for (or
// requested), so skipping through the profile steps always reaches it.
export const START_CHECK_STEP: StepperStep = {
  label: 'Complete your background check',
  href: ONBOARDING_BACKGROUND_CHECK_PATH,
}

// Comes after the background check, and is optional.
export const INSURANCE_STEP: StepperStep = {
  label: 'Add liability insurance (optional)',
  href: '/pro/profile/insurance',
  optional: true,
}

export function onboardingStepper(input: OnboardingStepperInput): OnboardingStepper {
  const { approved, checkStage, profileSteps, profileStepTotal, pricingSteps, offerInsurance = false } = input

  // Creating the account, verifying their email (sign-in requires it) and signing the
  // agreement are always done by the time they see the card, so a brand-new Tidy Pro
  // starts at about 23% rather than near zero. Paying for (or requesting) the background
  // check adds one more; it's in the total throughout, so paying always raises the percentage.
  const alreadyDone = 3 + (approved || checkStage !== 'not_started' ? 1 : 0)
  const formFilled = approved || checkStage === 'pending' || checkStage === 'passed'
  const formActionable = !approved && checkStage === 'link_sent'
  const checkToStart = !approved && checkStage === 'not_started'

  const totalCount = 4 /* account, email, agreement, paying */ + 1 /* form */ + 1 /* approval */ + profileStepTotal + pricingSteps.length
  const doneCount =
    alreadyDone + (formFilled ? 1 : 0) + (approved ? 1 : 0) + (profileStepTotal - Math.min(profileSteps.length, profileStepTotal))

  const todo = [
    ...(formActionable ? [FILL_OUT_CHECK_STEP] : []),
    ...profileSteps,
    ...pricingSteps,
    ...(checkToStart ? [START_CHECK_STEP] : []),
    ...(offerInsurance ? [INSURANCE_STEP] : []),
  ]

  return {
    // Rounded down, so it never says 100% while something is still left.
    percent: Math.floor((doneCount / totalCount) * 100),
    doneCount,
    totalCount,
    todo,
    waitingOnCheck: !approved && !formActionable && !checkToStart,
  }
}

// What each step is for, in a line, so the one step on screen explains itself.
const STEP_BLURBS: Record<string, string> = {
  [FILL_OUT_CHECK_STEP.label]: 'Checkr emailed you a link. It only takes about 6 minutes.',
  [START_CHECK_STEP.label]: 'It only takes about 6 minutes, and it’s what lets customers book you.',
  [INSURANCE_STEP.label]: 'Covers accidental damage and injuries on the job, and adds an Insured Cleaner badge to your profile.',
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
