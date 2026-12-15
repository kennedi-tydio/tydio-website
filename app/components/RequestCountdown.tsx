'use client'

import { useCallback, useSyncExternalStore } from 'react'

// Ticks once a second so the timer counts down while the page is open.
function subscribe(onChange: () => void) {
  const id = setInterval(onChange, 1000)
  return () => clearInterval(id)
}

// Whole seconds left until the deadline; null on the server, so the time only
// appears once the page can read the clock.
function useSecondsLeft(deadlineMs: number): number | null {
  const getSnapshot = useCallback(() => Math.max(0, Math.ceil((deadlineMs - Date.now()) / 1000)), [deadlineMs])
  return useSyncExternalStore(subscribe, getSnapshot, () => null)
}

// "5h 04m 09s", "12m 30s", "45s".
export function formatCountdown(totalSeconds: number): string {
  const h = Math.floor(totalSeconds / 3600)
  const m = Math.floor((totalSeconds % 3600) / 60)
  const s = totalSeconds % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (h > 0) return `${h}h ${pad(m)}m ${pad(s)}s`
  if (m > 0) return `${m}m ${pad(s)}s`
  return `${s}s`
}

// Under this long left, the timer turns red.
const URGENT_SECONDS = 30 * 60

// The time a Tidy Pro has left to accept or decline a booking request
// (lib/requestResponseWindow), counting down live, with a note that the request
// expires when it reaches zero. `compact` for the dashboard's request cards.
export default function RequestCountdown({ deadlineMs, compact = false }: { deadlineMs: number; compact?: boolean }) {
  const secondsLeft = useSecondsLeft(deadlineMs)
  const expired = secondsLeft === 0
  const urgent = secondsLeft != null && secondsLeft <= URGENT_SECONDS
  const tone = urgent ? 'border-red-200 bg-red-50 text-red-700' : 'border-amber-200 bg-amber-50 text-amber-800'

  return (
    <div role="timer" aria-live="off" className={`rounded-xl border px-3 py-2 ${compact ? 'mt-3' : 'mt-4'} ${tone}`}>
      <div className="flex items-center gap-2">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-shrink-0">
          <circle cx="12" cy="13" r="8" />
          <path d="M12 9v4l2.5 2.5M9 2h6" />
        </svg>
        <p className="text-sm font-semibold">
          {expired ? (
            'This request has expired'
          ) : (
            <>
              Expires in <span className="tabular-nums font-bold">{secondsLeft == null ? '…' : formatCountdown(secondsLeft)}</span>
            </>
          )}
        </p>
      </div>
      {!expired && (
        <p className="text-xs mt-1 leading-relaxed opacity-90">
          {compact
            ? 'Respond before the timer runs out, or this request expires.'
            : 'This booking request expires when the timer runs out. Accept or decline before then so the customer isn’t left waiting. A request left unanswered gets a warning; two in a row and your account may be banned.'}
        </p>
      )}
    </div>
  )
}
