import { useState } from 'react'
import { Network, AlertTriangle } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../ui/Card'
import { Select } from '../ui/Select'
import { Badge } from '../ui/Badge'
import { EmptyState } from '../EmptyState'
import { SkeletonChart } from '../ui/Skeleton'
import type { ComprehensiveAnalyticsResponse, CorrMethod } from '../../lib/types'

function cellBackground(value: number, signed: boolean): string {
  const intensity = Math.min(1, Math.abs(value))
  if (!signed || value >= 0) {
    // Enterprise Slate Blue (#355C85) alpha scale
    return `rgba(53, 92, 133, ${(0.08 + intensity * 0.72).toFixed(2)})`
  }
  // Muted amber/red (#B54747) for negative correlation
  return `rgba(181, 71, 71, ${(0.08 + intensity * 0.68).toFixed(2)})`
}

export function CorrelationAnalysisSection({
  loading,
  correlation,
  method,
  onMethodChange,
}: {
  loading: boolean
  correlation?: ComprehensiveAnalyticsResponse['correlation']
  method: CorrMethod
  onMethodChange: (m: CorrMethod) => void
}) {
  const [selectedPair, setSelectedPair] = useState<{ a: string; b: string; score: number } | null>(null)

  const labels = correlation?.labels ?? []
  const matrix = correlation?.matrix ?? []

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-[#263445]">
              <Network className="h-4 w-4 text-[#355C85]" />
              Interactive Correlation &amp; Association Analysis
            </div>
            <div className="mt-1 text-sm text-[#667085]">
              Pearson (linear), Spearman (monotonic), Cramér&apos;s V (categorical), and Mixed association
            </div>
          </div>
          <div className="w-56">
            <Select value={method} onChange={(e) => onMethodChange(e.target.value as CorrMethod)}>
              <option value="pearson">Pearson (Numerical Linear)</option>
              <option value="spearman">Spearman (Monotonic Rank)</option>
              <option value="cramers_v">Cramér&apos;s V (Categorical)</option>
              <option value="mixed">Mixed (Numeric + Categorical)</option>
            </Select>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-5 pt-4">
        {correlation?.warnings && correlation.warnings.length > 0 ? (
          <div className="space-y-1.5 rounded-xl border border-[#A66A1F]/30 bg-[#A66A1F]/10 p-3 text-xs text-[#263445]">
            {correlation.warnings.map((w, idx) => (
              <div key={idx} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A66A1F]" />
                <span>{w}</span>
              </div>
            ))}
          </div>
        ) : null}

        {loading ? (
          <SkeletonChart height={280} />
        ) : labels.length < 2 || matrix.length === 0 ? (
          <EmptyState
            title="Correlation matrix unavailable for this method"
            description="Try switching between Pearson, Spearman, Cramér's V, and Mixed association above."
          />
        ) : (
          <>
            <div className="overflow-x-auto rounded-xl border border-[#D5DCE5] bg-[#F7F8FA] p-3">
              <table className="border-collapse text-xs">
                <thead>
                  <tr>
                    <th className="p-1.5 text-left text-[#667085]">Feature</th>
                    {labels.map((col) => (
                      <th key={col} className="max-w-[90px] truncate p-1.5 text-center font-medium text-[#263445]" title={col}>
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {labels.map((rowLabel, i) => (
                    <tr key={rowLabel}>
                      <td className="max-w-[130px] truncate pr-2 font-medium text-[#263445]" title={rowLabel}>
                        {rowLabel}
                      </td>
                      {labels.map((colLabel, j) => {
                        const val = matrix[i]?.[j] ?? 0
                        const isStrong = Math.abs(val) >= 0.55
                        return (
                          <td key={`${rowLabel}-${colLabel}`} className="p-0.5">
                            <button
                              type="button"
                              onClick={() => setSelectedPair({ a: rowLabel, b: colLabel, score: val })}
                              style={{ backgroundColor: cellBackground(val, correlation?.signed ?? true) }}
                              className={`h-9 w-12 rounded text-[11px] font-medium tabular-nums transition-transform hover:scale-105 ${
                                isStrong ? 'text-white' : 'text-[#263445]'
                              }`}
                              title={`${rowLabel} vs ${colLabel}: ${val.toFixed(3)}`}
                            >
                              {val.toFixed(2)}
                            </button>
                          </td>
                        )
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {selectedPair ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#355C85]/25 bg-[#EAF0F6] px-4 py-2.5 text-sm">
                <span className="text-[#263445]">
                  Selected pair: <strong>{selectedPair.a}</strong> &amp; <strong>{selectedPair.b}</strong>
                </span>
                <Badge tone={Math.abs(selectedPair.score) >= 0.5 ? 'info' : 'neutral'}>
                  {correlation?.method} = {selectedPair.score.toFixed(4)}
                </Badge>
              </div>
            ) : null}

            <div className="grid gap-4 md:grid-cols-2">
              <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3.5">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
                  Top Positive / Strong Associations
                </div>
                {correlation?.top_positive.length ? (
                  <ul className="space-y-1.5 text-sm">
                    {correlation.top_positive.slice(0, 5).map((p) => (
                      <li key={`${p.feature_a}-${p.feature_b}`} className="flex items-center justify-between text-[#263445]">
                        <span className="truncate pr-2">{p.feature_a} ↔ {p.feature_b}</span>
                        <span className="font-semibold tabular-nums text-[#355C85]">{p.score.toFixed(3)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="text-xs text-[#667085]">No positive associations found.</div>
                )}
              </div>

              <div className="rounded-xl border border-[#D5DCE5] bg-[#E9EDF2]/40 p-3.5">
                <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#667085]">
                  {correlation?.signed ? 'Top Negative Relationships' : 'Strongest Overall Pairs (>= 0.35)'}
                </div>
                {(correlation?.signed ? correlation.top_negative : correlation?.strong_associations)?.length ? (
                  <ul className="space-y-1.5 text-sm">
                    {(correlation?.signed ? correlation.top_negative : correlation?.strong_associations ?? [])
                      .slice(0, 5)
                      .map((p) => (
                        <li key={`${p.feature_a}-${p.feature_b}`} className="flex items-center justify-between text-[#263445]">
                          <span className="truncate pr-2">{p.feature_a} ↔ {p.feature_b}</span>
                          <span className="font-semibold tabular-nums text-[#A66A1F]">{p.score.toFixed(3)}</span>
                        </li>
                      ))}
                  </ul>
                ) : (
                  <div className="text-xs text-[#667085]">No pairs above threshold.</div>
                )}
              </div>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  )
}
