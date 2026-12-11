import { Database, Layers, FileWarning, Copy, HardDrive, Award } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../ui/Card'
import { Badge } from '../ui/Badge'
import { SkeletonChart } from '../ui/Skeleton'
import { EmptyState } from '../EmptyState'
import type { ComprehensiveAnalyticsResponse } from '../../lib/types'

export function DatasetOverviewSection({
  loading,
  overview,
  dataSource,
}: {
  loading: boolean
  overview?: ComprehensiveAnalyticsResponse['overview']
  dataSource: 'real' | 'synthetic'
}) {
  if (loading) {
    return (
      <Card>
        <CardHeader>
          <div className="text-sm font-semibold text-[#263445]">Dataset Overview</div>
        </CardHeader>
        <CardContent>
          <SkeletonChart height={160} />
        </CardContent>
      </Card>
    )
  }

  if (!overview) {
    return (
      <Card>
        <CardContent className="pt-6">
          <EmptyState
            icon={<Database className="h-10 w-10" />}
            title="No dataset selected"
            description="Upload or select a dataset to inspect its overview, column types, and quality metrics."
          />
        </CardContent>
      </Card>
    )
  }

  const tc = overview.type_counts ?? {}
  const typePills: Array<{ label: string; count: number }> = [
    { label: 'Numerical', count: tc.numerical ?? 0 },
    { label: 'Categorical', count: tc.categorical ?? 0 },
    { label: 'Free-form Text', count: tc.text ?? 0 },
    { label: 'Boolean', count: tc.boolean ?? 0 },
    { label: 'Datetime', count: tc.datetime ?? 0 },
    { label: 'Identifier', count: tc.identifier ?? 0 },
  ]

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
              <Database className="h-4 w-4 text-[#355C85]" />
              Dataset Overview
            </div>
            <div className="mt-1 text-sm text-[#667085]">
              Active dataset: <span className="font-medium text-[#263445]">{overview.dataset_name}</span>
              {' · '}
              Source: <span className="font-medium capitalize text-[#263445]">{dataSource}</span>
            </div>
          </div>
          {overview.quality_score != null ? (
            <div className="rounded-xl border border-[#355C85]/25 bg-[#EAF0F6] px-4 py-2 text-center">
              <div className="text-[11px] font-medium uppercase tracking-wide text-[#355C85]">Quality Score</div>
              <div className="text-xl font-bold tabular-nums text-[#263445]">{overview.quality_score}/100</div>
            </div>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-5 pt-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <KpiTile icon={<Layers className="h-4 w-4 text-[#355C85]" />} label="Total Rows" value={overview.rows.toLocaleString()} />
          <KpiTile icon={<Database className="h-4 w-4 text-[#355C85]" />} label="Total Columns" value={String(overview.columns)} />
          <KpiTile
            icon={<FileWarning className="h-4 w-4 text-[#A66A1F]" />}
            label="Missing Values"
            value={`${overview.missing_values_total.toLocaleString()} (${overview.missing_pct}%)`}
          />
          <KpiTile
            icon={<Copy className="h-4 w-4 text-[#667085]" />}
            label="Duplicate Rows"
            value={`${overview.duplicate_rows.toLocaleString()} (${overview.duplicate_pct}%)`}
          />
          <KpiTile
            icon={<HardDrive className="h-4 w-4 text-[#3F7D5A]" />}
            label="Memory Usage"
            value={`${overview.memory_mb.toFixed(2)} MB`}
          />
        </div>

        <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/50 p-3.5">
          <div className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
            <Award className="h-3.5 w-3.5 text-[#355C85]" />
            Detected Feature Types
          </div>
          <div className="flex flex-wrap gap-2">
            {typePills.map((t) => (
              <Badge key={t.label} tone={t.count > 0 ? 'info' : 'neutral'}>
                {t.label}: {t.count}
              </Badge>
            ))}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function KpiTile({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/50 p-3.5">
      <div className="flex items-center justify-between text-xs text-[#667085]">
        <span>{label}</span>
        {icon}
      </div>
      <div className="mt-1.5 text-lg font-semibold tabular-nums text-[#263445]">{value}</div>
    </div>
  )
}
