import type { TaskRateNote as TaskRate } from '@/lib/upfrontPrices'

// Tidy Tasks cost the same with every Tidy Pro, so one per-state line covers
// them. The hourly rate is the starting rate (lib/upfrontPrices).
export function TaskRateNote({ rate, className = '' }: { rate: TaskRate; className?: string }) {
  return (
    <div className={`rounded-2xl bg-slate-50 px-4 py-3 ${className}`}>
      <p className="text-sm font-semibold text-slate-900">Tidy Tasks</p>
      <p className="text-sm text-slate-600 leading-relaxed mt-0.5">
        Start at about <span className="font-semibold text-slate-900">{rate.hourly}/hr</span> in {rate.stateName}. A task
        that takes less than an hour costs that share of it, so a 30-minute task is about {rate.halfHour}.
      </p>
      <p className="text-xs text-slate-500 leading-relaxed mt-1">
        Mess level, extra issues, home size and distance can add to it. You&apos;ll see the exact price before you pay.
      </p>
    </div>
  )
}
