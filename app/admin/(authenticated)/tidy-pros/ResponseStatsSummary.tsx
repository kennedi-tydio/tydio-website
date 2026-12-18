import {
  NO_RESPONSE_HISTORY,
  formatResponseRate,
  formatResponseTime,
  hasResponseHistory,
  rankingReasons,
  type ResponseStats,
} from '@/lib/responseStats'

// A Tidy Pro's average response time and response rate for admins (lib/responseStats),
// flagged red when it puts them at the end of search results. `detailed` adds the counts
// behind it, for their profile page.
export default function ResponseStatsSummary({
  stats,
  rating,
  reviewCount,
  detailed = false,
}: {
  stats: ResponseStats
  rating: number
  reviewCount: number
  detailed?: boolean
}) {
  const reasons = rankingReasons(stats, rating, reviewCount)
  const responseFlagged = reasons.some((r) => r.startsWith('Response') || r.startsWith('Average'))

  if (!hasResponseHistory(stats)) {
    return (
      <div>
        <p className="text-sm text-slate-400">{NO_RESPONSE_HISTORY}</p>
        {reasons.length > 0 && <RankNote reasons={reasons} />}
      </div>
    )
  }

  const time = formatResponseTime(stats)
  return (
    <div>
      <p className={`text-sm tabular-nums ${responseFlagged ? 'font-bold text-red-600' : 'text-slate-700'}`}>
        {formatResponseRate(stats)} <span className="font-normal text-slate-500">rate</span>
      </p>
      {/* Answered requests only; expired ones count in the rate above, not here. */}
      <p className="text-xs text-slate-500 tabular-nums">Avg. response: {time ?? NO_RESPONSE_HISTORY}</p>
      {detailed && (
        <p className="text-xs text-slate-400 mt-0.5">
          {stats.answered} answered, {stats.unanswered} ran out of time
          {stats.timed < stats.answered ? ` · ${stats.timed} of ${stats.answered} answers timed` : ''}
        </p>
      )}
      {reasons.length > 0 && <RankNote reasons={reasons} />}
    </div>
  )
}

function RankNote({ reasons }: { reasons: string[] }) {
  return (
    <p className="text-xs text-red-600 mt-0.5" title={reasons.join('; ')}>
      Listed last in search: {reasons.join('; ')}
    </p>
  )
}
