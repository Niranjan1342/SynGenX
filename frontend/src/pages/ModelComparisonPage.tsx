import { useEffect, useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { api } from '../lib/api'
import { useAppState } from '../lib/appState'
import { DataTable } from '../components/DataTable'

export function ModelComparisonPage() {
  const { selectedDatasetId, version } = useAppState()
  const [rows, setRows] = useState<Array<{ id: string; model: string; score: number; metrics: any }>>([])
  const [best, setBest] = useState<any | null>(null)
  const [scoreKey, setScoreKey] = useState<string>('accuracy')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let ignore = false
    async function load() {
      setError(null)
      setRows([])
      setBest(null)
      try {
        const resp = await api.get<any>('/analytics', { params: { datasetId: selectedDatasetId ?? undefined } })
        if (ignore) return
        if (!resp.data?.ok || !resp.data?.analytics) return
        const models = resp.data.analytics?.analytics?.models
        if (!models) return

        const metrics: any[] = models.metrics ?? []
        const bestModel = models.best_model ?? null
        const key = bestModel?.score_key ?? (models.problem_type === 'regression' ? 'r2' : 'accuracy')
        setScoreKey(key)
        setBest(bestModel)
        setRows(
          metrics.map((m, idx) => ({
            id: String(idx),
            model: m.model,
            score: Number(m.metrics?.[key] ?? 0),
            metrics: m.metrics ?? {},
          })),
        )
      } catch (e: any) {
        if (ignore) return
        setError(e?.response?.data?.error ?? e?.message ?? 'Failed to load model results')
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [selectedDatasetId, version])

  const chartData = useMemo(
    () => rows.map((r) => ({ name: r.model, score: r.score })),
    [rows],
  )

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-white">Model comparison</div>
              <div className="text-sm text-white/55">Metrics vary by problem type (accuracy / R² etc.).</div>
            </div>
            <Badge tone="info">AutoML</Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {best ? (
            <div className="mb-4 rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-4 text-sm text-white/80">
              Best Model: <span className="font-semibold text-white">{best.name}</span> · {scoreKey}:{' '}
              <span className="font-semibold text-white">
                {best.metrics?.[scoreKey] != null ? Number(best.metrics[scoreKey]).toFixed(3) : '—'}
              </span>
            </div>
          ) : null}
          {error ? <div className="mb-4 text-sm text-rose-200/90">{error}</div> : null}
          <div className="h-[360px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} layout="vertical" margin={{ left: 20, right: 14, top: 10, bottom: 10 }}>
                <CartesianGrid stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                <XAxis
                  type="number"
                  tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  domain={[0, 1]}
                />
                <YAxis
                  type="category"
                  dataKey="name"
                  tick={{ fill: 'rgba(255,255,255,0.65)', fontSize: 12 }}
                  axisLine={false}
                  tickLine={false}
                  width={140}
                />
                <Tooltip
                  formatter={(v) => [`${Number(v).toFixed(2)}`, 'Score']}
                  contentStyle={{
                    background: 'rgba(15, 23, 42, 0.92)',
                    border: '1px solid rgba(255,255,255,0.10)',
                    borderRadius: 14,
                    color: 'white',
                  }}
                />
                <Bar dataKey="score" fill="#6366F1" radius={[0, 10, 10, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <div className="text-sm font-semibold text-white">Detailed metrics</div>
          <div className="text-sm text-white/55">In Step 4/5 we’ll show per-metric tables and charts.</div>
        </CardHeader>
        <CardContent className="pt-4">
          <DataTable<any>
            columns={[
              { header: 'Model', cell: (r) => <span className="font-medium text-white">{r.model}</span> },
              {
                header: scoreKey.toUpperCase(),
                cell: (r) => (r.score != null ? Number(r.score).toFixed(3) : '—'),
              },
              { header: 'Metrics (JSON)', cell: (r) => <span className="text-white/60">{JSON.stringify(r.metrics)}</span> },
            ]}
            rows={rows}
          />
        </CardContent>
      </Card>
    </div>
  )
}

