'use client'

import { startTransition, useActionState, useState } from 'react'
import type { FormEvent } from 'react'
import { useFormStatus } from 'react-dom'
import { useSearchParams } from 'next/navigation'
import { BANNED_MESSAGE } from '@/lib/bannedUsers'
import Link from 'next/link'
import { loginAction, resendVerificationAction, type LoginState } from './actions'
import { GoogleButton, OrDivider } from '../GoogleButton'
import { GOOGLE_ERROR_MESSAGES } from '@/lib/auth/googleMessages'

function SubmitButton({ pending, blocked }: { pending: boolean; blocked: boolean }) {
  return (
    <button
      type="submit"
      disabled={pending || blocked}
      className="w-full bg-sky-500 hover:bg-sky-600 disabled:opacity-60 text-white font-semibold py-3 rounded-xl transition-colors"
    >
      {pending ? 'Signing in…' : 'Sign in'}
    </button>
  )
}

function ResendButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="text-sm text-sky-600 hover:underline disabled:opacity-60"
    >
      {pending ? 'Sending…' : 'Resend verification email'}
    </button>
  )
}

export default function LoginForm({ next, googleEnabled = false }: { next?: string; googleEnabled?: boolean }) {
  const [state, action, pending] = useActionState<LoginState, FormData>(loginAction, {})
  // The state whose error the person has since edited a field after. Until
  // they do, the button stays off so the same details aren't resent.
  const [editedAfter, setEditedAfter] = useState<LoginState | null>(null)
  const blockedByError = !!state.error && editedAfter !== state

  // Submit by hand: a plain form action makes React clear every field once
  // the action returns, so an error would wipe what they typed.
  function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const formData = new FormData(e.currentTarget)
    startTransition(() => action(formData))
  }
  const [resendState, resendAction] = useActionState<LoginState, FormData>(resendVerificationAction, {})
  const searchParams = useSearchParams()
  const isPro = searchParams.get('role') === 'pro'
  const wasRemovedForBan = searchParams.get('banned') === '1'
  const googleError = GOOGLE_ERROR_MESSAGES[searchParams.get('google_error') ?? ''] as string | undefined

  // Unverified state — show resend option
  if (state.unverified) {
    return (
      <div className="flex flex-col gap-4">
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">
          <p className="text-sm font-semibold text-amber-800 mb-0.5">Email not verified</p>
          <p className="text-sm text-amber-700 leading-relaxed">
            Please check your inbox for the verification link we sent when you signed up.
          </p>
        </div>

        {resendState.resentVerification ? (
          <p className="text-sm text-center text-emerald-600 font-medium">
            Verification email sent — check your inbox.
          </p>
        ) : (
          <form action={resendAction} className="text-center">
            <input type="hidden" name="email" value={state.unverifiedEmail ?? ''} />
            <input type="hidden" name="role" value={state.unverifiedRole ?? (isPro ? 'TIDYPRO' : 'USER')} />
            <ResendButton />
          </form>
        )}

        <Link
          href="/login"
          className="text-center text-sm text-slate-500 hover:underline"
        >
          Back to sign in
        </Link>
      </div>
    )
  }

  return (
    <form
      action={action}
      onSubmit={handleSubmit}
      onInput={() => setEditedAfter(state)}
      className="flex flex-col gap-4"
    >
      <input type="hidden" name="role" value={isPro ? 'TIDYPRO' : 'USER'} />
      {next && <input type="hidden" name="next" value={next} />}

      <p className="text-sm text-slate-500">
        {isPro ? 'Welcome back, Tidy Pro.' : 'Welcome back to Tydio.'}
      </p>

      {(state.error || wasRemovedForBan || googleError) && (
        <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-100 rounded-xl px-4 py-3">
          {state.error ?? (wasRemovedForBan ? BANNED_MESSAGE : googleError)}
        </p>
      )}

      {googleEnabled && (
        <>
          <GoogleButton isPro={isPro} next={next} />
          <OrDivider />
        </>
      )}

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-slate-700" htmlFor="email">
          Email
        </label>
        <input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          className="w-full border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400"
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <label className="text-sm font-medium text-slate-700" htmlFor="password">
          Password
        </label>
        <input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          className="w-full border border-slate-200 rounded-xl px-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-sky-400"
        />
      </div>

      <div className="flex items-start gap-3">
        <input
          id="remember"
          name="remember"
          type="checkbox"
          aria-describedby="remember-hint"
          className="mt-0.5 h-4 w-4 shrink-0"
        />
        <div>
          <label htmlFor="remember" className="text-sm font-medium text-slate-700">
            Stay signed in
          </label>
          <p id="remember-hint" className="text-xs text-slate-500 leading-relaxed">
            Keeps you signed in on this device for 30 days. Leave this off on a shared or public device.
          </p>
        </div>
      </div>

      <SubmitButton pending={pending} blocked={blockedByError} />

      <p className="text-center text-sm text-slate-500">
        <a
          href={`/forgot-password${isPro ? '?role=pro' : ''}`}
          className="text-sky-600 hover:underline"
        >
          Forgot password?
        </a>
      </p>
    </form>
  )
}
