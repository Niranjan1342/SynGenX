import { cn } from '../../lib/utils'

export function ProgressBar(props: {
  value: number
  className?: string
  label?: string
  indeterminate?: boolean
}) {
  const { value, className, label, indeterminate } = props
  const pct = Math.min(100, Math.max(0, value))
  return (
    <div className={cn('space-y-2', className)}>
      {label ? <div className="text-xs text-[#667085]">{label}</div> : null}
      <div className="h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
        <div
          className={cn(
            'h-full rounded-full bg-[#355C85] transition-all duration-500 ease-out',
            indeterminate && 'animate-progress-indeterminate w-1/3',
          )}
          style={indeterminate ? undefined : { width: `${pct}%` }}
        />
      </div>
      {!indeterminate ? <div className="text-xs tabular-nums text-[#667085]">{pct}%</div> : null}
    </div>
  )
}
