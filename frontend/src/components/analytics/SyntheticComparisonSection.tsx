import { useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { GitCompare } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../ui/Card'
import { Badge } from '../ui/Badge'
import { Select } from '../ui/Select'
import { ChartContainer } from '../ChartContainer'
import { EmptyState } from '../EmptyState'
import { LoadingState } from '../LoadingState'
import { ErrorAlert } from '../ErrorAlert'
import { SkeletonChart } from '../ui/Skeleton'
import {
  axisTick,
  chartMargins,
  CHART_COLORS,
  tooltipLabelStyle,
  tooltipStyle,
} from '../../lib/chartTheme'
import type { ColumnComparisonRow, SyntheticValidation } from '../../lib/analyticsDerived'
import { histogramComparisonPoints } from '../../lib/analyticsDerived'

export function SyntheticComparisonSection(props: {
  loading: boolean
  synthLoading: boolean
  synthError: string | null
  validation: SyntheticValidation | null
  comparisons: ColumnComparisonRow[]
  realDistributions?: Record<string, { edges: number[]; counts: number[] }>
  syntheticDistributions?: Record<string, { edges: number[]; counts: number[] }> | null
  onRetrySynth?: () => void
}) {
  const {
    loading,
    synthLoading,
    synthError,
    validation,
    comparisons,
    realDistributions,
    syntheticDistributions,
    onRetrySynth,
  } = props

  const [histColumn, setHistColumn] = useState('')

  const numericCols = useMemo(() => comparisons.map((c) => c.column), [comparisons])

  const activeHistCol = histColumn || numericCols[0] || ''

  const meanChartData = useMemo(
    () =>
      comparisons
        .filter((c) => c.realMean != null || c.syntheticMean != null)
        .slice(0, 8)
        .map((c) => ({
          column: c.column,
          real: c.realMean ?? 0,
          synthetic: c.syntheticMean ?? 0,
        })),
    [comparisons],
  )

  const histPoints = useMemo(() => {
    if (!activeHistCol) return []
    return histogramComparisonPoints(
      realDistributions?.[activeHistCol],
      syntheticDistributions?.[activeHistCol] ?? undefined,
    )
  }, [activeHistCol, realDistributions, syntheticDistributions])

  const score = validation?.similarity_score
  const components = validation?.components

  const hasSynthetic = validation != null || comparisons.some((c) => c.syntheticMean != null)

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <GitCompare className="h-4 w-4 text-sky-300" />
              Real vs Synthetic Data Comparison
            </div>
            <div className="mt-1 text-sm text-white/55">
              Statistical alignment between original and generated data
            </div>
          </div>
          {score != null ? (
            <div className="rounded-2xl border border-sky-500/30 bg-sky-500/10 px-4 py-2 text-center">
              <div className="text-xs uppercase tracking-wide text-sky-200/80">Similarity score</div>
              <div className="text-2xl font-bold tabular-nums text-white">{score}%</div>
            </div>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-6 pt-4">
        {synthError ? (
          <ErrorAlert title="Synthetic comparison unavailable" message={synthError} onRetry={onRetrySynth} />
        ) : null}

        {synthLoading ? (
          <LoadingState
            message="Loading synthetic comparison…"
            submessage="Fetching validation metrics and synthetic dataset"
            indeterminate
          />
        ) : null}

        {loading ? (
          <SkeletonChart height={200} />
        ) : !hasSynthetic ? (
          <EmptyState
            icon={<GitCompare className="h-10 w-10" />}
            title="No synthetic data yet"
            description="Generate synthetic data on the Upload page to see real vs synthetic validation metrics."
            className="min-h-[200px]"
          />
        ) : (
          <>
            {components ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <ComparisonMetricCard
                  label="Distribution similarity"
                  value={components.numeric_distribution}
                  format="ratio"
                />
                <ComparisonMetricCard
                  label="Categorical alignment"
                  value={components.categorical_distribution}
                  format="ratio"
                />
                <ComparisonMetricCard
                  label="Correlation similarity"
                  value={components.correlation_similarity}
                  format="ratio"
                />
              </div>
            ) : null}

            {meanChartData.length > 0 ? (
              <div>
                <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-white/45">
                  Mean comparison (side-by-side)
                </div>
                <ChartContainer height={280}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={meanChartData} margin={chartMargins.default}>
                      <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                      <XAxis
                        dataKey="column"
                        tick={{ ...axisTick, fontSize: 10 }}
                        axisLine={false}
                        tickLine={false}
                        interval={0}
                        angle={-18}
                        textAnchor="end"
                        height={56}
                      />
                      <YAxis tick={axisTick} axisLine={false} tickLine={false} />
                      <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                      <Legend wrapperStyle={{ color: CHART_COLORS.muted, fontSize: 12 }} />
                      <Bar
                        dataKey="real"
                        name="Real"
                        fill={CHART_COLORS.primary}
                        radius={[6, 6, 0, 0]}
                        isAnimationActive
                        animationDuration={600}
                      />
                      <Bar
                        dataKey="synthetic"
                        name="Synthetic"
                        fill={CHART_COLORS.info}
                        radius={[6, 6, 0, 0]}
                        isAnimationActive
                        animationDuration={600}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartContainer>
              </div>
            ) : null}

            <div className="overflow-x-auto rounded-2xl border border-white/10">
              <table className="report-table w-full min-w-[640px]">
                <thead>
                  <tr className="bg-white/5 text-left text-xs font-semibold uppercase tracking-wide text-white/50">
                    <th className="px-4 py-3">Column</th>
                    <th className="px-4 py-3">Real mean</th>
                    <th className="px-4 py-3">Synthetic mean</th>
                    <th className="px-4 py-3">Real std</th>
                    <th className="px-4 py-3">Synthetic std</th>
                    <th className="px-4 py-3">Min / Max (real)</th>
                    <th className="px-4 py-3">Dist. sim.</th>
                  </tr>
                </thead>
                <tbody>
                  {comparisons.map((row) => (
                    <tr key={row.column} className="border-t border-white/10">
                      <th scope="row" className="px-4 py-3 font-medium text-white">
                        {row.column}
                      </th>
                      <td className="px-4 py-3 tabular-nums text-white/80">{fmt(row.realMean)}</td>
                      <td className="px-4 py-3 tabular-nums text-sky-200/90">{fmt(row.syntheticMean)}</td>
                      <td className="px-4 py-3 tabular-nums text-white/80">{fmt(row.realStd)}</td>
                      <td className="px-4 py-3 tabular-nums text-sky-200/90">{fmt(row.syntheticStd)}</td>
                      <td className="px-4 py-3 tabular-nums text-white/70">
                        {fmt(row.realMin)} / {fmt(row.realMax)}
                      </td>
                      <td className="px-4 py-3">
                        {row.distributionSim != null ? (
                          <Badge tone={row.distributionSim >= 85 ? 'success' : 'info'}>
                            {row.distributionSim.toFixed(0)}%
                          </Badge>
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {numericCols.length > 0 && realDistributions ? (
              <div>
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-white/45">
                    Histogram comparison
                  </div>
                  <Select
                    value={activeHistCol}
                    onChange={(e) => setHistColumn(e.target.value)}
                    className="w-full max-w-[220px]"
                  >
                    {numericCols.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </Select>
                </div>
                {histPoints.length > 0 ? (
                  <ChartContainer height={260}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={histPoints} margin={chartMargins.compact}>
                        <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                        <XAxis
                          dataKey="bin"
                          tick={{ ...axisTick, fontSize: 9 }}
                          axisLine={false}
                          tickLine={false}
                          interval={1}
                          angle={-25}
                          textAnchor="end"
                          height={52}
                        />
                        <YAxis tick={axisTick} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                        <Legend wrapperStyle={{ color: CHART_COLORS.muted, fontSize: 12 }} />
                        <Bar dataKey="real" name="Real" fill={CHART_COLORS.primary} radius={[4, 4, 0, 0]} />
                        <Bar dataKey="synthetic" name="Synthetic" fill={CHART_COLORS.info} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartContainer>
                ) : (
                  <p className="text-sm text-white/50">
                    Histogram bins unavailable for this column. Generate synthetic data to enable full
                    distribution overlays.
                  </p>
                )}
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}

function ComparisonMetricCard(props: {
  label: string
  value?: number
  format: 'ratio' | 'percent'
}) {
  const v = props.value
  const display =
    v == null
      ? '—'
      : props.format === 'ratio'
        ? `${(v * 100).toFixed(0)}%`
        : `${v}%`
  return (
    <div className="rounded-2xl border border-white/10 bg-black/10 px-4 py-4 text-center">
      <div className="text-xs text-white/50">{props.label}</div>
      <div className="mt-2 text-xl font-semibold tabular-nums text-white">{display}</div>
    </div>
  )
}

function fmt(n: number | null) {
  if (n == null || !Number.isFinite(n)) return '—'
  if (Math.abs(n) >= 1000) return n.toLocaleString(undefined, { maximumFractionDigits: 0 })
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 })
}
