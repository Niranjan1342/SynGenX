import type { ReactNode } from 'react'
import { cn } from '../lib/utils'

export function EmptyState(props: {
  icon?: ReactNode
  title: string
  description?: string
  action?: ReactNode
  className?: string
}) {
  const { icon, title, description, action, className } = props
  return (
    <div
      className={cn(
        'animate-fade-in flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-black/10 px-6 py-12 text-center',
        className,
      )}
    >
      {icon ? <div className="mb-4 text-white/40">{icon}</div> : null}
      <div className="text-sm font-medium text-white/85">{title}</div>
      {description ? <div className="mt-2 max-w-md text-sm text-white/50">{description}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}
