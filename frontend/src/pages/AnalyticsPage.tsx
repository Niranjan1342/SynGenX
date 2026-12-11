import axios from 'axios'
import { useEffect, useMemo, useState } from 'react'
import { RefreshCw } from 'lucide-react'
import { api, getApiErrorMessage } from '../lib/api'
import { computeFeatureImportance } from '../lib/analyticsDerived'
import { setSelectedDatasetId, useAppState } from '../lib/appState'
import type { ComprehensiveAnalyticsResponse, CorrMethod, DatasetRecord } from '../lib/types'
import { ErrorAlert } from '../components/ErrorAlert'
import { LoadingState } from '../components/LoadingState'
import { Select } from '../components/ui/Select'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { DatasetOverviewSection } from '../components/analytics/DatasetOverviewSection'
import { DataQualitySection } from '../components/analytics/DataQualitySection'
import { SyntheticComparisonSection } from '../components/analytics/SyntheticComparisonSection'
import { DistributionExplorerSection } from '../components/analytics/DistributionExplorerSection'
import { CorrelationAnalysisSection } from '../components/analytics/CorrelationAnalysisSection'
import { FeatureImportanceSection } from '../components/analytics/FeatureImportanceSection'
import { SyntheticQualitySection } from '../components/analytics/SyntheticQualitySection'
import { DatasetInsightsSection } from '../components/analytics/DatasetInsightsSection'

type SectionTab =
  | 'all'
  | 'overview_quality'
  | 'comparison'
  | 'distributions_corr'
  | 'ml_synth_quality'
  | 'insights'

const TABS: Array<{ id: SectionTab; label: string }> = [
  { id: 'all', label: 'All Sections' },
  { id: 'overview_quality', label: 'Overview & Quality' },
  { id: 'comparison', label: 'Real vs Synthetic' },
  { id: 'distributions_corr', label: 'Distributions & Correlations' },
  { id: 'ml_synth_quality', label: 'Feature Importance & Synth Quality' },
  { id: 'insights', label: 'Insights' },
]

