import {
  BarChart3,
  BrainCircuit,
  Database,
  FileDown,
  FlaskConical,
  Home,
  LineChart,
  Sparkles,
  Upload,
} from 'lucide-react'
import type { ComponentType } from 'react'

export type NavItem = {
  label: string
  to: string
  Icon: ComponentType<{ className?: string }>
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'Dashboard', to: '/', Icon: Home },
  { label: 'Upload & Generate', to: '/upload', Icon: Upload },
  { label: 'Analytics', to: '/analytics', Icon: BarChart3 },
  { label: 'Dataset Intelligence', to: '/intelligence', Icon: Sparkles },
  { label: 'Synthetic Generator', to: '/upload', Icon: Database },
  { label: 'Model Training', to: '/training', Icon: FlaskConical },
  { label: 'Model Comparison', to: '/models', Icon: LineChart },
  { label: 'Recommendation', to: '/recommendation', Icon: BrainCircuit },
  { label: 'Reports', to: '/reports', Icon: FileDown },
]

export const TITLE_BY_PATH = new Map<string, string>(NAV_ITEMS.map((i) => [i.to, i.label]))

