'use client'

import { Fragment, useActionState, useState, useTransition } from 'react'
import { useFormStatus } from 'react-dom'
import {
  PROMO_CODE_MAX_LENGTH,
  PROMO_MAX_AMOUNT_OFF,
  PROMO_MESSAGE_MAX,
  describePromoDiscount,
  generatePromoCode,
  normalizePromoCode,
  type PromoDiscountType,
} from '@/lib/promoCodes'
import type { AdminPromoCode, PromoRecipientCandidate } from '@/lib/promoCodesData'
import {
  cancelScheduledPromoSendAction,
  createPromoCodeAction,
  deletePromoCodeAction,
  sendPromoCodeAction,
  setPromoCodeActiveAction,
  type PromoFormState,
} from './actions'

const inputClass =
  'w-full px-3 py-2 rounded-lg border border-slate-200 text-sm focus:outline-none focus:border-brand transition-colors'
const cardClass = 'bg-white rounded-2xl border border-slate-100 shadow-sm p-5'

// A customer a code was emailed to.
export type PromoEmailedRecipient = {
  customerId: string
  name: string
  email: string | null
  emailedAt: string
}

// A promo email set to go out later, or one that recently did.
export type ScheduledPromoSend = {
  id: string
  code: string
  recipients: number
  message: string
  sendAt: string
  status: 'scheduled' | 'sending' | 'sent' | 'failed' | 'canceled'
  sentCount: number
  failedCount: number
  error: string | null
}

type Props = {
  promos: AdminPromoCode[]
  customers: PromoRecipientCandidate[]
  emailedTo: Record<string, string[]>
  // Per code, newest first.
  emailedList: Record<string, PromoEmailedRecipient[]>
  scheduled: ScheduledPromoSend[]
}

// Today's date in Eastern time, as YYYY-MM-DD, for the schedule picker's minimum.
function todayEastern(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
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

function displayName(c: PromoRecipientCandidate): string {
  return [c.firstName, c.lastName].filter(Boolean).join(' ') || c.email
}

function isExpired(p: AdminPromoCode): boolean {
  return !!p.expires_at && new Date(p.expires_at).getTime() <= Date.now()
}

function money(n: number): string {
  return `$${n.toFixed(2)}`
}

function shortDate(iso: string): string {
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/New_York' })
}

function Submit({ idle, busy, disabled }: { idle: string; busy: string; disabled?: boolean }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className="px-4 py-2 rounded-lg text-white text-sm font-semibold disabled:opacity-60 transition-opacity bg-brand"
    >
      {pending ? busy : idle}
    </button>
  )
}

function Status({ state }: { state: PromoFormState }) {
  if (state.error) return <p role="alert" className="text-red-500 text-xs">{state.error}</p>
  if (state.message) return <p className="text-green-600 text-xs">{state.message}</p>
  return null
}

