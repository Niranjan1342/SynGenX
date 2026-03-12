import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { TITLE_BY_PATH } from '../app/nav'
import { Sidebar } from '../components/Sidebar'
import { Topbar } from '../components/Topbar'

function titleForPath(pathname: string) {
  if (TITLE_BY_PATH.has(pathname)) return TITLE_BY_PATH.get(pathname)!
  // Handle nested paths in the future (e.g., /reports/:id)
  const parts = pathname.split('/').filter(Boolean)
  if (parts.length === 0) return 'Dashboard'
  return parts[0]!.slice(0, 1).toUpperCase() + parts[0]!.slice(1)
}

export function AppLayout(props: { children: ReactNode; subtitle?: string }) {
  const { children, subtitle } = props
  const { pathname } = useLocation()
  const title = titleForPath(pathname)

  return (
    <div className="h-full">
      <div className="mx-auto flex h-full max-w-[1600px] overflow-hidden rounded-none md:rounded-3xl md:border md:border-white/10 md:bg-black/10 md:shadow-soft">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <Topbar title={title} subtitle={subtitle} />
          <main className="min-w-0 flex-1 overflow-auto px-6 py-6">{children}</main>
        </div>
      </div>
      <div className="h-6" />
    </div>
  )
}

