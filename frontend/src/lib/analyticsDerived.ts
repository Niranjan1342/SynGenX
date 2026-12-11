/**
 * Client-side derivations from existing /analytics and /download-synthetic payloads.
 * No backend changes required.
 */

export type FeatureImportanceRow = {
  feature: string
  score: number
  percent: number
  isTop?: boolean
}

export type ColumnComparisonRow = {
  column: string
  realMean: number | null
  syntheticMean: number | null
  realStd: number | null
  syntheticStd: number | null
  realMin: number | null
  realMax: number | null
  syntheticMin: number | null
  syntheticMax: number | null
  distributionSim?: number | null
}

export type SyntheticValidation = {
  similarity_score?: number
  components?: {
    numeric_distribution?: number
    categorical_distribution?: number
    correlation_similarity?: number
  }
  per_column?: Record<
    string,
    { type?: string; ks_stat?: number; ks_pvalue?: number; l1_distance?: number }
  >
}

function mergeScores(map: Map<string, number>, feature: string, score: number) {
  const prev = map.get(feature) ?? 0
  map.set(feature, Math.max(prev, score))
}

/** Rank features using actual trained model feature importances when available, or correlation + mutual-information insights. */
export function computeFeatureImportance(input: {
  correlation?: { labels?: string[]; matrix?: number[][] }
  targetColumn?: string | null
  insights?: { insights?: string[] } | null
  models?: {
    best_model?: { name?: string }
    target_column?: string
    feature_importance?: Array<{ feature: string; importance: number; percent: number }>
  } | null
}): { rows: FeatureImportanceRow[]; bestModelName: string | null; target: string | null } {
  const target = input.targetColumn ?? input.models?.target_column ?? null
  const modelFi = input.models?.feature_importance
  if (Array.isArray(modelFi) && modelFi.length > 0) {
    const sorted = [...modelFi]
      .filter((r) => r.feature && Number.isFinite(r.importance))
      .sort((a, b) => b.importance - a.importance)
    const total = sorted.reduce((s, r) => s + r.importance, 0) || 1
    return {
      rows: sorted.map((r, i) => ({
        feature: r.feature,
        score: r.importance,
        percent: Number.isFinite(r.percent) ? r.percent : (r.importance / total) * 100,
        isTop: i === 0,
      })),
      bestModelName: input.models?.best_model?.name ?? null,
      target,
    }
  }

  const scores = new Map<string, number>()

  const insightLines = input.insights?.insights ?? []
  for (const line of insightLines) {
    const miMatch = line.match(
      /^(.+?)\s+(?:strongly influences|is informative for predicting).*\(mutual info=([\d.]+)\)/i,
    )
    if (miMatch) {
      mergeScores(scores, miMatch[1].trim(), Number(miMatch[2]))
    }
  }

  const labels = input.correlation?.labels ?? []
  const matrix = input.correlation?.matrix ?? []
  if (target && labels.length && matrix.length) {
    const ti = labels.indexOf(target)
    if (ti >= 0) {
      for (let i = 0; i < labels.length; i++) {
        if (i === ti) continue
        const v = Math.abs(Number(matrix[ti]?.[i] ?? 0))
        if (v > 0) mergeScores(scores, labels[i], v)
      }
    }
  }

  const raw = [...scores.entries()]
    .filter(([f]) => f !== target)
    .map(([feature, score]) => ({ feature, score }))
    .sort((a, b) => b.score - a.score)

  const total = raw.reduce((s, r) => s + r.score, 0) || 1
  const rows: FeatureImportanceRow[] = raw.map((r, i) => ({
    feature: r.feature,
    score: r.score,
    percent: (r.score / total) * 100,
    isTop: i === 0,
  }))

  return {
    rows,
    bestModelName: input.models?.best_model?.name ?? null,
    target,
  }
}

function num(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

/** Build comparison rows from real numeric_describe + optional synthetic CSV stats. */
export function buildColumnComparisons(
  numericDescribe: Record<string, Record<string, unknown>> | undefined,
  syntheticStats: Record<string, { mean: number; std: number; min: number; max: number }> | null,
  validation: SyntheticValidation | null,
  maxCols = 12,
): ColumnComparisonRow[] {
  if (!numericDescribe) return []

  const cols = Object.keys(numericDescribe).slice(0, maxCols)
  const perCol = validation?.per_column ?? {}

  return cols.map((column) => {
    const d = numericDescribe[column] ?? {}
    const synth = syntheticStats?.[column]
    const pc = perCol[column]
    let distributionSim: number | null = null
    if (pc?.type === 'numeric' && typeof pc.ks_stat === 'number') {
      distributionSim = Math.max(0, Math.min(100, (1 - pc.ks_stat) * 100))
    }

    return {
      column,
      realMean: num(d.mean),
      syntheticMean: synth?.mean ?? null,
      realStd: num(d.std),
      syntheticStd: synth?.std ?? null,
      realMin: num(d.min),
      realMax: num(d.max),
      syntheticMin: synth?.min ?? null,
      syntheticMax: synth?.max ?? null,
      distributionSim,
    }
  })
}

/** Lightweight CSV numeric stats for synthetic file (browser). */
export async function parseCsvNumericStats(
  csvText: string,
  maxRows = 15000,
): Promise<Record<string, { mean: number; std: number; min: number; max: number; histogram?: { edges: number[]; counts: number[] } }>> {
  const lines = csvText.trim().split(/\r?\n/)
  if (lines.length < 2) return {}

  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''))
  const accum: Record<string, number[]> = {}
  for (const h of headers) accum[h] = []

  const limit = Math.min(lines.length - 1, maxRows)
  for (let i = 1; i <= limit; i++) {
    const parts = lines[i].split(',')
    headers.forEach((h, j) => {
      const v = Number(parts[j]?.trim().replace(/^"|"$/g, ''))
      if (Number.isFinite(v)) accum[h].push(v)
    })
  }

  const out: Record<string, { mean: number; std: number; min: number; max: number; histogram?: { edges: number[]; counts: number[] } }> = {}
  for (const [col, vals] of Object.entries(accum)) {
    if (vals.length < 5) continue
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length
    const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length
    const std = Math.sqrt(variance)
    const min = Math.min(...vals)
    const max = Math.max(...vals)
    const bins = 16
    const step = (max - min) / bins || 1
    const counts = new Array(bins).fill(0)
    const edges = Array.from({ length: bins + 1 }, (_, k) => min + k * step)
    for (const v of vals) {
      const idx = Math.min(bins - 1, Math.floor((v - min) / step))
      counts[idx]++
    }
    out[col] = { mean, std, min, max, histogram: { edges, counts } }
  }
  return out
}

export function histogramComparisonPoints(
  realDist: { edges: number[]; counts: number[] } | undefined,
  synthDist: { edges: number[]; counts: number[] } | undefined,
): Array<{ bin: string; real: number; synthetic: number }> {
  if (!realDist?.counts?.length) return []
  const n = Math.min(realDist.counts.length, synthDist?.counts?.length ?? realDist.counts.length)
  const points: Array<{ bin: string; real: number; synthetic: number }> = []
  for (let i = 0; i < n; i++) {
    const lo = realDist.edges[i]
    const hi = realDist.edges[i + 1]
    const label = lo != null && hi != null ? `${Number(lo).toFixed(0)}–${Number(hi).toFixed(0)}` : `Bin ${i + 1}`
    points.push({
      bin: label,
      real: realDist.counts[i] ?? 0,
      synthetic: synthDist?.counts?.[i] ?? 0,
    })
  }
  return points
}
