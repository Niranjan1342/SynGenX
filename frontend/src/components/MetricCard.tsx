import type { ReactNode } from 'react'
import { Card, CardContent } from './ui/Card'

export function MetricCard(props: {
  label: string
  value: string
  hint?: string
  icon?: ReactNode
}) {
  const { label, value, hint, icon } = props
  return (
    <Card className="hover:-translate-y-0.5">
      <CardContent className="flex items-start justify-between gap-4 pt-5">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-white/50">{label}</div>
          <div className="mt-2 text-2xl font-semibold text-white">{value}</div>
          {hint ? <div className="mt-1 text-sm text-white/55">{hint}</div> : null}
        </div>
        {icon ? (
          <div className="grid h-10 w-10 place-items-center rounded-2xl bg-white/5 text-white/70 ring-1 ring-white/10">
            {icon}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

