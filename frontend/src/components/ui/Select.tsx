import type { SelectHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  const { className, ...rest } = props
  return (
    <select
      className={cn(
        'syngenx-select h-10 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-sm text-white scheme-dark',
        '[&>option]:bg-[var(--select-option-bg)] [&>option]:text-[var(--select-option-text)]',
        '[&>option:checked]:bg-[var(--select-option-selected-bg)] [&>option:checked]:text-[var(--select-option-selected-text)]',
        '[&>option:disabled]:text-[var(--select-option-disabled-text)]',
        'focus:outline-none focus:ring-2 focus:ring-indigo-400/60',
        className,
      )}
      {...rest}
    />
  )
}

