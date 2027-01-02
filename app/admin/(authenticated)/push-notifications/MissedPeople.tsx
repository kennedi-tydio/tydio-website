import type { MissedPerson } from '@/lib/adminPush'

// Who a push didn't reach, and why.
export default function MissedPeople({ people }: { people: MissedPerson[] }) {
  return (
    <ul className="rounded-lg border border-red-100 bg-red-50 divide-y divide-red-100 text-sm font-normal whitespace-normal">
      {people.map((p) => (
        <li key={p.profileId} className="px-3 py-2">
          <p className="text-slate-900">
            <span className="font-medium">{p.name}</span>
            {p.role && <span className="text-xs text-slate-500"> · {p.role === 'TIDYPRO' ? 'Tidy Pro' : 'Customer'}</span>}
            {p.email && p.email !== p.name && <span className="text-xs text-slate-500"> · {p.email}</span>}
          </p>
          <p className="text-xs text-slate-600 mt-0.5">{p.why}</p>
        </li>
      ))}
    </ul>
  )
}
