import type { ReactNode } from 'react'
import { cn } from '../lib/utils'

export type Column<T> = {
  header: string
  cell: (row: T) => ReactNode
  className?: string
}

export function DataTable<T extends { id: string }>(props: {
  columns: Column<T>[]
  rows: T[]
}) {
  const { columns, rows } = props

  return (
    <div className="overflow-x-auto rounded-2xl border border-white/10">
      <table className="w-full min-w-[480px] border-collapse">
        <thead className="bg-white/5">
          <tr>
            {columns.map((c, idx) => (
              <th
                key={idx}
                className={cn(
                  'px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-white/50',
                  c.className,
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/10 bg-black/10">
          {rows.map((r) => (
            <tr key={r.id} className="hover:bg-white/5">
              {columns.map((c, idx) => (
                <td key={idx} className={cn('px-4 py-3 text-sm text-white/75', c.className)}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-8 text-center text-sm text-white/50">
                No data yet.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}

