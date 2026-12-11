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
        'animate-fade-in flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#D5DCE5] bg-[#E9EDF2]/60 px-6 py-12 text-center',
        className,
      )}
    >
      {icon ? <div className="mb-4 text-[#667085]">{icon}</div> : null}
      <div className="text-sm font-medium text-[#263445]">{title}</div>
      {description ? <div className="mt-2 max-w-md text-sm text-[#667085]">{description}</div> : null}
      {action ? <div className="mt-4">{action}</div> : null}
    </div>
  )
}
