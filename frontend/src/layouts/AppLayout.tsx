import { useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { TITLE_BY_PATH } from '../app/nav'
import { Sidebar } from '../components/Sidebar'
import { Topbar } from '../components/Topbar'
import { PageTransition } from '../components/PageTransition'
import { cn } from '../lib/utils'

function titleForPath(pathname: string) {
  if (TITLE_BY_PATH.has(pathname)) return TITLE_BY_PATH.get(pathname)!
  const parts = pathname.split('/').filter(Boolean)
  if (parts.length === 0) return 'Dashboard'
  return parts[0]!.slice(0, 1).toUpperCase() + parts[0]!.slice(1)
}

export function AppLayout(props: { children: ReactNode; subtitle?: string }) {
  const { children, subtitle } = props
  const { pathname } = useLocation()
  const title = titleForPath(pathname)
  const [navOpen, setNavOpen] = useState(false)

  return (
    <div className="h-full min-h-0">
      <div className="mx-auto flex h-full min-h-0 max-w-[1600px] overflow-hidden rounded-none md:rounded-3xl md:border md:border-white/10 md:bg-black/10 md:shadow-soft">
        {navOpen ? (
          <button
            type="button"
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm md:hidden"
            aria-label="Close navigation"
            onClick={() => setNavOpen(false)}
          />
        ) : null}
        <Sidebar open={navOpen} onNavigate={() => setNavOpen(false)} />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <Topbar title={title} subtitle={subtitle} onMenuClick={() => setNavOpen(true)} />
          <main
            className={cn(
              'min-h-0 min-w-0 flex-1 overflow-x-hidden overflow-y-auto',
              'px-4 py-4 sm:px-5 sm:py-5 md:px-6 md:py-6',
            )}
          >
            <PageTransition>{children}</PageTransition>
          </main>
        </div>
      </div>
      <div className="hidden h-6 md:block" />
    </div>
  )
}

