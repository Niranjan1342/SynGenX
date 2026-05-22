import { useEffect, useState } from 'react'
import { BrainCircuit, CheckCircle2 } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { api, getApiErrorMessage } from '../lib/api'
import { useAppState } from '../lib/appState'
import { ErrorAlert } from '../components/ErrorAlert'
import { LoadingState } from '../components/LoadingState'
import { EmptyState } from '../components/EmptyState'
import { SkeletonCard } from '../components/ui/Skeleton'

export function RecommendationPage() {
  const { selectedDatasetId, version } = useAppState()
  const [best, setBest] = useState<{
    name?: string
    score_key?: string
    metrics?: Record<string, number>
  } | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    let ignore = false
    async function load() {
      setLoading(true)
      setError(null)
      setBest(null)
      try {
        const resp = await api.get<any>('/analytics', {
          params: { datasetId: selectedDatasetId ?? undefined },
        })
        if (ignore) return
        const models = resp.data?.analytics?.analytics?.models
        if (!models) return
        setProblem(models.problem_type ?? null)
        setBest(models.best_model ?? null)
      } catch (e) {
        if (ignore) return
        setError(getApiErrorMessage(e, 'Failed to load recommendation'))
      } finally {
        if (!ignore) setLoading(false)
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [selectedDatasetId, version, retryKey])

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-white">Best model recommendation</div>
              <div className="text-sm text-white/55">Automatically selects the top performer.</div>
            </div>
            <Badge tone={best ? 'success' : 'warning'}>{best ? 'Recommended' : 'Not trained yet'}</Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {error ? (
            <ErrorAlert
              className="mb-4"
              title="Recommendation unavailable"
              message={error}
              onRetry={() => setRetryKey((k) => k + 1)}
            />
          ) : null}

          {loading ? (
            <div className="space-y-4">
              <SkeletonCard />
              <LoadingState message="Loading recommendation…" indeterminate className="min-h-[80px]" />
            </div>
          ) : !best ? (
            <EmptyState
              icon={<CheckCircle2 className="h-10 w-10" />}
              title="No recommendation yet"
              description="Train models on your dataset to see the best model and metrics."
            />
          ) : (
            <div className="animate-fade-in-up rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-emerald-100/80">
                    Best Model
                  </div>
                  <div className="mt-2 text-2xl font-semibold text-white">{best?.name ?? '—'}</div>
                  <div className="mt-1 text-sm text-white/70">
                    {best?.score_key
                      ? `${best.score_key}: ${Number(best.metrics?.[best.score_key] ?? 0).toFixed(3)}`
                      : 'Metrics available after training'}
                  </div>
                </div>
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-emerald-500/15 ring-1 ring-emerald-500/25">
                  <CheckCircle2 className="h-6 w-6 text-emerald-100" />
                </div>
              </div>
              <div className="mt-4 text-sm leading-relaxed text-white/65">
                {problem
                  ? `Detected problem type: ${problem}. This model achieved the highest validation score for your target.`
                  : 'Select a dataset and run training to generate a recommendation.'}
              </div>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" disabled>
              Deploy model (later)
            </Button>
            <Button type="button" variant="secondary" disabled>
              Export artifacts
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <BrainCircuit className="h-4 w-4 text-white/70" />
              AI insights
            </div>
            <div className="text-sm text-white/55">Human-readable takeaways from the data.</div>
          </CardHeader>
          <CardContent className="pt-4">
            <ul className="space-y-3 text-sm text-white/70">
              {[
                'Review feature distributions before deploying models.',
                'Check missing-value rates in the Analytics page.',
                'Compare all trained models on the Model Comparison page.',
              ].map((text) => (
                <li
                  key={text}
                  className="animate-fade-in-up rounded-2xl border border-white/10 bg-black/10 p-4 leading-relaxed transition-colors hover:border-white/15"
                >
                  {text}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
