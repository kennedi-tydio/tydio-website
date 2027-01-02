'use client'

import { Fragment, useState, useTransition } from 'react'
import { cancelScheduledPushAction } from '../../actions'
import type { MissedPerson, PushAudience } from '@/lib/adminPush'
import MissedPeople from './MissedPeople'

// A push set to go out later, or one that recently did.
export type ScheduledPush = {
  id: string
  audience: PushAudience
  recipients: number
  title: string
  body: string
  sendAt: string
  status: 'scheduled' | 'sending' | 'sent' | 'failed' | 'canceled'
  sentCount: number
  deviceCount: number
  missedCount: number
  // Null for pushes sent before the names were recorded (migration 122).
  missed: MissedPerson[] | null
  error: string | null
}

function dateTimeEastern(iso: string): string {
  return new Date(iso).toLocaleString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'America/New_York',
  })
}

function audienceLabel(s: ScheduledPush): string {
  if (s.audience === 'all') return 'Everyone'
  if (s.audience === 'customers') return 'All customers'
  if (s.audience === 'pros') return 'All Tidy Pros'
  return `${s.recipients} ${s.recipients === 1 ? 'person' : 'people'}`
}

export default function ScheduledPushes({ pushes }: { pushes: ScheduledPush[] }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  if (pushes.length === 0) return null
  // Soonest upcoming first, then what already went out, newest first.
  const upcoming = pushes.filter((s) => s.status === 'scheduled' || s.status === 'sending').reverse()
  const past = pushes.filter((s) => s.status === 'sent' || s.status === 'failed').slice(0, 10)

  function cancel(s: ScheduledPush) {
    if (!window.confirm(`Cancel "${s.title}" scheduled for ${dateTimeEastern(s.sendAt)}?`)) return
    setError(null)
    startTransition(async () => {
      const result = await cancelScheduledPushAction(s.id)
      if (result.error) setError(result.error)
    })
  }

  return (
    <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 mt-6">
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="font-semibold text-slate-900">Scheduled pushes</h2>
        {error && (
          <p role="alert" className="text-red-500 text-xs">
            {error}
          </p>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-400 border-b border-slate-100">
              <th className="py-2 pr-4 font-medium">Send time (ET)</th>
              <th className="py-2 pr-4 font-medium">To</th>
              <th className="py-2 pr-4 font-medium">Push</th>
              <th className="py-2 pr-4 font-medium">Status</th>
              <th className="py-2 font-medium">
                <span className="sr-only">Cancel</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[...upcoming, ...past].map((s) => (
              <Fragment key={s.id}>
              <tr>
                <td className="py-2.5 pr-4 text-slate-700 whitespace-nowrap">{dateTimeEastern(s.sendAt)}</td>
                <td className="py-2.5 pr-4 text-slate-700 whitespace-nowrap">{audienceLabel(s)}</td>
                <td className="py-2.5 pr-4 max-w-xs" title={s.body}>
                  <span className="block font-medium text-slate-900 truncate">{s.title}</span>
                  <span className="block text-xs text-slate-500 truncate">{s.body}</span>
                </td>
                <td className="py-2.5 pr-4 text-xs font-semibold">
                  {s.status === 'scheduled' && <span className="text-sky-700">Scheduled</span>}
                  {s.status === 'sending' && <span className="text-amber-700">Sending…</span>}
                  {s.status === 'sent' && (
                    <span className="text-green-700">
                      Sent to {s.sentCount} ({s.deviceCount} {s.deviceCount === 1 ? 'device' : 'devices'})
                      {s.missedCount > 0 && <span className="text-red-600"> · {s.missedCount} missed</span>}
                    </span>
                  )}
                  {s.status === 'failed' && (
                    <span className="text-red-600" title={s.error ?? undefined}>
                      Not sent{s.error ? `: ${s.error}` : ''}
                    </span>
                  )}
                </td>
                <td className="py-2.5 text-right">
                  {s.status === 'scheduled' && (
                    <button
                      type="button"
                      disabled={pending}
                      onClick={() => cancel(s)}
                      className="text-xs font-semibold text-red-600 hover:text-red-700 disabled:opacity-50"
                    >
                      Cancel
                    </button>
                  )}
                </td>
              </tr>
              {s.missedCount > 0 && (
                <tr className="!border-t-0">
                  <td colSpan={5} className="pb-3">
                    {s.missed?.length ? (
                      <details>
                        <summary className="cursor-pointer text-xs font-semibold text-red-600 mb-2">
                          Who missed it and why ({s.missed.length})
                        </summary>
                        <MissedPeople people={s.missed} />
                      </details>
                    ) : (
                      <p className="text-xs text-slate-500">Names weren&apos;t recorded for this push.</p>
                    )}
                  </td>
                </tr>
              )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
