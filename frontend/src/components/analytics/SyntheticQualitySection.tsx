import { ShieldCheck, Lock, Cpu, CheckCircle2, AlertTriangle } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../ui/Card'
import { Badge } from '../ui/Badge'
import { EmptyState } from '../EmptyState'
import { SkeletonChart } from '../ui/Skeleton'
import type { ComprehensiveAnalyticsResponse } from '../../lib/types'

export function SyntheticQualitySection({
  loading,
  evalData,
}: {
  loading: boolean
  evalData?: ComprehensiveAnalyticsResponse['synthetic_quality']
}) {
  if (loading) {
    return (
      <Card>
        <CardHeader>
          <div className="text-sm font-semibold text-[#263445]">Synthetic Data Quality Evaluation</div>
        </CardHeader>
        <CardContent>
          <SkeletonChart height={240} />
        </CardContent>
      </Card>
    )
  }

  if (!evalData?.available) {
    return (
      <Card>
        <CardHeader>
          <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
            <ShieldCheck className="h-4 w-4 text-[#355C85]" />
            Synthetic Data Quality Evaluation
          </div>
        </CardHeader>
        <CardContent>
          <EmptyState
            icon={<ShieldCheck className="h-10 w-10" />}
            title="Synthetic quality evaluation unavailable"
            description="Generate a synthetic dataset first to evaluate statistical fidelity, structural validity, TSTR ML utility, and privacy diagnostics."
          />
        </CardContent>
      </Card>
    )
  }

  const sf = evalData.statistical_fidelity
  const sv = evalData.structural_validity
  const tstr = evalData.ml_utility_tstr
  const priv = evalData.privacy_diagnostics

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
              <ShieldCheck className="h-4 w-4 text-[#355C85]" />
              Synthetic Data Quality Evaluation
            </div>
            <div className="mt-1 text-sm text-[#667085]">
              Statistical fidelity, structural validity, TSTR machine-learning utility, and heuristic privacy diagnostics
            </div>
          </div>
          {sf?.similarity_score != null ? (
            <Badge tone={sf.similarity_score >= 75 ? 'success' : 'warning'}>
              Fidelity: {sf.similarity_score}%
            </Badge>
          ) : null}
        </div>
      </CardHeader>
      <CardContent className="space-y-5 pt-4">
        <div className="grid gap-4 lg:grid-cols-2">
          {/* A. Statistical Fidelity */}
          <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#667085]">
              A. Statistical Fidelity
            </div>
            <dl className="space-y-2 text-sm">
              <MetricRow label="Composite Similarity" value={sf?.similarity_score != null ? `${sf.similarity_score}%` : 'N/A'} />
              <MetricRow
                label="Correlation Preservation"
                value={sf?.correlation_similarity != null ? `${(sf.correlation_similarity * 100).toFixed(1)}%` : 'N/A'}
              />
              <MetricRow
                label="Mean KS Statistic (lower better)"
                value={sf?.mean_ks_statistic != null ? String(sf.mean_ks_statistic) : 'N/A'}
              />
              <MetricRow
                label="Mean JS Divergence (lower better)"
                value={sf?.mean_js_divergence != null ? String(sf.mean_js_divergence) : 'N/A'}
              />
              <MetricRow
                label="Mean Absolute Mean Shift"
                value={sf?.mean_absolute_mean_shift != null ? String(sf.mean_absolute_mean_shift) : 'N/A'}
              />
            </dl>
          </div>

          {/* B. Structural Validity */}
          <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
            <div className="mb-3 text-xs font-semibold uppercase tracking-wide text-[#667085]">
              B. Structural Validity
            </div>
            <dl className="space-y-2 text-sm">
              <MetricRow
                label="Schema Match"
                value={
                  sv?.columns_match ? (
                    <span className="inline-flex items-center gap-1 text-[#3F7D5A]">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Exact Match
                    </span>
                  ) : (
                    <span className="text-[#B54747]">Schema Mismatch</span>
                  )
                }
              />
              <MetricRow
                label="Real vs Synthetic Missing Rate"
                value={`${((sv?.real_missing_rate ?? 0) * 100).toFixed(2)}% vs ${((sv?.synthetic_missing_rate ?? 0) * 100).toFixed(2)}%`}
              />
              <MetricRow
                label="Out-of-Range Violations"
                value={String(sv?.out_of_range_violations ?? 0)}
              />
              <MetricRow
                label="Cols with Unseen Categories"
                value={String(sv?.columns_with_unseen_categories ?? 0)}
              />
            </dl>
          </div>

          {/* C. ML Utility (TSTR) */}
          <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
              <Cpu className="h-3.5 w-3.5 text-[#355C85]" />
              C. Machine Learning Utility (TSTR)
            </div>
            {tstr?.available ? (
              <div className="space-y-2 text-sm">
                <dl className="space-y-2">
                  <MetricRow label="Target & Task" value={`${tstr.target_column} (${tstr.task_type})`} />
                  <MetricRow label={`Real Baseline (${tstr.metric_name})`} value={String(tstr.real_baseline_score)} />
                  <MetricRow label={`Train Synthetic, Test Real (${tstr.metric_name})`} value={String(tstr.tstr_score)} />
                  {tstr.utility_ratio != null ? (
                    <MetricRow label="Utility Retention Ratio" value={`${(tstr.utility_ratio * 100).toFixed(1)}%`} />
                  ) : null}
                </dl>
                {tstr.explanation ? <p className="text-xs text-[#667085]">{tstr.explanation}</p> : null}
              </div>
            ) : (
              <div className="text-xs text-[#667085]">{tstr?.reason || 'TSTR utility not evaluated.'}</div>
            )}
          </div>

          {/* D. Privacy Diagnostics */}
          <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-4">
            <div className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
              <Lock className="h-3.5 w-3.5 text-[#355C85]" />
              D. Privacy-Related Diagnostics
            </div>
            {priv ? (
              <div className="space-y-3 text-sm">
                <dl className="space-y-2">
                  <MetricRow
                    label="Exact Row Overlap with Real"
                    value={`${priv.exact_row_overlap} (${(priv.exact_overlap_rate * 100).toFixed(2)}%)`}
                  />
                  <MetricRow
                    label="Duplicate Rate (Real / Synth)"
                    value={`${(priv.real_duplicate_rate * 100).toFixed(2)}% / ${(priv.synthetic_duplicate_rate * 100).toFixed(2)}%`}
                  />
                  {priv.dcr?.available ? (
                    <>
                      <MetricRow label="Median Distance to Closest Record (DCR)" value={String(priv.dcr.median_dcr)} />
                      <MetricRow label="5th Percentile DCR" value={String(priv.dcr.p5_dcr)} />
                      <MetricRow
                        label="Near-Duplicate Synthetic Rows"
                        value={`${priv.dcr.near_duplicate_count} (${priv.dcr.near_duplicate_pct}%)`}
                      />
                    </>
                  ) : null}
                </dl>
                <div className="flex items-start gap-2 rounded-lg border border-[#A66A1F]/30 bg-[#A66A1F]/10 p-2.5 text-xs text-[#263445]">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A66A1F]" />
                  <span>{priv.disclaimer}</span>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function MetricRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-[#D5DCE5]/60 pb-1.5 last:border-b-0 last:pb-0">
      <dt className="text-[#667085]">{label}</dt>
      <dd className="font-semibold tabular-nums text-[#263445]">{value}</dd>
    </div>
  )
}
