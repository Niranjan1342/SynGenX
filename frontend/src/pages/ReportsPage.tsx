import { useEffect, useState } from 'react'
import { Download, FileText } from 'lucide-react'
import { Card, CardContent, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { DataTable } from '../components/DataTable'
import { reportApi, getApiErrorMessage } from '../lib/api'
import { bumpRefresh, useAppState } from '../lib/appState'
import { Select } from '../components/ui/Select'
import { ErrorAlert } from '../components/ErrorAlert'
import { LoadingState } from '../components/LoadingState'
import { ReportPreview } from '../components/ReportPreview'
import { Modal } from '../components/ui/Modal'
import { api } from '../lib/api'

type ReportRow = {
  id: string
  datasetId: string
  dataset: string
  createdAt: string
  status: 'ready' | 'building'
  downloadUrl?: string | null
}

export function ReportsPage() {
  const { selectedDatasetId, version } = useAppState()
  const [datasets, setDatasets] = useState<any[]>([])
  const [datasetId, setDatasetId] = useState<string | null>(selectedDatasetId)
  const [rows, setRows] = useState<ReportRow[]>([])
  const [loadingList, setLoadingList] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successOpen, setSuccessOpen] = useState(false)

  useEffect(() => setDatasetId(selectedDatasetId), [selectedDatasetId])

  useEffect(() => {
    let ignore = false
    async function load() {
      setLoadingList(true)
      let list: any[] = []
      try {
        const ds = await api.get<{ ok: boolean; datasets: any[] }>('/datasets')
        if (!ignore && ds.data.ok) {
          list = ds.data.datasets ?? []
          setDatasets(list)
        }
      } catch {
        if (!ignore) setDatasets([])
      }

      if (!datasetId) {
        if (!ignore) {
          setRows([])
          setLoadingList(false)
        }
        return
      }

      try {
        const dl = await api.get<any>('/download-report', { params: { datasetId } })
        if (ignore) return
        if (dl.data?.ok && dl.data?.report) {
          const name =
            list.find((d: { id: string }) => d.id === dl.data.report.dataset_id)?.filename ?? 'dataset'
          setRows([
            {
              id: dl.data.report.id,
              datasetId: dl.data.report.dataset_id,
              dataset: name,
              createdAt: new Date(dl.data.report.created_at).toLocaleString(),
              status: 'ready',
              downloadUrl: dl.data.downloadUrl,
            },
          ])
        } else {
          setRows([])
        }
      } catch {
        if (!ignore) setRows([])
      } finally {
        if (!ignore) setLoadingList(false)
      }
    }
    load()
    return () => {
      ignore = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [datasetId, version])

  const selectedName = datasets.find((d) => d.id === datasetId)?.filename

  async function generate() {
    if (!datasetId) return
    setGenerating(true)
    setError(null)
    try {
      const resp = await reportApi.post(`/datasets/${datasetId}/report`)
      if (!resp.data?.ok) {
        setError(resp.data?.error ?? 'Report generation failed')
        return
      }
      bumpRefresh()
      setSuccessOpen(true)
      const dl = await api.get<any>('/download-report', { params: { datasetId } })
      if (dl.data?.ok && dl.data.downloadUrl) {
        setRows([
          {
            id: dl.data.report?.id ?? datasetId,
            datasetId,
            dataset: selectedName ?? 'dataset',
            createdAt: new Date(dl.data.report?.created_at ?? Date.now()).toLocaleString(),
            status: 'ready',
            downloadUrl: dl.data.downloadUrl,
          },
        ])
      }
    } catch (e) {
      setError(getApiErrorMessage(e, 'Report generation failed'))
    } finally {
      setGenerating(false)
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <div className="text-sm font-semibold text-[#263445]">Analytics reports</div>
              <div className="text-sm text-[#667085]">Generate PDF reports and preview structured analytics.</div>
            </div>
            <Button
              type="button"
              variant="secondary"
              loading={generating}
              disabled={!datasetId || generating}
              onClick={generate}
            >
              <FileText className="h-4 w-4" />
              {generating ? 'Preparing Report…' : 'Generate new report'}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="mb-4 grid gap-4 md:grid-cols-2">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-[#667085]">Dataset</div>
              <div className="mt-2">
                <Select value={datasetId ?? ''} onChange={(e) => setDatasetId(e.target.value || null)}>
                  <option value="" disabled>
                    Select a dataset…
                  </option>
                  {datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.filename}
                    </option>
                  ))}
                </Select>
              </div>
            </div>
            <div className="rounded-2xl border border-[#D5DCE5] bg-[#E9EDF2] p-4 text-sm leading-relaxed text-[#667085]">
              Reports include quality metrics, model performance, and recommendations. PDF downloads use
              secure signed URLs.
            </div>
          </div>

          {generating ? (
            <LoadingState
              message="Preparing Report…"
              submessage="Building your analytics PDF. Please wait."
              indeterminate
              className="mb-4"
            />
          ) : null}

          {error ? (
            <ErrorAlert
              className="mb-4"
              title="Report generation failed"
              message={error}
              onRetry={generate}
            />
          ) : null}

          {loadingList ? (
            <LoadingState message="Loading reports…" indeterminate className="mb-4 min-h-[100px]" />
          ) : (
            <DataTable<ReportRow>
              columns={[
                { header: 'Dataset', cell: (r) => <span className="font-medium text-[#263445]">{r.dataset}</span> },
                { header: 'Created', cell: (r) => <span className="text-[#667085]">{r.createdAt}</span> },
                {
                  header: 'Status',
                  cell: (r) => (
                    <Badge tone={r.status === 'ready' ? 'success' : 'warning'}>{r.status}</Badge>
                  ),
                },
                {
                  header: '',
                  className: 'w-[180px]',
                  cell: (r) => (
                    <Button
                      type="button"
                      size="sm"
                      disabled={r.status !== 'ready' || !r.downloadUrl}
                      onClick={() => {
                        if (r.downloadUrl) window.open(r.downloadUrl, '_blank', 'noreferrer')
                      }}
                    >
                      <Download className="h-4 w-4" />
                      Download PDF
                    </Button>
                  ),
                },
              ]}
              rows={rows}
            />
          )}
        </CardContent>
      </Card>

      <ReportPreview datasetId={datasetId} datasetName={selectedName} version={version} />

      <Modal
        open={successOpen}
        onClose={() => setSuccessOpen(false)}
        title="Report ready"
        description="Your analytics report was generated successfully."
      >
        <p className="text-sm text-[#667085]">
          Use the download button in the table above, or close this dialog to preview the report layout.
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setSuccessOpen(false)}>
            Close
          </Button>
        </div>
      </Modal>
    </div>
  )
}
