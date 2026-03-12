import type { SelectHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  const { className, ...rest } = props
  return (
    <select
      className={cn(
        'h-10 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-400/60',
        className,
      )}
      {...rest}
    />
  )
}

