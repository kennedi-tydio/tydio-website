'use client'

import { useState } from 'react'
import { InfoButton, ResponseMetricSheet, responseValues, type ResponseMetric } from '@/app/components/ResponseStatsLines'
import {
  NO_RESPONSE_HISTORY,
  WARN_RESPONSE_MINUTES,
  WARN_RESPONSE_RATE,
  needsResponseWarning,
  type ResponseStats,
} from '@/lib/responseStats'

// The Tidy Pro's own average response time and response rate on their Messages tab, as
// customers see them on their profile (lib/responseStats), each with an info button.
// `searchReasons` (rankingReasons) says why they're listed after other Tidy Pros in
// search, if they are. Below 80% or slower than 1 hour on average (needsResponseWarning),
// it warns them to answer requests quickly or risk possible deactivation.
export default function ResponseStatsCard({
  stats,
  searchReasons,
  className = 'mb-8',
}: {
  stats: ResponseStats
  searchReasons: string[]
  className?: string
}) {
  const [open, setOpen] = useState<ResponseMetric | null>(null)
  const { time, rate } = responseValues(stats)
  const flagged = searchReasons.length > 0
  const warn = needsResponseWarning(stats)

  return (
    <div className={`rounded-2xl border shadow-sm px-4 py-4 ${className} ${warn ? 'border-red-200 bg-red-50' : flagged ? 'border-amber-200 bg-amber-50' : 'border-slate-100'}`}>
      <div className="grid grid-cols-2 gap-3">
        <Stat label="Response Time" value={time} onInfo={() => setOpen('time')} infoLabel="What is average response time?" />
        <Stat label="Response Rate" value={rate} onInfo={() => setOpen('rate')} infoLabel="What is response rate?" />
      </div>
      {warn && (
        <p className="flex items-start gap-2 text-sm font-semibold text-red-700 leading-snug mt-3">
          <IconWarning />
          <span>
            Make sure to accept or decline every booking request, and respond quickly. Tidy Pros with a response rate below{' '}
            {Math.round(WARN_RESPONSE_RATE * 100)}% or an average response time over {WARN_RESPONSE_MINUTES / 60} hour risk possible
            account deactivation.
          </span>
        </p>
      )}
      <p className="text-xs text-slate-500 leading-relaxed mt-2">
        {flagged
          ? `You're listed after other Tidy Pros in search results: ${searchReasons.join('; ').toLowerCase()}.${
              searchReasons.some((r) => !r.startsWith('Rating')) ? ' Answer each request quickly, even to decline, to move back up.' : ''
            }`
          : warn
            ? 'Customers see these on your profile.'
            : 'Customers see these on your profile. Answer requests quickly, even to decline.'}
      </p>
      {open && <ResponseMetricSheet metric={open} who="you" time={time} rate={rate} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Stat({ label, value, onInfo, infoLabel }: { label: string; value: string | null; onInfo: () => void; infoLabel: string }) {
  return (
    <div>
      <p className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
        {label}
        <InfoButton label={infoLabel} onClick={onInfo} />
      </p>
      {value ? (
        <p className="text-2xl font-bold text-slate-900">{value}</p>
      ) : (
        <p className="text-sm font-semibold text-slate-500 mt-1">{NO_RESPONSE_HISTORY}</p>
      )}
    </div>
  )
}

function IconWarning() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-shrink-0 mt-0.5">
      <path d="M12 3l9.5 16.5h-19L12 3z" />
      <path d="M12 10v4" />
      <circle cx="12" cy="17" r="0.6" fill="currentColor" />
    </svg>
  )
}
