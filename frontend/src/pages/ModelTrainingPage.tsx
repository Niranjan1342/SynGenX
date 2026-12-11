import { useEffect, useMemo, useState } from 'react'
import { AlertTriangle, Cpu, Layers, Play } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { Input } from '../components/ui/Input'
import { Select } from '../components/ui/Select'
import { api, getApiErrorMessage, trainApi } from '../lib/api'
import { bumpRefresh, useAppState } from '../lib/appState'
import type { AutoMLResult, ColumnDetectionInfo, ColumnType } from '../lib/types'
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
  const [problemType, setProblemType] = useState<'auto' | 'classification' | 'regression'>('auto')
  const [nTrials, setNTrials] = useState<number>(15)

  // Advanced mixed-data preprocessing options
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [textMode, setTextMode] = useState<'embeddings' | 'tfidf' | 'compare'>('embeddings')
  const [embeddingModel, setEmbeddingModel] = useState('sentence-transformers/all-MiniLM-L6-v2')
  const [embeddingBatchSize, setEmbeddingBatchSize] = useState<number>(32)
  const [columnOverrides, setColumnOverrides] = useState<Record<string, ColumnType>>({})

  // Column inspection state
  const [inspecting, setInspecting] = useState(false)
  const [detection, setDetection] = useState<ColumnDetectionInfo | null>(null)
  const [inspectError, setInspectError] = useState<string | null>(null)

  const [running, setRunning] = useState(false)
  const [trainElapsed, setTrainElapsed] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<AutoMLResult | null>(null)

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
      setColumnOverrides({})
      setDetection(null)
      return
    }
    setTargetColumn(selected.target_column ?? '')
    setColumnOverrides({})
  }, [selected?.id, selected?.target_column])

  useEffect(() => {
    if (!selected?.id || !targetColumn.trim()) {
      setDetection(null)
      setInspectError(null)
      return
    }
    let ignore = false
    async function inspect() {
      setInspecting(true)
      setInspectError(null)
      try {
        const resp = await api.post<{ ok: boolean; detection?: ColumnDetectionInfo }>(
          `/datasets/${selected!.id}/inspect-columns`,
          {
            targetColumn: targetColumn.trim(),
            textMode,
            columnOverrides: Object.keys(columnOverrides).length ? columnOverrides : undefined,
          },
        )
        if (!ignore && resp.data?.ok && resp.data.detection) {
          setDetection(resp.data.detection)
        }
      } catch (e) {
        if (!ignore) {
          setInspectError(getApiErrorMessage(e, 'Could not inspect column types'))
          setDetection(null)
        }
      } finally {
        if (!ignore) setInspecting(false)
      }
    }
    inspect()
    return () => {
      ignore = true
    }
  }, [selected?.id, targetColumn, textMode, columnOverrides])

  useEffect(() => {
    if (!running) {
      setTrainElapsed(0)
      return
    }
    const started = Date.now()
    const id = window.setInterval(() => {
      setTrainElapsed((Date.now() - started) / 1000)
    }, 250)
    return () => window.clearInterval(id)
  }, [running])

  async function start() {
    if (running) return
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

    const trialsClamped = Math.max(1, Math.min(50, Number.isFinite(nTrials) ? Math.round(nTrials) : 15))
    const batchClamped = Math.max(1, Math.min(256, Number.isFinite(embeddingBatchSize) ? Math.round(embeddingBatchSize) : 32))

    setRunning(true)
    setError(null)
    setResult(null)

    const payload = {
      datasetId: selected.id,
      targetColumn: target,
      nTrials: trialsClamped,
      problemType,
      textMode,
      embeddingModel: embeddingModel.trim() || 'sentence-transformers/all-MiniLM-L6-v2',
      embeddingBatchSize: batchClamped,
      columnOverrides: Object.keys(columnOverrides).length ? columnOverrides : undefined,
    }

    try {
      const resp = await trainApi.post<{ ok: boolean; error?: string; result?: AutoMLResult }>(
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

  const counts = detection?.counts

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-[#263445]">AutoML training</div>
              <div className="text-sm text-[#667085]">
                Automatic mixed-data preprocessing (numerical, categorical, boolean, datetime, and local vector embeddings) with Optuna CV.
              </div>
            </div>
            <Badge tone="info">Optuna CV + Embeddings</Badge>
          </div>
        </CardHeader>
        <CardContent className="space-y-4 pt-4">
          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">Dataset</div>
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
              <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">Target column</div>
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
            </div>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">Problem type</div>
              <div className="mt-2">
                <Select
                  value={problemType}
                  onChange={(e) => setProblemType(e.target.value as 'auto' | 'classification' | 'regression')}
                >
                  <option value="auto">Auto-detect from target</option>
                  <option value="classification">Classification</option>
                  <option value="regression">Regression</option>
                </Select>
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
                Optuna trials (Random Forest)
              </div>
              <div className="mt-2">
                <Input
                  type="number"
                  min={1}
                  max={50}
                  value={nTrials}
                  onChange={(e) => setNTrials(Number(e.target.value))}
                />
              </div>
            </div>
          </div>

          {/* Detected column types & preprocessing summary */}
          {targetColumn && (inspecting || detection || inspectError) ? (
            <div className="space-y-3 rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
                  <Layers className="h-3.5 w-3.5 text-[#355C85]" />
                  Automatic Preprocessing Plan
                </div>
                {inspecting ? <span className="text-xs text-[#667085]">Detecting column types…</span> : null}
              </div>

              {inspectError ? (
                <div className="text-xs text-[#B54747]">{inspectError}</div>
              ) : null}

              {counts ? (
                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                  <div className="rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] px-3 py-2">
                    <span className="text-[#667085]">Numerical Columns:</span>{' '}
                    <span className="font-semibold text-[#263445]">{counts.numerical}</span>
                  </div>
                  <div className="rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] px-3 py-2">
                    <span className="text-[#667085]">Categorical Columns:</span>{' '}
                    <span className="font-semibold text-[#263445]">{counts.categorical}</span>
                  </div>
                  <div className="rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] px-3 py-2">
                    <span className="text-[#667085]">Free-form Text:</span>{' '}
                    <span className="font-semibold text-[#263445]">{counts.text}</span>
                  </div>
                  <div className="rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] px-3 py-2">
                    <span className="text-[#667085]">Boolean Columns:</span>{' '}
                    <span className="font-semibold text-[#263445]">{counts.boolean}</span>
                  </div>
                  <div className="rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] px-3 py-2">
                    <span className="text-[#667085]">Datetime Columns:</span>{' '}
                    <span className="font-semibold text-[#263445]">{counts.datetime}</span>
                  </div>
                  <div className="rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] px-3 py-2">
                    <span className="text-[#667085]">Excluded Identifiers:</span>{' '}
                    <span className="font-semibold text-[#263445]">{counts.identifier}</span>
                  </div>
                </div>
              ) : null}

              {detection?.transformations ? (
                <div className="max-h-[180px] overflow-y-auto rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] p-2.5">
                  <div className="grid gap-1.5 text-xs sm:grid-cols-2">
                    {Object.entries(detection.transformations).map(([col, tx]) => (
                      <div key={col} className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 hover:bg-[#EAF0F6]">
                        <span className="truncate font-medium text-[#263445]">{col}</span>
                        <span className="shrink-0 text-[#355C85]">→ {tx}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Collapsible Advanced Configuration */}
          <div>
            <button
              type="button"
              className="text-xs font-medium text-[#355C85] hover:underline"
              onClick={() => setAdvancedOpen((v) => !v)}
            >
              {advancedOpen ? 'Hide Advanced Preprocessing Settings' : 'Advanced Preprocessing & Embedding Settings'}
            </button>

            {advancedOpen ? (
              <div className="mt-2 space-y-3 rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4">
                <div className="grid gap-3 md:grid-cols-3">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#667085]">
                      Text representation
                    </label>
                    <Select
                      className="mt-1 h-9"
                      value={textMode}
                      onChange={(e) => setTextMode(e.target.value as 'embeddings' | 'tfidf' | 'compare')}
                    >
                      <option value="embeddings">Vector Embeddings (default)</option>
                      <option value="tfidf">TF-IDF Vectorizer</option>
                      <option value="compare">Compare Embeddings vs TF-IDF</option>
                    </Select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#667085]">
                      Embedding model
                    </label>
                    <Input
                      className="mt-1 h-9"
                      value={embeddingModel}
                      onChange={(e) => setEmbeddingModel(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#667085]">
                      Embedding batch size
                    </label>
                    <Input
                      className="mt-1 h-9"
                      type="number"
                      min={1}
                      max={256}
                      value={embeddingBatchSize}
                      onChange={(e) => setEmbeddingBatchSize(Number(e.target.value))}
                    />
                  </div>
                </div>

                {detection?.column_types ? (
                  <div>
                    <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#667085]">
                      Manual column-type overrides (optional)
                    </div>
                    <div className="grid max-h-[160px] gap-2 overflow-y-auto sm:grid-cols-2">
                      {Object.entries(detection.column_types).map(([col, colType]) => (
                        <div key={col} className="flex items-center justify-between gap-2 rounded-lg bg-[#F7F8FA] px-2.5 py-1.5 text-xs border border-[#D5DCE5]">
                          <span className="truncate font-medium text-[#263445]">{col}</span>
                          <Select
                            className="h-7 w-[130px] text-xs"
                            value={columnOverrides[col] ?? colType}
                            onChange={(e) => {
                              const val = e.target.value as ColumnType
                              setColumnOverrides((prev) => ({ ...prev, [col]: val }))
                            }}
                          >
                            <option value="numerical">numerical</option>
                            <option value="categorical">categorical</option>
                            <option value="text">text (embeddings)</option>
                            <option value="boolean">boolean</option>
                            <option value="datetime">datetime</option>
                            <option value="identifier">identifier (exclude)</option>
                          </Select>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4">
            <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">Selected dataset info</div>
            <div className="mt-2 text-sm font-medium text-[#263445]">{selected?.filename ?? '—'}</div>
            <div className="mt-2 text-xs text-[#667085]">
              Rows: {selected?.row_count ?? '—'} · Columns: {selected?.column_count ?? '—'}
            </div>
            <div className="mt-1 text-xs text-[#667085]">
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
          </div>

          {running ? (
            <LoadingState
              message="Training Mixed-Data AutoML Pipeline…"
              submessage={`Elapsed: ${trainElapsed.toFixed(1)}s · Validating dataset, detecting columns, generating embeddings, running Optuna CV & evaluating models.`}
              indeterminate
            />
          ) : null}

          {error ? (
            <ErrorAlert title="Model training failed" message={error} onRetry={start} />
          ) : null}

          {result && !running ? (
            <div className="space-y-3 rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-sm font-semibold text-[#263445]">Training complete</div>
                <Badge tone="success">
                  {result.problem_type} ({result.problem_type_source === 'user_override' ? 'override' : 'auto'})
                </Badge>
              </div>

              <div className="text-sm text-[#263445]">
                Top ranked model:{' '}
                <span className="font-semibold text-[#263445]">{result.best_model?.name ?? '—'}</span>
                {result.best_model?.score_key ? (
                  <span className="ml-2 text-xs font-medium text-[#3F7D5A]">
                    ({result.best_model.score_key}:{' '}
                    {Number(result.best_model.metrics?.[result.best_model.score_key] ?? 0).toFixed(3)})
                  </span>
                ) : null}
              </div>

              {result.text_processing?.has_text_columns ? (
                <div className="text-xs text-[#667085]">
                  Text processing: <span className="font-medium text-[#263445]">{result.text_processing.selected_mode}</span>
                  {result.text_processing.embedding_model ? ` (${result.text_processing.embedding_model})` : ''}
                  {result.text_processing.comparison
                    ? ` · CV comparison: Embeddings=${result.text_processing.comparison.embeddings_cv_score?.toFixed(3) ?? '—'} vs TF-IDF=${result.text_processing.comparison.tfidf_cv_score?.toFixed(3) ?? '—'}`
                    : ''}
                </div>
              ) : null}

              {result.dataset_validation ? (
                <div className="text-xs text-[#667085]">
                  Usable rows: {result.dataset_validation.usable_rows} (Train: {result.dataset_validation.train_rows} / Test:{' '}
                  {result.dataset_validation.test_rows}) · Features: {result.dataset_validation.feature_count}
                </div>
              ) : null}

              {result.optuna ? (
                <div className="text-xs text-[#667085]">
                  Optuna ({result.optuna.tuned_model ?? 'Random Forest'}): {result.optuna.n_trials_completed ?? 0}/
                  {result.optuna.n_trials_requested ?? nTrials} trials ({result.optuna.status})
                  {result.optuna.n_trials_failed ? ` · Failed trials: ${result.optuna.n_trials_failed}` : ''}
                  {result.optuna.best_value != null ? ` · Best CV ${result.optuna.cv_scoring}: ${result.optuna.best_value.toFixed(3)}` : ''}
                </div>
              ) : null}

              {result.warnings && result.warnings.length > 0 ? (
                <div className="space-y-1 rounded-xl border border-[#A66A1F]/30 bg-[#A66A1F]/10 p-3 text-xs text-[#7D4F15]">
                  {result.warnings.map((w) => (
                    <div key={w} className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A66A1F]" />
                      <span>{w}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              <div className="text-xs text-[#667085]">
                Open <span className="font-medium text-[#263445]">Recommendation</span> to inspect the Top 2 models, export a .pkl artifact, or deploy to the prediction API.
              </div>
            </div>
          ) : !running ? (
            <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4 text-sm text-[#667085]">
              Select a dataset, choose a target column, then click Train models.
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div className="text-sm font-semibold text-[#263445]">Models included</div>
            <div className="text-sm text-[#667085]">
              Random Forest is tuned with Optuna CV; all other models use predefined parameters.
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            <div className="space-y-2 text-sm text-[#263445]">
              {[
                { name: 'Random Forest', badge: 'Optuna Tuned' },
                { name: 'Gradient Boosting', badge: 'Default (Dense)' },
                { name: 'XGBoost', badge: 'Predefined' },
                { name: 'SVM / SVR', badge: 'Default' },
                { name: 'Linear / Logistic', badge: 'Baseline' },
              ].map((m) => (
                <div
                  key={m.name}
                  className="flex items-center justify-between rounded-xl border border-[#D5DCE5] bg-[#E9EDF2] px-4 py-3"
                >
                  <span>{m.name}</span>
                  <span className="inline-flex items-center gap-2 text-xs text-[#667085]">
                    {m.badge}
                    <Cpu className="h-4 w-4 text-[#355C85]" />
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