export function AnalyticsPage() {
  const { selectedDatasetId, version } = useAppState()

  const [datasets, setDatasets] = useState<DatasetRecord[]>([])
  const [dataSource, setDataSource] = useState<'real' | 'synthetic'>('real')
  const [selectedColumn, setSelectedColumn] = useState<string>('')
  const [featureTypeFilter, setFeatureTypeFilter] = useState<string>('all')
  const [corrMethod, setCorrMethod] = useState<CorrMethod>('pearson')
  const [dateStart, setDateStart] = useState<string>('')
  const [dateEnd, setDateEnd] = useState<string>('')
  const [activeTab, setActiveTab] = useState<SectionTab>('all')

  const [data, setData] = useState<ComprehensiveAnalyticsResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [refreshNonce, setRefreshNonce] = useState(0)
  const [forceRefresh, setForceRefresh] = useState(false)

  useEffect(() => {
    let ignore = false
    api
      .get<{ ok: boolean; datasets?: DatasetRecord[] }>('/datasets')
      .then((res) => {
        if (!ignore && res.data?.ok) {
          setDatasets(res.data.datasets ?? [])
        }
      })
      .catch(() => {})
    return () => {
      ignore = true
    }
  }, [version])

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      setLoading(true)
      setError(null)
      try {
        const res = await api.get<ComprehensiveAnalyticsResponse>('/analytics/comprehensive', {
          signal: controller.signal,
          params: {
            datasetId: selectedDatasetId ?? undefined,
            dataSource,
            selectedColumn: selectedColumn || undefined,
            featureTypeFilter: featureTypeFilter !== 'all' ? featureTypeFilter : undefined,
            corrMethod,
            dateStart: dateStart || undefined,
            dateEnd: dateEnd || undefined,
            refresh: forceRefresh ? '1' : undefined,
          },
        })
        if (controller.signal.aborted) return
        setData(res.data ?? null)
        if (forceRefresh) setForceRefresh(false)
        if (res.data?.datasetId && !selectedDatasetId) {
          setSelectedDatasetId(res.data.datasetId)
        }
      } catch (e) {
        if (axios.isCancel(e) || controller.signal.aborted) return
        setError(getApiErrorMessage(e, 'Failed to load comprehensive analytics'))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    load()
    return () => {
      controller.abort()
    }
  }, [
    selectedDatasetId,
    version,
    dataSource,
    selectedColumn,
    featureTypeFilter,
    corrMethod,
    dateStart,
    dateEnd,
    refreshNonce,
    forceRefresh,
  ])

  const featureImportance = useMemo(
    () =>
      computeFeatureImportance({
        correlation: data?.correlation
          ? { labels: data.correlation.labels, matrix: data.correlation.matrix }
          : undefined,
        targetColumn: data?.dataset?.target_column ?? null,
        models: data?.models ?? null,
      }),
    [data],
  )

  const show = (tab: SectionTab) => activeTab === 'all' || activeTab === tab

  return (
    <div className="space-y-6">
      {/* Interactive Control Bar */}
      <div className="rounded-2xl border border-[#D5DCE5] bg-[#F7F8FA] p-4 shadow-sm">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid flex-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[#667085]">Active Dataset</label>
              <Select
                value={selectedDatasetId ?? data?.datasetId ?? ''}
                onChange={(e) => {
                  setSelectedColumn('')
                  setDateStart('')
                  setDateEnd('')
                  setDataSource('real')
                  setSelectedDatasetId(e.target.value || null)
                }}
                disabled={datasets.length === 0}
              >
                {datasets.length === 0 ? (
                  <option value="">No datasets uploaded</option>
                ) : (
                  datasets.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.filename} ({d.row_count ?? '?'} rows × {d.column_count ?? '?'} cols)
                    </option>
                  ))
                )}
              </Select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#667085]">Data Source</label>
              <Select
                value={data?.has_synthetic ? dataSource : 'real'}
                onChange={(e) => setDataSource(e.target.value as 'real' | 'synthetic')}
                disabled={!data?.has_synthetic}
              >
                <option value="real">Original (Real) Dataset</option>
                <option value="synthetic" disabled={!data?.has_synthetic}>
                  Generated Synthetic Dataset
                </option>
              </Select>
            </div>

            <div className="flex items-end gap-2">
              <Button
                variant="secondary"
                onClick={() => {
                  setForceRefresh(true)
                  setRefreshNonce((n) => n + 1)
                }}
                disabled={loading}
              >
                <RefreshCw className={`mr-1.5 h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </Button>
              {data?.sampled ? (
                <Badge tone="info">Sampled ({data.sample_rows?.toLocaleString()} rows)</Badge>
              ) : null}
            </div>
          </div>
        </div>

        {/* Section Tabs */}
        <div className="mt-4 flex flex-wrap gap-2 border-t border-[#D5DCE5] pt-3">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                activeTab === t.id
                  ? 'bg-[#355C85] text-white'
                  : 'border border-[#D5DCE5] bg-[#E9EDF2]/60 text-[#263445] hover:bg-[#EAF0F6]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {error ? (
        <ErrorAlert
          title="Analytics load failed"
          message={error}
          onRetry={() => setRefreshNonce((n) => n + 1)}
        />
      ) : null}

      {loading && !data ? (
        <LoadingState
          message="Computing comprehensive analytics…"
          submessage="Profiling distributions, correlations, data quality, and synthetic fidelity"
          indeterminate
          className="min-h-[140px]"
        />
      ) : null}

      {show('overview_quality') ? (
        <>
          <DatasetOverviewSection
            loading={loading && !data}
            overview={data?.overview}
            dataSource={data?.data_source ?? 'real'}
          />
          <DataQualitySection loading={loading && !data} quality={data?.quality_analysis} />
        </>
      ) : null}

      {show('comparison') ? (
        <SyntheticComparisonSection
          loading={loading && !data}
          realVsSynth={data?.real_vs_synthetic}
        />
      ) : null}

      {show('distributions_corr') ? (
        <>
          <DistributionExplorerSection
            loading={loading}
            explorer={data?.distribution_explorer}
            featureTypeFilter={featureTypeFilter}
            onFeatureTypeFilterChange={(ft) => {
              setFeatureTypeFilter(ft)
              setSelectedColumn('')
            }}
            onSelectColumn={(col) => setSelectedColumn(col)}
            dateStart={dateStart}
            dateEnd={dateEnd}
            onDateRangeChange={(s, e) => {
              setDateStart(s)
              setDateEnd(e)
            }}
          />
          <CorrelationAnalysisSection
            loading={loading && !data?.correlation}
            correlation={data?.correlation}
            method={corrMethod}
            onMethodChange={(m) => setCorrMethod(m)}
          />
        </>
      ) : null}

      {show('ml_synth_quality') ? (
        <>
          <FeatureImportanceSection
            loading={loading && !data}
            rows={featureImportance.rows}
            bestModelName={featureImportance.bestModelName}
            target={featureImportance.target}
            source={data?.models?.feature_importance_source}
          />
          <SyntheticQualitySection
            loading={loading && !data}
            evalData={data?.synthetic_quality}
          />
        </>
      ) : null}

      {show('insights') ? (
        <DatasetInsightsSection
          loading={loading && !data}
          insights={data?.structured_insights}
        />
      ) : null}
    </div>
  )
}
