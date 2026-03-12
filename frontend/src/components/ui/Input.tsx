import type { InputHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  const { className, ...rest } = props
  return (
    <input
      className={cn(
        'h-10 w-full rounded-xl border border-white/10 bg-white/5 px-3 text-sm text-white placeholder:text-white/35 focus:outline-none focus:ring-2 focus:ring-indigo-400/60',
        className,
      )}
      {...rest}
    />
  )
}

