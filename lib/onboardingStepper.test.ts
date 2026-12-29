import { describe, expect, it } from 'vitest'
import { FILL_OUT_CHECK_STEP, INSURANCE_STEP, START_CHECK_STEP, onboardingStepper, stepBlurb } from './onboardingStepper'

const payout = { label: 'Set up your payout method', href: '/pro/profile/payouts' }
const bio = { label: 'Write your bio', href: '/pro/profile/edit' }
const pricing = { label: 'Set your Standard & Deep Cleaning prices', href: '/pro/profile/services/pricing', fullServiceOnly: true as const }

describe('onboardingStepper', () => {
  it('counts the agreement and starting the check as done, so a new Tidy Pro is already on the way', () => {
    const s = onboardingStepper({ approved: false, checkStage: 'needs_link', profileSteps: [payout, bio], profileStepTotal: 7, pricingSteps: [] })
    // 4 done (account, email, agreement, paid) + 5 profile steps done, out of 4 + 1 + 1 + 7.
    expect(s.doneCount).toBe(9)
    expect(s.totalCount).toBe(13)
    expect(s.percent).toBe(69)
    expect(s.todo).toEqual([payout, bio])
    expect(s.waitingOnCheck).toBe(true)
  })

  it('before the check is paid, counts only the agreement, and paying raises the percentage', () => {
    const input = { approved: false, profileSteps: [payout, bio], profileStepTotal: 7, pricingSteps: [] }
    const before = onboardingStepper({ ...input, checkStage: 'not_started' })
    expect(before.doneCount).toBe(8)
    expect(before.totalCount).toBe(13)
    expect(before.percent).toBe(61)
    expect(onboardingStepper({ ...input, checkStage: 'needs_link' }).percent).toBeGreaterThan(before.percent)
  })

  it('starts a brand-new Tidy Pro at 23%', () => {
    const s = onboardingStepper({
      approved: false,
      checkStage: 'not_started',
      profileSteps: Array.from({ length: 7 }, (_, i) => ({ label: `step ${i}`, href: '/pro/profile' })),
      profileStepTotal: 7,
      pricingSteps: [],
    })
    expect(s.percent).toBe(23)
  })

  it('puts the background check last, after every profile step, until it is paid for', () => {
    const s = onboardingStepper({ approved: false, checkStage: 'not_started', profileSteps: [payout, bio], profileStepTotal: 7, pricingSteps: [pricing] })
    expect(s.todo).toEqual([payout, bio, pricing, START_CHECK_STEP])
    expect(s.waitingOnCheck).toBe(false)
    expect(onboardingStepper({ approved: false, checkStage: 'not_started', profileSteps: [], profileStepTotal: 7, pricingSteps: [] }).todo).toEqual([START_CHECK_STEP])
    expect(onboardingStepper({ approved: false, checkStage: 'needs_link', profileSteps: [bio], profileStepTotal: 7, pricingSteps: [] }).todo).toEqual([bio])
  })

  it('offers optional insurance after the background check, without counting it in the percentage', () => {
    const input = { approved: false, checkStage: 'not_started' as const, profileSteps: [bio], profileStepTotal: 7, pricingSteps: [] }
    const withInsurance = onboardingStepper({ ...input, offerInsurance: true })
    expect(withInsurance.todo).toEqual([bio, START_CHECK_STEP, INSURANCE_STEP])
    expect(withInsurance.percent).toBe(onboardingStepper(input).percent)
    expect(withInsurance.totalCount).toBe(onboardingStepper(input).totalCount)
    // Once the check is paid, insurance is what's left after the profile steps.
    expect(onboardingStepper({ ...input, checkStage: 'needs_link', offerInsurance: true }).todo).toEqual([bio, INSURANCE_STEP])
  })

  it('puts filling out the check form first once the link is sent', () => {
    const s = onboardingStepper({ approved: false, checkStage: 'link_sent', profileSteps: [payout], profileStepTotal: 7, pricingSteps: [] })
    expect(s.todo[0]).toEqual(FILL_OUT_CHECK_STEP)
    expect(s.waitingOnCheck).toBe(false)
  })

  it('never reaches 100% while the check is still in review', () => {
    const s = onboardingStepper({ approved: false, checkStage: 'pending', profileSteps: [], profileStepTotal: 7, pricingSteps: [] })
    expect(s.todo).toEqual([])
    expect(s.waitingOnCheck).toBe(true)
    expect(s.percent).toBeLessThan(100)
  })

  it('is 100% when approved with nothing left', () => {
    const s = onboardingStepper({ approved: true, checkStage: 'not_started', profileSteps: [], profileStepTotal: 7, pricingSteps: [] })
    expect(s.percent).toBe(100)
    expect(s.waitingOnCheck).toBe(false)
  })

  it('counts unpriced Standard / Deep Cleaning as a step while it is outstanding', () => {
    const s = onboardingStepper({ approved: true, checkStage: 'passed', profileSteps: [], profileStepTotal: 7, pricingSteps: [pricing] })
    expect(s.todo).toEqual([pricing])
    expect(s.percent).toBe(92)
  })
})

describe('stepBlurb', () => {
  it('explains each step', () => {
    expect(stepBlurb(payout)).toMatch(/earnings/)
    expect(stepBlurb(pricing)).toMatch(/task requests/)
    expect(stepBlurb({ label: 'Something new', href: '/' })).toBeNull()
  })
})
