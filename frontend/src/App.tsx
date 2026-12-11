import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { AppLayout } from './layouts/AppLayout'
import { LoadingState } from './components/LoadingState'

const AnalyticsPage = lazy(() => import('./pages/AnalyticsPage').then((m) => ({ default: m.AnalyticsPage })))
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const DatasetIntelligencePage = lazy(() =>
  import('./pages/DatasetIntelligencePage').then((m) => ({ default: m.DatasetIntelligencePage })),
)
const ModelComparisonPage = lazy(() =>
  import('./pages/ModelComparisonPage').then((m) => ({ default: m.ModelComparisonPage })),
)
const ModelTrainingPage = lazy(() =>
  import('./pages/ModelTrainingPage').then((m) => ({ default: m.ModelTrainingPage })),
)
const NotFoundPage = lazy(() => import('./pages/NotFoundPage').then((m) => ({ default: m.NotFoundPage })))
const RecommendationPage = lazy(() =>
  import('./pages/RecommendationPage').then((m) => ({ default: m.RecommendationPage })),
)
const ReportsPage = lazy(() => import('./pages/ReportsPage').then((m) => ({ default: m.ReportsPage })))
const UploadDatasetPage = lazy(() =>
  import('./pages/UploadDatasetPage').then((m) => ({ default: m.UploadDatasetPage })),
)

function RouteFallback() {
  return <LoadingState message="Loading page…" indeterminate className="min-h-[200px]" />
}

function App() {
  return (
    <div className="h-full min-h-0 p-2 sm:p-3 md:p-6">
      <Suspense fallback={<RouteFallback />}>
        <Routes>
          <Route
            path="/"
            element={
              <AppLayout subtitle="Upload datasets, generate synthetic data, and train models end-to-end.">
                <DashboardPage />
              </AppLayout>
            }
          />
          <Route
            path="/upload"
            element={
              <AppLayout subtitle="Upload a CSV, select your target, and generate synthetic data in one place.">
                <UploadDatasetPage />
              </AppLayout>
            }
          />
          <Route
            path="/analytics"
            element={
              <AppLayout subtitle="Explore distributions, correlations, and missingness.">
                <AnalyticsPage />
              </AppLayout>
            }
          />
          <Route
            path="/intelligence"
            element={
              <AppLayout subtitle="AI-powered dataset understanding, anomaly detection, recommendations, and Q&A.">
                <DatasetIntelligencePage />
              </AppLayout>
            }
          />
          <Route path="/synthetic" element={<Navigate to="/upload" replace />} />
          <Route
            path="/training"
            element={
              <AppLayout subtitle="AutoML tuning and multi-model training.">
                <ModelTrainingPage />
              </AppLayout>
            }
          />
          <Route
            path="/models"
            element={
              <AppLayout subtitle="Compare model performance and metrics.">
                <ModelComparisonPage />
              </AppLayout>
            }
          />
          <Route
            path="/recommendation"
            element={
              <AppLayout subtitle="Best model recommendation and AI insights.">
                <RecommendationPage />
              </AppLayout>
            }
          />
          <Route
            path="/reports"
            element={
              <AppLayout subtitle="Generate and download PDF analytics reports.">
                <ReportsPage />
              </AppLayout>
            }
          />
          <Route path="/dashboard" element={<Navigate to="/" replace />} />
          <Route
            path="*"
            element={
              <AppLayout>
                <NotFoundPage />
              </AppLayout>
            }
          />
        </Routes>
      </Suspense>
    </div>
  )
}

export default App
