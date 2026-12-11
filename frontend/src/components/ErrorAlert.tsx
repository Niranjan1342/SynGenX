import { AlertCircle, RotateCcw } from 'lucide-react'
import { Button } from './ui/Button'
import { cn } from '../lib/utils'

export function ErrorAlert(props: {
  title?: string
  message: string
  onRetry?: () => void
  retryLabel?: string
  className?: string
}) {
  const { title = 'Something went wrong', message, onRetry, retryLabel = 'Try again', className } = props
  return (
    <div
      className={cn(
        'animate-fade-in rounded-2xl border border-[#B54747]/35 bg-[#B54747]/10 px-4 py-4',
        className,
      )}
      role="alert"
    >
      <div className="flex gap-3">
        <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[#B54747]" aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-[#8E3535]">{title}</div>
          <div className="mt-1 text-sm leading-relaxed text-[#7F2D2D]">{message}</div>
          {onRetry ? (
            <Button type="button" variant="secondary" size="sm" className="mt-3" onClick={onRetry}>
              <RotateCcw className="h-4 w-4" />
              {retryLabel}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
