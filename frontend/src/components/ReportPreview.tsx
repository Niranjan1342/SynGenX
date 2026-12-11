import { useEffect, useState, type ReactNode } from 'react'
import { FileText } from 'lucide-react'
import { api, getApiErrorMessage } from '../lib/api'
import { Card, CardContent, CardHeader } from './ui/Card'
import { Skeleton } from './ui/Skeleton'
import { ErrorAlert } from './ErrorAlert'
import { EmptyState } from './EmptyState'

type ReportPreviewProps = {
  datasetId: string | null
  datasetName?: string
  version: number
}

function ReportSection(props: { title: string; children: ReactNode }) {
  return (
    <section className="report-section animate-fade-in-up">
      <h3 className="report-section-title">{props.title}</h3>
      <div className="report-section-body">{props.children}</div>
    </section>
  )
}

function ReportTable(props: { rows: Array<{ label: string; value: string }> }) {
  return (
    <table className="report-table w-full">
      <tbody>
        {props.rows.map((r) => (
          <tr key={r.label}>
            <th scope="row">{r.label}</th>
            <td>{r.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function ReportPreview(props: ReportPreviewProps) {
  const { datasetId, datasetName, version } = props
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<any>(null)
  const [retryKey, setRetryKey] = useState(0)

  useEffect(() => {
    if (!datasetId) {
      setData(null)
      setError(null)
      return
    }
    let ignore = false
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const resp = await api.get('/analytics', { params: { datasetId } })
        if (ignore) return
        if (!resp.data?.ok) {
          setData(null)
          setError('No analytics available for this dataset yet.')
          return
        }
        setData(resp.data)
      } catch (e) {
        if (!ignore) setError(getApiErrorMessage(e, 'Failed to load report preview'))
      } finally {
        if (!ignore) setLoading(false)
      }
    }
    load()
    return () => {
      ignore = true
    }
  }, [datasetId, version, retryKey])

  if (!datasetId) {
    return (
      <EmptyState
        icon={<FileText className="h-10 w-10" />}
        title="No dataset selected"
        description="Choose a dataset to preview how your analytics report will be structured."
      />
    )
  }

  if (loading) {
    return (
      <div className="report-document space-y-6 p-6 md:p-8">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-4 w-full max-w-md" />
        <div className="space-y-4">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-32 w-full" />
        </div>
      </div>
    )
  }

  if (error) {
    return <ErrorAlert message={error} onRetry={() => setRetryKey((k) => k + 1)} />
  }

  const analytics = data?.analytics
  const quality = analytics?.dataset_quality
  const inner = analytics?.analytics ?? {}
  const stats = inner.statistics
  const models = inner.models
  const best = models?.best_model

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b border-[#D5DCE5] bg-[#E9EDF2]">
        <div className="text-xs font-semibold uppercase tracking-widest text-[#355C85]">
          Report preview
        </div>
        <div className="mt-1 text-lg font-semibold text-[#263445]">{datasetName ?? 'Analytics report'}</div>
        <div className="text-sm text-[#667085]">Structured layout — download PDF for the full export.</div>
      </CardHeader>
      <CardContent className="p-0">
        <article className="report-document mx-auto max-w-3xl px-5 py-8 md:px-10 md:py-10">
          <header className="report-header mb-10 border-b border-[#D5DCE5] pb-8 text-center">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-[#355C85]">SynGenX Analytics</p>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-[#263445] md:text-3xl">
              {datasetName ?? 'Dataset Report'}
            </h1>
            <p className="mt-2 text-sm text-[#667085]">
              Generated preview · Dataset {datasetId.slice(0, 8)}…
            </p>
          </header>

          <ReportSection title="Executive summary">
            <p className="text-sm leading-relaxed text-[#263445]">
              This dataset was analyzed for quality, completeness, and model readiness.{' '}
              {quality?.score != null
                ? `Overall quality score: ${quality.score}/100.`
                : 'Upload and profile data to compute a quality score.'}
              {best?.name ? ` Recommended model: ${best.name}.` : ''}
            </p>
          </ReportSection>

          <ReportSection title="Dataset overview">
            <ReportTable
              rows={[
                { label: 'Rows', value: stats?.rows != null ? String(stats.rows) : '—' },
                { label: 'Columns', value: stats?.columns != null ? String(stats.columns) : '—' },
                { label: 'Missing values', value: stats?.missing_total != null ? String(stats.missing_total) : '—' },
                { label: 'Target column', value: models?.target_column ?? '—' },
              ]}
            />
          </ReportSection>

          <ReportSection title="Quality metrics">
            <ReportTable
              rows={[
                {
                  label: 'Quality score',
                  value: quality?.score != null ? `${quality.score} / 100` : '—',
                },
                {
                  label: 'Missing rate',
                  value:
                    quality?.breakdown?.missing_rate != null
                      ? `${(Number(quality.breakdown.missing_rate) * 100).toFixed(1)}%`
                      : '—',
                },
              ]}
            />
          </ReportSection>

          {models ? (
            <ReportSection title="Model performance">
              <ReportTable
                rows={[
                  { label: 'Problem type', value: models.problem_type ?? '—' },
                  { label: 'Best model', value: best?.name ?? '—' },
                  {
                    label: best?.score_key ? String(best.score_key) : 'Primary metric',
                    value:
                      best?.metrics && best?.score_key
                        ? String(Number(best.metrics[best.score_key]).toFixed(4))
                        : '—',
                  },
                  {
                    label: 'Models evaluated',
                    value: String(models.metrics?.length ?? 0),
                  },
                ]}
              />
            </ReportSection>
          ) : null}

          <ReportSection title="Recommendations">
            <ul className="list-inside list-disc space-y-2 text-sm leading-relaxed text-[#263445]">
              <li>Review missing values before training production models.</li>
              <li>Use synthetic data generation to augment sparse regions if needed.</li>
              {best?.name ? (
                <li>
                  Deploy or validate <strong className="text-[#263445]">{best.name}</strong> as the primary candidate.
                </li>
              ) : (
                <li>Run model training to receive an automated best-model recommendation.</li>
              )}
            </ul>
          </ReportSection>

          <footer className="mt-12 border-t border-[#D5DCE5] pt-6 text-center text-xs text-[#667085]">
            SynGenX · Confidential analytics preview
          </footer>
        </article>
      </CardContent>
    </Card>
  )
}
