'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from '@/app/components/NavigationSpinner'
import { usePollingRefresh } from '@/app/components/usePolling'
import type { DirectMessage } from '@/lib/directMessages'
import { blockFromDirectChatAction, sendDirectMessageAction } from './directChatActions'

// A direct chat between a customer and a Tidy Pro, with no booking behind it
// (lib/directMessages.ts). The same screen for both sides; `viewer` says whose it is.

function formatMessageTime(iso: string): string {
  const d = new Date(iso)
  const h = d.getHours()
  const period = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 === 0 ? 12 : h % 12
  return `${h12}:${String(d.getMinutes()).padStart(2, '0')} ${period}`
}

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec']

function dayLabel(iso: string): string {
  const d = new Date(iso)
  const today = new Date()
  const yesterday = new Date()
  yesterday.setDate(today.getDate() - 1)
  if (d.toDateString() === today.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return `${MONTHS_SHORT[d.getMonth()]} ${d.getDate()}${d.getFullYear() === today.getFullYear() ? '' : `, ${d.getFullYear()}`}`
}

function IconBack() {
  return (
    <svg width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M10 12L6 8l4-4" stroke="#1a2332" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function IconSend() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <line x1="22" y1="2" x2="11" y2="13" />
      <polygon points="22 2 15 22 11 13 2 9 22 2" />
    </svg>
  )
}

function Avatar({ name, photoUrl }: { name: string; photoUrl: string | null }) {
  if (photoUrl) {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={photoUrl} alt="" className="w-9 h-9 rounded-full object-cover flex-shrink-0" />
  }
  return (
    <div className="w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 bg-slate-100 text-slate-500 font-semibold text-sm">
      {name.charAt(0).toUpperCase()}
    </div>
  )
}

type Props = {
  viewer: 'USER' | 'TIDYPRO'
  // The other person: the Tidy Pro for a customer, the customer for a Tidy Pro.
  otherId: string
  otherName: string
  otherPhotoUrl: string | null
  messages: DirectMessage[]
  backHref: string
  // The Tidy Pro's profile, for the customer to look over or book from.
  profileHref?: string | null
  // Either side blocked the other (lib/userBlocks).
  blocked: boolean
}

export default function DirectChatView({ viewer, otherId, otherName, otherPhotoUrl, messages: initialMessages, backHref, profileHref = null, blocked }: Props) {
  const router = useRouter()
  // Anything in `initialMessages` came from the server; only a send it hasn't echoed back
  // yet lives here.
  const [pendingMessages, setPendingMessages] = useState<DirectMessage[]>([])
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState<string | null>(null)
  const [confirmingBlock, setConfirmingBlock] = useState(false)
  const [blocking, setBlocking] = useState(false)
  const [blockError, setBlockError] = useState<string | null>(null)
  const threadRef = useRef<HTMLDivElement>(null)
  const firstName = otherName.split(' ')[0]
  const messages = [...initialMessages, ...pendingMessages]
  const mine = viewer

  // Scroll only the message list, so the header stays on screen on phones.
  useEffect(() => {
    const thread = threadRef.current
    if (thread) thread.scrollTop = thread.scrollHeight
  }, [messages.length])

  // Picks up replies without a reload, as booking chats do.
  usePollingRefresh(4000, !blocked)

  async function handleSend() {
    const body = draft.trim()
    if (!body || sending) return
    setSending(true)
    setSendError(null)
    const optimisticId = `optimistic-${Date.now()}`
    setPendingMessages((prev) => [...prev, { id: optimisticId, senderRole: mine, body, createdAt: new Date().toISOString() }])
    setDraft('')
    const result = await sendDirectMessageAction(otherId, body).catch(() => ({ error: 'Check your connection and try again.' }))
    setSending(false)
    setPendingMessages((prev) => prev.filter((m) => m.id !== optimisticId))
    if ('error' in result) {
      setDraft(body)
      setSendError(result.error)
      return
    }
    router.refresh()
  }

  async function handleBlock() {
    setBlocking(true)
    setBlockError(null)
    const result = await blockFromDirectChatAction(otherId).catch(() => ({ error: 'Check your connection and try again.' }))
    setBlocking(false)
    if ('error' in result) {
      setBlockError(result.error)
      return
    }
    setConfirmingBlock(false)
    router.refresh()
  }

  const intro =
    viewer === 'USER'
      ? `Ask ${firstName} anything before you book. No booking is needed to message.`
      : `${firstName} messaged you from your profile. They haven’t booked with you yet.`

  return (
    <main id="main-content" className="h-dvh bg-white flex flex-col overflow-hidden">
      <h1 className="sr-only">Messages with {otherName}</h1>
      <div className="flex-shrink-0 z-20 bg-white shadow-sm safe-area-inset-top">
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-100">
          <button
            type="button"
            onClick={() => router.push(backHref)}
            aria-label="Back"
            className="w-8 h-8 flex items-center justify-center rounded-full hover:bg-slate-100 -ml-2"
          >
            <IconBack />
          </button>
          {profileHref ? (
            <Link href={profileHref} className="flex flex-1 min-w-0 items-center gap-3" aria-label={`View ${otherName}’s profile`}>
              <Avatar name={otherName} photoUrl={otherPhotoUrl} />
              <p className="font-semibold text-slate-900 truncate">{otherName}</p>
            </Link>
          ) : (
            <div className="flex flex-1 min-w-0 items-center gap-3">
              <Avatar name={otherName} photoUrl={otherPhotoUrl} />
              <p className="font-semibold text-slate-900 truncate">{otherName}</p>
            </div>
          )}
          {!blocked && (
            <button
              type="button"
              onClick={() => setConfirmingBlock((v) => !v)}
              aria-expanded={confirmingBlock}
              className="px-3 py-1.5 rounded-full text-xs font-semibold text-slate-500 hover:bg-slate-100"
            >
              Block
            </button>
          )}
        </div>
        {confirmingBlock && !blocked && (
          <div className="px-5 py-3 border-b border-slate-100 bg-slate-50">
            <div className="max-w-sm mx-auto w-full">
              <p className="text-sm text-slate-700 leading-relaxed">
                {viewer === 'USER'
                  ? `Block ${firstName}? You won’t be able to message each other or book ${firstName}.`
                  : `Block ${firstName}? You won’t be able to message each other, and ${firstName} can’t book you.`}
              </p>
              {blockError && (
                <p role="alert" className="mt-1 text-xs text-red-600">
                  {blockError}
                </p>
              )}
              <div className="flex gap-2 mt-2">
                <button
                  type="button"
                  onClick={handleBlock}
                  disabled={blocking}
                  className="px-4 py-2 rounded-full bg-red-600 text-white text-xs font-semibold disabled:opacity-50"
                >
                  {blocking ? 'Blocking…' : `Block ${firstName}`}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmingBlock(false)}
                  className="px-4 py-2 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      <div ref={threadRef} className="flex-1 min-h-0 overflow-y-auto px-5 py-6 max-w-sm mx-auto w-full">
        <div className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-xs text-slate-500 leading-relaxed">
          <p>{intro}</p>
          <p className="mt-1">For your safety, keep messages and payments on Tydio. Phone numbers and email addresses can’t be shared here.</p>
        </div>

        {messages.map((message, i) => {
          const showDay = i === 0 || dayLabel(messages[i - 1].createdAt) !== dayLabel(message.createdAt)
          const fromMe = message.senderRole === mine
          return (
            <div key={message.id}>
              {showDay && <p className="text-center text-[11px] text-slate-400 mt-5">{dayLabel(message.createdAt)}</p>}
              <div
                className={`rounded-2xl px-4 py-3 mt-3 max-w-[85%] text-sm leading-relaxed text-white ${
                  fromMe ? 'rounded-br-sm ml-auto' : 'rounded-bl-sm mr-auto'
                }`}
                style={{ backgroundColor: fromMe ? 'var(--color-brand)' : '#1a2332' }}
              >
                <p className="whitespace-pre-wrap break-words">{message.body}</p>
                <p className={`text-[10px] mt-1 ${fromMe ? 'text-white/70 text-right' : 'text-white/50'}`}>{formatMessageTime(message.createdAt)}</p>
              </div>
            </div>
          )
        })}
      </div>

      <div className="flex-shrink-0 px-5 py-4 border-t border-slate-100 safe-area-inset-bottom">
        {blocked ? (
          <p role="status" className="max-w-sm mx-auto w-full text-center text-sm text-slate-500 leading-relaxed">
            {'You can’t message each other on Tydio anymore.'}
          </p>
        ) : (
          <>
            {sendError && (
              <p
                id="direct-message-send-error"
                role="alert"
                className="max-w-sm mx-auto w-full mb-2 text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2 leading-relaxed"
              >
                Your message wasn&apos;t sent. {sendError}
              </p>
            )}
            <div className="flex items-center gap-2 max-w-sm mx-auto w-full">
              <input
                aria-label="Message"
                aria-invalid={sendError ? true : undefined}
                aria-describedby={sendError ? 'direct-message-send-error' : undefined}
                type="text"
                value={draft}
                maxLength={2000}
                onChange={(e) => {
                  setDraft(e.target.value)
                  if (sendError) setSendError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    handleSend()
                  }
                }}
                placeholder={messages.length === 0 && viewer === 'USER' ? `Message ${firstName}...` : 'Message...'}
                className="flex-1 rounded-full border border-slate-200 px-4 py-2.5 text-sm placeholder-slate-400"
              />
              <button
                type="button"
                onClick={handleSend}
                disabled={sending || !draft.trim()}
                aria-label="Send"
                className="w-9 h-9 flex items-center justify-center rounded-full text-white disabled:opacity-40"
                style={{ backgroundColor: 'var(--color-brand)' }}
              >
                <IconSend />
              </button>
            </div>
          </>
        )}
      </div>
    </main>
  )
}
