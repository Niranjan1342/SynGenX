import type { HTMLAttributes } from 'react'
import { cn } from '../../lib/utils'

export function Card(props: HTMLAttributes<HTMLDivElement>) {
  const { className, ...rest } = props
  return (
    <div
      className={cn(
        'rounded-2xl border border-[#D5DCE5] bg-[#F7F8FA] shadow-soft',
        'transition-colors duration-200 ease-out',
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
