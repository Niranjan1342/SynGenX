import axios from 'axios'
import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  MessageSquare,
  RefreshCw,
  Send,
  ShieldAlert,
  Sparkles,
} from 'lucide-react'
import { api, getApiErrorMessage } from '../lib/api'
import { setSelectedDatasetId, useAppState } from '../lib/appState'
import type {
  DatasetAssistantReply,
  DatasetIntelligenceResponse,
  DatasetRecord,
  IntelligenceSeverity,
} from '../lib/types'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Select } from '../components/ui/Select'
import { ErrorAlert } from '../components/ErrorAlert'
import { LoadingState } from '../components/LoadingState'
import { EmptyState } from '../components/EmptyState'

function sevTone(sev: IntelligenceSeverity): 'danger' | 'warning' | 'info' | 'neutral' {
  if (sev === 'Critical' || sev === 'High') return 'danger'
  if (sev === 'Medium') return 'warning'
  return 'info'
}

const STARTER_QUESTIONS = [
  'What are the main problems in this dataset?',
  'Which columns contain the most missing values?',
  'Which numerical features are strongly correlated?',
  'Are there any unusual values or anomalies?',
  'How does my synthetic dataset compare with the original?',
]

export function DatasetIntelligencePage() {
  const { selectedDatasetId, version } = useAppState()

  const [datasets, setDatasets] = useState<DatasetRecord[]>([])
  const [data, setData] = useState<DatasetIntelligenceResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [forceRefresh, setForceRefresh] = useState(false)

  // Insight Management Filters & Persisted State
  const [categoryFilter, setCategoryFilter] = useState<string>('all')
  const [severityFilter, setSeverityFilter] = useState<string>('all')
  const [reviewedIds, setReviewedIds] = useState<string[]>([])
  const [savedRecIds, setSavedRecIds] = useState<string[]>([])
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false)
  const [showFlaggedRecords, setShowFlaggedRecords] = useState(false)

  // Dataset AI Assistant
  const [question, setQuestion] = useState('')
  const [asking, setAsking] = useState(false)
  const [chatHistory, setChatHistory] = useState<
    Array<{ q: string; reply: DatasetAssistantReply }>
  >([])
  const [askError, setAskError] = useState<string | null>(null)

  useEffect(() => {
    let ignore = false
    api
      .get<{ ok: boolean; datasets?: DatasetRecord[] }>('/datasets')
      .then((res) => {
        if (!ignore && res.data?.ok) setDatasets(res.data.datasets ?? [])
      })
      .catch(() => {})
    return () => {
      ignore = true
    }
  }, [version])

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const res = await api.get<DatasetIntelligenceResponse>('/intelligence', {
          signal: controller.signal,
          params: {
            datasetId: selectedDatasetId ?? undefined,
            refresh: forceRefresh ? '1' : undefined,
          },
        })
        if (controller.signal.aborted) return
        setData(res.data ?? null)
        setReviewedIds(res.data?.reviewedIds ?? [])
        setSavedRecIds(res.data?.savedRecommendationIds ?? [])
        if (forceRefresh) setForceRefresh(false)
        if (res.data?.datasetId && !selectedDatasetId) {
          setSelectedDatasetId(res.data.datasetId)
        }
      } catch (e) {
        if (axios.isCancel(e) || controller.signal.aborted) return
        setError(getApiErrorMessage(e, 'Failed to load dataset intelligence'))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    load()
    return () => {
      controller.abort()
    }
  }, [selectedDatasetId, version, refreshNonce, forceRefresh])

  async function persistState(nextReviewed: string[], nextSaved: string[]) {
    if (!data?.datasetId || !data?.dataset_hash) return
    try {
      await api.patch('/intelligence/state', {
        datasetId: data.datasetId,
        datasetHash: data.dataset_hash,
        reviewedIds: nextReviewed,
        savedRecommendationIds: nextSaved,
      })
    } catch {
      // Non-blocking persistence error
    }
  }

  function toggleReviewed(id: string) {
    const next = reviewedIds.includes(id)
      ? reviewedIds.filter((x) => x !== id)
      : [...reviewedIds, id]
    setReviewedIds(next)
    void persistState(next, savedRecIds)
  }

  function toggleSavedRec(id: string) {
    const next = savedRecIds.includes(id)
      ? savedRecIds.filter((x) => x !== id)
      : [...savedRecIds, id]
    setSavedRecIds(next)
    void persistState(reviewedIds, next)
  }

  function exportSummaryJson() {
    if (!data) return
    const payload = {
      dataset: data.dataset,
      generated_at: new Date().toISOString(),
      ai_explanation: data.ai_explanation,
      insights: data.insights,
      recommendations: data.recommendations,
      anomalies_summary: data.anomalies?.summary,
      reviewed_insight_ids: reviewedIds,
      saved_recommendation_ids: savedRecIds,
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `intelligence_${data.dataset?.filename ?? 'dataset'}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  async function handleAsk(promptText?: string) {
    const q = (promptText ?? question).trim()
    if (!q || asking) return
    setAsking(true)
    setAskError(null)
    try {
      const res = await api.post<DatasetAssistantReply>('/intelligence/ask', {
        datasetId: data?.datasetId ?? selectedDatasetId ?? undefined,
        question: q,
      })
      setChatHistory((prev) => [...prev, { q, reply: res.data }])
      if (!promptText) setQuestion('')
    } catch (e) {
      setAskError(getApiErrorMessage(e, 'Assistant request failed'))
    } finally {
      setAsking(false)
    }
  }

  const filteredInsights = useMemo(() => {
    const list = data?.insights ?? []
    return list.filter((i) => {
      if (categoryFilter !== 'all' && i.category !== categoryFilter) return false
      if (severityFilter !== 'all' && i.severity !== severityFilter) return false
      return true
    })
  }, [data?.insights, categoryFilter, severityFilter])

  const criticalOrHighCount = useMemo(
    () => (data?.insights ?? []).filter((i) => i.severity === 'Critical' || i.severity === 'High').length,
    [data?.insights],
  )

  return (
    <div className="space-y-6">
      {/* Top Dataset & Action Bar */}
      <div className="flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-[#D5DCE5] bg-[#F7F8FA] p-4 shadow-sm">
        <div className="min-w-[260px] flex-1">
          <label className="mb-1 block text-xs font-medium text-[#667085]">Selected Dataset</label>
          <Select
            value={selectedDatasetId ?? data?.datasetId ?? ''}
            onChange={(e) => {
              setChatHistory([])
              setSelectedDatasetId(e.target.value || null)
            }}
            disabled={datasets.length === 0}
          >
            {datasets.length === 0 ? (
              <option value="">No datasets uploaded</option>
            ) : (
              datasets.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.filename} ({d.row_count ?? '?'} rows × {d.column_count ?? '?'} cols)
                </option>
              ))
            )}
          </Select>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            onClick={() => {
              setForceRefresh(true)
              setRefreshNonce((n) => n + 1)
            }}
            disabled={loading}
          >
            <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Re-run Intelligence
          </Button>
          <Button variant="secondary" onClick={exportSummaryJson} disabled={!data}>
            <Download className="mr-1.5 h-4 w-4" />
            Export Summary
          </Button>
        </div>
      </div>

      {error ? (
        <ErrorAlert
          title="Intelligence analysis failed"
          message={error}
          onRetry={() => setRefreshNonce((n) => n + 1)}
        />
      ) : null}

      {loading && !data ? (
        <LoadingState
          message="Running Dataset Intelligence Engine…"
          submessage="Analyzing quality, skewness, segment patterns, anomalies, and grounded explanations"
          indeterminate
          className="min-h-[160px]"
        />
      ) : null}

      {!loading && !data?.overview ? (
        <Card>
          <CardContent className="pt-6">
            <EmptyState
              icon={<Sparkles className="h-10 w-10" />}
              title="No dataset available for intelligence analysis"
              description="Upload a dataset first to inspect automated discoveries, anomalies, and AI explanations."
            />
          </CardContent>
        </Card>
      ) : null}

      {data?.overview ? (
        <>
          {/* A. Overall Dataset Health & AI Explanation */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
                    <Sparkles className="h-4 w-4 text-[#355C85]" />
                    Overall Dataset Health &amp; AI Executive Summary
                  </div>
                  <div className="mt-1 text-sm text-[#667085]">
                    Grounded in verified calculations ({data.ai_explanation?.provider === 'llm_grounded' ? 'LLM-summarized from verified stats' : 'Rule-based grounded engine'})
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Badge tone={criticalOrHighCount > 0 ? 'warning' : 'success'}>
                    {criticalOrHighCount} High/Critical Finding{criticalOrHighCount === 1 ? '' : 's'}
                  </Badge>
                  {data.overview.quality_score != null ? (
                    <div className="rounded-xl border border-[#355C85]/25 bg-[#EAF0F6] px-4 py-1.5 text-center">
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[#355C85]">Health</div>
                      <div className="text-lg font-bold tabular-nums text-[#263445]">
                        {data.overview.quality_score}/100
                      </div>
                    </div>
                  ) : null}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/50 p-4 text-sm leading-relaxed text-[#263445]">
                {data.ai_explanation?.executive_summary}
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3.5">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
                    Key Takeaways
                  </div>
                  <ul className="space-y-1.5 text-sm text-[#263445]">
                    {(data.ai_explanation?.key_takeaways ?? []).map((t, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#355C85]" />
                        <span>{t}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3.5">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
                    ML Readiness &amp; Overview
                  </div>
                  <p className="text-sm font-medium text-[#263445]">
                    {data.ai_explanation?.ml_readiness_assessment}
                  </p>
                  <div className="mt-3 flex flex-wrap gap-2 text-xs text-[#667085]">
                    <Badge tone="neutral">{data.overview.rows.toLocaleString()} rows</Badge>
                    <Badge tone="neutral">{data.overview.columns} cols</Badge>
                    <Badge tone="neutral">Missing: {data.overview.missing_pct}%</Badge>
                    <Badge tone="neutral">Duplicates: {data.overview.duplicate_pct}%</Badge>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* B. Key Discoveries & Expandable Technical Stats */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-[#263445]">Key Discoveries &amp; Pattern Analysis</div>
                  <div className="mt-1 text-sm text-[#667085]">
                    Segment comparisons, datetime trends, skewness, and feature redundancy
                  </div>
                </div>
                <Button
                  variant="secondary"
                  onClick={() => setShowTechnicalDetails((v) => !v)}
                >
                  {showTechnicalDetails ? (
                    <>
                      <ChevronUp className="mr-1.5 h-4 w-4" /> Hide Technical Stats
                    </>
                  ) : (
                    <>
                      <ChevronDown className="mr-1.5 h-4 w-4" /> Expand Technical Stats
                    </>
                  )}
                </Button>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3.5">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
                    Segment &amp; Trend Discoveries
                  </div>
                  {(data.patterns?.segment_comparisons?.length || data.patterns?.datetime_trends?.length) ? (
                    <ul className="space-y-2 text-sm text-[#263445]">
                      {data.patterns?.segment_comparisons?.map((s, idx) => (
                        <li key={idx}>• {s.statement}</li>
                      ))}
                      {data.patterns?.datetime_trends?.map((d, idx) => (
                        <li key={`dt-${idx}`}>• {d.statement}</li>
                      ))}
                    </ul>
                  ) : (
                    <div className="text-xs text-[#667085]">
                      No strong categorical segment lifts (&ge;15%) or datetime spans detected.
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3.5">
                  <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
                    Strong &amp; Redundant Feature Relationships
                  </div>
                  {data.patterns?.strong_correlations?.length ? (
                    <ul className="space-y-1.5 text-sm text-[#263445]">
                      {data.patterns.strong_correlations.slice(0, 6).map((p, idx) => (
                        <li key={idx} className="flex items-center justify-between">
                          <span>
                            {p.feature_a} ↔ {p.feature_b}
                          </span>
                          <Badge tone={Math.abs(p.score) >= 0.85 ? 'warning' : 'info'}>
                            r = {p.score.toFixed(3)}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <div className="text-xs text-[#667085]">
                      No strong numerical correlations (|r| &ge; 0.35) detected.
                    </div>
                  )}
                </div>
              </div>

              {showTechnicalDetails && data.statistical_properties?.numerical?.length ? (
                <div className="overflow-x-auto rounded-xl border border-[#D5DCE5]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#E9EDF2] uppercase text-[#667085]">
                      <tr>
                        <th className="px-3 py-2">Column</th>
                        <th className="px-3 py-2 text-right">Mean</th>
                        <th className="px-3 py-2 text-right">Median</th>
                        <th className="px-3 py-2 text-right">Std</th>
                        <th className="px-3 py-2 text-right">Q25 / Q75</th>
                        <th className="px-3 py-2 text-right">Skewness</th>
                        <th className="px-3 py-2">Pattern</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D5DCE5] bg-[#F7F8FA] tabular-nums text-[#263445]">
                      {data.statistical_properties.numerical.map((n) => (
                        <tr key={n.column}>
                          <td className="px-3 py-2 font-medium">{n.column}</td>
                          <td className="px-3 py-2 text-right">{n.mean}</td>
                          <td className="px-3 py-2 text-right">{n.median}</td>
                          <td className="px-3 py-2 text-right">{n.std}</td>
                          <td className="px-3 py-2 text-right">
                            {n.q25} / {n.q75}
                          </td>
                          <td className="px-3 py-2 text-right">{n.skewness}</td>
                          <td className="px-3 py-2">{n.pattern}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* C. Anomaly Detection & Flagged Record Inspection */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
                    <ShieldAlert className="h-4 w-4 text-[#355C85]" />
                    Anomaly Detection
                  </div>
                  <div className="mt-1 text-sm text-[#667085]">
                    IQR, Z-score, Isolation Forest, rare categories, duplicates, and invalid values (non-destructive)
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone="warning">
                    {data.anomalies?.summary.total_anomalous_rows ?? 0} Flagged Row(s)
                  </Badge>
                  {(data.anomalies?.flagged_records?.length ?? 0) > 0 ? (
                    <Button
                      variant="secondary"
                      onClick={() => setShowFlaggedRecords((v) => !v)}
                    >
                      {showFlaggedRecords ? 'Hide Flagged Records' : 'Inspect Flagged Records'}
                    </Button>
                  ) : null}
                </div>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              {data.anomalies?.column_anomalies?.length ? (
                <div className="overflow-x-auto rounded-xl border border-[#D5DCE5]">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#E9EDF2] text-xs uppercase text-[#667085]">
                      <tr>
                        <th className="px-3 py-2">Method</th>
                        <th className="px-3 py-2">Column</th>
                        <th className="px-3 py-2 text-right">Rows</th>
                        <th className="px-3 py-2 text-right">%</th>
                        <th className="px-3 py-2">Severity</th>
                        <th className="px-3 py-2">Why Flagged</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#D5DCE5] bg-[#F7F8FA]">
                      {data.anomalies.column_anomalies.map((a, idx) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-medium text-[#263445]">{a.method}</td>
                          <td className="px-3 py-2 font-mono text-xs text-[#263445]">{a.column}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{a.affected_rows}</td>
                          <td className="px-3 py-2 text-right tabular-nums">{a.affected_pct}%</td>
                          <td className="px-3 py-2">
                            <Badge tone={sevTone(a.severity)}>{a.severity}</Badge>
                          </td>
                          <td className="px-3 py-2 text-xs text-[#667085]">{a.why_flagged}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="rounded-xl border border-[#3F7D5A]/30 bg-[#3F7D5A]/10 p-3 text-sm text-[#263445]">
                  No statistical outliers, rare categories, or invalid records flagged.
                </div>
              )}

              {showFlaggedRecords && data.anomalies?.flagged_records?.length ? (
                <div className="space-y-2 rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3.5">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
                    Inspect Flagged Sample Records (Read-Only)
                  </div>
                  <div className="max-h-72 space-y-2 overflow-y-auto">
                    {data.anomalies.flagged_records.map((rec) => (
                      <div
                        key={rec.row_index}
                        className="rounded-lg border border-[#D5DCE5] bg-[#F7F8FA] p-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[#263445]">Row #{rec.row_index}</span>
                          <div className="flex flex-wrap gap-1">
                            {rec.reasons.map((r, i) => (
                              <Badge key={i} tone="warning">
                                {r}
                              </Badge>
                            ))}
                          </div>
                        </div>
                        <div className="mt-1.5 font-mono text-[11px] text-[#667085]">
                          {JSON.stringify(rec.values)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>

          {/* D. Insights Management (Filterable + Mark Reviewed) */}
          <Card>
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-[#263445]">
                    Intelligent Dataset Insights ({filteredInsights.length})
                  </div>
                  <div className="mt-1 text-sm text-[#667085]">
                    Filter by category or severity and mark findings as reviewed (persisted per dataset version)
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    className="w-44"
                  >
                    <option value="all">All Categories</option>
                    <option value="Data Quality">Data Quality</option>
                    <option value="Statistical Patterns">Statistical Patterns</option>
                    <option value="Relationships">Relationships</option>
                    <option value="Anomalies">Anomalies</option>
                    <option value="Feature Quality">Feature Quality</option>
                    <option value="Synthetic Data Quality">Synthetic Data Quality</option>
                  </Select>
                  <Select
                    value={severityFilter}
                    onChange={(e) => setSeverityFilter(e.target.value)}
                    className="w-36"
                  >
                    <option value="all">All Severities</option>
                    <option value="Critical">Critical</option>
                    <option value="High">High</option>
                    <option value="Medium">Medium</option>
                    <option value="Low">Low</option>
                  </Select>
                </div>
              </div>
            </CardHeader>
            <CardContent className="pt-4">
              {filteredInsights.length === 0 ? (
                <EmptyState
                  title="No insights match current filters"
                  description="Adjust category or severity filters above."
                />
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {filteredInsights.map((ins) => {
                    const reviewed = reviewedIds.includes(ins.id)
                    return (
                      <div
                        key={ins.id}
                        className={`rounded-xl border p-4 transition-colors ${
                          reviewed
                            ? 'border-[#3F7D5A]/35 bg-[#3F7D5A]/5'
                            : 'border-[#D5DCE5] bg-[#E9EDF2]/40'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="text-sm font-semibold text-[#263445]">{ins.title}</div>
                          <div className="flex shrink-0 gap-1.5">
                            <Badge tone="neutral">{ins.category}</Badge>
                            <Badge tone={sevTone(ins.severity)}>{ins.severity}</Badge>
                          </div>
                        </div>
                        <p className="mt-2 text-xs text-[#263445]">{ins.explanation}</p>
                        <div className="mt-2 space-y-1 text-xs text-[#667085]">
                          <div>
                            <strong className="text-[#263445]">Evidence:</strong> {ins.evidence}
                          </div>
                          <div>
                            <strong className="text-[#263445]">Affected:</strong> {ins.affected_columns.join(', ')}
                          </div>
                          <div>
                            <strong className="text-[#355C85]">Suggested Action:</strong> {ins.suggested_action}
                          </div>
                        </div>
                        <div className="mt-3 flex justify-end">
                          <button
                            type="button"
                            onClick={() => toggleReviewed(ins.id)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                              reviewed
                                ? 'border-[#3F7D5A] bg-[#3F7D5A] text-white'
                                : 'border-[#D5DCE5] bg-[#F7F8FA] text-[#263445] hover:bg-[#EAF0F6]'
                            }`}
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {reviewed ? 'Reviewed' : 'Mark Reviewed'}
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </CardContent>
          </Card>

          {/* E. Recommended Actions */}
          <Card>
            <CardHeader>
              <div className="text-sm font-semibold text-[#263445]">
                Prioritized Dataset Recommendations ({data.recommendations?.length ?? 0})
              </div>
              <div className="mt-1 text-sm text-[#667085]">
                Actionable improvements derived from verified findings (never auto-applied without your approval)
              </div>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {!data.recommendations?.length ? (
                <div className="text-sm text-[#667085]">No urgent cleaning or modeling recommendations.</div>
              ) : (
                data.recommendations.map((rec) => {
                  const saved = savedRecIds.includes(rec.id)
                  return (
                    <div key={rec.id} className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="text-sm font-semibold text-[#263445]">{rec.problem_identified}</div>
                        <div className="flex items-center gap-2">
                          <Badge tone={sevTone(rec.priority)}>{rec.priority} Priority</Badge>
                          <button
                            type="button"
                            onClick={() => toggleSavedRec(rec.id)}
                            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium ${
                              saved
                                ? 'border-[#355C85] bg-[#355C85] text-white'
                                : 'border-[#D5DCE5] bg-[#F7F8FA] text-[#263445] hover:bg-[#EAF0F6]'
                            }`}
                          >
                            <Bookmark className="h-3.5 w-3.5" />
                            {saved ? 'Saved' : 'Save'}
                          </button>
                        </div>
                      </div>
                      <div className="mt-2 grid gap-2 text-xs text-[#667085] md:grid-cols-2">
                        <div>
                          <strong className="text-[#263445]">Why it matters:</strong> {rec.why_it_matters}
                        </div>
                        <div>
                          <strong className="text-[#355C85]">Suggested action:</strong> {rec.suggested_action}
                        </div>
                        <div>
                          <strong className="text-[#3F7D5A]">Expected benefit:</strong> {rec.expected_benefit}
                        </div>
                        <div>
                          <strong className="text-[#A66A1F]">Implementation risk:</strong> {rec.implementation_risk}
                        </div>
                      </div>
                    </div>
                  )
                })
              )}
            </CardContent>
          </Card>

          {/* F. Synthetic Data Intelligence */}
          <Card>
            <CardHeader>
              <div className="text-sm font-semibold text-[#263445]">Synthetic Data Intelligence</div>
              <div className="mt-1 text-sm text-[#667085]">
                Preservation vs. drift findings and explicit privacy limitations
              </div>
            </CardHeader>
            <CardContent className="space-y-3 pt-4">
              {!data.synthetic_intelligence?.available ? (
                <EmptyState
                  title="No synthetic counterpart generated yet"
                  description="Generate synthetic data with CTGAN to analyze distribution preservation and drift."
                />
              ) : (
                <>
                  <div className="flex flex-wrap items-center gap-3 text-sm text-[#263445]">
                    <Badge tone="info">
                      Similarity Score: {data.synthetic_intelligence.validation?.similarity_score ?? 'N/A'}%
                    </Badge>
                    {data.synthetic_intelligence.evaluation?.ml_utility_tstr?.available ? (
                      <Badge tone="success">
                        TSTR ({data.synthetic_intelligence.evaluation.ml_utility_tstr.metric_name}):{' '}
                        {data.synthetic_intelligence.evaluation.ml_utility_tstr.tstr_score} vs Real{' '}
                        {data.synthetic_intelligence.evaluation.ml_utility_tstr.real_baseline_score}
                      </Badge>
                    ) : null}
                  </div>
                  <div className="flex items-start gap-2 rounded-xl border border-[#A66A1F]/30 bg-[#A66A1F]/10 p-3 text-xs text-[#263445]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#A66A1F]" />
                    <span>{data.synthetic_intelligence.limitations}</span>
                  </div>
                </>
              )}
            </CardContent>
          </Card>

          {/* G. Natural-Language Dataset AI Assistant */}
          <Card>
            <CardHeader>
              <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
                <MessageSquare className="h-4 w-4 text-[#355C85]" />
                Dataset AI Assistant
              </div>
              <div className="mt-1 text-sm text-[#667085]">
                Ask questions about &ldquo;{data.dataset?.filename}&rdquo; — answers are grounded strictly in calculated dataset evidence
              </div>
            </CardHeader>
            <CardContent className="space-y-4 pt-4">
              <div className="flex flex-wrap gap-2">
                {STARTER_QUESTIONS.map((sq) => (
                  <button
                    key={sq}
                    type="button"
                    onClick={() => void handleAsk(sq)}
                    disabled={asking}
                    className="rounded-lg border border-[#D5DCE5] bg-[#E9EDF2]/60 px-2.5 py-1 text-xs text-[#263445] hover:bg-[#EAF0F6]"
                  >
                    {sq}
                  </button>
                ))}
              </div>

              {askError ? <ErrorAlert title="Assistant error" message={askError} /> : null}

              {chatHistory.length > 0 ? (
                <div className="max-h-96 space-y-3 overflow-y-auto rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3.5">
                  {chatHistory.map((item, idx) => (
                    <div key={idx} className="space-y-2 border-b border-[#D5DCE5] pb-3 last:border-b-0 last:pb-0">
                      <div className="text-xs font-semibold text-[#355C85]">You: {item.q}</div>
                      <div className="text-sm text-[#263445]">{item.reply.answer}</div>
                      {item.reply.facts.length > 0 ? (
                        <div className="rounded-lg bg-[#F7F8FA] p-2.5 text-xs text-[#263445]">
                          <div className="mb-1 font-semibold text-[#667085]">Calculated Facts:</div>
                          <ul className="space-y-0.5">
                            {item.reply.facts.map((f, fi) => (
                              <li key={fi}>• {f}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      {item.reply.suggestions.length > 0 ? (
                        <div className="text-xs text-[#3F7D5A]">
                          <strong>Suggestions:</strong> {item.reply.suggestions.join(' · ')}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}

              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleAsk()
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about missing values, correlations, anomalies, ML suitability, or a specific column…"
                  className="flex-1 rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] px-3 py-2 text-sm text-[#263445] focus:border-[#355C85] focus:outline-none"
                />
                <Button type="submit" disabled={asking || !question.trim()}>
                  <Send className="mr-1.5 h-4 w-4" />
                  {asking ? 'Analyzing…' : 'Ask'}
                </Button>
              </form>
            </CardContent>
          </Card>
        </>
      ) : null}
    </div>
  )
}
