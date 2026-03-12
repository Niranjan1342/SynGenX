import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export function Badge(props: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  const { className, tone = 'neutral', ...rest } = props
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-medium',
        tone === 'neutral' && 'border-white/10 bg-white/5 text-white/80',
        tone === 'success' && 'border-emerald-500/25 bg-emerald-500/15 text-emerald-100',
        tone === 'warning' && 'border-amber-500/25 bg-amber-500/15 text-amber-100',
        tone === 'danger' && 'border-rose-500/25 bg-rose-500/15 text-rose-100',
        tone === 'info' && 'border-indigo-500/25 bg-indigo-500/15 text-indigo-100',
        className,
      )}
      {...rest}
    />
  )
}

