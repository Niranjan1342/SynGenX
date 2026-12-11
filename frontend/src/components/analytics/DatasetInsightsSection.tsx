import { Lightbulb } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../ui/Card'
import { Badge } from '../ui/Badge'
import { EmptyState } from '../EmptyState'
import { SkeletonChart } from '../ui/Skeleton'
import type { StructuredInsight } from '../../lib/types'

export function DatasetInsightsSection({
  loading,
  insights,
}: {
  loading: boolean
  insights?: StructuredInsight[]
}) {
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
          <Lightbulb className="h-4 w-4 text-[#355C85]" />
          Data-Driven Insights &amp; Recommendations
        </div>
        <div className="mt-1 text-sm text-[#667085]">
          Automated observations derived strictly from calculated dataset statistics, correlations, and synthetic validation
        </div>
      </CardHeader>
      <CardContent className="pt-4">
        {loading ? (
          <SkeletonChart height={180} />
        ) : !insights || insights.length === 0 ? (
          <EmptyState
            title="No insights available yet"
            description="Select a dataset to generate data-driven quality and modeling insights."
          />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {insights.map((item, idx) => (
              <div key={idx} className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-sm font-semibold text-[#263445]">{item.observation}</div>
                  <Badge
                    tone={
                      item.severity === 'critical'
                        ? 'danger'
                        : item.severity === 'warning'
                          ? 'warning'
                          : 'info'
                    }
                  >
                    {item.category}
                  </Badge>
                </div>
                <dl className="mt-3 space-y-1.5 text-xs">
                  <div>
                    <dt className="inline font-semibold text-[#667085]">Evidence: </dt>
                    <dd className="inline text-[#263445]">{item.evidence}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-[#667085]">Why it matters: </dt>
                    <dd className="inline text-[#263445]">{item.why_it_matters}</dd>
                  </div>
                  <div>
                    <dt className="inline font-semibold text-[#355C85]">Recommended action: </dt>
                    <dd className="inline text-[#263445]">{item.recommended_action}</dd>
                  </div>
                </dl>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
