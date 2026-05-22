import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export function Card(props: HTMLAttributes<HTMLDivElement>) {
  const { className, ...rest } = props
  return (
    <div
      className={cn(
        'rounded-2xl border border-white/10 bg-white/5 shadow-soft backdrop-blur',
        'transition-all duration-300 ease-out',
        'hover:border-white/15 hover:bg-white/[0.07] hover:shadow-card',
        className,
      )}
      {...rest}
    />
  )
}

export function CardHeader(props: HTMLAttributes<HTMLDivElement>) {
  const { className, ...rest } = props
  return <div className={cn('px-5 pt-5', className)} {...rest} />
}

export function CardContent(props: HTMLAttributes<HTMLDivElement>) {
  const { className, ...rest } = props
  return <div className={cn('px-5 pb-5', className)} {...rest} />
}

