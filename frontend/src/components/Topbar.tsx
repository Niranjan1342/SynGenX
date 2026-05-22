import { Menu, Search } from 'lucide-react'
import { Input } from './ui/Input'
import { Button } from './ui/Button'

export function Topbar(props: { title: string; subtitle?: string; onMenuClick?: () => void }) {
  const { title, subtitle, onMenuClick } = props

  return (
    <header className="sticky top-0 z-30 flex shrink-0 flex-col gap-3 border-b border-white/10 bg-slate-900/80 px-4 py-4 backdrop-blur-md sm:px-5 md:flex-row md:items-center md:justify-between md:px-6 md:py-5">
      <div className="flex min-w-0 items-start gap-3">
        {onMenuClick ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="mt-0.5 shrink-0 md:hidden"
            aria-label="Open menu"
            onClick={onMenuClick}
          >
            <Menu className="h-5 w-5" />
          </Button>
        ) : null}
        <div className="min-w-0">
          <div className="truncate text-base font-semibold text-white sm:text-lg">{title}</div>
          {subtitle ? (
            <div className="line-clamp-2 text-sm text-white/55">{subtitle}</div>
          ) : null}
        </div>
      </div>

      <div className="relative w-full shrink-0 md:w-[min(360px,100%)]">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
        <Input placeholder="Search datasets, models, reports…" className="pl-9" />
      </div>
    </header>
  )
}

