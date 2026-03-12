import { NavLink } from 'react-router-dom'
import { NAV_ITEMS } from '../app/nav'
import { cn } from '../lib/utils'

export function Sidebar() {
  return (
    <aside className="h-full w-[280px] shrink-0 border-r border-white/10 bg-white/5 backdrop-blur">
      <div className="px-5 py-5">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-2xl bg-indigo-500/20 text-indigo-100 ring-1 ring-indigo-500/25">
            SX
          </div>
          <div>
            <div className="text-sm font-semibold text-white">SynGenX</div>
            <div className="text-xs text-white/55">Synthetic data platform</div>
          </div>
        </div>
      </div>

      <nav className="px-3 pb-5">
        <div className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-wide text-white/40">
          Workspace
        </div>
        <div className="flex flex-col gap-1">
          {NAV_ITEMS.map(({ to, label, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/'}
              className={({ isActive }) =>
                cn(
                  'group flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-white/70 transition hover:bg-white/10 hover:text-white',
                  isActive && 'bg-white/10 text-white ring-1 ring-white/10',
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

