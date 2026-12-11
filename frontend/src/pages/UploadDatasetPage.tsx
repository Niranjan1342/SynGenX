import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { AlertTriangle, FileSpreadsheet, RotateCcw, Sparkles, UploadCloud } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Select } from '../components/ui/Select'
import { Badge } from '../components/ui/Badge'
import { api, getApiErrorMessage, trainApi } from '../lib/api'
import { ErrorAlert } from '../components/ErrorAlert'
import { LoadingState } from '../components/LoadingState'
import { ProgressBar } from '../components/ui/ProgressBar'
import type { UploadDatasetResponse } from '../lib/types'
import { DataTable } from '../components/DataTable'
import { bumpRefresh, setSelectedDatasetId } from '../lib/appState'

const CTGAN_PRESETS = {
  fast: { epochs: 100, batchSize: 500, label: 'Fast (100 epochs)' },
  balanced: { epochs: 300, batchSize: 500, label: 'Balanced (300 epochs)' },
  high_quality: { epochs: 500, batchSize: 500, label: 'High Quality (500 epochs)' },
} as const

type QualityPreset = keyof typeof CTGAN_PRESETS

export function UploadDatasetPage() {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [targetColumn, setTargetColumn] = useState<string>('')
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<number>(0)
  const [error, setError] = useState<string | null>(null)
  const [datasetId, setDatasetId] = useState<string | null>(null)
  const [uploadedRowCount, setUploadedRowCount] = useState<number | null>(null)
  const [profilingStatus, setProfilingStatus] = useState<'pending' | 'running' | 'completed' | 'failed' | null>(null)
  const [profilingError, setProfilingError] = useState<string | null>(null)
  const [retryingProfile, setRetryingProfile] = useState(false)
  const [detectedColumns, setDetectedColumns] = useState<string[]>([])
  const [previewRows, setPreviewRows] = useState<Array<Record<string, unknown>>>([])
  const [syntheticRows, setSyntheticRows] = useState<number>(5000)
  const [qualityPreset, setQualityPreset] = useState<QualityPreset>('balanced')
  const [ctganEpochs, setCtganEpochs] = useState<number>(300)
  const [ctganBatchSize, setCtganBatchSize] = useState<number>(500)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [genStage, setGenStage] = useState<string | null>(null)
  const [genElapsedSec, setGenElapsedSec] = useState<number>(0)
  const [syntheticMessage, setSyntheticMessage] = useState<string | null>(null)
  const [syntheticError, setSyntheticError] = useState<string | null>(null)
  const [syntheticDownloadUrl, setSyntheticDownloadUrl] = useState<string | null>(null)

  useEffect(() => {
    if (!datasetId || (profilingStatus !== 'pending' && profilingStatus !== 'running')) {
      return
    }
    let ignore = false
    const timer = window.setInterval(async () => {
      try {
        const resp = await api.get<{
          ok: boolean
          dataset?: { row_count?: number | null; status?: string }
          profiling?: { status: 'pending' | 'running' | 'completed' | 'failed'; error?: string | null }
        }>(`/datasets/${datasetId}/status`)
        if (ignore || !resp.data?.ok) return
        const nextStatus = resp.data.profiling?.status ?? null
        if (nextStatus) setProfilingStatus(nextStatus)
        if (resp.data.profiling?.error) setProfilingError(resp.data.profiling.error)
        if (resp.data.dataset?.row_count != null) {
          setUploadedRowCount(resp.data.dataset.row_count)
        }
        if (nextStatus === 'completed' || nextStatus === 'failed') {
          bumpRefresh()
        }
      } catch {
        // Keep polling transiently until resolved or unmounted
      }
    }, 1500)
    return () => {
      ignore = true
      window.clearInterval(timer)
    }
  }, [datasetId, profilingStatus])

  useEffect(() => {
    if (!generating) {
      setGenElapsedSec(0)
      setGenStage(null)
      return
    }
    const started = Date.now()
    const timer = window.setInterval(() => {
      setGenElapsedSec((Date.now() - started) / 1000)
    }, 200)
    const statusTimer = datasetId
      ? window.setInterval(async () => {
          try {
            const st = await api.get<{
              ok: boolean
              job?: { status?: string; stage?: string | null }
            }>('/synthetic/status', { params: { datasetId } })
            if (st.data?.ok && st.data.job?.stage) {
              setGenStage(st.data.job.stage)
            }
          } catch {
            // ignore transient status poll error
          }
        }, 1000)
      : null
    return () => {
      window.clearInterval(timer)
      if (statusTimer) window.clearInterval(statusTimer)
    }
  }, [generating, datasetId])

  const previewTableRows = useMemo(
    () => previewRows.map((r, idx) => ({ id: String(idx), ...r })),
    [previewRows],
  )

  function onPick() {
    if (uploading) return
    inputRef.current?.click()
  }

  function onFileSelected(f: File | null) {
    if (uploading) return
    setFile(f)
    setTargetColumn('')
    setDatasetId(null)
    setUploadedRowCount(null)
    setProfilingStatus(null)
    setProfilingError(null)
    setDetectedColumns([])
    setPreviewRows([])
    setError(null)
    setProgress(0)
    setSyntheticMessage(null)
    setSyntheticError(null)
    setSyntheticDownloadUrl(null)
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault()
    if (uploading) return
    const f = e.dataTransfer.files?.[0] ?? null
    if (f) onFileSelected(f)
  }

  async function saveTarget() {
    if (!datasetId || !targetColumn) return
    setError(null)
    try {
      const resp = await api.patch<{ ok: boolean; error?: string }>(
        `/datasets/${datasetId}/target`,
        { targetColumn },
      )
      if (!resp.data.ok) {
        setError(resp.data.error ?? 'Failed to save target column')
        return
      }
      bumpRefresh()
    } catch (e) {
      console.error('[Upload] save target failed', e)
      setError(getApiErrorMessage(e, 'Failed to save target column'))
    }
  }

  async function upload() {
    if (!file || uploading) return
    setUploading(true)
    setError(null)
    setProfilingStatus(null)
    setProfilingError(null)
    setProgress(0)

    try {
      const form = new FormData()
      form.append('file', file)
      if (targetColumn) form.append('targetColumn', targetColumn)

      const resp = await api.post<UploadDatasetResponse>('/upload-dataset', form, {
        onUploadProgress: (evt) => {
          const total = evt.total ?? 0
          if (!total) return
          setProgress(Math.round((evt.loaded / total) * 100))
        },
      })

      if (!resp.data.ok) {
        setError(resp.data.error)
        return
      }

      setDatasetId(resp.data.dataset.id)
      setSelectedDatasetId(resp.data.dataset.id)
      setUploadedRowCount(resp.data.dataset.row_count ?? null)
      setProfilingStatus(resp.data.profiling?.status ?? (resp.data.dataset.status === 'analyzed' ? 'completed' : 'pending'))
      setProfilingError(resp.data.profiling?.error ?? null)
      setDetectedColumns(resp.data.preview.columns)
      setPreviewRows(resp.data.preview.rows)
      if (targetColumn && !resp.data.preview.columns.includes(targetColumn)) {
        setTargetColumn('')
      }
      setProgress(100)
      bumpRefresh()
    } catch (e) {
      setError(getApiErrorMessage(e, 'Dataset upload failed'))
    } finally {
      setUploading(false)
    }
  }

  async function retryProfiling() {
    if (!datasetId || retryingProfile) return
    setRetryingProfile(true)
    setProfilingError(null)
    try {
      const resp = await api.post<{
        ok: boolean
        dataset?: { row_count?: number | null }
        profiling?: { status: 'completed' | 'failed'; error?: string | null }
        error?: string
      }>(`/datasets/${datasetId}/profile`)
      if (!resp.data?.ok) {
        setProfilingStatus('failed')
        setProfilingError(resp.data?.error ?? 'AI profiling failed')
        return
      }
      setProfilingStatus('completed')
      setProfilingError(null)
      if (resp.data.dataset?.row_count != null) {
        setUploadedRowCount(resp.data.dataset.row_count)
      }
      bumpRefresh()
    } catch (e) {
      setProfilingStatus('failed')
      setProfilingError(getApiErrorMessage(e, 'AI profiling failed'))
    } finally {
      setRetryingProfile(false)
    }
  }

  async function generateSynthetic() {
    if (generating) return
    if (!datasetId) {
      setSyntheticError('Upload and save a dataset first.')
      return
    }
    setGenerating(true)
    setGenStage('Preparing dataset')
    setSyntheticError(null)
    setSyntheticMessage(null)
    const startedAt = Date.now()
    try {
      const resp = await trainApi.post('/generate-synthetic-data', {
        datasetId,
        rows: syntheticRows,
        quality: qualityPreset,
        epochs: ctganEpochs,
        batchSize: ctganBatchSize,
      })
      if (!resp.data?.ok) {
        setSyntheticError(resp.data?.error ?? 'CTGAN synthetic generation failed')
        return
      }
      const similarity = resp.data.similarity?.similarity_score
      const meta = resp.data?.meta
      const actualRows = meta?.rows_generated ?? syntheticRows
      const totalMs = meta?.stage_timings_ms?.total
      const elapsedStr =
        typeof totalMs === 'number'
          ? `${(totalMs / 1000).toFixed(2)}s`
          : `${((Date.now() - startedAt) / 1000).toFixed(1)}s`
      let msg = `CTGAN generated ${Number(actualRows).toLocaleString()} rows (epochs=${meta?.epochs ?? ctganEpochs}, batch=${meta?.batch_size ?? ctganBatchSize}) in ${elapsedStr}${meta?.cache_hit ? ' (cached model)' : ''}.`
      if (typeof similarity === 'number') {
        msg += ` Similarity score: ${similarity}%.`
      }
      setSyntheticMessage(msg)
      bumpRefresh()

      // Fetch a signed URL for the latest synthetic dataset so user can download it.
      try {
        const dl = await api.get('/download-synthetic', { params: { datasetId } })
        if (dl.data?.ok && dl.data?.downloadUrl) setSyntheticDownloadUrl(dl.data.downloadUrl)
      } catch {
        // ignore
      }
    } catch (e) {
      const msg = getApiErrorMessage(e, 'Synthetic generation failed')
      setSyntheticError(
        msg.toLowerCase().includes('timeout') ? 'Synthetic generation timed out. Try fewer rows.' : msg,
      )
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="grid gap-6 xl:grid-cols-3">
      <Card className="xl:col-span-2">
        <CardHeader>
          <div className="text-sm font-semibold text-[#263445]">Upload CSV dataset</div>
          <div className="text-sm text-[#667085]">Drag-and-drop or browse. We’ll store it in Supabase storage.</div>
        </CardHeader>
        <CardContent className="pt-4">
          <input
            ref={inputRef}
            type="file"
            accept=".csv,text/csv"
            className="hidden"
            onChange={(e) => onFileSelected(e.target.files?.[0] ?? null)}
          />

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDrop}
            className="group grid min-h-[200px] place-items-center rounded-2xl border border-dashed border-[#D5DCE5] bg-[#E9EDF2]/60 p-6 text-center transition-colors duration-200 hover:border-[#355C85]/50 hover:bg-[#EAF0F6]/50 sm:min-h-[240px]"
          >
            <div className="max-w-md">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-[#D5DCE5] bg-[#EAF0F6] text-[#355C85]">
                <UploadCloud className="h-6 w-6" />
              </div>
              <div className="mt-4 text-base font-semibold text-[#263445]">Drop your CSV here</div>
              <div className="mt-1 text-sm text-[#667085]">Or click the button below to browse.</div>
              <div className="mt-4 flex justify-center">
                <Button type="button" onClick={onPick} disabled={uploading}>
                  Browse files
                </Button>
              </div>
              <div className="mt-4 text-xs text-[#667085]">
                Supported: CSV. Max size depends on your storage policy (configurable in Supabase).
              </div>
            </div>
          </div>

          {file ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 place-items-center rounded-xl border border-[#D5DCE5] bg-[#F7F8FA]">
                    <FileSpreadsheet className="h-5 w-5 text-[#355C85]" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-[#263445]">{file.name}</div>
                    <div className="text-xs text-[#667085]">{(file.size / 1024).toFixed(1)} KB</div>
                  </div>
                </div>
                <Button type="button" variant="ghost" size="sm" disabled={uploading} onClick={() => onFileSelected(null)}>
                  Remove
                </Button>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button type="button" onClick={upload} loading={uploading} disabled={uploading}>
                  {uploading ? 'Uploading to Supabase…' : 'Upload to Supabase'}
                </Button>
                {datasetId ? <Badge tone="success">File &amp; metadata saved: {datasetId.slice(0, 8)}…</Badge> : null}
                {profilingStatus === 'pending' || profilingStatus === 'running' ? (
                  <Badge tone="info">Profiling in background…</Badge>
                ) : null}
                {profilingStatus === 'completed' ? <Badge tone="success">Profiled</Badge> : null}
                {profilingStatus === 'failed' ? <Badge tone="warning">Profiling failed</Badge> : null}
              </div>
              {uploading ? (
                <div className="mt-3">
                  <ProgressBar value={progress} label="Uploading file &amp; saving metadata" />
                </div>
              ) : null}
              {error ? (
                <ErrorAlert className="mt-3" title="Dataset upload failed" message={error} onRetry={upload} />
              ) : null}
              {profilingStatus === 'failed' ? (
                <div className="mt-3 rounded-xl border border-[#A66A1F]/35 bg-[#A66A1F]/10 p-3 text-xs text-[#7D4F15]">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#A66A1F]" />
                    <div className="flex-1">
                      <div className="font-semibold">
                        Dataset uploaded, but AI profiling failed
                      </div>
                      <div className="mt-1">
                        {profilingError || 'The AI profiling service encountered an error. Your file is safely stored; retry profiling without re-uploading.'}
                      </div>
                      <Button
                        type="button"
                        variant="secondary"
                        size="sm"
                        className="mt-2"
                        loading={retryingProfile}
                        disabled={retryingProfile}
                        onClick={retryProfiling}
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                        {retryingProfile ? 'Retrying profiling…' : 'Retry profiling'}
                      </Button>
                    </div>
                  </div>
                </div>
              ) : null}
              <div className="mt-3 text-xs text-[#667085]">
                If you see “Supabase is not configured”, fill `backend/.env` and ensure buckets + tables exist.
              </div>
              </div>

              {detectedColumns.length ? (
                <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4">
                  <div className="text-sm font-semibold text-[#263445]">Preview (first rows)</div>
                  <div className="mt-3">
                    <DataTable<any>
                      columns={detectedColumns.slice(0, 6).map((c) => ({
                        header: c,
                        cell: (r) => String(r[c] ?? ''),
                      }))}
                      rows={previewTableRows}
                    />
                  </div>
                  <div className="mt-3 text-xs text-[#667085]">
                    Full profiling (row count, types, correlations) is done by the AI engine in Step 4.
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <div className="space-y-6">
        <Card>
          <CardHeader>
            <div className="text-sm font-semibold text-[#263445]">Target column</div>
            <div className="text-sm text-[#667085]">Used for AutoML training and evaluation.</div>
          </CardHeader>
          <CardContent className="space-y-3 pt-4">
            <Select value={targetColumn} onChange={(e) => setTargetColumn(e.target.value)}>
              <option value="" disabled>
                {detectedColumns.length ? 'Select target…' : 'Upload to detect columns…'}
              </option>
              {detectedColumns.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
            <Button
              type="button"
              variant="secondary"
              disabled={!datasetId || !targetColumn || uploading}
              onClick={saveTarget}
            >
              Save target column
            </Button>
            <div className="text-xs text-[#667085]">
              Saves the target for AutoML without re-uploading the CSV.
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="text-sm font-semibold text-[#263445]">Synthetic generation &amp; dataset metadata</div>
            <div className="text-sm text-[#667085]">Generate synthetic rows for the latest uploaded dataset.</div>
          </CardHeader>
          <CardContent className="space-y-3 pt-4">
            <div className="grid gap-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">Filename</div>
              <Input value={file?.name ?? ''} placeholder="—" disabled />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">Rows</div>
                <div className="mt-1 text-sm text-[#263445]">
                  {uploadedRowCount != null ? uploadedRowCount.toLocaleString() : '—'}
                </div>
              </div>
              <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">Columns</div>
                <div className="mt-1 text-sm text-[#263445]">{detectedColumns.length ? detectedColumns.length : '—'}</div>
              </div>
            </div>
            <div className="space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
                Synthetic rows to generate
              </div>
              <div className="flex items-center gap-3">
                <Input
                  type="number"
                  min={100}
                  value={syntheticRows}
                  onChange={(e) => setSyntheticRows(Math.max(100, Number(e.target.value || 0)))}
                  className="w-[160px]"
                />
                <div className="flex flex-wrap gap-2">
                  {[1000, 5000, 10000].map((p) => (
                    <Button
                      key={p}
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => setSyntheticRows(p)}
                    >
                      {p.toLocaleString()}
                    </Button>
                  ))}
                </div>
              </div>
              <div className="flex items-center justify-between">
                <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">
                  Generator &amp; quality
                </div>
                <Badge tone="info">CTGAN</Badge>
              </div>
              <Select
                value={qualityPreset}
                disabled={generating}
                onChange={(e) => {
                  const next = e.target.value as QualityPreset
                  setQualityPreset(next)
                  setCtganEpochs(CTGAN_PRESETS[next].epochs)
                  setCtganBatchSize(CTGAN_PRESETS[next].batchSize)
                }}
              >
                <option value="fast">Fast (100 epochs)</option>
                <option value="balanced">Balanced (300 epochs · default)</option>
                <option value="high_quality">High Quality (500 epochs)</option>
              </Select>

              <div>
                <button
                  type="button"
                  className="text-xs font-medium text-[#355C85] hover:underline"
                  onClick={() => setAdvancedOpen((v) => !v)}
                >
                  {advancedOpen ? 'Hide Advanced Settings' : 'Advanced Settings (Epochs & Batch Size)'}
                </button>
                {advancedOpen ? (
                  <div className="mt-2 grid grid-cols-2 gap-3 rounded-xl border border-[#D5DCE5] bg-[#E9EDF2] p-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#667085]">
                        Training epochs
                      </label>
                      <Input
                        type="number"
                        min={10}
                        max={1000}
                        disabled={generating}
                        value={ctganEpochs}
                        onChange={(e) => setCtganEpochs(Math.max(10, Math.min(1000, Number(e.target.value) || 100)))}
                        className="mt-1 h-9"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wide text-[#667085]">
                        Batch size (×10)
                      </label>
                      <Input
                        type="number"
                        min={10}
                        max={5000}
                        step={10}
                        disabled={generating}
                        value={ctganBatchSize}
                        onChange={(e) => setCtganBatchSize(Math.max(10, Math.min(5000, Number(e.target.value) || 500)))}
                        className="mt-1 h-9"
                      />
                    </div>
                  </div>
                ) : null}
              </div>

              {generating ? (
                <LoadingState
                  message={genStage || 'Training CTGAN…'}
                  submessage={`Elapsed: ${genElapsedSec.toFixed(1)}s · Requested ${syntheticRows.toLocaleString()} rows (epochs=${ctganEpochs}, batch=${ctganBatchSize}).`}
                  indeterminate
                />
              ) : null}
              <Button
                type="button"
                loading={generating}
                disabled={!datasetId || generating}
                onClick={generateSynthetic}
              >
                <Sparkles className="h-4 w-4" />
                {generating ? 'Generating Synthetic Data…' : 'Generate synthetic & train models'}
              </Button>
              <Button
                type="button"
                variant="secondary"
                disabled={!syntheticDownloadUrl}
                onClick={() => {
                  if (syntheticDownloadUrl) window.open(syntheticDownloadUrl, '_blank', 'noreferrer')
                }}
              >
                Download Synthetic Dataset
              </Button>
              {syntheticMessage ? (
                <div className="animate-fade-in rounded-xl border border-[#3F7D5A]/30 bg-[#3F7D5A]/10 px-3 py-2 text-xs text-[#2D5E42]">
                  {syntheticMessage}
                </div>
              ) : null}
              {syntheticError ? (
                <ErrorAlert
                  title="Synthetic generation failed"
                  message={syntheticError}
                  onRetry={generateSynthetic}
                />
              ) : null}
            </div>
            <div className="flex flex-wrap gap-2 mt-2">
              <Badge>missing values</Badge>
              <Badge>duplicates</Badge>
              <Badge>categoricals</Badge>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}

