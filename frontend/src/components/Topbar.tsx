import { Search } from 'lucide-react'
import { Input } from './ui/Input'

export function Topbar(props: { title: string; subtitle?: string }) {
  const { title, subtitle } = props

  return (
    <header className="flex flex-col gap-3 border-b border-white/10 bg-white/5 px-6 py-5 backdrop-blur md:flex-row md:items-center md:justify-between">
      <div>
        <div className="text-lg font-semibold text-white">{title}</div>
        {subtitle ? <div className="text-sm text-white/55">{subtitle}</div> : null}
      </div>

      <div className="relative w-full md:w-[360px]">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
        <Input placeholder="Search datasets, models, reports…" className="pl-9" />
      </div>
    </header>
  )
}

