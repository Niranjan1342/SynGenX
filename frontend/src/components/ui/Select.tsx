import type { SelectHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  const { className, ...rest } = props
  return (
    <select
      className={cn(
        'datafabrix-select syngenx-select h-10 w-full rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] px-3 text-sm text-[#263445]',
        '[&>option]:bg-[var(--select-option-bg)] [&>option]:text-[var(--select-option-text)]',
        '[&>option:checked]:bg-[var(--select-option-selected-bg)] [&>option:checked]:text-[var(--select-option-selected-text)]',
        '[&>option:disabled]:text-[var(--select-option-disabled-text)]',
        'focus:border-[#355C85] focus:outline-none focus:ring-2 focus:ring-[#355C85]/30',
        'disabled:cursor-not-allowed disabled:bg-[#E9EDF2] disabled:text-[#667085]',
        className,
      )}
      {...rest}
    />
  )
}
