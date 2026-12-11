import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export type BadgeTone = 'neutral' | 'success' | 'warning' | 'danger' | 'info'

export function Badge(props: HTMLAttributes<HTMLSpanElement> & { tone?: BadgeTone }) {
  const { className, tone = 'neutral', ...rest } = props
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-medium',
        tone === 'neutral' && 'border-[#D5DCE5] bg-[#E9EDF2] text-[#263445]',
        tone === 'success' && 'border-[#3F7D5A]/30 bg-[#3F7D5A]/10 text-[#3F7D5A]',
        tone === 'warning' && 'border-[#A66A1F]/30 bg-[#A66A1F]/10 text-[#A66A1F]',
        tone === 'danger' && 'border-[#B54747]/30 bg-[#B54747]/10 text-[#B54747]',
        tone === 'info' && 'border-[#355C85]/30 bg-[#355C85]/10 text-[#355C85]',
        className,
      )}
      {...rest}
    />
  )
}
