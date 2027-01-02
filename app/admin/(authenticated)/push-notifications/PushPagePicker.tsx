'use client'

import type { PushAudience } from '@/lib/adminPush'
import { PUSH_PAGE_GROUPS, findPushPage, groupsForAudience } from '@/lib/pushPages'

// Every page a push can open, with what it is. Clicking one fills in the path.
export default function PushPagePicker({ audience, value, onPick }: { audience: PushAudience; value: string; onPick: (path: string) => void }) {
  const groups = groupsForAudience(audience)
  const current = value.trim() ? findPushPage(value)?.page.path : undefined
  return (
    <div role="group" aria-label="Pages a push can open" className="mt-2 max-h-80 overflow-y-auto rounded-lg border border-slate-200">
      {PUSH_PAGE_GROUPS.filter((g) => groups.includes(g.group)).map((g) => (
        <div key={g.group}>
          <p className="sticky top-0 bg-slate-50 border-b border-slate-100 px-3 py-1.5 text-xs font-semibold text-slate-600">{g.label}</p>
          <ul className="divide-y divide-slate-100">
            {g.pages.map((p) => (
              <li key={p.path}>
                <button
                  type="button"
                  aria-pressed={current === p.path}
                  onClick={() => onPick(p.path)}
                  className={`w-full text-left px-3 py-2 hover:bg-slate-50 ${current === p.path ? 'bg-sky-50' : ''}`}
                >
                  <span className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-sm font-medium text-slate-900">{p.name}</span>
                    <code className="text-xs text-sky-700 break-all">{p.path}</code>
                  </span>
                  <span className="block text-xs text-slate-500 mt-0.5">{p.description}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}
