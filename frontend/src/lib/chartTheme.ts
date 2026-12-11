/** Shared Recharts styling for Enterprise Slate & Blue theme. */
export const CHART_COLORS = {
  primary: '#355C85',
  success: '#3F7D5A',
  warning: '#A66A1F',
  info: '#4B77A3',
  muted: '#667085',
  grid: '#E2E8F0',
  best: '#3F7D5A',
  average: '#355C85',
  low: '#A66A1F',
} as const

export const chartMargins = {
  default: { left: 8, right: 16, top: 12, bottom: 8 },
  verticalBar: { left: 4, right: 56, top: 12, bottom: 12 },
  compact: { left: 0, right: 12, top: 10, bottom: 4 },
} as const

export const axisTick = { fill: CHART_COLORS.muted, fontSize: 12 }

export const tooltipStyle = {
  background: '#F7F8FA',
  border: '1px solid #D5DCE5',
  borderRadius: 10,
  color: '#263445',
  padding: '10px 12px',
  boxShadow: '0 4px 12px rgba(15, 23, 42, 0.08)',
}

export const tooltipLabelStyle = { color: '#263445', fontWeight: 600, marginBottom: 4 }
