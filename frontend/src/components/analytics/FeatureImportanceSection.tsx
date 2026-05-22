import { useMemo } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Sparkles } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../ui/Card'
import { Badge } from '../ui/Badge'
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
import type { FeatureImportanceRow } from '../../lib/analyticsDerived'

export function FeatureImportanceSection(props: {
  loading: boolean
  rows: FeatureImportanceRow[]
  bestModelName: string | null
  target: string | null
}) {
  const { loading, rows, bestModelName, target } = props

  const chartData = useMemo(
    () =>
      rows.map((r) => ({
        name: r.feature,
        percent: Number(r.percent.toFixed(1)),
        score: r.score,
        fill: r.isTop ? CHART_COLORS.best : CHART_COLORS.primary,
        label: `${r.percent.toFixed(0)}%`,
      })),
    [rows],
  )

  const top = rows[0]

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-indigo-300" />
              Feature Importance Analysis
            </div>
            <div className="mt-1 text-sm text-white/55">
              {bestModelName
                ? `Influence scores aligned with best model (${bestModelName})`
                : 'Ranked by target correlation and mutual information'}
              {target ? ` · Target: ${target}` : ''}
            </div>
          </div>
          {top ? (
            <Badge tone="success">
              Top: {top.feature} ({top.percent.toFixed(0)}%)
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-4 pt-4">
        {loading ? (
          <SkeletonChart height={360} />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No feature importance data"
            description="Train models with a target column, or upload with a target selected, to compute feature influence."
            className="min-h-[280px]"
          />
        ) : (
          <>
            <div className="grid gap-4 lg:grid-cols-5">
              <div className="lg:col-span-3">
                <ChartContainer height={Math.max(220, rows.length * 36)} className="min-h-[240px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={chartData}
                      layout="vertical"
                      margin={chartMargins.verticalBar}
                      barCategoryGap="14%"
                    >
                      <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" horizontal={false} />
                      <XAxis
                        type="number"
                        domain={[0, 100]}
                        tick={axisTick}
                        axisLine={false}
                        tickLine={false}
                        tickFormatter={(v) => `${v}%`}
                      />
                      <YAxis
                        type="category"
                        dataKey="name"
                        width={130}
                        tick={{ fill: 'rgba(255,255,255,0.85)', fontSize: 11 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        contentStyle={tooltipStyle}
                        labelStyle={tooltipLabelStyle}
                        formatter={(_, __, p) => {
                          const row = p?.payload as { percent?: number; score?: number }
                          return [
                            `${row?.percent?.toFixed(1) ?? 0}% (score ${Number(row?.score ?? 0).toFixed(3)})`,
                            'Importance',
                          ]
                        }}
                      />
                      <Bar
                        dataKey="percent"
                        radius={[0, 8, 8, 0]}
                        isAnimationActive
                        animationDuration={800}
                        animationEasing="ease-out"
                      >
                        {chartData.map((entry) => (
                          <Cell
                            key={entry.name}
                            fill={entry.fill}
                            stroke={entry.name === top?.feature ? 'rgba(34,197,94,0.7)' : undefined}
                            strokeWidth={entry.name === top?.feature ? 2 : 0}
                          />
                        ))}
                        <LabelList dataKey="label" position="right" fill="rgba(255,255,255,0.9)" fontSize={11} />
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </ChartContainer>
              </div>

              <div className="lg:col-span-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-white/45">Ranked features</div>
                <ul className="mt-3 max-h-[360px] space-y-2 overflow-y-auto pr-1">
                  {rows.map((r, i) => (
                    <li
                      key={r.feature}
                      className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-sm transition-colors ${
                        r.isTop
                          ? 'border-emerald-500/35 bg-emerald-500/10'
                          : 'border-white/10 bg-black/10'
                      }`}
                    >
                      <span className="flex items-center gap-2 text-white/90">
                        <span className="text-xs tabular-nums text-white/40">#{i + 1}</span>
                        {r.feature}
                      </span>
                      <span className="font-semibold tabular-nums text-indigo-200">{r.percent.toFixed(0)}%</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {top ? (
              <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-4 py-3 text-sm text-white/80">
                <span className="font-semibold text-white">{top.feature}</span> has the highest relative
                importance ({top.percent.toFixed(0)}%) for predicting{' '}
                <span className="font-medium text-emerald-100">{target ?? 'the target'}</span>.
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  )
}
