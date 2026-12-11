import { useCallback, useEffect, useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Activity, Database, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react'
import { api, getApiErrorMessage, type ApiHealth } from '../lib/api'
import { axisTick, chartMargins, CHART_COLORS, tooltipLabelStyle, tooltipStyle } from '../lib/chartTheme'
import { MetricCard } from '../components/MetricCard'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Badge, type BadgeTone } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { DataTable } from '../components/DataTable'
import { ChartContainer } from '../components/ChartContainer'
import { ErrorAlert } from '../components/ErrorAlert'
import { SkeletonCard } from '../components/ui/Skeleton'
import { useAppState } from '../lib/appState'

type RecentDataset = {
  id: string
  name: string
  rows: number
  cols: number
  qualityScore?: number
  status: 'uploaded' | 'analyzed' | 'synthetic_generated' | 'models_trained' | 'report_ready'
}

function statusTone(status: RecentDataset['status']): BadgeTone {
  if (status === 'uploaded') return 'info'
  if (status === 'analyzed') return 'success'
  if (status === 'synthetic_generated') return 'success'
  if (status === 'models_trained') return 'success'
  if (status === 'report_ready') return 'success'
  return 'neutral'
}

export function DashboardPage() {
  const { selectedDatasetId, version } = useAppState()
  const [health, setHealth] = useState<ApiHealth | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [datasets, setDatasets] = useState<RecentDataset[]>([])
  const [qualityScore, setQualityScore] = useState<number | null>(null)
  const [bestModel, setBestModel] = useState<string | null>(null)
  const [bestScore, setBestScore] = useState<number | null>(null)
  const [syntheticRows, setSyntheticRows] = useState<number | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    let ignore = false
    api
      .get<ApiHealth>('/health')
      .then((r) => {
        if (ignore) return
        setHealth(r.data)
        setHealthError(null)
      })
      .catch((e) => {
        if (ignore) return
        setHealth(null)
        setHealthError(getApiErrorMessage(e, 'Unable to reach API'))
      })
    return () => {
      ignore = true
    }
  }, [retryKey])

  const loadDashboard = useCallback(async (signal: { ignore: boolean }) => {
    setLoading(true)
    setLoadError(null)
    try {
      const dsResp = await api.get<{ ok: boolean; datasets: any[] }>('/datasets')
      if (!signal.ignore && dsResp.data.ok && Array.isArray(dsResp.data.datasets)) {
        setDatasets(
          dsResp.data.datasets.map((d) => ({
            id: d.id,
            name: d.filename,
            rows: d.row_count ?? 0,
            cols: d.column_count ?? 0,
            status: d.status ?? 'uploaded',
          })),
        )
      }

      const anResp = await api.get<any>('/analytics', {
        params: { datasetId: selectedDatasetId ?? undefined },
      })
      if (!signal.ignore && anResp.data?.ok && anResp.data.analytics?.dataset_quality) {
        const q = anResp.data.analytics.dataset_quality
        if (q?.score != null) setQualityScore(Number(q.score))
        const models = anResp.data.analytics?.analytics?.models
        if (models?.best_model?.name) {
          setBestModel(models.best_model.name)
          const key = models.best_model.score_key
          const score = models.best_model.metrics?.[key]
          setBestScore(score != null ? Number(score) : null)
        } else {
          setBestModel(null)
          setBestScore(null)
        }
      } else if (!signal.ignore) {
        setQualityScore(null)
        setBestModel(null)
        setBestScore(null)
      }

      if (selectedDatasetId && !signal.ignore) {
        try {
          const syn = await api.get<any>('/download-synthetic', { params: { datasetId: selectedDatasetId } })
          if (syn.data?.ok) setSyntheticRows(Number(syn.data.synthetic?.rows_requested ?? 0))
          else setSyntheticRows(null)
        } catch {
          setSyntheticRows(null)
        }
      } else if (!signal.ignore) {
        setSyntheticRows(null)
      }
    } catch (e) {
      if (!signal.ignore) {
        setLoadError(getApiErrorMessage(e, 'Failed to load dashboard data'))
        setDatasets([])
      }
    } finally {
      if (!signal.ignore) setLoading(false)
    }
  }, [selectedDatasetId])

  useEffect(() => {
    const signal = { ignore: false }
    loadDashboard(signal)
    return () => {
      signal.ignore = true
    }
  }, [selectedDatasetId, version, retryKey, loadDashboard])

  const trend = useMemo(
    () =>
      qualityScore != null
        ? [
            { day: 'Current', score: qualityScore },
            { day: 'Target', score: Math.min(100, qualityScore + 5) },
          ]
        : [],
    [qualityScore],
  )

  return (
    <div className="space-y-6">
      {loadError ? (
        <ErrorAlert
          title="Dashboard load failed"
          message={loadError}
          onRetry={() => setRetryKey((k) => k + 1)}
        />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {loading ? (
          <>
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </>
        ) : (
          <>
            <MetricCard
              label="Datasets"
              value={datasets.length ? String(datasets.length) : '—'}
              hint={datasets.length ? 'Total uploaded' : 'No datasets yet'}
              icon={<Database className="h-5 w-5" />}
            />
            <MetricCard
              label="Quality Score"
              value={qualityScore != null ? `${qualityScore}/100` : '—'}
              hint={qualityScore != null ? 'Latest analyzed dataset' : 'Run analytics to see quality'}
              icon={<ShieldCheck className="h-5 w-5" />}
            />
            <MetricCard
              label="Synthetic Data"
              value={syntheticRows != null ? `${syntheticRows.toLocaleString()} rows` : '—'}
              hint={syntheticRows != null ? 'Latest synthetic dataset' : 'Generate synthetic data'}
              icon={<Sparkles className="h-5 w-5" />}
            />
            <MetricCard
              label="Best Model"
              value={bestModel ?? '—'}
              hint={bestScore != null ? `Score ${bestScore.toFixed(3)}` : 'Train models to see recommendation'}
              icon={<Activity className="h-5 w-5" />}
            />
          </>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-[#263445]">Dataset Quality Trend</div>
                <div className="text-sm text-[#667085]">
                  {qualityScore != null ? 'Latest dataset quality snapshot' : 'Upload a dataset to see quality'}
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={loading}
                onClick={() => setRetryKey((k) => k + 1)}
              >
                <RefreshCw className="h-4 w-4" />
                Refresh
              </Button>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {loading ? (
              <div className="h-[240px] animate-pulse rounded-2xl bg-[#E2E8F0] sm:h-[280px]" />
            ) : trend.length === 0 ? (
              <div className="flex h-[240px] items-center justify-center rounded-2xl border border-dashed border-[#D5DCE5] text-sm text-[#667085] sm:h-[280px]">
                No quality data yet
              </div>
            ) : (
              <ChartContainer height={280} className="min-h-[240px] sm:min-h-[280px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={trend} margin={chartMargins.compact}>
                    <defs>
                      <linearGradient id="scoreFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={CHART_COLORS.primary} stopOpacity={0.4} />
                        <stop offset="100%" stopColor={CHART_COLORS.primary} stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={CHART_COLORS.grid} strokeDasharray="3 3" />
                    <XAxis dataKey="day" tick={axisTick} axisLine={false} tickLine={false} />
                    <YAxis
                      tick={axisTick}
                      axisLine={false}
                      tickLine={false}
                      domain={[0, 100]}
                      label={{ value: 'Score', angle: -90, position: 'insideLeft', fill: CHART_COLORS.muted, fontSize: 11 }}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      labelStyle={tooltipLabelStyle}
                      formatter={(v) => [`${v ?? 0}`, 'Quality']}
                    />
                    <Area
                      type="monotone"
                      dataKey="score"
                      name="Quality score"
                      stroke={CHART_COLORS.primary}
                      strokeWidth={2}
                      fill="url(#scoreFill)"
                      dot={{ r: 4, fill: '#355C85' }}
                      activeDot={{ r: 6 }}
                      isAnimationActive
                      animationDuration={700}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </ChartContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="text-sm font-semibold text-[#263445]">Service Status</div>
            <div className="text-sm text-[#667085]">Backend API connectivity</div>
          </CardHeader>
          <CardContent className="space-y-3 pt-2">
            <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">API</div>
              <div className="mt-2 flex items-center justify-between gap-2">
                {health?.ok ? <Badge tone="success">Online</Badge> : <Badge tone="danger">Offline</Badge>}
                <div className="truncate text-xs text-[#667085]">{health?.service ?? 'datafabrix-backend'}</div>
              </div>
              {healthError ? (
                <div className="mt-2 text-xs text-[#B54747]">{healthError}</div>
              ) : null}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="text-sm font-semibold text-[#263445]">Recent Datasets</div>
          <div className="text-sm text-[#667085]">Latest uploads and processing state</div>
        </CardHeader>
        <CardContent className="pt-4">
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 animate-shimmer rounded-xl bg-[#E2E8F0]" />
              ))}
            </div>
          ) : (
            <DataTable<RecentDataset>
              columns={[
                { header: 'Name', cell: (r) => <span className="font-medium text-[#263445]">{r.name}</span> },
                { header: 'Rows', cell: (r) => r.rows.toLocaleString() },
                { header: 'Cols', cell: (r) => r.cols.toLocaleString() },
                {
                  header: 'Quality',
                  cell: (r) => (typeof r.qualityScore === 'number' ? `${r.qualityScore}/100` : '—'),
                },
                {
                  header: 'Status',
                  cell: (r) => (
                    <Badge tone={statusTone(r.status)}>{r.status.replaceAll('_', ' ')}</Badge>
                  ),
                  className: 'min-w-[140px]',
                },
              ]}
              rows={datasets}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
