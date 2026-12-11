import { ShieldAlert, CheckCircle2 } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardContent, CardHeader } from '../ui/Card'
import { Badge } from '../ui/Badge'
import { ChartContainer } from '../ChartContainer'
import { EmptyState } from '../EmptyState'
import { SkeletonChart } from '../ui/Skeleton'
import { axisTick, chartMargins, CHART_COLORS, tooltipLabelStyle, tooltipStyle } from '../../lib/chartTheme'
import type { ComprehensiveAnalyticsResponse } from '../../lib/types'

const TYPE_COLORS = ['#355C85', '#3F7D5A', '#A66A1F', '#4B77A3', '#667085', '#B54747']

export function DataQualitySection({
  loading,
  quality,
}: {
  loading: boolean
  quality?: ComprehensiveAnalyticsResponse['quality_analysis']
}) {
  if (loading) {
    return (
      <Card>
        <CardHeader>
          <div className="text-sm font-semibold text-[#263445]">Data Quality Analysis</div>
        </CardHeader>
        <CardContent>
          <SkeletonChart height={260} />
        </CardContent>
      </Card>
    )
  }

  if (!quality) return null

  const missingData = quality.missing_by_column.filter((m) => m.missing_count > 0).slice(0, 12)
  const completenessData = quality.completeness_by_column.slice(0, 14)
  const dupData = [
    { name: 'Unique Rows', value: quality.duplicate_summary.unique_rows, fill: CHART_COLORS.success },
    { name: 'Duplicate Rows', value: quality.duplicate_summary.duplicate_rows, fill: CHART_COLORS.warning },
  ]
  const outlierData = quality.outlier_distribution.slice(0, 12)
  const typeDist = quality.data_type_distribution

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
              <ShieldAlert className="h-4 w-4 text-[#355C85]" />
              Data Quality &amp; Anomaly Diagnostics
            </div>
            <div className="mt-1 text-sm text-[#667085]">
              Completeness, duplicate records, IQR outlier rates, constant/high-cardinality checks, and remediation steps
            </div>
          </div>
          <Badge tone={quality.issues.length === 0 ? 'success' : 'warning'}>
            {quality.issues.length} Finding{quality.issues.length === 1 ? '' : 's'}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-6 pt-4">
        <div className="grid gap-5 lg:grid-cols-2">
          {/* Missing Values by Column */}
          <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Missing Values by Column
            </div>
            {missingData.length === 0 ? (
              <div className="flex h-[200px] items-center justify-center text-sm text-[#3F7D5A]">
                <CheckCircle2 className="mr-2 h-4 w-4" /> Zero missing values detected across all columns.
              </div>
            ) : (
              <ChartContainer height={220}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={missingData} margin={chartMargins.default}>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="column" tick={{ ...axisTick, fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={45} />
                    <YAxis tick={axisTick} />
                    <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                    <Bar dataKey="missing_count" name="Missing Rows" fill={CHART_COLORS.warning} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartContainer>
            )}
          </div>

          {/* Column Completeness Percentage */}
          <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Column Completeness (%)
            </div>
            <ChartContainer height={220}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={completenessData} margin={chartMargins.default}>
                  <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                  <XAxis dataKey="column" tick={{ ...axisTick, fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={45} />
                  <YAxis domain={[0, 100]} tick={axisTick} tickFormatter={(v) => `${v}%`} />
                  <Tooltip
                    contentStyle={tooltipStyle}
                    labelStyle={tooltipLabelStyle}
                    formatter={(v: unknown) => [`${v}%`, 'Completeness']}
                  />
                  <Bar dataKey="completeness_pct" name="Completeness %" fill={CHART_COLORS.primary} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </ChartContainer>
          </div>

          {/* Duplicate vs Unique Records + Data Type Distribution */}
          <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Duplicate vs Unique Records &amp; Type Breakdown
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="h-[190px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={dupData} dataKey="value" nameKey="name" innerRadius={42} outerRadius={68} paddingAngle={2}>
                      {dupData.map((d) => (
                        <Cell key={d.name} fill={d.fill} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
              <div className="h-[190px]">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={typeDist} dataKey="count" nameKey="type" innerRadius={42} outerRadius={68} paddingAngle={2}>
                      {typeDist.map((t, i) => (
                        <Cell key={t.type} fill={TYPE_COLORS[i % TYPE_COLORS.length]} />
                      ))}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap justify-between gap-2 text-xs text-[#667085]">
              <span>
                Unique: <strong className="text-[#263445]">{quality.duplicate_summary.unique_pct}%</strong> · Duplicates:{' '}
                <strong className="text-[#263445]">{quality.duplicate_summary.duplicate_pct}%</strong>
              </span>
              <span>
                Constant cols: <strong className="text-[#263445]">{quality.constant_columns.length}</strong> · High-card cols:{' '}
                <strong className="text-[#263445]">{quality.high_cardinality_columns.length}</strong>
              </span>
            </div>
          </div>

          {/* Numerical Outlier Distribution */}
          <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#667085]">
              Numerical Outlier Rate (% outside 1.5×IQR)
            </div>
            {outlierData.length === 0 ? (
              <EmptyState title="No numerical columns" description="No numerical columns with enough rows for IQR outlier analysis." className="min-h-[190px]" />
            ) : (
              <ChartContainer height={210}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={outlierData} margin={chartMargins.default}>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="column" tick={{ ...axisTick, fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={45} />
                    <YAxis tick={axisTick} tickFormatter={(v) => `${v}%`} />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      labelStyle={tooltipLabelStyle}
                      formatter={(v: unknown) => [`${v}%`, 'Outlier Rate']}
                    />
                    <Bar dataKey="outlier_pct" name="Outlier %" fill={CHART_COLORS.info} radius={[6, 6, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </ChartContainer>
            )}
          </div>
        </div>

        {/* Detected Issues & Anomalies Table */}
        <div>
          <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
            Detected Issues &amp; Statistical Anomalies
          </div>
          {quality.issues.length === 0 ? (
            <div className="rounded-xl border border-[#3F7D5A]/30 bg-[#3F7D5A]/10 p-4 text-sm text-[#263445]">
              No significant data quality issues or anomalies detected.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-[#D5DCE5]">
              <table className="w-full text-left text-sm">
                <thead className="bg-[#E9EDF2] text-xs uppercase text-[#667085]">
                  <tr>
                    <th className="px-3 py-2.5">Issue</th>
                    <th className="px-3 py-2.5">Category</th>
                    <th className="px-3 py-2.5">Column</th>
                    <th className="px-3 py-2.5 text-right">Affected Rows</th>
                    <th className="px-3 py-2.5 text-right">%</th>
                    <th className="px-3 py-2.5">Severity</th>
                    <th className="px-3 py-2.5">Suggested Solution</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#D5DCE5] bg-[#F7F8FA]">
                  {quality.issues.map((issue, idx) => (
                    <tr key={`${issue.issue_name}-${issue.column}-${idx}`}>
                      <td className="px-3 py-2.5 font-medium text-[#263445]">{issue.issue_name}</td>
                      <td className="px-3 py-2.5">
                        <Badge tone={issue.category === 'anomaly' ? 'info' : 'neutral'}>
                          {issue.category === 'anomaly' ? 'Statistical Anomaly' : 'Quality Issue'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-[#263445]">{issue.column}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#263445]">
                        {issue.affected_rows.toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-[#263445]">{issue.affected_pct}%</td>
                      <td className="px-3 py-2.5">
                        <Badge
                          tone={
                            issue.severity === 'high' ? 'danger' : issue.severity === 'medium' ? 'warning' : 'neutral'
                          }
                        >
                          {issue.severity}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-[#667085]">{issue.suggested_solution}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
