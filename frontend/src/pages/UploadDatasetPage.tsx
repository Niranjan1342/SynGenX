import { useMemo, useRef, useState, type DragEvent } from 'react'
import { FileSpreadsheet, UploadCloud, Sparkles } from 'lucide-react'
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

export function UploadDatasetPage() {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [targetColumn, setTargetColumn] = useState<string>('')
  const [uploading, setUploading] = useState(false)
  const [progress, setProgress] = useState<number>(0)
  const [error, setError] = useState<string | null>(null)
  const [datasetId, setDatasetId] = useState<string | null>(null)
  const [detectedColumns, setDetectedColumns] = useState<string[]>([])
  const [previewRows, setPreviewRows] = useState<Array<Record<string, unknown>>>([])
  const [syntheticRows, setSyntheticRows] = useState<number>(5000)
  const [generating, setGenerating] = useState(false)
  const [syntheticMessage, setSyntheticMessage] = useState<string | null>(null)
  const [syntheticError, setSyntheticError] = useState<string | null>(null)
  const [syntheticDownloadUrl, setSyntheticDownloadUrl] = useState<string | null>(null)

  const previewTableRows = useMemo(
    () => previewRows.map((r, idx) => ({ id: String(idx), ...r })),
    [previewRows],
  )

  function onPick() {
    inputRef.current?.click()
  }

  function onFileSelected(f: File | null) {
    setFile(f)
    setTargetColumn('')
    setDatasetId(null)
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
    if (!file) return
    setUploading(true)
    setError(null)
    setProgress(0)

    try {
      const form = new FormData()
      form.append('file', file)
      if (targetColumn) form.append('targetColumn', targetColumn)

      const resp = await api.post<UploadDatasetResponse>('/upload-dataset', form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        onUploadProgress: (evt) => {
          const total = evt.total ?? 0
          if (!total) return
          setProgress(Math.round((evt.loaded / total) * 100))
        },
      })

      if (!resp.data.ok) {
        setError(resp.data.error)
        setUploading(false)
        return
      }

      setDatasetId(resp.data.dataset.id)
      setSelectedDatasetId(resp.data.dataset.id)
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

  async function generateSynthetic() {
    if (!datasetId) {
      setSyntheticError('Upload and save a dataset first.')
      return
    }
    setGenerating(true)
    setSyntheticError(null)
    setSyntheticMessage(null)
    try {
      const resp = await trainApi.post('/generate-synthetic-data', {
        datasetId,
        rows: syntheticRows,
      })
      if (!resp.data?.ok) {
        setSyntheticError(resp.data?.error ?? 'Synthetic generation failed')
        return
      }
      const similarity = resp.data.similarity?.similarity_score
      const bestModel = resp.data?.meta?.best_model ?? resp.data?.result?.best_model
      let msg = `Synthetic dataset created with ${syntheticRows.toLocaleString()} rows.`
      if (typeof similarity === 'number') {
        msg += ` Similarity score: ${similarity}%.`
      }
      if (bestModel?.name) {
        msg += ` AutoML best model: ${bestModel.name}.`
      } else {
        msg += ' AutoML training has also been started for this dataset.'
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
          <div className="text-sm font-semibold text-white">Upload CSV dataset</div>
          <div className="text-sm text-white/55">Drag-and-drop or browse. We’ll store it in Supabase storage.</div>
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
            className="group grid min-h-[200px] place-items-center rounded-2xl border border-dashed border-white/15 bg-black/10 p-6 text-center transition-all duration-300 hover:border-indigo-400/30 hover:bg-white/5 sm:min-h-[240px]"
          >
            <div className="max-w-md">
              <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-indigo-500/15 ring-1 ring-indigo-500/25">
                <UploadCloud className="h-6 w-6 text-indigo-200" />
              </div>
              <div className="mt-4 text-base font-semibold text-white">Drop your CSV here</div>
              <div className="mt-1 text-sm text-white/55">Or click the button below to browse.</div>
              <div className="mt-4 flex justify-center">
                <Button type="button" onClick={onPick}>
                  Browse files
                </Button>
              </div>
              <div className="mt-4 text-xs text-white/45">
                Supported: CSV. Max size depends on your storage policy (configurable in Supabase).
              </div>
            </div>
          </div>

          {file ? (
            <div className="mt-5 space-y-4">
              <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="grid h-10 w-10 place-items-center rounded-2xl bg-white/5 ring-1 ring-white/10">
                    <FileSpreadsheet className="h-5 w-5 text-white/70" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-white">{file.name}</div>
                    <div className="text-xs text-white/55">{(file.size / 1024).toFixed(1)} KB</div>
                  </div>
                </div>
                <Button type="button" variant="ghost" size="sm" onClick={() => onFileSelected(null)}>
                  Remove
                </Button>
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-2">
                <Button type="button" onClick={upload} loading={uploading} disabled={uploading}>
                  {uploading ? 'Uploading dataset…' : 'Upload to Supabase'}
                </Button>
                {datasetId ? <Badge tone="success">Saved: {datasetId.slice(0, 8)}…</Badge> : null}
              </div>
              {uploading ? (
                <div className="mt-3">
                  <ProgressBar value={progress} label="Upload progress" />
                </div>
              ) : null}
              {error ? (
                <ErrorAlert className="mt-3" title="Dataset upload failed" message={error} onRetry={upload} />
              ) : null}
              <div className="mt-3 text-xs text-white/45">
                If you see “Supabase is not configured”, fill `backend/.env` and ensure buckets + tables exist.
              </div>
              </div>

              {detectedColumns.length ? (
                <div className="rounded-2xl border border-white/10 bg-black/10 p-4">
                  <div className="text-sm font-semibold text-white">Preview (first rows)</div>
                  <div className="mt-3">
                    <DataTable<any>
                      columns={detectedColumns.slice(0, 6).map((c) => ({
                        header: c,
                        cell: (r) => String(r[c] ?? ''),
                      }))}
                      rows={previewTableRows}
                    />
                  </div>
                  <div className="mt-3 text-xs text-white/45">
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
            <div className="text-sm font-semibold text-white">Target column</div>
            <div className="text-sm text-white/55">Used for AutoML training and evaluation.</div>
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
            <div className="text-xs text-white/45">
              Saves the target for AutoML without re-uploading the CSV.
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <div className="text-sm font-semibold text-white">Synthetic generation & dataset metadata</div>
            <div className="text-sm text-white/55">Generate synthetic rows for the latest uploaded dataset.</div>
          </CardHeader>
          <CardContent className="space-y-3 pt-4">
            <div className="grid gap-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-white/45">Filename</div>
              <Input value={file?.name ?? ''} placeholder="—" disabled />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-2xl border border-white/10 bg-black/10 p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-white/45">Rows</div>
                <div className="mt-1 text-sm text-white">—</div>
              </div>
              <div className="rounded-2xl border border-white/10 bg-black/10 p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-white/45">Columns</div>
                <div className="mt-1 text-sm text-white">{detectedColumns.length ? detectedColumns.length : '—'}</div>
              </div>
            </div>
            <div className="space-y-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-white/45">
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
              {generating ? (
                <LoadingState
                  message="Generating Synthetic Data…"
                  submessage="CTGAN generation and AutoML may take several minutes."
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
                <div className="animate-fade-in rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-100">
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

