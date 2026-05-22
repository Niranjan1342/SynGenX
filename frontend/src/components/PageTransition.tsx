import type { ReactNode } from 'react'
import { useLocation } from 'react-router-dom'

export function PageTransition(props: { children: ReactNode }) {
  const { pathname } = useLocation()
  return (
    <div key={pathname} className="animate-page-enter min-w-0">
      {props.children}
    </div>
  )
}
