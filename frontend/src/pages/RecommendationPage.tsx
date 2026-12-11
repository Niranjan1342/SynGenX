import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  Download,
  Rocket,
  Send,
  Server,
  Sparkles,
} from 'lucide-react'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { api, getApiErrorMessage } from '../lib/api'
import { useAppState } from '../lib/appState'
import type {
  AutoMLResult,
  DeployedModelInfo,
  PredictionResponse,
  TopModelEntry,
} from '../lib/types'
import { ErrorAlert } from '../components/ErrorAlert'
import { LoadingState } from '../components/LoadingState'
import { EmptyState } from '../components/EmptyState'
import { SkeletonCard } from '../components/ui/Skeleton'

function formatMetricVal(key: string, val: unknown): string {
  const num = Number(val)
  if (!Number.isFinite(num)) return '—'
  if (key === 'accuracy' || key === 'f1' || key === 'precision' || key === 'recall') {
    return `${(num * 100).toFixed(1)}%`
  }
  return num.toFixed(4)
}

function metricEntriesForProblem(
  metrics: Record<string, number>,
  problemType: 'classification' | 'regression',
): Array<{ key: string; label: string; value: string }> {
  if (problemType === 'classification') {
    return [
      { key: 'accuracy', label: 'Accuracy', value: formatMetricVal('accuracy', metrics.accuracy) },
      { key: 'precision', label: 'Precision (weighted)', value: formatMetricVal('precision', metrics.precision) },
      { key: 'recall', label: 'Recall (weighted)', value: formatMetricVal('recall', metrics.recall) },
      { key: 'f1', label: 'F1-score (weighted)', value: formatMetricVal('f1', metrics.f1) },
    ]
  }
  return [
    { key: 'r2', label: 'R²', value: formatMetricVal('r2', metrics.r2) },
    { key: 'mae', label: 'MAE', value: formatMetricVal('mae', metrics.mae) },
    { key: 'rmse', label: 'RMSE', value: formatMetricVal('rmse', metrics.rmse) },
  ]
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

export function RecommendationPage() {
  const { selectedDatasetId, version } = useAppState()

  const [modelsResult, setModelsResult] = useState<AutoMLResult | null>(null)
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [retryKey, setRetryKey] = useState(0)

  // Export state
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)
  const [exportSuccess, setExportSuccess] = useState<{
    filename: string
    metadata: Record<string, unknown> | null
  } | null>(null)

  // Deployment state
  const [deployment, setDeployment] = useState<DeployedModelInfo | null>(null)
  const [deployEndpoint, setDeployEndpoint] = useState<string>('/api/models/predict')
  const [confirmDeployOpen, setConfirmDeployOpen] = useState(false)
  const [deploying, setDeploying] = useState(false)
  const [deployError, setDeployError] = useState<string | null>(null)
  const [deploySuccess, setDeploySuccess] = useState<string | null>(null)

  // Prediction test state
  const [featureInputs, setFeatureInputs] = useState<Record<string, string>>({})
  const [predicting, setPredicting] = useState(false)
  const [predictError, setPredictError] = useState<string | null>(null)
  const [predictionResult, setPredictionResult] = useState<PredictionResponse | null>(null)

  useEffect(() => {
    let ignore = false
    async function load() {
      setLoading(true)
      setError(null)
      setModelsResult(null)
      setSelectedModelId(null)
      setExportSuccess(null)
      setExportError(null)
      try {
        const [analyticsResp, deploymentResp] = await Promise.all([
          api.get<any>('/analytics', { params: { datasetId: selectedDatasetId ?? undefined } }),
          api.get<{
            ok: boolean
            deployed: boolean
            deployment: DeployedModelInfo | null
            endpoint?: string
          }>('/models/deployment').catch(() => null),
        ])
        if (ignore) return

        const models = analyticsResp.data?.analytics?.analytics?.models as AutoMLResult | undefined
        if (models) {
          setModelsResult(models)
        }

        if (deploymentResp?.data?.ok) {
          setDeployment(deploymentResp.data.deployment ?? null)
          if (deploymentResp.data.endpoint) setDeployEndpoint(deploymentResp.data.endpoint)
        }
      } catch (e) {
        if (ignore) return
        setError(getApiErrorMessage(e, 'Failed to load model recommendations'))
      } finally {
        if (!ignore) setLoading(false)
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [selectedDatasetId, version, retryKey])

  // Sync prediction form inputs whenever deployed model changes
  useEffect(() => {
    if (!deployment?.feature_names) {
      setFeatureInputs({})
      return
    }
    const examples = deployment.feature_examples ?? {}
    const initial: Record<string, string> = {}
    for (const f of deployment.feature_names) {
      const ex = examples[f]
      initial[f] = ex !== undefined && ex !== null ? String(ex) : ''
    }
    setFeatureInputs(initial)
    setPredictionResult(null)
    setPredictError(null)
  }, [deployment?.model_id])

  const topModels: TopModelEntry[] = useMemo(() => {
    if (!modelsResult) return []
    if (Array.isArray(modelsResult.top_models) && modelsResult.top_models.length > 0) {
      return modelsResult.top_models.slice(0, 2)
    }
    // Backward-compatible fallback for older stored runs without top_models
    const sk = modelsResult.best_model?.score_key ?? (modelsResult.problem_type === 'regression' ? 'r2' : 'accuracy')
    const sorted = [...(modelsResult.metrics ?? [])].sort(
      (a, b) => Number(b.metrics?.[sk] ?? -1e9) - Number(a.metrics?.[sk] ?? -1e9),
    )
    return sorted.slice(0, 2).map((m, idx) => ({
      rank: idx + 1,
      model_id: m.model_id ?? '',
      model: m.model,
      score_key: sk,
      primary_score: Number(m.metrics?.[sk] ?? 0),
      metrics: m.metrics ?? {},
      cv_score: m.cv_score ?? null,
      tuned: Boolean(m.tuned),
      hyperparameters: m.hyperparameters,
      reason: `Ranked #${idx + 1} by ${sk.toUpperCase()}.`,
    }))
  }, [modelsResult])

  const selectedModel = useMemo(
    () => topModels.find((m) => m.model_id && m.model_id === selectedModelId) ?? null,
    [topModels, selectedModelId],
  )

  const canUseArtifactActions = Boolean(selectedModel?.model_id)

  async function handleExport() {
    if (!selectedModel?.model_id) return
    setExporting(true)
    setExportError(null)
    setExportSuccess(null)
    try {
      const [fileResp, metaResp] = await Promise.all([
        api.get(`/models/${encodeURIComponent(selectedModel.model_id)}/export`, {
          responseType: 'blob',
        }),
        api
          .get<{ ok: boolean; metadata: Record<string, unknown> }>(
            `/models/${encodeURIComponent(selectedModel.model_id)}/metadata`,
          )
          .catch(() => null),
      ])

      const meta = metaResp?.data?.metadata ?? null
      const filename =
        (typeof meta?.artifact_filename === 'string' && meta.artifact_filename) ||
        `${selectedModel.model.toLowerCase().replace(/[^a-z0-9]+/g, '_')}.pkl`

      triggerDownload(new Blob([fileResp.data], { type: 'application/octet-stream' }), filename)
      setExportSuccess({ filename, metadata: meta })
    } catch (e) {
      setExportError(getApiErrorMessage(e, 'Failed to export model artifact'))
    } finally {
      setExporting(false)
    }
  }

  function handleDownloadMetadata() {
    if (!exportSuccess?.metadata) return
    const jsonBlob = new Blob([JSON.stringify(exportSuccess.metadata, null, 2)], {
      type: 'application/json',
    })
    const metaName = exportSuccess.filename.replace(/\.pkl$/i, '.metadata.json')
    triggerDownload(jsonBlob, metaName)
  }

  async function handleConfirmDeploy() {
    if (!selectedModel?.model_id) return
    setDeploying(true)
    setDeployError(null)
    setDeploySuccess(null)
    try {
      const resp = await api.post<{
        ok: boolean
        deployment?: DeployedModelInfo
        endpoint?: string
        error?: string
      }>('/models/deploy', { modelId: selectedModel.model_id })

      if (!resp.data?.ok || !resp.data?.deployment) {
        setDeployError(resp.data?.error ?? 'Deployment failed')
        return
      }
      setDeployment(resp.data.deployment)
      if (resp.data.endpoint) setDeployEndpoint(resp.data.endpoint)
      setDeploySuccess(
        `${resp.data.deployment.model_name} is now deployed to the local prediction API.`,
      )
      setConfirmDeployOpen(false)
    } catch (e) {
      setDeployError(getApiErrorMessage(e, 'Failed to deploy model'))
    } finally {
      setDeploying(false)
    }
  }

  async function handlePredict(e: React.FormEvent) {
    e.preventDefault()
    if (!deployment) return

    setPredicting(true)
    setPredictError(null)
    setPredictionResult(null)

    const numericSet = new Set(deployment.numeric_features ?? [])
    const featuresPayload: Record<string, unknown> = {}
    for (const feat of deployment.feature_names) {
      const raw = featureInputs[feat] ?? ''
      if (numericSet.has(feat)) {
        if (raw.trim() === '') {
          setPredictError(`Feature "${feat}" is required and must be a number.`)
          setPredicting(false)
          return
        }
        const num = Number(raw)
        if (!Number.isFinite(num)) {
          setPredictError(`Feature "${feat}" must be a valid finite number.`)
          setPredicting(false)
          return
        }
        featuresPayload[feat] = num
      } else {
        if (raw.trim() === '') {
          setPredictError(`Feature "${feat}" is required.`)
          setPredicting(false)
          return
        }
        featuresPayload[feat] = raw
      }
    }

    try {
      const resp = await api.post<PredictionResponse>('/models/predict', {
        features: featuresPayload,
      })
      setPredictionResult(resp.data)
    } catch (err) {
      setPredictError(getApiErrorMessage(err, 'Prediction request failed'))
    } finally {
      setPredicting(false)
    }
  }

  const curlExample = useMemo(() => {
    if (!deployment) return ''
    const sample: Record<string, unknown> = {}
    const numericSet = new Set(deployment.numeric_features ?? [])
    for (const f of deployment.feature_names) {
      const ex = deployment.feature_examples?.[f]
      sample[f] = ex !== undefined ? ex : numericSet.has(f) ? 0 : 'value'
    }
    const baseUrl =
      import.meta.env.VITE_API_BASE_URL ?? `${window.location.origin}/api`
    return `curl -X POST ${baseUrl.replace(/\/api$/, '')}/api/models/predict \\\n  -H "Content-Type: application/json" \\\n  -d '${JSON.stringify({ features: sample })}'`
  }, [deployment])

  return (
    <div className="space-y-6">
      <div className="grid gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="text-sm font-semibold text-[#263445]">
                  Top 2 Model Selection, Export &amp; Deployment
                </div>
                <div className="text-sm text-[#667085]">
                  Compare the two highest-ranked models and explicitly select one to export or deploy.
                </div>
              </div>
              <Badge tone={topModels.length > 0 ? 'success' : 'warning'}>
                {topModels.length > 0
                  ? `${modelsResult?.problem_type ?? 'AutoML'} · Top ${topModels.length}`
                  : 'Not trained yet'}
              </Badge>
            </div>
          </CardHeader>

          <CardContent className="space-y-5 pt-4">
            {error ? (
              <ErrorAlert
                title="Recommendation unavailable"
                message={error}
                onRetry={() => setRetryKey((k) => k + 1)}
              />
            ) : null}

            {loading ? (
              <div className="space-y-4">
                <SkeletonCard />
                <LoadingState message="Loading Top 2 models…" indeterminate className="min-h-[80px]" />
              </div>
            ) : topModels.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-10 w-10" />}
                title="No trained models yet"
                description="Go to Model Training, select a dataset and target column, and train models first."
              />
            ) : (
              <>
                {modelsResult?.warnings && modelsResult.warnings.length > 0 ? (
                  <div className="space-y-1.5 rounded-2xl border border-[#A66A1F]/30 bg-[#A66A1F]/10 p-4 text-xs text-[#7D4F15]">
                    {modelsResult.warnings.map((w) => (
                      <div key={w} className="flex items-start gap-2">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#A66A1F]" />
                        <span>{w}</span>
                      </div>
                    ))}
                  </div>
                ) : null}

                {modelsResult?.problem_type === 'classification' && modelsResult.averaging_method ? (
                  <div className="text-xs text-[#667085]">
                    Classification Precision, Recall, and F1-score use{' '}
                    <span className="font-medium text-[#263445]">{modelsResult.averaging_method}</span> averaging
                    across classes.
                  </div>
                ) : null}

                <div className="grid gap-4 md:grid-cols-2">
                  {topModels.map((m) => {
                    const isSelected = Boolean(m.model_id && m.model_id === selectedModelId)
                    const isDeployed = Boolean(m.model_id && deployment?.model_id === m.model_id)
                    const metricList = metricEntriesForProblem(
                      m.metrics,
                      modelsResult?.problem_type ?? 'classification',
                    )
                    return (
                      <button
                        key={m.model_id || `${m.rank}-${m.model}`}
                        type="button"
                        onClick={() => {
                          if (m.model_id) {
                            setSelectedModelId(m.model_id)
                            setExportError(null)
                            setExportSuccess(null)
                            setDeployError(null)
                          }
                        }}
                        className={`text-left rounded-2xl border p-4 transition-colors ${
                          isSelected
                            ? 'border-[#355C85] bg-[#EAF0F6] ring-2 ring-[#355C85]/40'
                            : 'border-[#D5DCE5] bg-[#E9EDF2]/60 hover:border-[#355C85]/50 hover:bg-[#EAF0F6]/50'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <Badge tone={m.rank === 1 ? 'success' : 'info'}>Rank #{m.rank}</Badge>
                            {m.tuned ? (
                              <Badge tone="info">Optuna Tuned</Badge>
                            ) : (
                              <Badge tone="neutral">Default Params</Badge>
                            )}
                          </div>
                          {isDeployed ? <Badge tone="success">Deployed</Badge> : null}
                        </div>

                        <div className="mt-3 text-lg font-semibold text-[#263445]">{m.model}</div>
                        <div className="mt-1 text-xs text-[#667085]">
                          Primary ({m.score_key.toUpperCase()}):{' '}
                          <span className="font-semibold text-[#3F7D5A]">
                            {formatMetricVal(m.score_key, m.primary_score)}
                          </span>
                          {m.cv_score != null ? (
                            <span className="ml-2 text-[#667085]">
                              · Train CV: {formatMetricVal(m.score_key, m.cv_score)}
                            </span>
                          ) : null}
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2">
                          {metricList.map((entry) => (
                            <div
                              key={entry.key}
                              className="rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] px-2.5 py-2"
                            >
                              <div className="text-[11px] text-[#667085]">{entry.label}</div>
                              <div className="text-sm font-semibold text-[#263445]">{entry.value}</div>
                            </div>
                          ))}
                        </div>

                        <p className="mt-3 text-xs leading-relaxed text-[#667085]">{m.reason}</p>

                        <div className="mt-3 text-xs font-medium text-[#355C85]">
                          {isSelected ? '✓ Selected for export / deployment' : 'Click to select this model'}
                        </div>
                      </button>
                    )
                  })}
                </div>

                {topModels.length === 1 ? (
                  <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2] px-3 py-2 text-xs text-[#667085]">
                    Only one model trained successfully on this dataset
                    {modelsResult?.failed_models?.length
                      ? ` (${modelsResult.failed_models.map((f) => f.model).join(', ')} failed).`
                      : '.'}
                  </div>
                ) : null}

                {!canUseArtifactActions && topModels.length > 0 && !selectedModel ? (
                  <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2] px-3 py-2 text-xs text-[#667085]">
                    {topModels.some((m) => m.model_id)
                      ? 'Select one of the Top 2 models above to enable Export Model and Deploy Model.'
                      : 'This training run was created before artifact persistence was enabled. Re-run Model Training to export or deploy.'}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={handleExport}
                    loading={exporting}
                    disabled={!canUseArtifactActions || exporting || deploying}
                  >
                    <Download className="h-4 w-4" />
                    {exporting ? 'Exporting .pkl…' : 'Export Model (.pkl)'}
                  </Button>

                  <Button
                    type="button"
                    onClick={() => {
                      setDeployError(null)
                      setConfirmDeployOpen(true)
                    }}
                    loading={deploying}
                    disabled={!canUseArtifactActions || deploying || exporting}
                  >
                    <Rocket className="h-4 w-4" />
                    {deployment?.model_id === selectedModel?.model_id
                      ? 'Re-deploy Selected Model'
                      : 'Deploy Model'}
                  </Button>
                </div>

                {exportError ? <ErrorAlert title="Export failed" message={exportError} /> : null}
                {exportSuccess ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#3F7D5A]/30 bg-[#3F7D5A]/10 p-4 text-sm text-[#263445]">
                    <div>
                      <div className="font-semibold text-[#2D5E42]">
                        Exported {exportSuccess.filename}
                      </div>
                      <div className="text-xs text-[#3F7D5A]">
                        Loadable directly in Python with joblib.load(&quot;{exportSuccess.filename}&quot;).
                      </div>
                    </div>
                    {exportSuccess.metadata ? (
                      <Button type="button" size="sm" variant="secondary" onClick={handleDownloadMetadata}>
                        <Download className="h-3.5 w-3.5" />
                        Download metadata.json
                      </Button>
                    ) : null}
                  </div>
                ) : null}

                {deployError ? <ErrorAlert title="Deployment failed" message={deployError} /> : null}
                {deploySuccess ? (
                  <div className="rounded-2xl border border-[#3F7D5A]/30 bg-[#3F7D5A]/10 p-4 text-sm text-[#263445]">
                    <div className="font-semibold text-[#2D5E42]">Deployment active</div>
                    <div className="text-xs text-[#3F7D5A]">{deploySuccess}</div>
                  </div>
                ) : null}
              </>
            )}
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
                <BrainCircuit className="h-4 w-4 text-[#355C85]" />
                Export vs Deploy
              </div>
              <div className="text-sm text-[#667085]">How each action works in SynGenX.</div>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-xs leading-relaxed text-[#667085]">
              <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-3.5">
                <div className="font-semibold text-[#263445]">Export Model</div>
                <p className="mt-1">
                  Downloads the complete preprocessing-and-model scikit-learn pipeline as a{' '}
                  <code className="font-medium text-[#355C85]">.pkl</code> file (plus{' '}
                  <code className="font-medium text-[#355C85]">metadata.json</code>) for offline or external use with{' '}
                  <code className="font-medium text-[#355C85]">joblib.load()</code>.
                </p>
              </div>
              <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-3.5">
                <div className="font-semibold text-[#263445]">Deploy Model</div>
                <p className="mt-1">
                  Registers and loads the selected pipeline into SynGenX&apos;s local prediction API (
                  <code className="font-medium text-[#355C85]">POST /api/models/predict</code>) so you can score new
                  records immediately.
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
                  <Server className="h-4 w-4 text-[#3F7D5A]" />
                  Deployment Status
                </div>
                <Badge tone={deployment ? 'success' : 'neutral'}>
                  {deployment ? 'Local API Active' : 'Not Deployed'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 pt-4 text-xs text-[#667085]">
              {deployment ? (
                <>
                  <div className="space-y-1 rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-3.5">
                    <div className="text-sm font-semibold text-[#263445]">{deployment.model_name}</div>
                    <div>Problem: {deployment.problem_type}</div>
                    <div>Target: {deployment.target_column}</div>
                    <div>Features: {deployment.feature_names.length}</div>
                    <div>Deployed at: {new Date(deployment.deployed_at).toLocaleString()}</div>
                    <div>
                      Endpoint: <code className="font-medium text-[#3F7D5A]">POST {deployEndpoint}</code>
                    </div>
                  </div>
                  <pre className="overflow-x-auto rounded-xl border border-[#D5DCE5] bg-[#172C49] p-3 text-[11px] text-slate-100">
                    {curlExample}
                  </pre>
                </>
              ) : (
                <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-3.5 text-[#667085]">
                  No model is currently deployed. Select one of the Top 2 models and click Deploy Model.
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      {deployment ? (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
                  <Sparkles className="h-4 w-4 text-[#355C85]" />
                  Test Deployed Model ({deployment.model_name})
                </div>
                <div className="text-sm text-[#667085]">
                  Send a live prediction request to <code className="font-medium text-[#355C85]">POST {deployEndpoint}</code>{' '}
                  for target <span className="font-medium text-[#263445]">{deployment.target_column}</span>.
                </div>
              </div>
              <Badge tone="info">Local API</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <form onSubmit={handlePredict} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {deployment.feature_names.map((feat) => {
                  const isNum = deployment.numeric_features.includes(feat)
                  return (
                    <div key={feat}>
                      <label className="block text-xs font-medium text-[#263445]">
                        {feat}{' '}
                        <span className="text-[#667085]">({isNum ? 'number' : 'category'})</span>
                      </label>
                      <Input
                        className="mt-1"
                        type={isNum ? 'number' : 'text'}
                        step="any"
                        value={featureInputs[feat] ?? ''}
                        onChange={(e) =>
                          setFeatureInputs((prev) => ({ ...prev, [feat]: e.target.value }))
                        }
                        placeholder={isNum ? '0.0' : 'Enter value…'}
                      />
                    </div>
                  )
                })}
              </div>

              <Button type="submit" loading={predicting} disabled={predicting}>
                <Send className="h-4 w-4" />
                {predicting ? 'Predicting…' : 'Run Prediction'}
              </Button>
            </form>

            {predictError ? <ErrorAlert title="Prediction error" message={predictError} /> : null}

            {predictionResult ? (
              <div className="rounded-2xl border border-[#3F7D5A]/30 bg-[#3F7D5A]/10 p-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-[#3F7D5A]">
                  Prediction Result ({predictionResult.target_column})
                </div>
                <div className="mt-1 text-2xl font-semibold text-[#263445]">
                  {String(predictionResult.predictions?.[0] ?? '—')}
                </div>
                {predictionResult.probabilities?.[0] ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {Object.entries(predictionResult.probabilities[0]).map(([cls, prob]) => (
                      <Badge key={cls} tone="info">
                        {cls}: {(prob * 100).toFixed(1)}%
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Modal
        open={confirmDeployOpen}
        onClose={() => !deploying && setConfirmDeployOpen(false)}
        title="Confirm Local API Deployment"
        description="The selected trained pipeline will be loaded into the local prediction service."
      >
        {selectedModel ? (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4 text-sm">
              <div className="font-semibold text-[#263445]">
                Rank #{selectedModel.rank}: {selectedModel.model}
              </div>
              <div className="mt-1 text-xs text-[#667085]">
                {selectedModel.score_key.toUpperCase()}:{' '}
                {formatMetricVal(selectedModel.score_key, selectedModel.primary_score)} ·{' '}
                {selectedModel.tuned ? 'Optuna Tuned' : 'Default/Predefined Params'}
              </div>
              {deployment ? (
                <div className="mt-2 text-xs text-[#A66A1F]">
                  This will replace the currently deployed model ({deployment.model_name}). If loading fails,
                  your previous deployment is preserved.
                </div>
              ) : null}
            </div>

            {deployError ? <ErrorAlert title="Deployment failed" message={deployError} /> : null}

            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setConfirmDeployOpen(false)}
                disabled={deploying}
              >
                Cancel
              </Button>
              <Button type="button" onClick={handleConfirmDeploy} loading={deploying} disabled={deploying}>
                <Rocket className="h-4 w-4" />
                {deploying ? 'Deploying…' : 'Confirm Deploy'}
              </Button>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  )
}
