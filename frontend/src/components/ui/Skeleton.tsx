import { cn } from '../../lib/utils'

export function Skeleton(props: { className?: string }) {
  return <div className={cn('animate-shimmer rounded-lg bg-[#E2E8F0]', props.className)} aria-hidden />
}

export function SkeletonCard() {
  return (
    <div className="rounded-2xl border border-[#D5DCE5] bg-[#F7F8FA] p-5">
      <Skeleton className="h-4 w-24" />
      <Skeleton className="mt-4 h-8 w-32" />
      <Skeleton className="mt-3 h-3 w-full max-w-[200px]" />
    </div>
  )
}

export function SkeletonChart(props: { height?: number }) {
  return (
    <div
      className="flex flex-col justify-end gap-2 rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4"
      style={{ minHeight: props.height ?? 280 }}
    >
      <div className="flex h-full items-end justify-center gap-3">
        {[40, 65, 50, 80, 55].map((h, i) => (
          <div key={i} className="w-10 animate-shimmer rounded-lg bg-[#E2E8F0]" style={{ height: `${h}%`, minHeight: 48 }} />
        ))}
      </div>
    </div>
  )
}
