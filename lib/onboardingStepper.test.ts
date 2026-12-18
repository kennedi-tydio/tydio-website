import { describe, expect, it } from 'vitest'
import { FILL_OUT_CHECK_STEP, onboardingStepper, stepBlurb } from './onboardingStepper'

const payout = { label: 'Set up your payout method', href: '/pro/profile/payouts' }
const bio = { label: 'Write your bio', href: '/pro/profile/edit' }
const pricing = { label: 'Set your Standard & Deep Cleaning prices', href: '/pro/profile/services/pricing', fullServiceOnly: true as const }

describe('onboardingStepper', () => {
  it('counts the agreement and starting the check as done, so a new Tidy Pro is already on the way', () => {
    const s = onboardingStepper({ approved: false, checkStage: 'needs_link', profileSteps: [payout, bio], profileStepTotal: 7, pricingSteps: [] })
    // 2 done (agreement, paid) + 5 profile steps done, out of 2 + 1 + 1 + 7.
    expect(s.doneCount).toBe(7)
    expect(s.totalCount).toBe(11)
    expect(s.percent).toBe(63)
    expect(s.todo).toEqual([payout, bio])
    expect(s.waitingOnCheck).toBe(true)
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
    expect(s.percent).toBe(91)
  })
})

describe('stepBlurb', () => {
  it('explains each step', () => {
    expect(stepBlurb(payout)).toMatch(/earnings/)
    expect(stepBlurb(pricing)).toMatch(/task requests/)
    expect(stepBlurb({ label: 'Something new', href: '/' })).toBeNull()
  })
})
