import { NavLink } from 'react-router-dom'
import { X } from 'lucide-react'
import { NAV_ITEMS } from '../app/nav'
import { cn } from '../lib/utils'
import { Button } from './ui/Button'

export function Sidebar(props: { open?: boolean; onNavigate?: () => void }) {
  const { open = false, onNavigate } = props
  return (
    <aside
      className={cn(
        'fixed inset-y-0 left-0 z-50 flex h-full w-[min(280px,85vw)] shrink-0 flex-col border-r border-white/10 bg-slate-900/95 backdrop-blur-xl transition-transform duration-300 ease-out md:static md:z-auto md:w-[260px] md:translate-x-0 lg:w-[280px]',
        open ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
      )}
    >
      <div className="flex items-center justify-between px-5 py-5 md:block">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-2xl bg-indigo-500/20 text-indigo-100 ring-1 ring-indigo-500/25">
            SX
          </div>
          <div>
            <div className="text-sm font-semibold text-white">SynGenX</div>
            <div className="text-xs text-white/55">Synthetic data platform</div>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="md:hidden"
          aria-label="Close menu"
          onClick={onNavigate}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 pb-5">
        <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wide text-white/40">
          Workspace
        </div>
        <div className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              onClick={onNavigate}
              className={({ isActive }) =>
                cn(
                  'group flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-white/70 transition-all duration-200',
                  'hover:translate-x-0.5 hover:bg-white/10 hover:text-white',
                  isActive && 'bg-white/10 text-white ring-1 ring-white/10 shadow-sm',
                )
              }
            >
              <Icon className="h-4 w-4 text-white/55 group-hover:text-white" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </aside>
  )
}

