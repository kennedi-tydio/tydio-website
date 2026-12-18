'use client'

import { useId, useState } from 'react'
import ModalShell from '@/app/components/ModalShell'
import { LOW_RESPONSE_RATE, NO_RESPONSE_HISTORY, SLOW_RESPONSE_MINUTES, formatResponseRate, formatResponseTime, hasResponseHistory, type ResponseStats } from '@/lib/responseStats'

export type ResponseMetric = 'time' | 'rate'

// The two values as shown: null reads "No response history".
export function responseValues(stats: ResponseStats): { time: string | null; rate: string | null } {
  return { time: formatResponseTime(stats), rate: hasResponseHistory(stats) ? formatResponseRate(stats) : null }
}

// A Tidy Pro's average response time and response rate on their profile (lib/responseStats),
// each with an info button that explains it. The average counts only requests they
// answered; requests that expired with no answer count only against the response rate.
export default function ResponseStatsLines({ stats, firstName }: { stats: ResponseStats; firstName: string }) {
  const [open, setOpen] = useState<ResponseMetric | null>(null)
  const { time, rate } = responseValues(stats)

  return (
    <>
      <div className="flex items-center gap-1.5 text-sm text-slate-600">
        <IconClock /> Avg. response time: {time ?? NO_RESPONSE_HISTORY}
        <InfoButton label="What is average response time?" onClick={() => setOpen('time')} />
      </div>
      <div className="flex items-center gap-1.5 text-sm text-slate-600">
        <IconReply /> Response rate: {rate ?? NO_RESPONSE_HISTORY}
        <InfoButton label="What is response rate?" onClick={() => setOpen('rate')} />
      </div>
      {open && <ResponseMetricSheet metric={open} who={{ firstName }} time={time} rate={rate} onClose={() => setOpen(null)} />}
    </>
  )
}

// Explains one of the two. `who` is the Tidy Pro by first name for customers, or 'you' for
// the Tidy Pro reading about themselves (their dashboard).
export function ResponseMetricSheet({
  metric,
  who,
  time,
  rate,
  onClose,
}: {
  metric: ResponseMetric
  who: { firstName: string } | 'you'
  time: string | null
  rate: string | null
  onClose: () => void
}) {
  const titleId = useId()
  const isTime = metric === 'time'
  const you = who === 'you'
  const name = you ? 'you' : who.firstName
  const they = you ? 'you' : 'they'
  const their = you ? 'your' : 'their'
  return (
    <ModalShell
      onClose={onClose}
      labelledBy={titleId}
      panelClassName="w-full sm:max-w-sm bg-white rounded-t-2xl sm:rounded-2xl p-5 max-h-[90dvh] overflow-y-auto text-left"
    >
      <h2 id={titleId} className="text-lg font-bold text-slate-900">
        {isTime ? 'Average response time' : 'Response rate'}
      </h2>
      <p className="mt-1 text-2xl font-bold text-slate-900">{(isTime ? time : rate) ?? NO_RESPONSE_HISTORY}</p>
      {isTime ? (
        <div className="mt-3 space-y-2 text-sm text-slate-600 leading-relaxed">
          <p>
            How long {name} {you ? 'take' : 'takes'}, on average, to accept or decline a booking request after it&apos;s sent.
          </p>
          <p>
            It&apos;s the average across every request {they}&apos;ve answered. For example, if {they} answered one request in 1 hour
            and another in 2 hours, {their} average is 1.5 hours.
          </p>
          <p>
            Requests {they} didn&apos;t answer in time aren&apos;t part of this. Those count toward {their} response rate instead.
          </p>
          {!time && <p>“No response history” means {they} haven’t answered a booking request yet.</p>}
        </div>
      ) : (
        <div className="mt-3 space-y-2 text-sm text-slate-600 leading-relaxed">
          <p>
            How likely {name} {you ? 'are' : 'is'} to respond to {you ? 'a customer’s' : 'your'} booking request at all.
          </p>
          <p>
            It&apos;s the share of booking requests {they} accepted or declined before {their} time to answer ran out. Each
            request that expired with no answer lowers it.
          </p>
          <p>Requests the customer canceled, or that another Tidy Pro accepted first, don&apos;t count either way.</p>
          {!rate && <p>“No response history” means {they} haven’t had a booking request yet.</p>}
        </div>
      )}
      {you && (
        <p className="mt-3 text-sm text-slate-600 leading-relaxed">
          Customers see this on your profile. Tidy Pros who answer fewer than {Math.round(LOW_RESPONSE_RATE * 100)}% of requests or take more
          than {SLOW_RESPONSE_MINUTES / 60} hour on average are listed after other Tidy Pros in search results.
        </p>
      )}
      <button type="button" onClick={onClose} className="mt-5 w-full rounded-xl bg-brand py-3 text-sm font-semibold text-white">
        Got it
      </button>
    </ModalShell>
  )
}

export function InfoButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} className="-m-2 p-2 text-slate-400 hover:text-slate-600">
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5" />
        <circle cx="12" cy="7.75" r="0.6" fill="currentColor" />
      </svg>
    </button>
  )
}

function IconClock() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </svg>
  )
}

function IconReply() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#64748b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M9 14L4 9l5-5" />
      <path d="M4 9h10a6 6 0 016 6v5" />
    </svg>
  )
}
