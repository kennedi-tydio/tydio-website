'use client'

import { useActionState, useState } from 'react'
import { REACCEPT_CONSENT_TEXT } from '@/lib/legal/legalAcceptances'
import { acceptUpdatedTermsAction, declineAndLogOutAction, type AcceptState } from './actions'

export default function AcceptForm({ next }: { next: string }) {
  const [agreed, setAgreed] = useState(false)
  const [state, formAction, pending] = useActionState<AcceptState, FormData>(acceptUpdatedTermsAction, {})

  return (
    <>
      <form action={formAction} className="flex flex-col gap-4">
        <input type="hidden" name="next" value={next} />
        <label className="flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            name="agreed"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            className="mt-0.5 w-5 h-5 flex-shrink-0"
          />
          <span className="text-sm text-slate-700 leading-relaxed">{REACCEPT_CONSENT_TEXT}</span>
        </label>
        {state.error && (
          <p role="alert" className="text-xs text-red-600 bg-red-50 border border-red-100 rounded-xl px-3 py-2">
            {state.error}
          </p>
        )}
        <button
          type="submit"
          disabled={!agreed || pending}
          className="w-full py-4 rounded-2xl font-semibold text-base text-white bg-brand disabled:opacity-50"
        >
          {pending ? 'Saving…' : 'Agree and continue'}
        </button>
      </form>
      <form action={declineAndLogOutAction} className="mt-3">
        <button type="submit" className="w-full py-3 rounded-2xl text-sm font-semibold text-slate-500 bg-slate-100">
          Log out
        </button>
      </form>
      <p className="text-xs text-slate-500 leading-relaxed mt-4">
        If you don&apos;t agree, you can log out. To close your account, contact us at kennedicoats@tydioapp.com.
      </p>
    </>
  )
}
