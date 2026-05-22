import axios, { type AxiosError } from 'axios'

const baseURL =
  import.meta.env.VITE_API_BASE_URL ??
  // When using Vite dev proxy
  '/api'

export const api = axios.create({
  baseURL,
  timeout: 60_000,
})

/** Longer timeout for AutoML training (backend AI client allows up to 5 minutes). */
export const trainApi = axios.create({
  baseURL,
  timeout: 5 * 60 * 1000,
})

/** Longer timeout for PDF report generation. */
export const reportApi = axios.create({
  baseURL,
  timeout: 5 * 60 * 1000,
})

export type ApiHealth = {
  ok: boolean
  service?: string
}

type ApiErrorBody = {
  ok?: boolean
  error?: string
  detail?: string | { msg?: string }[]
  details?: unknown
}

/** Extract a human-readable message from backend or AI engine errors. */
export function getApiErrorMessage(err: unknown, fallback = 'Request failed'): string {
  if (!axios.isAxiosError(err)) {
    return err instanceof Error ? err.message : fallback
  }
  const ax = err as AxiosError<ApiErrorBody>
  const data = ax.response?.data
  if (data?.error) {
    const extra = formatErrorDetails(data.details)
    return extra ? `${data.error} (${extra})` : String(data.error)
  }
  if (typeof data?.detail === 'string') return data.detail
  if (Array.isArray(data?.detail)) {
    return data.detail.map((d) => d?.msg ?? JSON.stringify(d)).join('; ')
  }
  if (ax.message) return ax.message
  return fallback
}

function formatErrorDetails(details: unknown): string | null {
  if (!details) return null
  if (typeof details === 'string') return details
  if (Array.isArray(details)) {
    return details
      .map((d) => {
        if (typeof d === 'object' && d && 'path' in d && 'message' in d) {
          const path = Array.isArray((d as { path: unknown }).path)
            ? (d as { path: string[] }).path.join('.')
            : 'body'
          return `${path}: ${(d as { message: string }).message}`
        }
        return JSON.stringify(d)
      })
      .join('; ')
  }
  if (typeof details === 'object' && details && 'availableColumns' in details) {
    const cols = (details as { availableColumns: string[] }).availableColumns
    if (Array.isArray(cols) && cols.length) return `available columns: ${cols.join(', ')}`
  }
  return null
}

