import type { InputHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  const { className, ...rest } = props
  return (
    <input
      className={cn(
        'h-10 w-full rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] px-3 text-sm text-[#263445] placeholder:text-[#667085]/70',
        'focus:border-[#355C85] focus:outline-none focus:ring-2 focus:ring-[#355C85]/30',
        'disabled:cursor-not-allowed disabled:bg-[#E9EDF2] disabled:text-[#667085]',
        className,
      )}
      {...rest}
    />
  )
}
