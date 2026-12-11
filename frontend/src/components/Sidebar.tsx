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
        'fixed inset-y-0 left-0 z-50 flex h-full w-[min(280px,85vw)] shrink-0 flex-col border-r border-[#12223A] bg-[#172C49] transition-transform duration-300 ease-out md:static md:z-auto md:w-[260px] md:translate-x-0 lg:w-[272px]',
        open ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
      )}
    >
      <div className="flex items-center justify-between border-b border-white/10 px-5 py-5 md:block">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-xl bg-[#355C85] text-xs font-bold tracking-wide text-white">
            SGX
          </div>
          <div>
            <div className="text-sm font-semibold text-white">DataFabriX</div>
            <div className="text-xs text-slate-300">Synthetic data &amp; AutoML</div>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-white hover:bg-[#F7F8FA]/10 md:hidden"
          aria-label="Close menu"
          onClick={onNavigate}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4">
        <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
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
                  'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-slate-200 transition-colors duration-150',
                  'hover:bg-[#233E63] hover:text-white',
                  isActive && 'bg-[#355C85] text-white shadow-sm',
                )
              }
            >
              <Icon className="h-4 w-4 shrink-0 text-slate-300 group-hover:text-white" />
              <span>{label}</span>
            </NavLink>
          ))}
        </div>
      </nav>
    </aside>
  )
}
