import { useEffect, useMemo, useState } from 'react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Activity, Database, ShieldCheck, Sparkles } from 'lucide-react'
import { api, type ApiHealth } from '../lib/api'
import { MetricCard } from '../components/MetricCard'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Badge, type BadgeTone } from '../components/ui/Badge'
import { DataTable } from '../components/DataTable'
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
        setHealthError(e?.message ?? 'Unable to reach API')
      })
    return () => {
      ignore = true
    }
  }, [])

  useEffect(() => {
    let ignore = false
    async function load() {
      try {
        const dsResp = await api.get<{ ok: boolean; datasets: any[] }>('/datasets')
        if (!ignore && dsResp.data.ok && Array.isArray(dsResp.data.datasets)) {
          const mapped: RecentDataset[] = dsResp.data.datasets.map((d) => ({
            id: d.id,
            name: d.filename,
            rows: d.row_count ?? 0,
            cols: d.column_count ?? 0,
            status: d.status ?? 'uploaded',
          }))
          setDatasets(mapped)
        }
      } catch {
        if (!ignore) setDatasets([])
      }

      try {
        const anResp = await api.get<any>('/analytics', {
          params: { datasetId: selectedDatasetId ?? undefined },
        })
        if (!ignore && anResp.data?.ok && anResp.data.analytics?.dataset_quality) {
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
        }
      } catch {
        if (!ignore) setQualityScore(null)
      }

      if (selectedDatasetId) {
        try {
          const syn = await api.get<any>('/download-synthetic', { params: { datasetId: selectedDatasetId } })
          if (!ignore && syn.data?.ok) {
            setSyntheticRows(Number(syn.data.synthetic?.rows_requested ?? 0))
          }
        } catch {
          if (!ignore) setSyntheticRows(null)
        }
      } else {
        setSyntheticRows(null)
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [selectedDatasetId, version])

  const trend = useMemo(
    () =>
      qualityScore != null
        ? [
            { day: 'Now', score: qualityScore },
            { day: 'Target', score: Math.min(100, qualityScore + 5) },
          ]
        : [],
    [qualityScore],
  )

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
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
          label="Synthetic Similarity"
          value={syntheticRows != null ? `${syntheticRows.toLocaleString()} rows` : '—'}
          hint={syntheticRows != null ? 'Latest synthetic dataset' : 'Generate synthetic data to see similarity'}
          icon={<Sparkles className="h-5 w-5" />}
        />
        <MetricCard
          label="Best Model"
          value={bestModel ?? '—'}
          hint={bestScore != null ? `Score ${bestScore.toFixed(3)}` : 'Train models to see recommendation'}
          icon={<Activity className="h-5 w-5" />}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-white">Dataset Quality Trend</div>
              <div className="text-sm text-white/55">
                {qualityScore != null ? 'Latest dataset quality snapshot' : 'Upload a dataset to see quality trend'}
              </div>
              </div>
              <Badge tone="info">Recharts</Badge>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ left: 0, right: 8, top: 10, bottom: 0 }}>
                  <defs>
                    <linearGradient id="scoreFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#6366F1" stopOpacity={0.4} />
                      <stop offset="100%" stopColor="#6366F1" stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                  <XAxis dataKey="day" tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 12 }} axisLine={false} tickLine={false} domain={[60, 100]} />
                  <Tooltip
                    contentStyle={{
                      background: 'rgba(15, 23, 42, 0.92)',
                      border: '1px solid rgba(255,255,255,0.10)',
                      borderRadius: 14,
                      color: 'white',
                    }}
                    labelStyle={{ color: 'rgba(255,255,255,0.75)' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="score"
                    stroke="#6366F1"
                    strokeWidth={2}
                    fill="url(#scoreFill)"
                    dot={{ r: 3, fill: '#A5B4FC', stroke: 'rgba(0,0,0,0)' }}
                    activeDot={{ r: 5 }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="text-sm font-semibold text-white">Service Status</div>
            <div className="text-sm text-white/55">Backend API connectivity</div>
          </CardHeader>
          <CardContent className="space-y-3 pt-2">
            <div className="rounded-2xl border border-white/10 bg-black/10 p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-white/45">API</div>
              <div className="mt-2 flex items-center justify-between">
                {health?.ok ? <Badge tone="success">Online</Badge> : <Badge tone="danger">Offline</Badge>}
                <div className="text-xs text-white/45">{health?.service ?? 'syngenx-backend-api'}</div>
              </div>
              {healthError ? <div className="mt-2 text-xs text-rose-200/80">{healthError}</div> : null}
              <div className="mt-3 text-xs text-white/45">Tip: run the backend on port 4000, or set `VITE_API_BASE_URL`.</div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-white">Recent Datasets</div>
              <div className="text-sm text-white/55">Latest uploads and processing state</div>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          <DataTable<RecentDataset>
            columns={[
              { header: 'Name', cell: (r) => <span className="font-medium text-white">{r.name}</span> },
              { header: 'Rows', cell: (r) => r.rows.toLocaleString() },
              { header: 'Cols', cell: (r) => r.cols.toLocaleString() },
              {
                header: 'Quality',
                cell: (r) => (typeof r.qualityScore === 'number' ? `${r.qualityScore}/100` : '—'),
              },
              {
                header: 'Status',
                cell: (r) => <Badge tone={statusTone(r.status)}>{r.status.replaceAll('_', ' ')}</Badge>,
                className: 'w-[200px]',
              },
            ]}
            rows={datasets}
          />
        </CardContent>
      </Card>
    </div>
  )
}

