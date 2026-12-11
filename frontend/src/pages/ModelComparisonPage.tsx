import { useEffect, useMemo, useState } from 'react'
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
import { Trophy, TrendingDown, TrendingUp } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { api, getApiErrorMessage } from '../lib/api'
import { axisTick, chartMargins, CHART_COLORS, tooltipLabelStyle, tooltipStyle } from '../lib/chartTheme'
import { useAppState } from '../lib/appState'
import { DataTable } from '../components/DataTable'
import { ChartContainer } from '../components/ChartContainer'
import { ErrorAlert } from '../components/ErrorAlert'
import { LoadingState } from '../components/LoadingState'
import { EmptyState } from '../components/EmptyState'

type ModelRow = {
  id: string
  model: string
  score: number
  metrics: Record<string, number>
  rank: number
  tier: 'best' | 'average' | 'low'
}

const TIER_COLORS = {
  best: CHART_COLORS.best,
  average: CHART_COLORS.average,
  low: CHART_COLORS.low,
} as const

function isPercentMetric(key: string) {
  const k = key.toLowerCase()
  return k === 'accuracy' || k === 'f1' || k === 'precision' || k === 'recall'
}

function formatMetricLabel(key: string) {
  const labels: Record<string, string> = {
    accuracy: 'Accuracy',
    f1: 'F1 Score',
    precision: 'Precision',
    recall: 'Recall',
    r2: 'R² Score',
    mae: 'MAE',
    rmse: 'RMSE',
    mse: 'MSE',
  }
  return labels[key] ?? key.toUpperCase()
}

function formatScoreValue(score: number, scoreKey: string) {
  if (!Number.isFinite(score)) return '—'
  if (isPercentMetric(scoreKey) && score <= 1 && score >= 0) {
    return `${(score * 100).toFixed(1)}%`
  }
  return score.toFixed(3)
}

function modelFamilyHint(name: string): string {
  const n = name.toLowerCase()
  if (n.includes('random forest')) {
    return 'It captures non-linear feature interactions and tends to be robust on tabular data.'
  }
  if (n.includes('xgboost') || n.includes('gradient boosting')) {
    return 'Boosted trees often excel at structured/tabular datasets with complex patterns.'
  }
  if (n.includes('logistic') || n.includes('linear')) {
    return 'Linear models provide a strong baseline but may miss complex non-linear structure.'
  }
  if (n.includes('svm') || n.includes('svr')) {
    return 'Kernel/distance-based models can work well but may struggle with very high-dimensional sparse features.'
  }
  if (n.includes('knn')) {
    return 'Instance-based models depend heavily on local neighborhoods and feature scaling.'
  }
  if (n.includes('decision tree')) {
    return 'Single trees are interpretable but can overfit without ensemble aggregation.'
  }
  return 'It produced the strongest validation score among the models tested on your dataset.'
}

function buildRecommendationExplanation(
  best: { name: string; metrics: Record<string, number>; score_key: string },
  sorted: ModelRow[],
  scoreKey: string,
  problemType: string | null,
): { summary: string; bullets: string[] } {
  const bestScore = Number(best.metrics?.[best.score_key] ?? sorted[0]?.score ?? 0)
  const metricLabel = formatMetricLabel(scoreKey)
  const formattedBest = formatScoreValue(bestScore, scoreKey)
  const second = sorted[1]
  const worst = sorted[sorted.length - 1]

  const gapSecond =
    second && Number.isFinite(second.score)
      ? formatScoreValue(bestScore - second.score, scoreKey)
      : null
  const gapWorst =
    worst && worst.model !== best.name && Number.isFinite(worst.score)
      ? formatScoreValue(bestScore - worst.score, scoreKey)
      : null

  const task =
    problemType === 'regression'
      ? 'regression task'
      : problemType === 'classification'
        ? 'classification task'
        : 'machine learning task'

  const summary = `${best.name} was recommended because it achieved the highest ${metricLabel.toLowerCase()} (${formattedBest}) on this ${task} compared to the other trained models. ${modelFamilyHint(best.name)}`

  const bullets: string[] = [
    `Top score: ${formattedBest} (${metricLabel}).`,
    second
      ? `Runner-up: ${second.model} at ${formatScoreValue(second.score, scoreKey)}${gapSecond ? ` (${gapSecond} behind).` : '.'}`
      : 'Only one model result was available.',
    worst && worst.model !== best.name
      ? `Lowest performer: ${worst.model} at ${formatScoreValue(worst.score, scoreKey)}${gapWorst ? ` (${gapWorst} below the winner).` : '.'}`
      : '',
    `Evaluated ${sorted.length} model(s) using the same train/test split and metric (${metricLabel}).`,
  ].filter(Boolean)

  return { summary, bullets }
}

