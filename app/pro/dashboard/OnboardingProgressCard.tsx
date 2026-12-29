'use client'

import { useEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { stepBlurb, type OnboardingStepper } from '@/lib/onboardingStepper'
import { withFromOnboarding } from '@/lib/onboardingFlow'
import { markOnboardingCompleteSeenAction, skipInsuranceStepAction } from './actions'

// Onboarding on the Tidy Pro dashboard: a progress bar and the one next step,
// instead of every outstanding step at once (see lib/onboardingStepper).
// "Skip for now" moves on to the next step without leaving the page, for a step
// they can't finish right away (payouts, say). The background check and the optional
// insurance step are on here too (see lib/onboardingFlow); skipping insurance takes
// it off the card.
export default function OnboardingProgressCard({ stepper }: { stepper: OnboardingStepper }) {
  const { percent, todo, waitingOnCheck } = stepper
  const [index, setIndex] = useState(0)
  const [skippingInsurance, startSkip] = useTransition()
  const step = todo.length > 0 ? todo[index % todo.length] : null
  const required = todo.filter((s) => !s.optional)
  // Everything that counts is done. Shown once like this, then the card is gone.
  const complete = percent === 100

  useEffect(() => {
    if (complete) void markOnboardingCompleteSeenAction()
  }, [complete])

  // Only the Standard / Deep Cleaning prices left: they can already take other bookings.
  const bookableAlready = !waitingOnCheck && required.length > 0 && required.every((s) => s.fullServiceOnly)

  const headline = complete
    ? 'You’ve completed 100% of onboarding!'
    : bookableAlready
      ? 'You can accept bookings!'
      : `You’ve completed ${percent}% of onboarding`
  const subline = complete
    ? 'You’re all set to start getting booking requests.'
    : bookableAlready
      ? 'One more step to get Standard and Deep Cleaning requests.'
      : step
        ? 'You’re almost ready to accept bookings.'
        : 'You’ve done your part! We’ll let you know as soon as your background check is approved.'

  return (
    <section aria-labelledby="onboarding-progress-heading" className="rounded-2xl border border-slate-100 shadow-sm px-5 py-5 mb-8">
      <h2 id="onboarding-progress-heading" className="text-lg font-bold text-slate-900 leading-snug">
        {headline}
      </h2>
      <p className="text-sm text-slate-500 leading-relaxed mt-1">{subline}</p>

      <div
        role="progressbar"
        aria-label="Onboarding progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-2.5 rounded-full bg-slate-100 overflow-hidden mt-4"
      >
        <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${percent}%` }} />
      </div>
      {!complete && (
        <p className="text-xs text-slate-400 mt-2">
          {required.length === 0
            ? waitingOnCheck
              ? 'Waiting on your background check'
              : ''
            : `${required.length} step${required.length === 1 ? '' : 's'} left${waitingOnCheck ? ' · background check in review' : ''}`}
        </p>
      )}

      {complete ? null : step ? (
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand mb-1">Next step</p>
          <p className="text-base font-bold text-slate-900">{step.label}</p>
          {stepBlurb(step) && <p className="text-sm text-slate-500 leading-relaxed mt-1">{stepBlurb(step)}</p>}

          <Link
            // Profile pages opened from here come back to the dashboard once saved.
            href={step.href.startsWith('/pro/profile') ? withFromOnboarding(step.href) : step.href}
            className="mt-4 w-full py-3.5 rounded-2xl bg-brand text-white font-semibold text-base text-center block"
          >
            {step.fullServiceOnly ? 'Set prices' : 'Let’s do it'}
          </Link>
          {step.optional ? (
            <button
              type="button"
              disabled={skippingInsurance}
              onClick={() => startSkip(() => skipInsuranceStepAction())}
              className="mt-2 w-full py-2.5 text-sm font-semibold text-slate-500 hover:text-slate-700 disabled:opacity-50"
            >
              Skip
            </button>
          ) : (
            todo.length > 1 && (
              <button
                type="button"
                onClick={() => setIndex((i) => (i + 1) % todo.length)}
                className="mt-2 w-full py-2.5 text-sm font-semibold text-slate-500 hover:text-slate-700"
              >
                Skip for now
              </button>
            )
          )}
        </div>
      ) : (
        <Link href="/pro/onboarding/almost-there" className="mt-4 inline-block text-sm font-semibold text-brand underline">
          Check your background check status
        </Link>
      )}
    </section>
  )
}
