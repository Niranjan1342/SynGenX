import type { ReactNode } from 'react'
import { Spinner } from './ui/Spinner'
import { ProgressBar } from './ui/ProgressBar'
import { cn } from '../lib/utils'

export function LoadingState(props: {
  message: string
  submessage?: string
  progress?: number
  indeterminate?: boolean
  className?: string
  size?: 'sm' | 'md' | 'lg'
  children?: ReactNode
}) {
  const { message, submessage, progress, indeterminate, className, size = 'md', children } = props
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center gap-4 rounded-2xl border border-white/10 bg-black/10 px-6 py-10 text-center',
        className,
      )}
      role="status"
      aria-live="polite"
    >
      <Spinner size={size} />
      <div>
        <div className="text-sm font-medium text-white">{message}</div>
        {submessage ? <div className="mt-1 text-xs text-white/50">{submessage}</div> : null}
      </div>
      {progress != null || indeterminate ? (
        <div className="w-full max-w-xs">
          <ProgressBar
            value={progress ?? 0}
            indeterminate={indeterminate}
            label={indeterminate ? undefined : undefined}
          />
        </div>
      ) : null}
      {children}
    </div>
  )
}
