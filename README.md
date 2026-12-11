# DataFabriX

**DataFabriX** (SynGenX) is an AI-powered platform for dataset profiling, automated data cleaning, synthetic dataset generation (SDV CTGAN), real-vs-synthetic comparison, advanced analytics, AI dataset intelligence, mixed-data AutoML, model export/deployment/prediction, and PDF reporting.

---

## Table of Contents

- [Project Overview](#project-overview)
- [Technology Stack](#technology-stack)
- [Architecture](#architecture)
- [Main Modules](#main-modules)
- [Mixed-Data AutoML](#mixed-data-automl)
- [Performance Improvements](#performance-improvements)
- [Security and Reliability](#security-and-reliability)
- [Testing](#testing)
- [Installation and Setup](#installation-and-setup)
- [Project Structure](#project-structure)
- [Available Scripts and Commands](#available-scripts-and-commands)
- [API Overview](#api-overview)
- [Troubleshooting](#troubleshooting)
- [Limitations and Future Improvements](#limitations-and-future-improvements)
- [License](#license)

---

## Project Overview

DataFabriX provides an end-to-end workflow from raw CSV ingestion to production-ready ML inference and executive reporting:

- **Dataset upload and profiling:** UTF-8/BOM/Latin-1 CSV parsing, schema inspection, and asynchronous background profiling.
- **Automated data cleaning and quality assessment:** Missing-value handling, duplicate detection, outlier diagnostics, and weighted 0–100 dataset quality scoring.
- **Synthetic dataset generation using SDV CTGAN:** Configurable quality presets (`fast`, `balanced`, `high_quality`), custom epochs/batch size, and schema-preserving synthesis (CTGAN is the sole active generator).
- **Real vs. synthetic data comparison:** Overlapping histograms, KDE curves, Kolmogorov-Smirnov (KS) tests, Wasserstein distance, Jensen-Shannon divergence, and TSTR ML utility evaluation.
- **Advanced analytics and visualizations:** Interactive distribution explorer, Pearson/Spearman/Cramér's V/Mixed correlation heatmaps, and quality anomaly tables.
- **AI-powered dataset intelligence and recommendations:** Automated pattern discovery, IQR/Z-score/Isolation Forest anomaly detection, grounded natural-language explanations, and a dataset-aware Q&A assistant.
- **Mixed-data AutoML training:** Automatic column detection across numerical, categorical, free-form text, boolean, datetime, and identifier columns.
- **Text preprocessing:** Local Sentence Transformer embeddings (`sentence-transformers/all-MiniLM-L6-v2`) with SHA-256 LRU caching and TF-IDF comparison.
- **Hyperparameter optimization using Optuna:** Configurable trial counts with leak-free cross-validation and trial-level failure isolation.
- **Model comparison and recommendations:** Top-2 candidate selection with actual evaluation metrics and aggregated source-column feature importance.
- **Model export, deployment, and prediction:** Joblib `.pkl` pipeline + metadata export, local prediction API deployment, and single/batch inference.
- **PDF analytics and reporting:** Structured multi-section PDF reports generated via ReportLab.

---

## Technology Stack

| Layer | Technologies & Verified Packages |
|---|---|
| **Frontend** | React `19.2.0`, Vite `7.3.1`, TypeScript `~5.9.3`, Tailwind CSS `^4.2.1`, Recharts `^3.7.0`, Axios `^1.13.6`, React Router `^7.13.1`, Lucide React `^0.577.0` |
| **Backend** | Node.js, Express `^4.21.2`, Zod `^3.23.8`, `@supabase/supabase-js` `^2.49.1`, Multer `^2.1.1`, PapaParse `^5.5.3`, Helmet `^7.1.0`, Morgan `^1.10.0`, Axios `^1.7.9` |
| **AI Engine** | Python `3.12`, FastAPI, Uvicorn, Pandas, NumPy, SciPy, scikit-learn, XGBoost, Optuna, Joblib, ReportLab |
| **Synthetic Data** | SDV (`CTGANSynthesizer` only) |
| **Text Processing** | Sentence Transformers (`sentence-transformers/all-MiniLM-L6-v2`), scikit-learn `TfidfVectorizer` |
| **Database & Storage** | Supabase (PostgreSQL + Private Storage Buckets), optional Firebase Firestore mirror (`firebase-admin` `^13.7.0`) |

---

## Architecture

```mermaid
flowchart LR
    U["User (Browser)"] -->|"HTTP / Vite Proxy"| FE["React Frontend (Vite :5173)"]
    FE -->|"/api/* JSON & Multipart"| BE["Express Backend (:4000)"]
    BE -->|"Metadata & CSV/PDF Storage"| SB["Supabase (Postgres + Storage)"]
    BE -->|"/v1/* Multipart & JSON"| AI["Python FastAPI AI Engine (:8000)"]

    subgraph AI_Modules ["AI Engine Modules"]
        AN["Advanced Analytics"]
        IN["Dataset Intelligence & Assistant"]
        CT["SDV CTGAN Synthesis"]
        ML["Mixed-Data AutoML + Optuna"]
        PR["Model Registry & Prediction"]
        RP["PDF Report Generator"]
    end

    AI --> AN
    AI --> IN
    AI --> CT
    AI --> ML
    AI --> PR
    AI --> RP
```

**Request & Data Flow:**
1. The user interacts with the **React Frontend** (`Enterprise Slate & Blue` theme), which communicates with the **Express Backend** over `/api/*`.
2. **Express** validates requests with Zod, stores and retrieves raw CSVs, synthetic CSVs, and PDFs in **Supabase Storage**, and persists metadata in **Supabase PostgreSQL**.
3. **Express** forwards compute-heavy ML, profiling, analytics, intelligence, synthesis, and PDF tasks to the **FastAPI AI Engine** (`/v1/*`).
4. Results are returned to the frontend and persisted non-destructively in `analysis_results`, `synthetic_datasets`, or `reports`.

---

## Main Modules

1. **Dataset Management** (`UploadDatasetPage.tsx`, `datasets.js`): Handles CSV upload, encoding-tolerant parsing (`utf-8-sig`, `utf-8`, `cp1252`, `latin1`), target column selection, and background profiling status tracking.
2. **Data Cleaning and Quality Analysis** (`cleaning.py`, `quality.py`): Performs safe cleaning (whitespace trimming, duplicate/missing-value tracking) and computes a 0–100 quality score with per-column completeness and IQR outlier breakdowns.
3. **Synthetic Data Generation** (`synthetic.py`, `synthetic_validation.py`): Trains SDV `CTGANSynthesizer` with `fast`, `balanced`, or `high_quality` presets, caches fitted synthesizers by dataset hash and hyperparameters, and validates output against the real dataset.
4. **Advanced Analytics** (`AnalyticsPage.tsx`, `advanced_analytics.py`): Provides Dataset Overview KPIs, Data Quality Diagnostics, Real vs. Synthetic Comparison, Interactive Distribution Explorer, Correlation Heatmaps (Pearson, Spearman, Cramér's V, Mixed), Synthetic Quality Evaluation (TSTR & DCR), and Data-Driven Insights.
5. **AI Dataset Intelligence** (`DatasetIntelligencePage.tsx`, `intelligence_engine.py`, `anomaly_detector.py`): Analyzes dataset structure, skewness, segment lifts, and multivariate anomalies (IQR, Z-score, Isolation Forest, rare categories), generates grounded explanations (rule-based by default, optional `OPENAI_API_KEY` summary on aggregated stats only), persists reviewed/saved state, and powers a dataset-aware Q&A assistant.
6. **Mixed-Data AutoML** (`ModelTrainingPage.tsx`, `automl.py`, `preprocessing.py`): Automatically detects column types, builds leak-free `ColumnTransformer` pipelines, tunes Random Forest with Optuna, and evaluates multiple candidate models.
7. **Model Comparison and Recommendation** (`ModelComparisonPage.tsx`, `RecommendationPage.tsx`): Ranks models using the primary evaluation metric, displays the Top 2 models with actual metrics, and aggregates feature importance back to original source columns.
8. **Model Export and Deployment** (`model_registry.py`, `models.js`): Exports complete preprocessing + estimator pipelines as `.pkl` Joblib artifacts alongside metadata, and deploys selected models to the local prediction API.
9. **Prediction** (`POST /api/models/predict`, `POST /v1/automl/predict`): Validates incoming feature schemas, applies the exact saved preprocessing pipeline (including vector embeddings and encoders), and returns single or batch predictions.
10. **PDF Reporting** (`ReportsPage.tsx`, `report.py`): Compiles dataset summary, quality analysis, synthetic validation, AutoML comparison, best model recommendation, feature importance, and recommendations into a downloadable PDF report.

---

## Mixed-Data AutoML

DataFabriX automatically inspects datasets prior to training (`column_detector.py`) and classifies columns into six types:

- **Numerical:** Median imputation + standard scaling (`SafeNumericCoercer`).
- **Categorical:** Most-frequent imputation + `OneHotEncoder(handle_unknown="ignore")` (`SafeCategoricalCoercer`).
- **Free-form Text:** Local Sentence Transformer embeddings or TF-IDF vectorization.
- **Boolean:** Normalization of `True/False`, `Yes/No`, `1/0` values (`BooleanNormalizer`).
- **Datetime:** Extraction of calendar/time components (`DatetimeFeatureExtractor`).
- **Identifier Columns:** Automatically detected (e.g., IDs/UUIDs) and **excluded by default** from predictive features unless explicitly overridden by the user in Advanced Settings.

**Key Pipeline Capabilities:**
- **Vector Embeddings (`embeddings.py`):** Loads `sentence-transformers/all-MiniLM-L6-v2` locally (384-dimensional vectors), encodes in configurable batches, returns deterministic zero vectors for empty text, and caches vectors in an in-memory LRU cache keyed by `(model_name, max_text_length, sha256(text))`.
- **Text Processing Modes:** Supports `embeddings`, `tfidf`, and `compare` (validation-based selection between embeddings and TF-IDF).
- **Optuna Optimization:** Tunes Random Forest hyperparameters using leak-free cross-validation on the training split only; failed trials (`catch=(Exception,)`) and failed candidate models are isolated and recorded without crashing the training run.
- **Complete Pipeline Serialization:** Saves the full `ColumnTransformer` + estimator + label/feature metadata via Joblib so exported and deployed models reproduce identical transformations at inference time.

---

## Performance Improvements

The following optimizations were implemented and verified:

- **Frontend Route-Level Lazy Loading (`App.tsx`):** Converted page imports to `React.lazy()` + `Suspense`, reducing the initial main JavaScript bundle (`dist/assets/index-*.js`) from **382.53 kB** (`110.09 kB` gzip) to **193.87 kB** (`61.39 kB` gzip) — a **49.3% reduction**.
- **Stale Request Cancellation:** Added `AbortController` to `AnalyticsPage.tsx` and `DatasetIntelligencePage.tsx` to cancel superseded HTTP requests.
- **Bounded Caching:** Added `analyticsCsvCache` (max 12 entries) in Express to avoid repeated Supabase Storage downloads, plus SHA-256-keyed LRU caches in `advanced_analytics.py` and `intelligence_engine.py`.
- **Memory-Efficient Privacy Diagnostics:** Replaced 3D tensor broadcasting in Distance to Closest Record (DCR) calculations with `sklearn.neighbors.NearestNeighbors(n_neighbors=1, n_jobs=-1)`.
- **Parallel Anomaly Detection:** Enabled `n_jobs=-1` and a 15,000-row sampling cap for `IsolationForest`.

**Measured Python Function Benchmarks:**

> Note: The table below reports observed benchmark measurements of the standalone Python functions `compute_comprehensive_analytics` and `analyze_dataset_intelligence` on synthetic 3-column CSV buffers in this environment; they are not guaranteed end-to-end HTTP/database response times.

| Rows | Analytics Cold | Intelligence Cold |
|---:|---:|---:|
| 500 | 0.053 s | 0.370 s |
| 5,000 | 0.139 s | 0.565 s |
| 10,000 | 0.247 s | 0.739 s |
| 50,000 | 0.822 s | 1.462 s |

---

## Security and Reliability

- **Request Validation:** Express validates request bodies/queries with Zod; `ZodError` responses return structured HTTP `400 VALIDATION_ERROR` payloads, and UUID checks are enforced on dataset IDs (`GET /api/analytics`, `GET /api/analytics/comprehensive`, `GET /api/intelligence`, etc.).
- **Sanitized Error Responses:** Express logs full errors server-side while returning generic `'Internal server error'` messages on HTTP `500` responses so internal paths or stack traces are not exposed to clients.
- **Configurable CORS:** FastAPI `CORSMiddleware` reads allowed origins from `CORS_ORIGINS` (defaulting to `http://localhost:5173,http://localhost:4000`).
- **Supabase Integration:** Uses `SUPABASE_SERVICE_ROLE_KEY` exclusively on the backend; private storage buckets (`datasets`, `synthetic-datasets`, `reports`) are never exposed directly to the frontend.

> **Important Security Disclosure:** Per-user JWT authentication middleware and dataset ownership enforcement are **not** yet implemented on Express routes. This application is **not** hardened for multi-tenant public internet deployment until per-user authorization checks are added.

---

## Testing

Verified automated checks and test suites executed against the current codebase:

| Check / Suite | Command | Result |
|---|---|---|
| Frontend encoding check | `cd frontend && npm run check:encoding` | **Passed** (`0 BOMs, 0 mojibake sequences`) |
| Frontend TypeScript & Vite build | `cd frontend && npm run build` | **Passed** (`tsc -b && vite build`) |
| Backend JS syntax checks | `Get-ChildItem -Recurse -Filter *.js backend\src \| ForEach-Object { node --check $_.FullName }` | **Passed** (`All backend JS files syntax OK`) |
| Advanced Analytics suite | `.\ai_engine\.venv\Scripts\python.exe ai_engine\tests\test_advanced_analytics.py` | **Passed** (`15` tests passed) |
| Dataset Intelligence suite | `.\ai_engine\.venv\Scripts\python.exe ai_engine\tests\test_intelligence_engine.py` | **Passed** (all intelligence, anomaly, assistant, cache, and FastAPI handler checks passed) |
| Mixed-Data AutoML & Embeddings suite | `.\ai_engine\.venv\Scripts\python.exe ai_engine\tests\test_mixed_automl.py` | **Passed** (`20+` tests passed, including TF-IDF vs. Embeddings comparison) |

> Note: Live browser UI walkthroughs and live Supabase Storage upload/download round-trips depend on configured Supabase credentials and running all three services at runtime.

---

## Installation and Setup

### Prerequisites
- **Node.js** 18+ or 20+ (`node -v`) and **npm** 9+ (`npm -v`)
- **Python** 3.10 – 3.12 (`python --version`)
- **Git** (`git --version`)
- A **Supabase** project with `database/supabase/schema.sql` executed and three private storage buckets created: `datasets`, `synthetic-datasets`, and `reports` (see [database/supabase/README.md](database/supabase/README.md)).

### 1. Repository Setup
```bash
git clone https://github.com/Niranjan1342/SynGenX.git
cd SynGenX/syngenx
```

### 2. Environment Variables
Copy the `.env.example` files and fill in your own values (never commit `.env` files):

**Backend (`backend/.env`):**
```env
PORT=4000
NODE_ENV=development

SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_ANON_KEY=your_supabase_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_supabase_service_role_key

SUPABASE_DATASETS_BUCKET=datasets
SUPABASE_SYNTHETIC_BUCKET=synthetic-datasets
SUPABASE_REPORTS_BUCKET=reports

AI_ENGINE_URL=http://localhost:8000
WEB_ORIGIN=http://localhost:5173
# FIREBASE_SERVICE_ACCOUNT_JSON=
```

**Frontend (`frontend/.env`):**
```env
VITE_API_BASE_URL=http://localhost:4000/api
```

**AI Engine (`ai_engine/.env`, optional):**
```env
APP_NAME=datafabrix-ai-engine
PORT=8000
ENV=development
CORS_ORIGINS=http://localhost:5173,http://localhost:4000
# OPENAI_API_KEY=   # Optional: summarizes verified aggregated findings only
```

### 3. Start the AI Engine (Terminal 1)
```powershell
cd ai_engine
python -m venv .venv
.\.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### 4. Start the Backend (Terminal 2)
```powershell
cd backend
npm install
npm run dev
```

### 5. Start the Frontend (Terminal 3)
```powershell
cd frontend
npm install
npm run dev
```

Open **http://localhost:5173** in your browser.

---

## Project Structure

```text
syngenx/
├── frontend/
│   ├── scripts/check-encoding.mjs        # UTF-8 / mojibake verification
│   └── src/
│       ├── app/nav.tsx                   # Sidebar navigation
│       ├── components/analytics/         # Overview, Quality, Comparison, Correlation, Insights
│       ├── layouts/AppLayout.tsx         # Enterprise Slate & Blue shell
│       ├── lib/                          # API clients, state, chart theme, types
│       └── pages/                        # Lazy-loaded route pages
├── backend/
│   └── src/
│       ├── routes/                       # datasets.js, models.js, index.js
│       ├── util/                         # aiClient.js, supabaseAdmin.js, validate.js, csv.js
│       └── server.js                     # Express app, Helmet, CORS, Zod/error middleware
├── ai_engine/
│   ├── app/
│   │   ├── api/routes/                   # pipeline.py, health.py
│   │   ├── core/settings.py              # Pydantic settings
│   │   └── modules/                      # automl, preprocessing, embeddings, synthetic,
│   │                                     # advanced_analytics, intelligence_engine,
│   │                                     # anomaly_detector, model_registry, report
│   └── tests/                            # test_mixed_automl.py, test_advanced_analytics.py,
│                                         # test_intelligence_engine.py
├── database/supabase/                    # schema.sql & Supabase setup guide
├── infra/                                # Optional container config
└── README.md
```

---

## Available Scripts and Commands

| Directory | Command | Purpose |
|---|---|---|
| `frontend` | `npm run dev` | Start Vite dev server (`:5173`) |
| `frontend` | `npm run build` | Type-check (`tsc -b`) and build production bundle |
| `frontend` | `npm run check:encoding` | Check for BOMs or mojibake sequences |
| `frontend` | `npm run lint` | Run ESLint |
| `backend` | `npm run dev` | Start Express with `node --watch` (`:4000`) |
| `backend` | `npm start` | Start Express in standard mode |
| `ai_engine` | `uvicorn app.main:app --reload --port 8000` | Start FastAPI AI Engine (`:8000`) |

---

## API Overview

### Express Backend (`/api`)
| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/api/health` | Backend API health check |
| `POST` | `/api/upload-dataset` | Upload CSV (`file`, optional `targetColumn`) |
| `GET` | `/api/datasets` | List uploaded datasets |
| `GET` | `/api/datasets/:id/status` | Check profiling status |
| `POST` | `/api/datasets/:id/profile` | Trigger dataset profiling |
| `PATCH` | `/api/datasets/:id/target` | Update target column |
| `POST` | `/api/datasets/:id/inspect-columns` | Preview detected column types & preprocessing plan |
| `GET` | `/api/analytics` | Fetch stored analysis results |
| `GET` | `/api/analytics/comprehensive` | Run/fetch Phase 1 comprehensive analytics |
| `GET` | `/api/intelligence` | Run/fetch Phase 2 Dataset Intelligence & persisted state |
| `POST` | `/api/intelligence/ask` | Query the grounded Dataset AI Assistant |
| `PATCH` | `/api/intelligence/state` | Persist reviewed insights & saved recommendations |
| `POST` | `/api/generate-synthetic-data` | Start/run SDV CTGAN synthesis |
| `GET` | `/api/synthetic/status` | Poll synthetic generation job status |
| `GET` | `/api/download-synthetic` | Get signed URL for synthetic CSV |
| `POST` | `/api/train-models` | Train & tune mixed-data AutoML models |
| `GET` | `/api/models/deployment` | Get currently deployed model status |
| `POST` | `/api/models/deploy` | Deploy a trained model by `modelId` |
| `POST` | `/api/models/predict` | Run single or batch prediction |
| `GET` | `/api/models/:modelId/metadata` | Get exported model metadata |
| `GET` | `/api/models/:modelId/export` | Download `.pkl` Joblib pipeline |
| `POST` | `/api/datasets/:id/report` | Generate PDF analytics report |
| `GET` | `/api/download-report` | Get signed URL for PDF report |

### FastAPI AI Engine (`/v1`)
`GET /health`, `POST /v1/profile`, `POST /v1/analytics/comprehensive`, `POST /v1/intelligence/analyze`, `POST /v1/intelligence/ask`, `POST /v1/synthetic/generate`, `POST /v1/synthetic/validate`, `POST /v1/automl/inspect-columns`, `POST /v1/automl/train`, `GET /v1/automl/models/{model_id}/export`, `GET /v1/automl/models/{model_id}/metadata`, `POST /v1/automl/deploy`, `GET /v1/automl/deployment`, `POST /v1/automl/predict`, `POST /v1/report`.

---

## Troubleshooting

- **`Supabase is not configured`:** Ensure `backend/.env` exists with `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, and restart the backend.
- **Storage errors:** Verify private buckets `datasets`, `synthetic-datasets`, and `reports` exist in Supabase Storage and `database/supabase/schema.sql` has been applied.
- **First-time `pip install` appears slow:** Installing `torch`, `sentence-transformers`, `sdv`, and `xgboost` on Windows can take several minutes; wait for wheel downloads to complete inside `.venv`.
- **Offline Sentence Transformers:** `all-MiniLM-L6-v2` is loaded locally once cached; an initial download from Hugging Face Hub is required on a fresh environment.

---

## Limitations and Future Improvements

- **Authentication & Multi-Tenancy:** Per-user JWT verification and row-level ownership checks on Express endpoints are not yet enforced.
- **Privacy Diagnostics:** Exact-overlap and Distance to Closest Record (DCR) checks are heuristic indicators and do not provide formal Differential Privacy guarantees.
- **Large-Dataset Bounds:** Isolation Forest (`15,000` rows) and correlation heatmaps (`25,000` rows / `18` columns) sample larger datasets for interactive responsiveness.
- **Dataset Assistant Scope:** Uses deterministic intent matching and verified metric extraction rather than arbitrary code/SQL execution.

---

## Further Reading

- [AI Engine Details](ai_engine/README.md)
- [Supabase Schema Setup](database/supabase/README.md)
- [Frontend (Vite)](frontend/README.md)

---

## License

Private / academic project — adjust as needed for your submission or deployment.
