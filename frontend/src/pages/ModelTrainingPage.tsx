import { useEffect, useMemo, useState } from 'react'
import { Cpu, Play, Wand2 } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { Select } from '../components/ui/Select'
import { api } from '../lib/api'
import { bumpRefresh, useAppState } from '../lib/appState'

export function ModelTrainingPage() {
  const { selectedDatasetId, version } = useAppState()
  const [datasets, setDatasets] = useState<any[]>([])
  const [datasetId, setDatasetId] = useState<string | null>(selectedDatasetId)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<any | null>(null)

  useEffect(() => {
    setDatasetId(selectedDatasetId)
  }, [selectedDatasetId])

  useEffect(() => {
    let ignore = false
    async function load() {
      try {
        const resp = await api.get<{ ok: boolean; datasets: any[] }>('/datasets')
        if (ignore) return
        if (resp.data.ok) setDatasets(resp.data.datasets ?? [])
      } catch {
        if (!ignore) setDatasets([])
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [version])

  const selected = useMemo(() => datasets.find((d) => d.id === datasetId) ?? null, [datasets, datasetId])

  async function start() {
    if (!selected?.id) return
    setRunning(true)
    setError(null)
    setResult(null)
    try {
      const resp = await api.post('/train-models', { datasetId: selected.id, nTrials: 15 })
      if (!resp.data?.ok) {
        setError(resp.data?.error ?? 'Training failed')
        return
      }
      setResult(resp.data.result)
      bumpRefresh()
    } catch (e: any) {
      setError(e?.response?.data?.error ?? e?.message ?? 'Training failed')
    } finally {
      setRunning(false)
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-white">AutoML training</div>
              <div className="text-sm text-white/55">
                Detects regression/classification and tunes models using Optuna.
              </div>
            </div>
            <Badge tone="info">Optuna</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-white/45">Dataset</div>
              <div className="mt-2">
                <Select value={datasetId ?? ''} onChange={(e) => setDatasetId(e.target.value || null)}>
                  <option value="" disabled>
                    Select a dataset…
                  </option>
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.filename}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="rounded-2xl border border-white/10 bg-black/10 p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-white/45">Selected dataset info</div>
              <div className="mt-2 text-sm text-white">{selected?.filename ?? '—'}</div>
              <div className="mt-2 text-xs text-white/55">
                Rows: {selected?.row_count ?? '—'} · Columns: {selected?.column_count ?? '—'}
              </div>
              <div className="mt-1 text-xs text-white/55">Target column: {selected?.target_column ?? '—'}</div>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" onClick={start} disabled={running || !selected?.id}>
              <Play className="h-4 w-4" />
              {running ? 'Training…' : 'Train models'}
            </Button>
            <Button type="button" variant="secondary" disabled>
              <Wand2 className="h-4 w-4" />
              Auto-tune hyperparams
            </Button>
          </div>

          {error ? <div className="text-sm text-rose-200/90">{error}</div> : null}
          {result ? (
            <div className="rounded-2xl border border-white/10 bg-black/10 p-4">
              <div className="text-sm font-semibold text-white">Training complete</div>
              <div className="mt-2 text-sm text-white/70">
                Best model: <span className="font-semibold text-white">{result.best_model?.name ?? '—'}</span>
              </div>
              <div className="mt-1 text-xs text-white/55">
                Score: {result.best_model?.score_key ?? '—'} ={' '}
                {result.best_model?.metrics?.[result.best_model?.score_key] != null
                  ? Number(result.best_model.metrics[result.best_model.score_key]).toFixed(3)
                  : '—'}
              </div>
              <div className="mt-3 text-xs text-white/45">
                Go to Model Comparison and Recommendation to see full results.
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-black/10 p-4 text-sm text-white/60">
              Select a dataset and click Train models to start AutoML.
            </div>
          )}
        </CardContent>
      </Card>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div className="text-sm font-semibold text-white">Models included</div>
            <div className="text-sm text-white/55">Based on detected problem type.</div>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="space-y-2 text-sm text-white/70">
              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
                <span>Random Forest</span>
                <Cpu className="h-4 w-4 text-white/60" />
              </div>
              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
                <span>Gradient Boosting</span>
                <Cpu className="h-4 w-4 text-white/60" />
              </div>
              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
                <span>XGBoost</span>
                <Cpu className="h-4 w-4 text-white/60" />
              </div>
              <div className="flex items-center justify-between rounded-2xl border border-white/10 bg-white/5 px-4 py-3">
                <span>SVR</span>
                <Cpu className="h-4 w-4 text-white/60" />
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

