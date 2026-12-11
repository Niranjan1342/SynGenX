import { useState } from 'react'
import { BarChart3 } from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardContent, CardHeader } from '../ui/Card'
import { Badge } from '../ui/Badge'
import { Select } from '../ui/Select'
import { ChartContainer } from '../ChartContainer'
import { EmptyState } from '../EmptyState'
import { SkeletonChart } from '../ui/Skeleton'
import { axisTick, chartMargins, CHART_COLORS, tooltipLabelStyle, tooltipStyle } from '../../lib/chartTheme'
import type { ComprehensiveAnalyticsResponse } from '../../lib/types'

export function DistributionExplorerSection({
  loading,
  explorer,
  featureTypeFilter,
  onFeatureTypeFilterChange,
  onSelectColumn,
  dateStart,
  dateEnd,
  onDateRangeChange,
}: {
  loading: boolean
  explorer?: ComprehensiveAnalyticsResponse['distribution_explorer']
  featureTypeFilter: string
  onFeatureTypeFilterChange: (ft: string) => void
  onSelectColumn: (col: string) => void
  dateStart: string
  dateEnd: string
  onDateRangeChange: (start: string, end: string) => void
}) {
  const [numericChartMode, setNumericChartMode] = useState<'histogram' | 'kde'>('histogram')

  const detail = explorer?.detail
  const columns = explorer?.columns ?? []

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
              <BarChart3 className="h-4 w-4 text-[#355C85]" />
              Statistical Distribution Explorer
            </div>
            <div className="mt-1 text-sm text-[#667085]">
              Automatic feature-type visualization for numerical, categorical, text, boolean, and datetime columns
            </div>
          </div>
          {detail ? (
            <Badge tone="info">
              {detail.feature_type} · {explorer?.data_source === 'synthetic' ? 'Synthetic' : 'Real'}
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-5 pt-4">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-[#667085]">Feature Type Filter</label>
            <Select
              value={featureTypeFilter}
              onChange={(e) => onFeatureTypeFilterChange(e.target.value)}
            >
              <option value="all">All Feature Types</option>
              <option value="numerical">Numerical</option>
              <option value="categorical">Categorical</option>
              <option value="text">Free-form Text</option>
              <option value="boolean">Boolean</option>
              <option value="datetime">Datetime</option>
              <option value="identifier">Identifier</option>
            </Select>
          </div>

          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-[#667085]">Select Column</label>
            <Select
              value={explorer?.selected_column ?? ''}
              onChange={(e) => onSelectColumn(e.target.value)}
              disabled={columns.length === 0}
            >
              {columns.length === 0 ? (
                <option value="">No matching columns</option>
              ) : (
                columns.map((c) => (
                  <option key={c.name} value={c.name}>
                    {c.name} ({c.type})
                  </option>
                ))
              )}
            </Select>
          </div>

          {detail?.feature_type === 'numerical' && detail.numeric ? (
            <div>
              <label className="mb-1 block text-xs font-medium text-[#667085]">Chart View</label>
              <Select
                value={numericChartMode}
                onChange={(e) => setNumericChartMode(e.target.value as 'histogram' | 'kde')}
              >
                <option value="histogram">Histogram</option>
                <option value="kde" disabled={!detail.numeric.kde.length}>
                  Density Curve (KDE)
                </option>
              </Select>
            </div>
          ) : null}
        </div>

        {detail?.feature_type === 'datetime' ? (
          <div className="grid gap-3 rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#667085]">Date Start</label>
              <input
                type="date"
                value={dateStart}
                onChange={(e) => onDateRangeChange(e.target.value, dateEnd)}
                className="w-full rounded-lg border border-[#D5DCE5] bg-[#F7F8FA] px-2.5 py-1.5 text-sm text-[#263445]"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#667085]">Date End</label>
              <input
                type="date"
                value={dateEnd}
                onChange={(e) => onDateRangeChange(dateStart, e.target.value)}
                className="w-full rounded-lg border border-[#D5DCE5] bg-[#F7F8FA] px-2.5 py-1.5 text-sm text-[#263445]"
              />
            </div>
            <div className="flex items-end">
              {(dateStart || dateEnd) ? (
                <button
                  type="button"
                  onClick={() => onDateRangeChange('', '')}
                  className="rounded-lg border border-[#D5DCE5] bg-[#F7F8FA] px-3 py-1.5 text-xs font-medium text-[#355C85] hover:bg-[#EAF0F6]"
                >
                  Clear Date Filter
                </button>
              ) : (
                <div className="text-xs text-[#667085]">Filter rows by datetime range</div>
              )}
            </div>
          </div>
        ) : null}

        {loading ? (
          <SkeletonChart height={260} />
        ) : !detail || detail.empty ? (
          <EmptyState
            title="No distribution data available"
            description="Selected column has no valid non-missing values to visualize."
          />
        ) : detail.feature_type === 'numerical' && detail.numeric ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              <StatChip label="Mean" value={String(detail.numeric.stats.mean)} />
              <StatChip label="Median" value={String(detail.numeric.stats.median)} />
              <StatChip label="Std Dev" value={String(detail.numeric.stats.std)} />
              <StatChip label="Q25 / Q75" value={`${detail.numeric.stats.q25} / ${detail.numeric.stats.q75}`} />
              <StatChip label="Min / Max" value={`${detail.numeric.stats.min} / ${detail.numeric.stats.max}`} />
              <StatChip
                label="IQR Outliers"
                value={`${detail.numeric.stats.outliers_count} (${detail.numeric.stats.outlier_pct}%)`}
              />
            </div>

            {numericChartMode === 'kde' && detail.numeric.kde.length > 0 ? (
              <ChartContainer height={260}>
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={detail.numeric.kde} margin={chartMargins.default}>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="x" tick={axisTick} />
                    <YAxis tick={axisTick} />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                    <Area
                      type="monotone"
                      dataKey="density"
                      name="Density"
                      stroke={CHART_COLORS.primary}
                      fill={CHART_COLORS.primary}
                      fillOpacity={0.2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </ChartContainer>
            ) : (
              <ChartContainer height={260}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={detail.numeric.histogram} margin={chartMargins.default}>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ ...axisTick, fontSize: 10 }} interval="preserveStartEnd" />
                    <YAxis tick={axisTick} />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                    <Bar dataKey="count" name="Frequency" fill={CHART_COLORS.primary} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartContainer>
            )}

            {/* Box-plot visual summary bar */}
            <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3 text-xs text-[#667085]">
              <span className="font-semibold text-[#263445]">Box-Plot Summary:</span>{' '}
              Min = <strong className="text-[#263445]">{detail.numeric.stats.min}</strong> · Q25 ={' '}
              <strong className="text-[#263445]">{detail.numeric.stats.q25}</strong> · Median ={' '}
              <strong className="text-[#263445]">{detail.numeric.stats.median}</strong> · Q75 ={' '}
              <strong className="text-[#263445]">{detail.numeric.stats.q75}</strong> · Max ={' '}
              <strong className="text-[#263445]">{detail.numeric.stats.max}</strong> · IQR ={' '}
              <strong className="text-[#263445]">{detail.numeric.stats.iqr}</strong>
            </div>
          </div>
        ) : detail.categorical ? (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3 text-xs text-[#667085]">
              <span>Unique categories: <strong className="text-[#263445]">{detail.categorical.n_unique}</strong></span>
              <span>Missing: <strong className="text-[#263445]">{detail.missing_count} ({detail.missing_pct}%)</strong></span>
              <span>Rare categories (&le;2%): <strong className="text-[#263445]">{detail.categorical.rare_categories.length}</strong></span>
            </div>
            <ChartContainer height={260}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={detail.categorical.top_categories} margin={chartMargins.default}>
                  <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="value" tick={{ ...axisTick, fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={50} />
                  <YAxis tick={axisTick} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    labelStyle={tooltipLabelStyle}
                    formatter={(v: unknown, _n: unknown, p: { payload?: { pct?: number } }) => [
                      `${v} (${p?.payload?.pct ?? 0}%)`,
                      'Count',
                    ]}
                  />
                  <Bar dataKey="count" name="Frequency" fill={CHART_COLORS.primary} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartContainer>
          </div>
        ) : detail.text ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-4">
              <StatChip label="Avg Length (chars)" value={String(detail.text.avg_length)} />
              <StatChip label="Min / Max Length" value={`${detail.text.min_length} / ${detail.text.max_length}`} />
              <StatChip label="Empty Text" value={`${detail.text.empty_count} (${detail.text.empty_pct}%)`} />
              <StatChip label="Top Terms Found" value={String(detail.text.top_terms.length)} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <ChartContainer height={230}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={detail.text.length_histogram} margin={chartMargins.default}>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ ...axisTick, fontSize: 10 }} />
                    <YAxis tick={axisTick} />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                    <Bar dataKey="count" name="Texts" fill={CHART_COLORS.primary} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartContainer>
              <ChartContainer height={230}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={detail.text.top_terms.slice(0, 10)} layout="vertical" margin={chartMargins.verticalBar}>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" horizontal={false} />
                    <XAxis type="number" tick={axisTick} />
                    <YAxis type="category" dataKey="term" width={90} tick={{ fill: '#263445', fontSize: 11 }} />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                    <Bar dataKey="count" name="Occurrences" fill={CHART_COLORS.info} radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartContainer>
            </div>
          </div>
        ) : detail.datetime ? (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <StatChip label="Earliest" value={detail.datetime.min_date.slice(0, 19)} />
              <StatChip label="Latest" value={detail.datetime.max_date.slice(0, 19)} />
              <StatChip label="Valid Timestamps" value={detail.datetime.valid_count.toLocaleString()} />
            </div>
            <div className="grid gap-4 lg:grid-cols-2">
              <ChartContainer height={230}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={detail.datetime.timeline} margin={chartMargins.default}>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="period" tick={{ ...axisTick, fontSize: 10 }} />
                    <YAxis tick={axisTick} />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                    <Bar dataKey="count" name="Records" fill={CHART_COLORS.primary} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartContainer>
              <ChartContainer height={230}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={detail.datetime.by_weekday} margin={chartMargins.default}>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="day" tick={{ ...axisTick, fontSize: 10 }} />
                    <YAxis tick={axisTick} />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                    <Bar dataKey="count" name="Records" fill={CHART_COLORS.success} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartContainer>
            </div>
          </div>
        ) : null}
      </CardContent>
    </Card>
  )
}

function StatChip({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/50 px-3 py-2">
      <div className="text-[11px] uppercase tracking-wide text-[#667085]">{label}</div>
      <div className="mt-0.5 text-sm font-semibold tabular-nums text-[#263445]">{value}</div>
    </div>
  )
}
