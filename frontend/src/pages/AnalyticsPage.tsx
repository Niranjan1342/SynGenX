import { useEffect, useMemo, useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { api } from '../lib/api'
import { useAppState } from '../lib/appState'

type AnalyticsResponse = {
  ok: boolean
  datasetId?: string
  analytics?: {
    dataset_quality?: { score?: number; breakdown?: any }
    analytics?: any
  }
}

export function AnalyticsPage() {
  const { selectedDatasetId, version } = useAppState()
  const [datasetId, setDatasetId] = useState<string | null>(null)
  const [qualityScore, setQualityScore] = useState<number | null>(null)
  const [missingRate, setMissingRate] = useState<number | null>(null)
  const [corr, setCorr] = useState<any | null>(null)
  const [stats, setStats] = useState<any | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let ignore = false
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const resp = await api.get<AnalyticsResponse>('/analytics', {
          params: { datasetId: selectedDatasetId ?? undefined },
        })
        if (ignore) return
        if (!resp.data.ok || !resp.data.analytics) {
          setQualityScore(null)
          setMissingRate(null)
          setCorr(null)
          setStats(null)
          return
        }
        setDatasetId(resp.data.datasetId ?? null)
        const q = resp.data.analytics.dataset_quality ?? (resp.data.analytics as any)
        if (q?.score != null) setQualityScore(Number(q.score))
        const breakdown = q?.breakdown ?? {}
        if (typeof breakdown.missing_rate === 'number') setMissingRate(breakdown.missing_rate)

        const analytics = resp.data.analytics.analytics ?? {}
        setCorr(analytics.correlation ?? null)
        setStats(analytics.statistics ?? null)
      } catch (e: any) {
        if (ignore) return
        setError(e?.response?.data?.error ?? e?.message ?? 'Failed to load analytics')
      } finally {
        if (!ignore) setLoading(false)
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [selectedDatasetId, version])

  const histogram = useMemo(
    () => [
      { bin: 'Quality', count: qualityScore ?? 0 },
      { bin: 'Missing penalty', count: (missingRate ?? 0) * 100 },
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

  return (
    <div className="space-y-6">
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white">Feature distribution</div>
                <div className="text-sm text-white/55">
                  Summarized from latest analyzed dataset {datasetId ? `(${datasetId.slice(0, 8)}…)` : ''}
                </div>
              </div>
              <Badge tone="info">Auto-generated</Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={histogram} margin={{ left: 0, right: 12, top: 10, bottom: 0 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                  <XAxis dataKey="bin" tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <Tooltip
                    contentStyle={{
                      background: 'rgba(15, 23, 42, 0.92)',
                      border: '1px solid rgba(255,255,255,0.10)',
                      borderRadius: 14,
                      color: 'white',
                    }}
                  />
                  <Bar dataKey="count" fill="#22C55E" radius={[10, 10, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white">Missing values</div>
                <div className="text-sm text-white/55">
                  Completeness overview from dataset profiling.
                </div>
              </div>
              <Badge>Step 4 engine</Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="h-[300px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Tooltip
                    contentStyle={{
                      background: 'rgba(15, 23, 42, 0.92)',
                      border: '1px solid rgba(255,255,255,0.10)',
                      borderRadius: 14,
                      color: 'white',
                    }}
                  />
                  <Legend />
                  <Pie
                    data={missing}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={70}
                    outerRadius={100}
                    paddingAngle={2}
                    fill="#6366F1"
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="text-sm font-semibold text-white">Correlation heatmap</div>
          <div className="text-sm text-white/55">
            In Step 4, the AI engine returns correlation matrices; Step 5 can plug a Plotly/Recharts heatmap here.
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="rounded-2xl border border-white/10 bg-black/10 p-6 text-sm text-white/60">
            {loading
              ? 'Loading analytics…'
              : error
                ? error
                : qualityScore != null
                  ? `Dataset Quality Score: ${qualityScore} / 100`
                  : 'Upload a dataset to see analytics.'}
            {stats ? (
              <div className="mt-3 text-xs text-white/45">
                Rows: {stats.rows} · Columns: {stats.columns} · Missing: {stats.missing_total}
              </div>
            ) : null}
            {corr?.labels?.length ? (
              <div className="mt-3 text-xs text-white/45">
                Correlation matrix available for {corr.labels.length} numeric features.
              </div>
            ) : null}
          </div>
        </CardContent>
      </Card>
    </div>
  )
}

