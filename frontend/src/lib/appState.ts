import { useEffect, useSyncExternalStore } from 'react'

type State = {
  selectedDatasetId: string | null
  version: number
}

const STORAGE_KEY = 'datafabrix:selectedDatasetId'
const LEGACY_STORAGE_KEY = 'syngenx:selectedDatasetId'

function getStoredDatasetId(): string | null {
  return localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY)
}

let state: State = {
  selectedDatasetId: getStoredDatasetId(),
  version: 0,
}

const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

export function setSelectedDatasetId(id: string | null) {
  state = { ...state, selectedDatasetId: id, version: state.version + 1 }
  if (id) localStorage.setItem(STORAGE_KEY, id)
  else localStorage.removeItem(STORAGE_KEY)
  emit()
}

export function bumpRefresh() {
  state = { ...state, version: state.version + 1 }
  emit()
}

export function getAppState() {
  return state
}

export function useAppState() {
  const snapshot = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    () => state,
    () => state,
  )

  // Keep in sync across tabs/windows
  useEffect(() => {
    function onStorage(e: StorageEvent) {
      if (e.key !== STORAGE_KEY && e.key !== LEGACY_STORAGE_KEY) return
      state = { ...state, selectedDatasetId: getStoredDatasetId(), version: state.version + 1 }
      emit()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [])

  return snapshot
}