function NewPromoCodeForm({ onCreated }: { onCreated: (id: string) => void }) {
  const [code, setCode] = useState('')
  const [discountType, setDiscountType] = useState<PromoDiscountType>('percent')
  const [state, action] = useActionState(async (prev: PromoFormState, formData: FormData) => {
    const result = await createPromoCodeAction(prev, formData)
    if (result.createdId) {
      onCreated(result.createdId)
      setCode('')
    }
    return result
  }, {})

  return (
    <form action={action} className={`${cardClass} space-y-4`}>
      <h2 className="font-semibold text-slate-900">New promo code</h2>

      <div>
        <label htmlFor="promo-code" className="block text-sm font-semibold text-slate-900 mb-1">Code</label>
        <div className="flex gap-2">
          <input
            id="promo-code"
            name="code"
            required
            maxLength={PROMO_CODE_MAX_LENGTH}
            value={code}
            onChange={(e) => setCode(normalizePromoCode(e.target.value))}
            placeholder="SPRING20"
            className={`${inputClass} font-mono tracking-wide`}
          />
          <button
            type="button"
            onClick={() => setCode(generatePromoCode())}
            className="px-3 py-2 rounded-lg border border-slate-200 text-sm font-medium text-slate-700 hover:bg-slate-50 flex-shrink-0"
          >
            Generate
          </button>
        </div>
        <p className="text-xs text-slate-400 mt-1">Letters, numbers and dashes. Customers can type it in any case.</p>
      </div>

      <fieldset>
        <legend className="block text-sm font-semibold text-slate-900 mb-1">Discount</legend>
        <div className="flex gap-2">
          <div className="flex rounded-lg border border-slate-200 overflow-hidden flex-shrink-0" role="radiogroup">
            {(['percent', 'amount'] as const).map((t) => (
              <label
                key={t}
                className={`cursor-pointer px-3 py-2 text-sm font-medium ${discountType === t ? 'bg-slate-100 text-slate-900' : 'text-slate-500'}`}
              >
                <input
                  type="radio"
                  name="discount_type"
                  value={t}
                  checked={discountType === t}
                  onChange={() => setDiscountType(t)}
                  className="sr-only"
                />
                {t === 'percent' ? '% off' : '$ off'}
              </label>
            ))}
          </div>
          <input
            name="discount_value"
            aria-label={discountType === 'percent' ? 'Percent off' : 'Dollars off'}
            type="number"
            required
            min={discountType === 'percent' ? 1 : 0.01}
            max={discountType === 'percent' ? 100 : PROMO_MAX_AMOUNT_OFF}
            step={discountType === 'percent' ? 1 : 0.01}
            placeholder={discountType === 'percent' ? '20' : '15.00'}
            className={inputClass}
          />
        </div>
        <p className="text-xs text-slate-400 mt-1">Comes off the booking price. The customer always pays at least $1 plus the card fee.</p>
      </fieldset>

      <div className="grid grid-cols-3 gap-3">
        <div>
          <label htmlFor="promo-expires" className="block text-sm font-semibold text-slate-900 mb-1">
            Last day <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input id="promo-expires" name="expires_on" type="date" className={inputClass} />
        </div>
        <div>
          <label htmlFor="promo-max" className="block text-sm font-semibold text-slate-900 mb-1">
            Total uses <span className="font-normal text-slate-400">(optional)</span>
          </label>
          <input id="promo-max" name="max_redemptions" type="number" min={1} step={1} placeholder="No limit" className={inputClass} />
        </div>
        <div>
          <label htmlFor="promo-per-customer" className="block text-sm font-semibold text-slate-900 mb-1">
            Per customer
          </label>
          <input
            id="promo-per-customer"
            name="max_uses_per_customer"
            type="number"
            min={1}
            step={1}
            defaultValue={1}
            placeholder="No limit"
            className={inputClass}
          />
        </div>
      </div>
      <p className="text-xs text-slate-400 -mt-2">
        Per customer is how many bookings each customer can use it on. Clear it for no limit.
      </p>

      <label className="flex items-start gap-2 text-sm text-slate-700 cursor-pointer">
        <input type="checkbox" name="recipients_only" defaultChecked className="mt-0.5 accent-brand" />
        <span>
          Only customers I email it to can use it
          <span className="block text-xs text-slate-400">Untick for a public code anyone can enter.</span>
        </span>
      </label>

      <div className="flex items-center gap-4 flex-wrap">
        <Submit idle="Create code" busy="Creating…" />
        <Status state={state} />
      </div>
    </form>
  )
}

