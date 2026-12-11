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
        'transition-colors duration-150 ease-out',
        'focus:outline-none focus:ring-2 focus:ring-[#355C85]/40',
        'disabled:opacity-55 disabled:cursor-not-allowed',
        size === 'sm' ? 'h-9 px-3 text-sm' : 'h-10 px-4 text-sm',
        variant === 'primary' &&
          'bg-[#355C85] text-white hover:bg-[#2B4B6E] shadow-sm',
        variant === 'secondary' &&
          'bg-[#F7F8FA] text-[#263445] hover:bg-[#EAF0F6] border border-[#D5DCE5]',
        variant === 'ghost' && 'bg-transparent text-[#263445] hover:bg-[#EAF0F6]',
        variant === 'danger' && 'bg-[#B54747] text-white hover:bg-[#9E3B3B] shadow-sm',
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
