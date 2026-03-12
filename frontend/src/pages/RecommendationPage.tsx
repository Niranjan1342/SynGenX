import { useEffect, useState } from 'react'
import { BrainCircuit, CheckCircle2 } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { api } from '../lib/api'
import { useAppState } from '../lib/appState'

export function RecommendationPage() {
  const { selectedDatasetId, version } = useAppState()
  const [best, setBest] = useState<any | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let ignore = false
    async function load() {
      setError(null)
      setBest(null)
      try {
        const resp = await api.get<any>('/analytics', { params: { datasetId: selectedDatasetId ?? undefined } })
        if (ignore) return
        const models = resp.data?.analytics?.analytics?.models
        if (!models) return
        setProblem(models.problem_type ?? null)
        setBest(models.best_model ?? null)
      } catch (e: any) {
        if (ignore) return
        setError(e?.response?.data?.error ?? e?.message ?? 'Failed to load recommendation')
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [selectedDatasetId, version])

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <div className="flex items-center justify-between gap-4">
            <div>
              <div className="text-sm font-semibold text-white">Best model recommendation</div>
              <div className="text-sm text-white/55">Automatically selects the top performer.</div>
            </div>
            <Badge tone={best ? 'success' : 'warning'}>{best ? 'Recommended' : 'Not trained yet'}</Badge>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {error ? <div className="mb-4 text-sm text-rose-200/90">{error}</div> : null}
          <div className="rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wide text-emerald-100/80">Best Model</div>
                <div className="mt-2 text-2xl font-semibold text-white">{best?.name ?? '—'}</div>
                <div className="mt-1 text-sm text-white/70">
                  {best?.score_key ? `${best.score_key}: ${Number(best.metrics?.[best.score_key] ?? 0).toFixed(3)}` : 'Train models to see metrics'}
                </div>
              </div>
              <div className="grid h-12 w-12 place-items-center rounded-2xl bg-emerald-500/15 ring-1 ring-emerald-500/25">
                <CheckCircle2 className="h-6 w-6 text-emerald-100" />
              </div>
            </div>
            <div className="mt-4 text-sm text-white/65">
              {problem ? `Detected problem type: ${problem}.` : 'Select a dataset and run training to generate a recommendation.'}
            </div>
          </div>

          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button">Deploy model (later)</Button>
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
              <li className="rounded-2xl border border-white/10 bg-black/10 p-4">
                Age strongly influences medical cost.
              </li>
              <li className="rounded-2xl border border-white/10 bg-black/10 p-4">
                Income has positive correlation with spending.
              </li>
              <li className="rounded-2xl border border-white/10 bg-black/10 p-4">
                Customers aged 30–40 show highest purchase rate.
              </li>
            </ul>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

