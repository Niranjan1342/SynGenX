import { useEffect, useMemo, useState } from 'react'
import { Cpu, Play, Wand2 } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { Select } from '../components/ui/Select'
import { api, getApiErrorMessage, trainApi } from '../lib/api'
import { bumpRefresh, useAppState } from '../lib/appState'
import { ErrorAlert } from '../components/ErrorAlert'
import { LoadingState } from '../components/LoadingState'

type DatasetRow = {
  id: string
  filename: string
  row_count?: number | null
  column_count?: number | null
  target_column?: string | null
  columns?: Array<{ name: string } | string>
  status?: string
}

function columnNamesFromDataset(d: DatasetRow | null): string[] {
  const raw = d?.columns
  if (!Array.isArray(raw)) return []
  return raw
    .map((c) => (typeof c === 'string' ? c : c?.name))
    .filter((n): n is string => typeof n === 'string' && n.length > 0)
}

export function ModelTrainingPage() {
  const { selectedDatasetId, version } = useAppState()
  const [datasets, setDatasets] = useState<DatasetRow[]>([])
  const [datasetId, setDatasetId] = useState<string | null>(selectedDatasetId)
  const [targetColumn, setTargetColumn] = useState('')
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<Record<string, unknown> | null>(null)

  useEffect(() => {
    setDatasetId(selectedDatasetId)
  }, [selectedDatasetId])

  useEffect(() => {
    let ignore = false
    async function load() {
      try {
        const resp = await api.get<{ ok: boolean; datasets: DatasetRow[] }>('/datasets')
        if (ignore) return
        if (resp.data.ok) setDatasets(resp.data.datasets ?? [])
      } catch (e) {
        if (!ignore) {
          console.error('[ModelTraining] failed to load datasets', e)
          setDatasets([])
        }
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [version])

  const selected = useMemo(
    () => datasets.find((d) => d.id === datasetId) ?? null,
    [datasets, datasetId],
  )

  const columnOptions = useMemo(() => columnNamesFromDataset(selected), [selected])

  useEffect(() => {
    if (!selected) {
      setTargetColumn('')
      return
    }
    setTargetColumn(selected.target_column ?? '')
  }, [selected?.id, selected?.target_column])

  async function start() {
    if (!selected?.id) {
      setError('Select a dataset before training.')
      return
    }

    const target = targetColumn.trim()
    if (!target) {
      setError('Select a target column before training.')
      return
    }
    if (columnOptions.length && !columnOptions.includes(target)) {
      setError(`Target column "${target}" is not in this dataset.`)
      return
    }

    setRunning(true)
    setError(null)
    setResult(null)

    const payload = {
      datasetId: selected.id,
      targetColumn: target,
      nTrials: 15,
    }
    console.log('[ModelTraining] POST /train-models', payload)

    try {
      const resp = await trainApi.post<{ ok: boolean; error?: string; result?: Record<string, unknown> }>(
        '/train-models',
        payload,
      )
      if (!resp.data?.ok) {
        setError(resp.data?.error ?? 'Training failed')
        return
      }
      setResult(resp.data.result ?? null)
      bumpRefresh()
    } catch (e) {
      console.error('[ModelTraining] training failed', e)
      setError(getApiErrorMessage(e, 'Training failed'))
    } finally {
      setRunning(false)
    }
  }

  const problemHint =
    selected?.target_column || targetColumn
      ? 'Problem type (regression vs classification) is detected automatically from the target column.'
      : null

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
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-white/45">Target column</div>
              <div className="mt-2">
                <Select
                  value={targetColumn}
                  onChange={(e) => setTargetColumn(e.target.value)}
                  disabled={!selected || columnOptions.length === 0}
                >
                  <option value="" disabled>
                    {columnOptions.length ? 'Select target…' : 'No column metadata — upload dataset first'}
                  </option>
                  {columnOptions.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </Select>
              </div>
              {problemHint ? <div className="mt-2 text-xs text-white/45">{problemHint}</div> : null}
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-black/10 p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-white/45">Selected dataset info</div>
            <div className="mt-2 text-sm text-white">{selected?.filename ?? '—'}</div>
            <div className="mt-2 text-xs text-white/55">
              Rows: {selected?.row_count ?? '—'} · Columns: {selected?.column_count ?? '—'}
            </div>
            <div className="mt-1 text-xs text-white/55">
              Saved target: {selected?.target_column ?? 'not set'}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={start}
              loading={running}
              disabled={running || !selected?.id || !targetColumn.trim()}
            >
              <Play className="h-4 w-4" />
              {running ? 'Training Models…' : 'Train models'}
            </Button>
            <Button type="button" variant="secondary" disabled>
              <Wand2 className="h-4 w-4" />
              Auto-tune hyperparams
            </Button>
          </div>

          {running ? (
            <LoadingState
              message="Training Models…"
              submessage="AutoML is tuning hyperparameters with Optuna. This may take a few minutes."
              indeterminate
            />
          ) : null}

          {error ? (
            <ErrorAlert title="Model training failed" message={error} onRetry={start} />
          ) : null}
          {result && !running ? (
            <div className="rounded-2xl border border-white/10 bg-black/10 p-4">
              <div className="text-sm font-semibold text-white">Training complete</div>
              <div className="mt-2 text-sm text-white/70">
                Best model:{' '}
                <span className="font-semibold text-white">
                  {(result as { best_model?: { name?: string } }).best_model?.name ?? '—'}
                </span>
              </div>
              <div className="mt-1 text-xs text-white/55">
                Score: {(result as { best_model?: { score_key?: string; metrics?: Record<string, number> } }).best_model?.score_key ?? '—'} ={' '}
                {(() => {
                  const bm = (result as { best_model?: { score_key?: string; metrics?: Record<string, number> } })
                    .best_model
                  const key = bm?.score_key
                  const val = key && bm?.metrics ? bm.metrics[key] : null
                  return val != null ? Number(val).toFixed(3) : '—'
                })()}
              </div>
              <div className="mt-3 text-xs text-white/45">
                Go to Model Comparison and Recommendation to see full results.
              </div>
            </div>
          ) : !running ? (
            <div className="rounded-2xl border border-white/10 bg-black/10 p-4 text-sm text-white/60">
              Select a dataset, choose a target column, then click Train models.
            </div>
          ) : null}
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
