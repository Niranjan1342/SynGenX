import { Loader2 } from 'lucide-react'
import { cn } from '../../lib/utils'

export function Spinner(props: { className?: string; size?: 'sm' | 'md' | 'lg'; label?: string }) {
  const { className, size = 'md', label } = props
  const dim = size === 'sm' ? 'h-4 w-4' : size === 'lg' ? 'h-8 w-8' : 'h-5 w-5'
  return (
    <span className={cn('inline-flex items-center gap-2', className)} role="status" aria-live="polite">
      <Loader2 className={cn(dim, 'animate-spin text-[#355C85]')} aria-hidden />
      {label ? <span className="text-sm text-[#667085]">{label}</span> : null}
    </span>
  )
}
