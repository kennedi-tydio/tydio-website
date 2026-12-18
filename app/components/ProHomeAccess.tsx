import type { ProHomeAccessView } from '@/lib/homeAccess'

interface Props {
  access: ProHomeAccessView | null
  // 'request': reviewing a request they haven't accepted. 'booking': their own booking.
  context: 'request' | 'booking'
  className?: string
}

// Home Access Instructions as a Tidy Pro sees them (lib/homeAccess homeAccessForPro).
// Codes and key spots only arrive here once the server says they may be seen.
export default function ProHomeAccess({ access, context, className = '' }: Props) {
  if (!access) return null
  return (
    <div className={className}>
      <p className="text-sm font-bold text-slate-900 mb-1">Home Access</p>
      {access.methods.length > 0 && (
        <ul className="space-y-1 mb-1">
          {access.methods.map((m) => (
            <li key={m.key} className="text-sm text-slate-600">
              <span className="text-slate-900">{m.label}</span>
              {m.details && <span className="block text-slate-600 whitespace-pre-line break-words">{m.details}</span>}
            </li>
          ))}
        </ul>
      )}
      {access.occupancy && <p className="text-sm text-slate-600">{access.occupancy}</p>}
      {access.additional && (
        <p className="text-sm text-slate-600 mt-1 whitespace-pre-line break-words">
          <span className="font-semibold text-slate-700">Additional instructions: </span>
          {access.additional}
        </p>
      )}
      {access.hasHiddenDetails && (
        <p className="text-xs text-slate-500 mt-1.5 flex items-start gap-1.5">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true" className="mt-0.5 flex-shrink-0">
            <rect x="3" y="7" width="10" height="7" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
            <path d="M5 7V5a3 3 0 016 0v2" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          {context === 'request'
            ? 'If you accept, codes, key locations and other entry details appear on the booking 2 hours before it starts.'
            : 'Codes, key locations and other entry details appear here 2 hours before the booking starts.'}
        </p>
      )}
    </div>
  )
}
