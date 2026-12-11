import { useMemo, useState } from 'react'
import {
  Area,
  AreaChart,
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
import { SkeletonChart } from '../ui/Skeleton'
import {
  axisTick,
  chartMargins,
  CHART_COLORS,
  tooltipLabelStyle,
  tooltipStyle,
} from '../../lib/chartTheme'
import type { ComprehensiveAnalyticsResponse } from '../../lib/types'

export function SyntheticComparisonSection(props: {
  loading: boolean
  realVsSynth?: ComprehensiveAnalyticsResponse['real_vs_synthetic']
}) {
  const { loading, realVsSynth } = props

  const [selectedNumCol, setSelectedNumCol] = useState('')
  const [selectedCatCol, setSelectedCatCol] = useState('')
  const [numChartMode, setNumChartMode] = useState<'histogram' | 'kde'>('histogram')

  const numComps = realVsSynth?.numeric_comparisons ?? []
  const catComps = realVsSynth?.categorical_comparisons ?? []
  const validation = realVsSynth?.validation

  const activeNum = useMemo(
    () => numComps.find((c) => c.column === selectedNumCol) ?? numComps[0] ?? null,
    [numComps, selectedNumCol],
  )

  const activeCat = useMemo(
    () => catComps.find((c) => c.column === selectedCatCol) ?? catComps[0] ?? null,
    [catComps, selectedCatCol],
  )

  const meanChartData = useMemo(
    () =>
      numComps.slice(0, 8).map((c) => ({
        column: c.column,
        real: c.real.mean,
        synthetic: c.synthetic.mean,
      })),
    [numComps],
  )

  const score = validation?.similarity_score
  const components = validation?.components

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
              <GitCompare className="h-4 w-4 text-[#355C85]" />
              Real vs Synthetic Data Comparison
            </div>
            <div className="mt-1 text-sm text-[#667085]">
              Overlapping distributions, KDE density curves, KS &amp; Wasserstein distances, and categorical Jensen-Shannon divergence
            </div>
          </div>
          {score != null ? (
            <div className="rounded-2xl border border-[#355C85]/25 bg-[#EAF0F6] px-4 py-2 text-center">
              <div className="text-xs uppercase tracking-wide text-[#355C85]">Similarity score</div>
              <div className="text-2xl font-bold tabular-nums text-[#263445]">{score}%</div>
            </div>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-6 pt-4">
        {loading ? (
          <SkeletonChart height={240} />
        ) : !realVsSynth?.available ? (
          <EmptyState
            icon={<GitCompare className="h-10 w-10" />}
            title="No synthetic data generated yet"
            description="Generate a synthetic dataset on the Synthetic Generator page to unlock real vs synthetic statistical comparisons."
            className="min-h-[200px]"
          />
        ) : (
          <>
            {components ? (
              <div className="grid gap-3 sm:grid-cols-3">
                <RatioCard label="Numeric Distribution Alignment" value={components.numeric_distribution} />
                <RatioCard label="Categorical Alignment" value={components.categorical_distribution} />
                <RatioCard label="Correlation Similarity" value={components.correlation_similarity} />
              </div>
            ) : null}

            {/* Numerical Comparison */}
            {numComps.length > 0 && activeNum ? (
              <div className="space-y-4 rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
                    A. Numerical Distribution Comparison
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Select
                      value={activeNum.column}
                      onChange={(e) => setSelectedNumCol(e.target.value)}
                      className="w-48"
                    >
                      {numComps.map((c) => (
                        <option key={c.column} value={c.column}>
                          {c.column}
                        </option>
                      ))}
                    </Select>
                    <Select
                      value={numChartMode}
                      onChange={(e) => setNumChartMode(e.target.value as 'histogram' | 'kde')}
                      className="w-44"
                    >
                      <option value="histogram">Overlapping Histogram</option>
                      <option value="kde" disabled={!activeNum.kde.length}>
                        KDE Density Overlay
                      </option>
                    </Select>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Badge tone="info">KS Statistic: {activeNum.ks_stat}</Badge>
                  <Badge tone="neutral">KS p-value: {activeNum.ks_pvalue}</Badge>
                  <Badge tone="info">Wasserstein: {activeNum.wasserstein_distance}</Badge>
                  <Badge tone={activeNum.distribution_similarity_pct >= 75 ? 'success' : 'warning'}>
                    Similarity: {activeNum.distribution_similarity_pct}%
                  </Badge>
                </div>

                {numChartMode === 'kde' && activeNum.kde.length > 0 ? (
                  <ChartContainer height={250}>
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={activeNum.kde} margin={chartMargins.default}>
                        <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                        <XAxis dataKey="x" tick={axisTick} />
                        <YAxis tick={axisTick} />
                        <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                        <Legend />
                        <Area
                          type="monotone"
                          dataKey="real_density"
                          name="Real KDE"
                          stroke={CHART_COLORS.primary}
                          fill={CHART_COLORS.primary}
                          fillOpacity={0.18}
                        />
                        <Area
                          type="monotone"
                          dataKey="synthetic_density"
                          name="Synthetic KDE"
                          stroke={CHART_COLORS.success}
                          fill={CHART_COLORS.success}
                          fillOpacity={0.18}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </ChartContainer>
                ) : (
                  <ChartContainer height={250}>
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={activeNum.histogram} margin={chartMargins.default}>
                        <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                        <XAxis dataKey="label" tick={{ ...axisTick, fontSize: 10 }} interval="preserveStartEnd" />
                        <YAxis tick={axisTick} tickFormatter={(v) => `${v}%`} />
                        <Tooltip
                          contentStyle={tooltipStyle}
                          labelStyle={tooltipLabelStyle}
                          formatter={(v: unknown) => [`${v}%`, 'Share']}
                        />
                        <Legend />
                        <Bar dataKey="real_pct" name="Real %" fill={CHART_COLORS.primary} radius={[4, 4, 0, 0]} />
                        <Bar dataKey="synthetic_pct" name="Synthetic %" fill={CHART_COLORS.success} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </ChartContainer>
                )}

                {/* Box-plot & moment comparison table */}
                <div className="overflow-x-auto rounded-xl border border-[#D5DCE5] bg-[#F7F8FA]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#E9EDF2] uppercase text-[#667085]">
                      <tr>
                        <th className="px-3 py-2">Source</th>
                        <th className="px-3 py-2 text-right">Mean</th>
                        <th className="px-3 py-2 text-right">Median</th>
                        <th className="px-3 py-2 text-right">Std</th>
                        <th className="px-3 py-2 text-right">Min</th>
                        <th className="px-3 py-2 text-right">Q25</th>
                        <th className="px-3 py-2 text-right">Q75</th>
                        <th className="px-3 py-2 text-right">Max</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D5DCE5] tabular-nums text-[#263445]">
                      <tr>
                        <td className="px-3 py-2 font-semibold">Real</td>
                        <td className="px-3 py-2 text-right">{activeNum.real.mean}</td>
                        <td className="px-3 py-2 text-right">{activeNum.real.median}</td>
                        <td className="px-3 py-2 text-right">{activeNum.real.std}</td>
                        <td className="px-3 py-2 text-right">{activeNum.real.min}</td>
                        <td className="px-3 py-2 text-right">{activeNum.real.q25}</td>
                        <td className="px-3 py-2 text-right">{activeNum.real.q75}</td>
                        <td className="px-3 py-2 text-right">{activeNum.real.max}</td>
                      </tr>
                      <tr>
                        <td className="px-3 py-2 font-semibold text-[#3F7D5A]">Synthetic</td>
                        <td className="px-3 py-2 text-right">{activeNum.synthetic.mean}</td>
                        <td className="px-3 py-2 text-right">{activeNum.synthetic.median}</td>
                        <td className="px-3 py-2 text-right">{activeNum.synthetic.std}</td>
                        <td className="px-3 py-2 text-right">{activeNum.synthetic.min}</td>
                        <td className="px-3 py-2 text-right">{activeNum.synthetic.q25}</td>
                        <td className="px-3 py-2 text-right">{activeNum.synthetic.q75}</td>
                        <td className="px-3 py-2 text-right">{activeNum.synthetic.max}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                {meanChartData.length > 1 ? (
                  <div>
                    <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
                      Mean Comparison Across Numerical Columns
                    </div>
                    <ChartContainer height={220}>
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={meanChartData} margin={chartMargins.default}>
                          <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                          <XAxis dataKey="column" tick={{ ...axisTick, fontSize: 10 }} />
                          <YAxis tick={axisTick} />
                          <Tooltip contentStyle={tooltipStyle} labelStyle={tooltipLabelStyle} />
                          <Legend />
                          <Bar dataKey="real" name="Real Mean" fill={CHART_COLORS.primary} radius={[4, 4, 0, 0]} />
                          <Bar dataKey="synthetic" name="Synthetic Mean" fill={CHART_COLORS.success} radius={[4, 4, 0, 0]} />
                        </BarChart>
                      </ResponsiveContainer>
                    </ChartContainer>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Categorical Comparison */}
            {catComps.length > 0 && activeCat ? (
              <div className="space-y-4 rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
                    B. Categorical Distribution Comparison
                  </div>
                  <Select
                    value={activeCat.column}
                    onChange={(e) => setSelectedCatCol(e.target.value)}
                    className="w-52"
                  >
                    {catComps.map((c) => (
                      <option key={c.column} value={c.column}>
                        {c.column}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex flex-wrap gap-2">
                  <Badge tone="info">Jensen-Shannon Divergence: {activeCat.js_divergence}</Badge>
                  <Badge tone="neutral">
                    Unique (Real / Synth): {activeCat.real_unique} / {activeCat.synthetic_unique}
                  </Badge>
                  {activeCat.missing_in_synthetic.length > 0 ? (
                    <Badge tone="warning">
                      Missing in Synth: {activeCat.missing_in_synthetic.length}
                    </Badge>
                  ) : null}
                  {activeCat.new_in_synthetic.length > 0 ? (
                    <Badge tone="warning">New in Synth: {activeCat.new_in_synthetic.length}</Badge>
                  ) : null}
                </div>

                <ChartContainer height={240}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={activeCat.bars} margin={chartMargins.default}>
                      <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                      <XAxis dataKey="category" tick={{ ...axisTick, fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={45} />
                      <YAxis tick={axisTick} tickFormatter={(v) => `${v}%`} />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        labelStyle={tooltipLabelStyle}
                        formatter={(v: unknown) => [`${v}%`, 'Share']}
                      />
                      <Legend />
                      <Bar dataKey="real_pct" name="Real %" fill={CHART_COLORS.primary} radius={[4, 4, 0, 0]} />
                      <Bar dataKey="synthetic_pct" name="Synthetic %" fill={CHART_COLORS.success} radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </ChartContainer>
              </div>
            ) : null}

            {/* Metric Explanations */}
            {realVsSynth.metric_explanations ? (
              <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3.5 text-xs text-[#667085]">
                <div className="mb-1.5 font-semibold uppercase tracking-wide text-[#263445]">
                  Metric Methodology
                </div>
                <ul className="space-y-1">
                  {Object.values(realVsSynth.metric_explanations).map((exp, idx) => (
                    <li key={idx}>• {exp}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}

function RatioCard({ label, value }: { label: string; value?: number }) {
  const pct = value != null ? `${(value * 100).toFixed(1)}%` : 'N/A'
  return (
    <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/50 p-3">
      <div className="text-xs text-[#667085]">{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums text-[#263445]">{pct}</div>
    </div>
  )
}
