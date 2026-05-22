import type { ReactNode } from 'react'
import { cn } from '../lib/utils'

export function ChartContainer(props: {
  children: ReactNode
  height?: number | string
  className?: string
  minHeight?: number
}) {
  const { children, height = 280, className, minHeight } = props
  return (
    <div
      className={cn('animate-chart-in w-full min-w-0', className)}
      style={{ height: typeof height === 'number' ? height : height, minHeight }}
    >
      {children}
    </div>
  )
}