function tierForRank(rank: number, total: number): ModelRow['tier'] {
  if (rank === 1) return 'best'
  if (total <= 2) return 'average'
  if (rank === total) return 'low'
  if (rank <= Math.ceil(total / 2)) return 'average'
  return 'low'
}

export function ModelComparisonPage() {
  const { selectedDatasetId, version } = useAppState()
  const [rows, setRows] = useState<ModelRow[]>([])
  const [best, setBest] = useState<{
    name: string
    metrics: Record<string, number>
    score_key: string
  } | null>(null)
  const [scoreKey, setScoreKey] = useState<string>('accuracy')
  const [problemType, setProblemType] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    let ignore = false
    async function load() {
      setLoading(true)
      setError(null)
      setRows([])
      setBest(null)
      try {
        const resp = await api.get<any>('/analytics', { params: { datasetId: selectedDatasetId ?? undefined } })
        if (ignore) return
        if (!resp.data?.ok || !resp.data?.analytics) {
          setRows([])
          return
        }
        const models = resp.data.analytics?.analytics?.models
        if (!models) return

        const metrics: Array<{ model: string; metrics: Record<string, number> }> = models.metrics ?? []
        const bestModel = models.best_model ?? null
        const key = bestModel?.score_key ?? (models.problem_type === 'regression' ? 'r2' : 'accuracy')

        setScoreKey(key)
        setProblemType(models.problem_type ?? null)
        setBest(
          bestModel
            ? {
                name: bestModel.name,
                metrics: bestModel.metrics ?? {},
                score_key: bestModel.score_key ?? key,
              }
            : null,
        )

        const unsorted = metrics.map((m, idx) => ({
          id: String(idx),
          model: m.model,
          score: Number(m.metrics?.[key] ?? 0),
          metrics: m.metrics ?? {},
          rank: 0,
          tier: 'average' as const,
        }))

        const sorted = [...unsorted].sort((a, b) => b.score - a.score)
        const withMeta = sorted.map((r, i) => ({
          ...r,
          rank: i + 1,
          tier: tierForRank(i + 1, sorted.length),
        }))
        setRows(withMeta)
      } catch (e: unknown) {
        if (ignore) return
        setError(getApiErrorMessage(e, 'Failed to load model results'))
      } finally {
        if (!ignore) setLoading(false)
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [selectedDatasetId, version, retryKey])

  const chartData = useMemo(
    () =>
      rows.map((r) => ({
        name: r.model,
        score: r.score,
        rank: r.rank,
        tier: r.tier,
        fill: TIER_COLORS[r.tier],
        label: `#${r.rank} · ${formatScoreValue(r.score, scoreKey)}`,
      })),
    [rows, scoreKey],
  )

  const xDomain = useMemo((): [number, number] => {
    if (!chartData.length) return [0, 1]
    const scores = chartData.map((d) => d.score)
    const min = Math.min(0, ...scores)
    const max = Math.max(...scores)
    if (min === max) return [Math.max(0, min - 0.1), max + 0.1]
    const pad = (max - min) * 0.08
    return [min - pad, max + pad]
  }, [chartData])

  const explanation = useMemo(() => {
    if (!best || rows.length === 0) return null
    return buildRecommendationExplanation(best, rows, scoreKey, problemType)
  }, [best, rows, scoreKey, problemType])

  const metricLabel = formatMetricLabel(scoreKey)

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-[#263445]">Model performance comparison</div>
                <div className="text-sm text-[#667085]">
                  Sorted by {metricLabel} (highest first). Bar length reflects relative performance.
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Badge tone="success">Best</Badge>
                <Badge tone="info">Average</Badge>
                <Badge tone="warning">Lower</Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {best ? (
              <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-[#3F7D5A]/30 bg-[#3F7D5A]/10 px-4 py-3">
                <Trophy className="h-5 w-5 text-[#3F7D5A]" />
                <div className="text-sm text-[#263445]">
                  <span className="font-semibold text-[#263445]">{best.name}</span> ranks #1 with{' '}
                  <span className="font-semibold text-[#3F7D5A]">
                    {formatScoreValue(Number(best.metrics[best.score_key] ?? rows[0]?.score ?? 0), scoreKey)}
                  </span>{' '}
                  {metricLabel}
                </div>
              </div>
            ) : null}

            {error ? (
              <ErrorAlert
                className="mb-4"
                title="Could not load models"
                message={error}
                onRetry={() => setRetryKey((k) => k + 1)}
              />
            ) : null}

            {loading ? (
              <LoadingState
                message="Loading model comparison…"
                submessage="Fetching trained model metrics"
                indeterminate
                className="min-h-[360px] sm:min-h-[420px]"
              />
            ) : chartData.length === 0 ? (
              <EmptyState
                icon={<Trophy className="h-10 w-10" />}
                title="No trained models yet"
                description="Upload a dataset, set a target column, and run training to compare models."
                className="min-h-[360px] sm:min-h-[420px]"
              />
            ) : (
              <ChartContainer height={420} className="min-h-[320px] w-full sm:min-h-[420px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={chartData}
                    layout="vertical"
                    margin={chartMargins.verticalBar}
                    barCategoryGap="18%"
                  >
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" horizontal={false} />
                    <XAxis
                      type="number"
                      domain={xDomain}
                      tick={{ ...axisTick, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      label={{
                        value: metricLabel,
                        position: 'insideBottom',
                        offset: -4,
                        fill: CHART_COLORS.muted,
                        fontSize: 11,
                      }}
                      tickFormatter={(v) =>
                        isPercentMetric(scoreKey) && v <= 1 && v >= 0
                          ? `${(Number(v) * 100).toFixed(0)}%`
                          : Number(v).toFixed(2)
                      }
                    />
                    <YAxis
                      type="category"
                      dataKey="name"
                      width={150}
                      tick={{ fill: '#263445', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(53,92,133,0.08)' }}
                      formatter={(value, _name, props) => {
                        const p = props?.payload as { rank?: number }
                        return [
                          formatScoreValue(Number(value), scoreKey),
                          `Rank #${p?.rank ?? '—'} · ${metricLabel}`,
                        ]
                      }}
                      contentStyle={tooltipStyle}
                      labelStyle={tooltipLabelStyle}
                    />
                    <Bar
                      dataKey="score"
                      radius={[0, 8, 8, 0]}
                      isAnimationActive
                      animationDuration={900}
                      animationEasing="ease-out"
                    >
                      {chartData.map((entry) => (
                        <Cell
                          key={entry.name}
                          fill={entry.fill}
                          stroke={entry.tier === 'best' ? '#3F7D5A' : undefined}
                          strokeWidth={entry.tier === 'best' ? 1.5 : 0}
                        />
                      ))}
                      <LabelList
                        dataKey="label"
                        position="right"
                        fill="#263445"
                        fontSize={11}
                        fontWeight={600}
                      />
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </ChartContainer>
            )}

            {chartData.length > 0 ? (
              <div className="mt-4 flex flex-wrap gap-4 text-xs text-[#667085]">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: TIER_COLORS.best }} />
                  Best performer
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: TIER_COLORS.average }} />
                  Mid-tier
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: TIER_COLORS.low }} />
                  Lower performer
                </span>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
              <TrendingUp className="h-4 w-4 text-[#3F7D5A]" />
              Why This Model Was Recommended
            </div>
            <div className="text-sm text-[#667085]">Plain-language summary based on your training run.</div>
          </CardHeader>
          <CardContent className="space-y-4 pt-2">
            {explanation ? (
              <>
                <p className="text-sm leading-relaxed text-[#263445]">{explanation.summary}</p>
                <ul className="space-y-2 text-sm text-[#263445]">
                  {explanation.bullets.map((b) => (
                    <li
                      key={b}
                      className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2] px-3 py-2 leading-relaxed"
                    >
                      {b}
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4 text-sm text-[#667085]">
                <TrendingDown className="mb-2 h-5 w-5 text-[#667085]" />
                Upload a dataset, set a target column, and run model training to generate a
                recommendation explanation.
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="text-sm font-semibold text-[#263445]">Detailed metrics (ranked)</div>
          <div className="text-sm text-[#667085]">Highest {metricLabel} at the top.</div>
        </CardHeader>
        <CardContent className="pt-4">
          <DataTable<ModelRow>
            columns={[
              {
                header: 'Rank',
                className: 'w-[72px]',
                cell: (r) => (
                  <span
                    className={
                      r.tier === 'best'
                        ? 'font-semibold text-[#3F7D5A]'
                        : r.tier === 'low'
                          ? 'text-[#A66A1F]'
                          : 'text-[#355C85]'
                    }
                  >
                    #{r.rank}
                  </span>
                ),
              },
              {
                header: 'Model',
                cell: (r) => (
                  <span className="font-medium text-[#263445]">
                    {r.model}
                    {r.rank === 1 ? (
                      <span className="ml-2 text-xs font-medium text-[#3F7D5A]">(Recommended)</span>
                    ) : null}
                  </span>
                ),
              },
              {
                header: metricLabel,
                cell: (r) => (
                  <span className="font-medium text-[#263445]">{formatScoreValue(r.score, scoreKey)}</span>
                ),
              },
              {
                header: 'Tier',
                cell: (r) => (
                  <Badge
                    tone={r.tier === 'best' ? 'success' : r.tier === 'low' ? 'warning' : 'info'}
                  >
                    {r.tier === 'best' ? 'Best' : r.tier === 'low' ? 'Lower' : 'Average'}
                  </Badge>
                ),
              },
            ]}
            rows={rows}
          />
        </CardContent>
      </Card>
    </div>
  )
}
