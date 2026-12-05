'use client'

import { useState, useTransition } from 'react'
import { markRecoveryMessagesReviewedAction } from './actions'

export default function MarkReviewedButton({ due }: { due: boolean }) {
  const [pending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            setError(null)
            const result = await markRecoveryMessagesReviewedAction()
            if (result.error) setError(result.error)
          })
        }
        className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:opacity-60 ${
          due ? 'bg-red-600 text-white hover:bg-red-700' : 'border border-slate-200 text-slate-500 hover:text-slate-700'
        }`}
      >
        {pending ? 'Saving…' : 'Mark reviewed'}
      </button>
      {error && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
    </div>
  )
}
