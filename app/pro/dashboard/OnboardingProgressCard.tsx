'use client'

import { useState } from 'react'
import Link from 'next/link'
import { stepBlurb, type OnboardingStepper } from '@/lib/onboardingStepper'

// Onboarding on the Tidy Pro dashboard: a progress bar and the one next step,
// instead of every outstanding step at once (see lib/onboardingStepper).
// "Skip for now" moves on to the next step without leaving the page, for a step
// they can't finish right away (payouts, say).
export default function OnboardingProgressCard({ stepper }: { stepper: OnboardingStepper }) {
  const { percent, todo, waitingOnCheck } = stepper
  const [index, setIndex] = useState(0)
  const step = todo.length > 0 ? todo[index % todo.length] : null

  // Only the Standard / Deep Cleaning prices left: they can already take other bookings.
  const bookableAlready = !waitingOnCheck && todo.length > 0 && todo.every((s) => s.fullServiceOnly)

  const headline = bookableAlready ? 'You can accept bookings!' : `You’ve completed ${percent}% of onboarding`
  const subline = bookableAlready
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
      <p className="text-xs text-slate-400 mt-2">
        {todo.length === 0
          ? 'Waiting on your background check'
          : `${todo.length} step${todo.length === 1 ? '' : 's'} left${waitingOnCheck ? ' · background check in review' : ''}`}
      </p>

      {step ? (
        <div className="mt-5">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand mb-1">Next step</p>
          <p className="text-base font-bold text-slate-900">{step.label}</p>
          {stepBlurb(step) && <p className="text-sm text-slate-500 leading-relaxed mt-1">{stepBlurb(step)}</p>}

          <Link
            href={step.href}
            className="mt-4 w-full py-3.5 rounded-2xl bg-brand text-white font-semibold text-base text-center block"
          >
            {bookableAlready ? 'Set prices' : 'Let’s do it'}
          </Link>
          {todo.length > 1 && (
            <button
              type="button"
              onClick={() => setIndex((i) => (i + 1) % todo.length)}
              className="mt-2 w-full py-2.5 text-sm font-semibold text-slate-500 hover:text-slate-700"
            >
              Skip for now
            </button>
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
