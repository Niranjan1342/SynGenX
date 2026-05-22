import type { ButtonHTMLAttributes } from 'react'
import { cn } from '../../lib/utils'
import { Spinner } from './Spinner'

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger'
type Size = 'sm' | 'md'

export function Button(
  props: ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: Variant
    size?: Size
    loading?: boolean
  },
) {
  const { className, variant = 'primary', size = 'md', loading, disabled, children, ...rest } = props
  return (
    <button
      className={cn(
        'inline-flex items-center justify-center gap-2 rounded-xl font-medium',
        'transition-all duration-200 ease-out',
        'hover:scale-[1.02] active:scale-[0.98]',
        'focus:outline-none focus:ring-2 focus:ring-indigo-400/60',
        'disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:scale-100 disabled:active:scale-100',
        size === 'sm' ? 'h-9 px-3 text-sm' : 'h-10 px-4 text-sm',
        variant === 'primary' &&
          'bg-indigo-500 text-white hover:bg-indigo-400 shadow-sm shadow-indigo-500/20',
        variant === 'secondary' &&
          'bg-white/10 text-white hover:bg-white/15 border border-white/10',
        variant === 'ghost' && 'bg-transparent text-white hover:bg-white/10',
        variant === 'danger' && 'bg-rose-500 text-white hover:bg-rose-400',
        className,
      )}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? <Spinner size="sm" className="[&_span]:hidden" /> : null}
      {children}
    </button>
  )
}

