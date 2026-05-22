import { useEffect, useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { BarChart3 } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { api, getApiErrorMessage } from '../lib/api'
import {
  axisTick,
  chartMargins,
  CHART_COLORS,
  tooltipLabelStyle,
  tooltipStyle,
} from '../lib/chartTheme'
import {
  buildColumnComparisons,
  computeFeatureImportance,
  parseCsvNumericStats,
  type SyntheticValidation,
} from '../lib/analyticsDerived'
import { useAppState } from '../lib/appState'
import { ChartContainer } from '../components/ChartContainer'
import { ErrorAlert } from '../components/ErrorAlert'
import { LoadingState } from '../components/LoadingState'
import { EmptyState } from '../components/EmptyState'
import { SkeletonChart } from '../components/ui/Skeleton'
import { FeatureImportanceSection } from '../components/analytics/FeatureImportanceSection'
import { SyntheticComparisonSection } from '../components/analytics/SyntheticComparisonSection'

type AnalysisRow = {
  analytics?: {
    statistics?: {
      numeric_describe?: Record<string, Record<string, unknown>>
      numeric_columns?: string[]
    }
    correlation?: { labels?: string[]; matrix?: number[][] }
    distributions?: { numeric?: Record<string, { edges: number[]; counts: number[] }> }
    models?: {
      best_model?: { name?: string }
      target_column?: string
    }
  }
  insights?: { insights?: string[] }
  dataset_quality?: { score?: number; breakdown?: { missing_rate?: number } }
}

const PIE_COLORS = [CHART_COLORS.success, CHART_COLORS.primary]

export function AnalyticsPage() {
  const { selectedDatasetId, version } = useAppState()
  const [datasetId, setDatasetId] = useState<string | null>(null)
  const [targetColumn, setTargetColumn] = useState<string | null>(null)
  const [qualityScore, setQualityScore] = useState<number | null>(null)
  const [missingRate, setMissingRate] = useState<number | null>(null)
  const [corr, setCorr] = useState<{ labels?: string[] } | null>(null)
  const [stats, setStats] = useState<Record<string, unknown> | null>(null)
  const [innerAnalytics, setInnerAnalytics] = useState<AnalysisRow['analytics'] | null>(null)
  const [insights, setInsights] = useState<AnalysisRow['insights'] | null>(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)

  const [synthValidation, setSynthValidation] = useState<SyntheticValidation | null>(null)
  const [synthStats, setSynthStats] = useState<Record<
    string,
    { mean: number; std: number; min: number; max: number; histogram?: { edges: number[]; counts: number[] } }
  > | null>(null)
  const [synthLoading, setSynthLoading] = useState(false)
  const [synthError, setSynthError] = useState<string | null>(null)
  const [synthRetryKey, setSynthRetryKey] = useState(0)

  useEffect(() => {
    let ignore = false
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const resp = await api.get<{ ok: boolean; datasetId?: string; analytics?: AnalysisRow }>('/analytics', {
          params: { datasetId: selectedDatasetId ?? undefined },
        })
        if (ignore) return
        if (!resp.data.ok || !resp.data.analytics) {
          setQualityScore(null)
          setMissingRate(null)
          setCorr(null)
          setStats(null)
          setInnerAnalytics(null)
          setInsights(null)
          setDatasetId(null)
          setTargetColumn(null)
          return
        }
        setDatasetId(resp.data.datasetId ?? null)
        const row = resp.data.analytics
        const q = row.dataset_quality
        if (q?.score != null) setQualityScore(Number(q.score))
        const breakdown = q?.breakdown ?? {}
        if (typeof breakdown.missing_rate === 'number') setMissingRate(breakdown.missing_rate)

        const analytics = row.analytics ?? {}
        setInnerAnalytics(analytics)
        setInsights(row.insights ?? null)
        setCorr(analytics.correlation ?? null)
        setStats(analytics.statistics ?? null)
        setTargetColumn(analytics.models?.target_column ?? null)
      } catch (e) {
        if (ignore) return
        setError(getApiErrorMessage(e, 'Failed to load analytics'))
      } finally {
        if (!ignore) setLoading(false)
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [selectedDatasetId, version, retryKey])

  useEffect(() => {
    const id = datasetId ?? selectedDatasetId
    if (!id) {
      setSynthValidation(null)
      setSynthStats(null)
      return
    }

    let ignore = false
    async function loadSynthetic() {
      setSynthLoading(true)
      setSynthError(null)
      try {
        const dl = await api.get<{
          ok: boolean
          synthetic?: { similarity?: SyntheticValidation }
          downloadUrl?: string
        }>('/download-synthetic', { params: { datasetId: id } })

        if (ignore) return
        if (!dl.data?.ok) {
          setSynthValidation(null)
          setSynthStats(null)
          return
        }

        const validation = dl.data.synthetic?.similarity ?? null
        setSynthValidation(validation)

        if (dl.data.downloadUrl) {
          try {
            const csvRes = await fetch(dl.data.downloadUrl)
            if (!csvRes.ok) throw new Error('Could not download synthetic CSV')
            const text = await csvRes.text()
            const parsed = await parseCsvNumericStats(text)
            if (!ignore) setSynthStats(parsed)
          } catch {
            if (!ignore) setSynthStats(null)
          }
        } else {
          setSynthStats(null)
        }
      } catch (e) {
        if (!ignore) {
          setSynthValidation(null)
          setSynthStats(null)
          setSynthError(getApiErrorMessage(e, 'Synthetic comparison data is not available'))
        }
      } finally {
        if (!ignore) setSynthLoading(false)
      }
    }
    loadSynthetic()
    return () => {
      ignore = true
    }
  }, [datasetId, selectedDatasetId, version, synthRetryKey])

  const featureImportance = useMemo(
    () =>
      computeFeatureImportance({
        correlation: innerAnalytics?.correlation,
        targetColumn,
        insights,
        models: innerAnalytics?.models ?? null,
      }),
    [innerAnalytics, targetColumn, insights],
  )

  const columnComparisons = useMemo(
    () =>
      buildColumnComparisons(
        innerAnalytics?.statistics?.numeric_describe,
        synthStats,
        synthValidation,
      ),
    [innerAnalytics, synthStats, synthValidation],
  )

  const histogram = useMemo(
    () => [
      { bin: 'Quality score', count: qualityScore ?? 0 },
      { bin: 'Missing %', count: (missingRate ?? 0) * 100 },
    ],
    [qualityScore, missingRate],
  )

  const missing = useMemo(
    () => [
      { name: 'Complete', value: missingRate != null ? Math.max(0, 100 - missingRate * 100) : 100 },
      { name: 'Missing', value: missingRate != null ? missingRate * 100 : 0 },
    ],
    [missingRate],
  )

  const syntheticDistMap = useMemo(() => {
    if (!synthStats) return null
    const out: Record<string, { edges: number[]; counts: number[] }> = {}
    for (const [k, v] of Object.entries(synthStats)) {
      if (v.histogram) out[k] = v.histogram
    }
    return Object.keys(out).length ? out : null
  }, [synthStats])

  const hasData = qualityScore != null || stats != null

  return (
    <div className="space-y-6">
      {error ? (
        <ErrorAlert
          title="Analytics load failed"
          message={error}
          onRetry={() => setRetryKey((k) => k + 1)}
        />
      ) : null}

      {loading ? (
        <LoadingState
          message="Loading analytics…"
          submessage="Fetching quality scores, distributions, and statistics"
          indeterminate
          className="min-h-[120px]"
        />
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white">Feature distribution</div>
                <div className="text-sm text-white/55">
                  Quality vs missingness{' '}
                  {datasetId ? `· ${datasetId.slice(0, 8)}…` : ''}
                </div>
              </div>
              <Badge tone="info">Summary</Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {loading ? (
              <SkeletonChart height={300} />
            ) : !hasData ? (
              <EmptyState
                icon={<BarChart3 className="h-10 w-10" />}
                title="No analytics yet"
                description="Upload and profile a dataset to see distributions."
                className="min-h-[280px]"
              />
            ) : (
              <ChartContainer height={300}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={histogram} margin={chartMargins.default}>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="bin" tick={axisTick} axisLine={false} tickLine={false} interval={0} />
                    <YAxis
                      tick={axisTick}
                      axisLine={false}
                      tickLine={false}
                      label={{
                        value: 'Value',
                        angle: -90,
                        position: 'insideLeft',
                        fill: CHART_COLORS.muted,
                        fontSize: 11,
                      }}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      labelStyle={tooltipLabelStyle}
                      formatter={(v) => [Number(v ?? 0).toFixed(1), 'Value']}
                    />
                    <Bar
                      dataKey="count"
                      name="Metric"
                      fill={CHART_COLORS.success}
                      radius={[8, 8, 0, 0]}
                      isAnimationActive
                      animationDuration={600}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </ChartContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white">Missing values</div>
                <div className="text-sm text-white/55">Completeness from dataset profiling</div>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {loading ? (
              <SkeletonChart height={300} />
            ) : !hasData ? (
              <EmptyState title="No completeness data" className="min-h-[280px]" />
            ) : (
              <ChartContainer height={300}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(v, name) => [`${Number(v ?? 0).toFixed(1)}%`, name]}
                    />
                    <Legend
                      verticalAlign="bottom"
                      wrapperStyle={{ color: CHART_COLORS.muted, fontSize: 12, paddingTop: 12 }}
                    />
                    <Pie
                      data={missing}
                      dataKey="value"
                      nameKey="name"
                      innerRadius="55%"
                      outerRadius="78%"
                      paddingAngle={3}
                      isAnimationActive
                      animationDuration={600}
                      label={({ name, percent }) =>
                        `${name} ${((percent ?? 0) * 100).toFixed(0)}%`
                      }
                    >
                      {missing.map((_, i) => (
                        <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                      ))}
                    </Pie>
                  </PieChart>
                </ResponsiveContainer>
              </ChartContainer>
            )}
          </CardContent>
        </Card>
      </div>

      <FeatureImportanceSection
        loading={loading}
        rows={featureImportance.rows}
        bestModelName={featureImportance.bestModelName}
        target={featureImportance.target}
      />

      <SyntheticComparisonSection
        loading={loading}
        synthLoading={synthLoading}
        synthError={synthError}
        validation={synthValidation}
        comparisons={columnComparisons}
        realDistributions={innerAnalytics?.distributions?.numeric}
        syntheticDistributions={syntheticDistMap}
        onRetrySynth={() => setSynthRetryKey((k) => k + 1)}
      />

      <Card>
        <CardHeader>
          <div className="text-sm font-semibold text-white">Dataset insights</div>
          <div className="text-sm text-white/55">Statistics and correlation summary</div>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="rounded-2xl border border-white/10 bg-black/10 p-6 text-sm leading-relaxed text-white/70">
            {loading ? (
              <span className="text-white/50">Loading insights…</span>
            ) : qualityScore != null ? (
              <p className="text-base font-medium text-white">
                Dataset quality score:{' '}
                <span className="text-indigo-200">{qualityScore} / 100</span>
              </p>
            ) : (
              <p>Upload a dataset to see analytics.</p>
            )}
            {stats ? (
              <dl className="mt-4 grid gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                  <dt className="text-xs uppercase tracking-wide text-white/45">Rows</dt>
                  <dd className="mt-1 text-lg font-semibold text-white">{String(stats.rows ?? '—')}</dd>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                  <dt className="text-xs uppercase tracking-wide text-white/45">Columns</dt>
                  <dd className="mt-1 text-lg font-semibold text-white">{String(stats.columns ?? '—')}</dd>
                </div>
                <div className="rounded-xl border border-white/10 bg-white/5 px-4 py-3">
                  <dt className="text-xs uppercase tracking-wide text-white/45">Missing total</dt>
                  <dd className="mt-1 text-lg font-semibold text-white">{String(stats.missing_total ?? '—')}</dd>
                </div>
              </dl>
            ) : null}
            {corr?.labels?.length ? (
              <p className="mt-4 text-xs text-white/45">
                Correlation matrix available for {corr.labels.length} numeric features.
              </p>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
