import type { TaskRateNote as TaskRate } from '@/lib/upfrontPrices'

// Tidy Tasks cost the same with every Tidy Pro, so one per-state line covers
// them: what a typical task costs (lib/upfrontPrices typicalTaskDollars).
export function TaskRateNote({ rate, className = '' }: { rate: TaskRate; className?: string }) {
  return (
    <div className={`rounded-2xl bg-slate-50 px-4 py-3 ${className}`}>
      <p className="text-sm font-semibold text-slate-900">Tidy Tasks</p>
      <p className="text-sm text-slate-600 leading-relaxed mt-0.5">
        Most tasks are about <span className="font-semibold text-slate-900">{rate.typical}</span> in {rate.stateName}.
      </p>
      <p className="text-xs text-slate-500 leading-relaxed mt-1">
        Bigger or messier tasks, extra issues, home size and distance can change it. You&apos;ll see the exact price before you pay.
      </p>
    </div>
  )
}
