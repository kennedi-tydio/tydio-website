'use client'

import { useEffect, useRef, useState } from 'react'
import type { RecoveryPreview } from '@/lib/bookingRecovery'

// The "Message versions" table on Abandoned Carts. Clicking a version opens what it looks
// like (the push, or the email with an example customer) and who it went to: who opened,
// clicked and booked.

export type VersionRecipient = {
  id: string
  name: string
  email: string | null
  kindLabel: string
  sentAt: string
  openedAt: string | null
  clickedAt: string | null
  cta: string | null
  booked: boolean
}

export type VersionDetail = {
  key: string
  stepLabel: string
  variant: number
  channel: 'push' | 'email'
  sent: number
  opened: number | null
  openRate: string
  clickRate: string
  recovered: number
  recoveryRate: string
  previews: { label: string | null; preview: RecoveryPreview }[]
  recipients: VersionRecipient[]
}

const TH = 'px-4 py-3 text-xs font-semibold text-slate-400 uppercase tracking-wide'
const CTA_LABELS: Record<string, string> = { continue: 'Continue Booking', tidy_tasks: 'Explore Tidy Tasks', push: 'Tapped' }

type Filter = 'all' | 'opened' | 'clicked' | 'booked'

export default function RecoveryVersions({ versions }: { versions: VersionDetail[] }) {
  const [openKey, setOpenKey] = useState<string | null>(null)
  const current = versions.find((v) => v.key === openKey) ?? null

  return (
    <>
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-slate-100 bg-slate-50 text-left">
            <th className={TH}>Step</th>
            <th className={TH}>Version</th>
            <th className={TH}>Delivered</th>
            <th className={TH}>Open rate</th>
            <th className={TH}>Click rate</th>
            <th className={TH}>Booked after</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50">
          {versions.map((v) => (
            <tr key={v.key} className="cursor-pointer hover:bg-slate-50" onClick={() => setOpenKey(v.key)}>
              <td className="px-4 py-2.5 text-slate-700 font-medium whitespace-nowrap">{v.stepLabel}</td>
              <td className="px-4 py-2.5 whitespace-nowrap">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    setOpenKey(v.key)
                  }}
                  className="text-brand font-semibold underline underline-offset-2 hover:opacity-80"
                  aria-label={`See ${v.stepLabel} version ${v.variant}`}
                >
                  Version {v.variant}
                </button>
              </td>
              <td className="px-4 py-2.5 text-slate-600 tabular-nums">{v.sent}</td>
              <td className="px-4 py-2.5 text-slate-700 tabular-nums">{v.opened == null ? <span className="text-slate-300">—</span> : v.openRate}</td>
              <td className="px-4 py-2.5 text-slate-700 tabular-nums">{v.clickRate}</td>
              <td className="px-4 py-2.5 text-slate-700 tabular-nums">
                {v.recovered} <span className="text-slate-400">({v.recoveryRate})</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {current && <VersionDialog version={current} onClose={() => setOpenKey(null)} />}
    </>
  )
}

function VersionDialog({ version, onClose }: { version: VersionDetail; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [previewIndex, setPreviewIndex] = useState(0)
  const [filter, setFilter] = useState<Filter>('all')

  useEffect(() => {
    const dialog = ref.current
    if (dialog && !dialog.open) dialog.showModal()
  }, [])

  const isEmail = version.channel === 'email'
  const preview = version.previews[previewIndex] ?? version.previews[0]
  const counts = {
    all: version.recipients.length,
    opened: version.recipients.filter((r) => r.openedAt || r.clickedAt).length,
    clicked: version.recipients.filter((r) => r.clickedAt).length,
    booked: version.recipients.filter((r) => r.booked).length,
  }
  const filters: { value: Filter; label: string }[] = [
    { value: 'all', label: 'All' },
    ...(isEmail ? [{ value: 'opened' as const, label: 'Opened' }] : []),
    { value: 'clicked', label: isEmail ? 'Clicked' : 'Tapped' },
    { value: 'booked', label: 'Booked' },
  ]
  const shown = version.recipients.filter((r) =>
    filter === 'all' ? true : filter === 'opened' ? !!(r.openedAt || r.clickedAt) : filter === 'clicked' ? !!r.clickedAt : r.booked
  )

  return (
    <dialog
      ref={ref}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === ref.current) ref.current?.close()
      }}
      aria-labelledby="version-dialog-title"
      className="m-auto w-[min(1100px,calc(100vw-2rem))] max-h-[calc(100vh-2rem)] rounded-2xl p-0 shadow-xl backdrop:bg-slate-900/50"
    >
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 px-6 py-4">
        <div>
          <h2 id="version-dialog-title" className="text-lg font-bold text-slate-900">
            {version.stepLabel} · Version {version.variant}
            {version.variant === 1 && <span className="ml-2 text-xs font-medium text-slate-400">(original)</span>}
          </h2>
          <p className="text-sm text-slate-500">
            {version.sent} delivered
            {isEmail && ` · ${counts.opened} opened (${version.openRate})`} · {counts.clicked} {isEmail ? 'clicked' : 'tapped'} ({version.clickRate}) ·{' '}
            {version.recovered} booked after ({version.recoveryRate})
          </p>
        </div>
        <button
          type="button"
          onClick={() => ref.current?.close()}
          className="rounded-lg px-3 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-700"
        >
          Close
        </button>
      </div>

      <div className="grid gap-6 overflow-y-auto px-6 py-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]" style={{ maxHeight: 'calc(100vh - 8rem)' }}>
        <section aria-label="Preview">
          {version.previews.length > 1 && (
            <div className="mb-3 flex flex-wrap gap-2" role="tablist" aria-label="Booking type">
              {version.previews.map((p, i) => (
                <button
                  key={p.label ?? i}
                  type="button"
                  role="tab"
                  aria-selected={i === previewIndex}
                  onClick={() => setPreviewIndex(i)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    i === previewIndex ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-500 hover:text-slate-700'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
          )}
          {preview.preview.channel === 'push' ? <PushPreview title={preview.preview.title} body={preview.preview.body} /> : <EmailPreview subject={preview.preview.subject} html={preview.preview.html} />}
          <p className="mt-2 text-xs text-slate-400">
            {preview.preview.channel === 'email'
              ? 'Shown with an example customer (Jordan) and example tasks. Links are turned off here.'
              : 'How the notification reads on a phone. Tapping it opens the customer home page.'}
          </p>
        </section>

        <section aria-labelledby="recipients-heading" className="min-w-0">
          <h3 id="recipients-heading" className="mb-2 text-sm font-semibold text-slate-900">
            Who got this version
          </h3>
          <div className="mb-3 flex flex-wrap gap-2">
            {filters.map((f) => (
              <button
                key={f.value}
                type="button"
                aria-pressed={filter === f.value}
                onClick={() => setFilter(f.value)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  filter === f.value ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-200 text-slate-500 hover:text-slate-700'
                }`}
              >
                {f.label} ({counts[f.value]})
              </button>
            ))}
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-100">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-left">
                  <th className={TH}>Customer</th>
                  <th className={TH}>Sent</th>
                  {isEmail && <th className={TH}>Opened</th>}
                  <th className={TH}>{isEmail ? 'Clicked' : 'Tapped'}</th>
                  <th className={TH}>Booked</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {shown.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="px-4 py-2.5 text-slate-700">
                      <div className="font-medium">{r.name}</div>
                      {r.email && <div className="text-xs text-slate-400 break-all">{r.email}</div>}
                      <div className="text-xs text-slate-400">{r.kindLabel}</div>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-500 whitespace-nowrap">{r.sentAt}</td>
                    {isEmail && (
                      <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                        {r.openedAt ? (
                          <Yes>{r.openedAt}</Yes>
                        ) : r.clickedAt ? (
                          <Yes>Yes</Yes>
                        ) : (
                          <span className="text-slate-300">No</span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap">
                      {r.clickedAt ? (
                        <Yes>
                          {r.clickedAt}
                          {isEmail && r.cta && <span className="block font-normal text-slate-400">{CTA_LABELS[r.cta] ?? r.cta}</span>}
                        </Yes>
                      ) : (
                        <span className="text-slate-300">No</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs whitespace-nowrap">{r.booked ? <Yes>Booked</Yes> : <span className="text-slate-300">No</span>}</td>
                  </tr>
                ))}
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={isEmail ? 5 : 4} className="px-4 py-8 text-center text-sm text-slate-400">
                      Nobody here yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {isEmail && (
            <p className="mt-2 text-xs text-slate-400">
              Opens come from Brevo and update every half hour (and when this page loads). Some mail apps, like Apple Mail, load emails
              automatically, so opens run high; some block images, so a click also counts as an open.
            </p>
          )}
        </section>
      </div>
    </dialog>
  )
}

function Yes({ children }: { children: React.ReactNode }) {
  return <span className="font-semibold text-emerald-700">{children}</span>
}

function PushPreview({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-3xl bg-gradient-to-br from-slate-700 via-slate-600 to-slate-800 p-5">
      <div className="mb-10 text-center text-white/90">
        <div className="text-5xl font-light tabular-nums">9:41</div>
        <div className="text-sm">Lock screen</div>
      </div>
      <div className="flex gap-3 rounded-2xl bg-white/85 p-3 shadow-lg backdrop-blur">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/icons/icon-192x192.png" alt="" width={38} height={38} className="h-[38px] w-[38px] shrink-0 rounded-lg" />
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-[13px] font-semibold text-slate-900">{title}</span>
            <span className="shrink-0 text-[11px] text-slate-500">now</span>
          </div>
          <p className="text-[13px] leading-snug text-slate-800">{body}</p>
        </div>
      </div>
    </div>
  )
}

function EmailPreview({ subject, html }: { subject: string; html: string }) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200">
      <div className="space-y-0.5 border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-500">
        <div>
          <span className="font-semibold text-slate-700">From:</span> Tydio
        </div>
        <div>
          <span className="font-semibold text-slate-700">Subject:</span> <span className="text-slate-900">{subject}</span>
        </div>
      </div>
      {/* sandbox with no permissions: no scripts, and the email's links can't navigate. */}
      <iframe title={`Email preview: ${subject}`} srcDoc={html} sandbox="" className="block h-[620px] w-full bg-white" />
    </div>
  )
}
