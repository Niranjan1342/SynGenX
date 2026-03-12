import axios from 'axios'

const baseURL =
  import.meta.env.VITE_API_BASE_URL ??
  // When using Vite dev proxy
  '/api'

export const api = axios.create({
  baseURL,
  timeout: 60_000,
})

export type ApiHealth = {
  ok: boolean
  service?: string
}

