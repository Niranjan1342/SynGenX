/** Shared Recharts styling for consistent, readable charts. */
export const CHART_COLORS = {
  primary: '#6366F1',
  success: '#22C55E',
  warning: '#F59E0B',
  info: '#38BDF8',
  muted: 'rgba(255,255,255,0.65)',
  grid: 'rgba(255,255,255,0.08)',
  best: '#22c55e',
  average: '#6366f1',
  low: '#f59e0b',
} as const

export const chartMargins = {
  default: { left: 8, right: 16, top: 12, bottom: 8 },
  verticalBar: { left: 4, right: 56, top: 12, bottom: 12 },
  compact: { left: 0, right: 12, top: 10, bottom: 4 },
} as const

export const axisTick = { fill: CHART_COLORS.muted, fontSize: 12 }

export const tooltipStyle = {
  background: 'rgba(15, 23, 42, 0.95)',
  border: '1px solid rgba(255,255,255,0.12)',
  borderRadius: 14,
  color: 'white',
  padding: '10px 12px',
  boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
}

export const tooltipLabelStyle = { color: 'rgba(255,255,255,0.8)', fontWeight: 600, marginBottom: 4 }
