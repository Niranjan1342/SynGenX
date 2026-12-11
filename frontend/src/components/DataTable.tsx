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
    <div className="overflow-x-auto rounded-2xl border border-[#D5DCE5] bg-[#F7F8FA]">
      <table className="w-full min-w-[480px] border-collapse">
        <thead className="border-b border-[#D5DCE5] bg-[#E9EDF2]">
          <tr>
            {columns.map((c, idx) => (
              <th
                key={idx}
                className={cn(
                  'px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-[#667085]',
                  c.className,
                )}
              >
                {c.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[#D5DCE5] bg-[#F7F8FA]">
          {rows.map((r) => (
            <tr key={r.id} className="transition-colors hover:bg-[#EAF0F6]/60">
              {columns.map((c, idx) => (
                <td key={idx} className={cn('px-4 py-3 text-sm text-[#263445]', c.className)}>
                  {c.cell(r)}
                </td>
              ))}
            </tr>
          ))}
          {rows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="px-4 py-8 text-center text-sm text-[#667085]">
                No data yet.
              </td>
            </tr>
          ) : null}
        </tbody>
      </table>
    </div>
  )
}
