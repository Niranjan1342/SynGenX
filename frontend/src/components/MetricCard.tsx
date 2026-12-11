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
    <Card>
      <CardContent className="flex items-start justify-between gap-4 pt-5">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">{label}</div>
          <div className="mt-2 text-2xl font-semibold text-[#263445]">{value}</div>
          {hint ? <div className="mt-1 text-sm text-[#667085]">{hint}</div> : null}
        </div>
        {icon ? (
          <div className="grid h-10 w-10 place-items-center rounded-xl border border-[#D5DCE5] bg-[#EAF0F6] text-[#355C85]">
            {icon}
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}