function SendPromoCodeForm({
  promos,
  customers,
  emailedTo,
  selectedPromoId,
  onSelectPromo,
}: Omit<Props, 'emailedList' | 'scheduled'> & { selectedPromoId: string; onSelectPromo: (id: string) => void }) {
  const [when, setWhen] = useState<'now' | 'later'>('now')
  const [sendDate, setSendDate] = useState(todayEastern)
  const [sendTime, setSendTime] = useState('')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [optedInOnly, setOptedInOnly] = useState(false)
  const [hideAlreadySent, setHideAlreadySent] = useState(false)
  const [message, setMessage] = useState('')
  const [state, action] = useActionState(async (prev: PromoFormState, formData: FormData) => {
    const result = await sendPromoCodeAction(prev, formData)
    // Once a send goes out or is scheduled, start fresh so the same people/message aren't re-sent by accident.
    if (!result.error) {
      setSelected(new Set())
      setMessage('')
      setSendTime('')
    }
    return result
  }, {})

  const sendable = promos.filter((p) => p.active && !isExpired(p))
  const promo = sendable.find((p) => p.id === selectedPromoId) ?? null
  const alreadySent = new Set(promo ? emailedTo[promo.id] ?? [] : [])

  const q = search.trim().toLowerCase()
  const visible = customers.filter(
    (c) =>
      (!optedInOnly || c.marketingOptIn) &&
      (!hideAlreadySent || !alreadySent.has(c.id)) &&
      (!q || `${displayName(c)} ${c.email}`.toLowerCase().includes(q))
  )

  const notOptedIn = customers.filter((c) => selected.has(c.id) && !c.marketingOptIn).length

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function selectAllShown() {
    setSelected((prev) => new Set([...prev, ...visible.map((c) => c.id)]))
  }

  function confirmSend(e: React.FormEvent<HTMLFormElement>) {
    const count = selected.size
    const warning =
      notOptedIn > 0
        ? `\n\n${notOptedIn} of them didn't opt in to marketing emails. Only send to them if this is a personal offer they'd expect.`
        : ''
    const people = `${count} ${count === 1 ? 'customer' : 'customers'}`
    const question =
      when === 'later'
        ? `Schedule ${promo?.code} to be emailed to ${people} on ${sendDate} at ${sendTime} ET?`
        : `Email ${promo?.code} to ${people}?`
    if (!window.confirm(`${question}${warning}`)) e.preventDefault()
  }

  if (sendable.length === 0) {
    return (
      <div className={cardClass}>
        <h2 className="font-semibold text-slate-900 mb-1">Email a code</h2>
        <p className="text-sm text-slate-500">Create a promo code first. Codes that are off or expired can&apos;t be sent.</p>
      </div>
    )
  }

  return (
    <form action={action} onSubmit={confirmSend} className={`${cardClass} space-y-4`}>
      <h2 className="font-semibold text-slate-900">Email a code</h2>

      <div>
        <label htmlFor="send-promo" className="block text-sm font-semibold text-slate-900 mb-1">Code</label>
        <select
          id="send-promo"
          name="promo_code_id"
          value={promo?.id ?? ''}
          onChange={(e) => onSelectPromo(e.target.value)}
          className={`${inputClass} bg-white`}
        >
          {!promo && <option value="">Choose a code</option>}
          {sendable.map((p) => (
            <option key={p.id} value={p.id}>
              {p.code} · {describePromoDiscount(p)}
              {p.recipients_only ? ' · emailed customers only' : ''}
            </option>
          ))}
        </select>
      </div>

      <div>
        <div className="flex items-baseline justify-between mb-1">
          <span className="text-sm font-semibold text-slate-900">Customers</span>
          <span className="text-xs text-slate-400">{selected.size} selected</span>
        </div>
        <input
          type="search"
          aria-label="Search customers"
          placeholder="Search by name or email"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${inputClass} mb-2`}
        />
        <div className="flex items-center gap-x-4 gap-y-1 flex-wrap mb-2 text-xs text-slate-600">
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={optedInOnly} onChange={(e) => setOptedInOnly(e.target.checked)} className="accent-brand" />
            Opted in to emails only
          </label>
          <label className="flex items-center gap-1.5 cursor-pointer">
            <input type="checkbox" checked={hideAlreadySent} onChange={(e) => setHideAlreadySent(e.target.checked)} className="accent-brand" />
            Hide anyone already sent this code
          </label>
          <span className="flex-1" />
          <button type="button" onClick={selectAllShown} className="font-semibold text-slate-700 hover:underline">
            Select all shown ({visible.length})
          </button>
          <button type="button" onClick={() => setSelected(new Set())} className="font-semibold text-slate-400 hover:underline">
            Clear
          </button>
        </div>
        <div className="max-h-80 overflow-y-auto rounded-lg border border-slate-100 divide-y divide-slate-100">
          {visible.length === 0 ? (
            <p className="p-4 text-sm text-slate-400">{customers.length === 0 ? 'No customers yet.' : 'No one matches.'}</p>
          ) : (
            visible.map((c) => (
              <label key={c.id} className="flex items-center gap-3 px-3 py-2 text-sm cursor-pointer hover:bg-slate-50">
                <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                <span className="flex-1 min-w-0">
                  <span className="block text-slate-900 truncate">{displayName(c)}</span>
                  <span className="block text-xs text-slate-400 truncate">{c.email}</span>
                </span>
                <span className="flex flex-col items-end gap-0.5 flex-shrink-0">
                  {alreadySent.has(c.id) && <span className="text-[11px] font-semibold text-amber-700">Already sent</span>}
                  <span className={`text-[11px] ${c.marketingOptIn ? 'text-green-700' : 'text-slate-400'}`}>
                    {c.marketingOptIn ? 'Opted in' : 'Not opted in'}
                  </span>
                </span>
              </label>
            ))
          )}
        </div>
        {/* Every ticked customer is sent, even ones hidden by the search or filters. */}
        {[...selected].map((id) => (
          <input key={id} type="hidden" name="ids" value={id} />
        ))}
      </div>

      <div>
        <label htmlFor="promo-message" className="block text-sm font-semibold text-slate-900 mb-1">
          Message <span className="font-normal text-slate-400">(optional)</span>
        </label>
        <textarea
          id="promo-message"
          name="message"
          rows={3}
          maxLength={PROMO_MESSAGE_MAX}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          placeholder="Thanks for being one of our first customers!"
          className={inputClass}
        />
        <p className="text-xs text-slate-400 mt-1">Shown above the code. The email already says what the code takes off and how to use it.</p>
      </div>

      <fieldset>
        <legend className="block text-sm font-semibold text-slate-900 mb-1">When</legend>
        <div className="flex rounded-lg border border-slate-200 overflow-hidden w-fit" role="radiogroup">
          {(['now', 'later'] as const).map((w) => (
            <label
              key={w}
              className={`cursor-pointer px-3 py-2 text-sm font-medium ${when === w ? 'bg-slate-100 text-slate-900' : 'text-slate-500'}`}
            >
              <input type="radio" name="when" value={w} checked={when === w} onChange={() => setWhen(w)} className="sr-only" />
              {w === 'now' ? 'Send now' : 'Schedule for later'}
            </label>
          ))}
        </div>
        {when === 'later' && (
          <div className="mt-2">
            <div className="flex gap-2 flex-wrap">
              <input
                name="send_date"
                type="date"
                aria-label="Send date"
                required
                min={todayEastern()}
                max={promo?.expires_at ? new Date(promo.expires_at).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }) : undefined}
                value={sendDate}
                onChange={(e) => setSendDate(e.target.value)}
                className={`${inputClass} w-auto`}
              />
              <input
                name="send_time"
                type="time"
                aria-label="Send time"
                required
                value={sendTime}
                onChange={(e) => setSendTime(e.target.value)}
                className={`${inputClass} w-auto`}
              />
            </div>
            <p className="text-xs text-slate-400 mt-1">
              Eastern time. Goes out within a minute of then. If the code is turned off, deleted or expired by that time, it won&apos;t be sent.
            </p>
          </div>
        )}
      </fieldset>

      <div className="flex items-center gap-4 flex-wrap">
        <Submit
          idle={`${when === 'later' ? 'Schedule for' : 'Email'} ${selected.size} ${selected.size === 1 ? 'customer' : 'customers'}`}
          busy={when === 'later' ? 'Scheduling…' : 'Sending…'}
          disabled={!promo || selected.size === 0 || (when === 'later' && (!sendDate || !sendTime))}
        />
        <Status state={state} />
      </div>
    </form>
  )
}

function PromoCodeTable({ promos, emailedList }: { promos: AdminPromoCode[]; emailedList: Record<string, PromoEmailedRecipient[]> }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  // The code whose per-customer uses, or whose emailed customers, are open.
  const [open, setOpen] = useState<{ id: string; list: 'uses' | 'emailed' } | null>(null)

  function setActive(id: string, active: boolean) {
    setError(null)
    startTransition(async () => {
      const result = await setPromoCodeActiveAction(id, active)
      if (result.error) setError(result.error)
    })
  }

  function remove(p: AdminPromoCode) {
    const used = p.uses > 0 ? ` It was used on ${p.uses} ${p.uses === 1 ? 'booking' : 'bookings'}; those keep their discount.` : ''
    if (!window.confirm(`Delete ${p.code}? Customers won't be able to use it anymore, and you can create a new code with the same name.${used}`)) return
    setError(null)
    startTransition(async () => {
      const result = await deletePromoCodeAction(p.id)
      if (result.error) setError(result.error)
    })
  }

  return (
    <div className={cardClass}>
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="font-semibold text-slate-900">All codes</h2>
        {error && <p role="alert" className="text-red-500 text-xs">{error}</p>}
      </div>
      {promos.length === 0 ? (
        <p className="text-sm text-slate-400">No promo codes yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-400 border-b border-slate-100">
                <th className="py-2 pr-4 font-medium">Code</th>
                <th className="py-2 pr-4 font-medium">Discount</th>
                <th className="py-2 pr-4 font-medium">Who can use it</th>
                <th className="py-2 pr-4 font-medium">Uses</th>
                <th className="py-2 pr-4 font-medium">Per customer</th>
                <th className="py-2 pr-4 font-medium">Emailed</th>
                <th className="py-2 pr-4 font-medium">Discounts given</th>
                <th className="py-2 pr-4 font-medium">Last day</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 font-medium"><span className="sr-only">Delete</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {promos.map((p) => {
                const expired = isExpired(p)
                const isOpen = open?.id === p.id && open.list === 'uses'
                const emailedOpen = open?.id === p.id && open.list === 'emailed'
                const sentTo = emailedList[p.id] ?? []
                return (
                  <Fragment key={p.id}>
                  <tr>
                    <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900">{p.code}</td>
                    <td className="py-2.5 pr-4 text-slate-700">{describePromoDiscount(p)}</td>
                    <td className="py-2.5 pr-4 text-slate-500">{p.recipients_only ? 'Emailed customers' : 'Anyone'}</td>
                    <td className="py-2.5 pr-4 text-slate-700">
                      {p.uses > 0 ? (
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          onClick={() => setOpen(isOpen ? null : { id: p.id, list: 'uses' })}
                          className="font-medium underline decoration-dotted underline-offset-2 hover:text-slate-900"
                          title="See uses per customer"
                        >
                          {p.uses}
                          {p.max_redemptions != null && <span className="text-slate-400"> / {p.max_redemptions}</span>}
                          <span className="ml-1 text-slate-400">{isOpen ? '▴' : '▾'}</span>
                        </button>
                      ) : (
                        <>
                          0{p.max_redemptions != null && <span className="text-slate-400"> / {p.max_redemptions}</span>}
                        </>
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-500">
                      {p.max_uses_per_customer == null ? 'No limit' : p.max_uses_per_customer}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700">
                      {sentTo.length > 0 ? (
                        <button
                          type="button"
                          aria-expanded={emailedOpen}
                          onClick={() => setOpen(emailedOpen ? null : { id: p.id, list: 'emailed' })}
                          className="font-medium underline decoration-dotted underline-offset-2 hover:text-slate-900"
                          title="See who it was emailed to"
                        >
                          {p.emailed}
                          <span className="ml-1 text-slate-400">{emailedOpen ? '▴' : '▾'}</span>
                        </button>
                      ) : (
                        p.emailed
                      )}
                    </td>
                    <td className="py-2.5 pr-4 text-slate-700">{money(p.discountGiven)}</td>
                    <td className="py-2.5 pr-4 text-slate-500">{p.expires_at ? shortDate(p.expires_at) : '—'}</td>
                    <td className="py-2.5 pr-4">
                      {expired ? (
                        <span className="text-xs font-semibold text-slate-400">Expired</span>
                      ) : (
                        <button
                          type="button"
                          disabled={pending}
                          onClick={() => setActive(p.id, !p.active)}
                          className={`text-xs font-semibold px-2.5 py-1 rounded-full border disabled:opacity-50 ${
                            p.active ? 'border-green-200 bg-green-50 text-green-700' : 'border-slate-200 text-slate-500'
                          }`}
                          title={p.active ? 'Turn off: customers can no longer apply it' : 'Turn back on'}
                        >
                          {p.active ? 'On' : 'Off'}
                        </button>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <button
                        type="button"
                        disabled={pending}
                        onClick={() => remove(p)}
                        className="text-xs font-semibold text-red-600 hover:text-red-700 disabled:opacity-50"
                        title="Delete: customers can no longer use it, and the name is free for a new code"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={10} className="pb-3">
                        <div className="rounded-lg border border-slate-100 bg-slate-50 overflow-hidden">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-left text-slate-400">
                                <th className="px-3 py-2 font-medium">Customer</th>
                                <th className="px-3 py-2 font-medium">Times used</th>
                                <th className="px-3 py-2 font-medium">Discount given</th>
                                <th className="px-3 py-2 font-medium">Last used</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {p.usesByCustomer.map((u) => {
                                const atLimit = p.max_uses_per_customer != null && u.uses >= p.max_uses_per_customer
                                return (
                                  <tr key={u.customerId}>
                                    <td className="px-3 py-2">
                                      <span className="block text-slate-900">{u.name}</span>
                                      {u.email && u.email !== u.name && <span className="block text-slate-400">{u.email}</span>}
                                    </td>
                                    <td className="px-3 py-2 text-slate-700">
                                      {u.uses}
                                      {p.max_uses_per_customer != null && <span className="text-slate-400"> / {p.max_uses_per_customer}</span>}
                                      {atLimit && <span className="ml-2 font-semibold text-amber-700">Used up</span>}
                                    </td>
                                    <td className="px-3 py-2 text-slate-700">{money(u.discount)}</td>
                                    <td className="px-3 py-2 text-slate-500">{shortDate(u.lastUsedAt)}</td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                  {emailedOpen && (
                    <tr>
                      <td colSpan={10} className="pb-3">
                        <div className="rounded-lg border border-slate-100 bg-slate-50 overflow-hidden">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-left text-slate-400">
                                <th className="px-3 py-2 font-medium">Customer</th>
                                <th className="px-3 py-2 font-medium">Email</th>
                                <th className="px-3 py-2 font-medium">Emailed</th>
                                <th className="px-3 py-2 font-medium">Used it</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {sentTo.map((r) => {
                                const uses = p.usesByCustomer.find((u) => u.customerId === r.customerId)?.uses ?? 0
                                return (
                                  <tr key={r.customerId}>
                                    <td className="px-3 py-2 text-slate-900">{r.name}</td>
                                    <td className="px-3 py-2 text-slate-700">{r.email ?? '—'}</td>
                                    <td className="px-3 py-2 text-slate-500">{shortDate(r.emailedAt)}</td>
                                    <td className="px-3 py-2 text-slate-700">
                                      {uses > 0 ? `Yes${uses > 1 ? ` (${uses} times)` : ''}` : <span className="text-slate-400">Not yet</span>}
                                    </td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </td>
                    </tr>
                  )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function ScheduledSends({ sends }: { sends: ScheduledPromoSend[] }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  if (sends.length === 0) return null
  // Soonest upcoming first, then what already went out, newest first.
  const upcoming = sends.filter((s) => s.status === 'scheduled' || s.status === 'sending').reverse()
  const past = sends.filter((s) => s.status === 'sent' || s.status === 'failed').slice(0, 10)

  function cancel(s: ScheduledPromoSend) {
    if (!window.confirm(`Cancel the ${s.code} email to ${s.recipients} ${s.recipients === 1 ? 'customer' : 'customers'} on ${dateTimeEastern(s.sendAt)}?`)) return
    setError(null)
    startTransition(async () => {
      const result = await cancelScheduledPromoSendAction(s.id)
      if (result.error) setError(result.error)
    })
  }

  return (
    <div className={cardClass}>
      <div className="flex items-baseline justify-between mb-3">
        <h2 className="font-semibold text-slate-900">Scheduled emails</h2>
        {error && <p role="alert" className="text-red-500 text-xs">{error}</p>}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-400 border-b border-slate-100">
              <th className="py-2 pr-4 font-medium">Code</th>
              <th className="py-2 pr-4 font-medium">Send time (ET)</th>
              <th className="py-2 pr-4 font-medium">Customers</th>
              <th className="py-2 pr-4 font-medium">Message</th>
              <th className="py-2 pr-4 font-medium">Status</th>
              <th className="py-2 font-medium"><span className="sr-only">Cancel</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {[...upcoming, ...past].map((s) => (
              <tr key={s.id}>
                <td className="py-2.5 pr-4 font-mono font-semibold text-slate-900">{s.code}</td>
                <td className="py-2.5 pr-4 text-slate-700 whitespace-nowrap">{dateTimeEastern(s.sendAt)}</td>
                <td className="py-2.5 pr-4 text-slate-700">{s.recipients}</td>
                <td className="py-2.5 pr-4 text-slate-500 max-w-xs truncate" title={s.message}>{s.message || '—'}</td>
                <td className="py-2.5 pr-4 text-xs font-semibold">
                  {s.status === 'scheduled' && <span className="text-sky-700">Scheduled</span>}
                  {s.status === 'sending' && <span className="text-amber-700">Sending…</span>}
                  {s.status === 'sent' && (
                    <span className="text-green-700">
                      Sent to {s.sentCount}
                      {s.failedCount > 0 && <span className="text-red-600"> · {s.failedCount} failed</span>}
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
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export default function PromoCodesAdmin({ promos, customers, emailedTo, emailedList, scheduled }: Props) {
  // The code the email form sends; a newly created code is picked automatically.
  const [chosenPromoId, setChosenPromoId] = useState<string | null>(null)
  const firstSendable = promos.find((p) => p.active && !isExpired(p))?.id ?? ''

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] items-start">
        <NewPromoCodeForm onCreated={setChosenPromoId} />
        <SendPromoCodeForm
          promos={promos}
          customers={customers}
          emailedTo={emailedTo}
          selectedPromoId={chosenPromoId ?? firstSendable}
          onSelectPromo={setChosenPromoId}
        />
      </div>
      <ScheduledSends sends={scheduled} />
      <PromoCodeTable promos={promos} emailedList={emailedList} />
    </div>
  )
}
