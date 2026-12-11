# DataFabriX

**DataFabriX** is an ML-based intelligent synthetic database generation and validation platform.

Upload a CSV dataset, generate privacy-preserving synthetic data (CTGAN), run AutoML, view analytics, and download PDF reports — all from a modern React dashboard.

---

## Architecture

| Component | Tech | Port (default) | Role |
|-----------|------|----------------|------|
| **frontend** | React + Vite + Tailwind | `5173` | Dashboard UI |
| **backend** | Node.js + Express | `4000` | API gateway, Supabase, calls AI engine |
| **ai_engine** | Python + FastAPI | `8000` | ML: cleaning, analytics, CTGAN, AutoML, PDF |
| **database** | Supabase | — | PostgreSQL + file storage |

**Data flow**

1. User uploads CSV in the **frontend**
2. **Backend** saves the file to Supabase Storage and metadata to Postgres
3. **Backend** calls the **AI engine** for profiling, synthetic data, training, reports
4. Results are stored in Supabase; the **frontend** reads them via the backend API

---

## Prerequisites

Install these before you start:

| Tool | Version (recommended) | Check |
|------|------------------------|-------|
| **Node.js** | 18+ or 20+ | `node -v` |
| **npm** | 9+ | `npm -v` |
| **Python** | 3.10 – 3.12 | `python --version` |
| **Git** | any | `git --version` |

Optional:

- **Supabase account** (free tier is fine) — [https://supabase.com](https://supabase.com)
- **Firebase** (optional mirror) — only if you set `FIREBASE_SERVICE_ACCOUNT_JSON` in backend

> **Note (Windows):** First-time `pip install` for the AI engine can take **10–30 minutes** (PyTorch, SDV, XGBoost). The terminal may look “stuck” while downloading — that is normal.

---

## Step 1 — Clone / open the project

```bash
cd "path/to/SynGenX .../syngenx"
```

All commands below assume your working directory is the **`syngenx/`** folder (where `frontend/`, `backend/`, and `ai_engine/` live).

---

## Step 2 — Supabase setup (database + storage)

### 2.1 Create a Supabase project

1. Go to [https://supabase.com](https://supabase.com) and sign in.
2. Click **New project** → choose name, password, region → wait until ready.

### 2.2 Create database tables

1. In Supabase: **SQL** → **New query**
2. Open this file in the repo: `database/supabase/schema.sql`
3. Copy all SQL → paste in the editor → **Run**

This creates: `users`, `datasets`, `analysis_results`, `synthetic_datasets`, `reports`.

### 2.3 Create storage buckets

1. Supabase → **Storage** → **New bucket**
2. Create three **private** buckets (names must match exactly):

   - `datasets`
   - `synthetic-datasets`
   - `reports`

### 2.4 Get API keys

1. Supabase → **Project Settings** → **API**
2. Copy:
   - **Project URL** → `SUPABASE_URL`
   - **anon public** key → `SUPABASE_ANON_KEY`
   - **service_role** key → `SUPABASE_SERVICE_ROLE_KEY` (backend only — keep secret)

More detail: [database/supabase/README.md](database/supabase/README.md)

---

## Step 3 — Environment variables

### 3.1 Backend (`backend/.env`)

```bash
cd backend
copy .env.example .env    # Windows
# cp .env.example .env    # macOS/Linux
```

Edit `backend/.env`:

```env
PORT=4000
NODE_ENV=development

SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_ANON_KEY=your_anon_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key

SUPABASE_DATASETS_BUCKET=datasets
SUPABASE_SYNTHETIC_BUCKET=synthetic-datasets
SUPABASE_REPORTS_BUCKET=reports

AI_ENGINE_URL=http://localhost:8000
WEB_ORIGIN=http://localhost:5173

# Optional — Firebase Firestore mirror
# FIREBASE_SERVICE_ACCOUNT_JSON=C:\path\to\firebase-service-account.json
```

### 3.2 Frontend (`frontend/.env`)

```bash
cd ../frontend
copy .env.example .env
```

Edit `frontend/.env`:

```env
VITE_API_BASE_URL=http://localhost:4000/api
```

The Vite dev server proxies `/api` to the backend if you omit `VITE_API_BASE_URL`.

### 3.3 AI engine (`ai_engine/.env`) — optional

```bash
cd ../ai_engine
copy .env.example .env
```

Defaults work for local dev; no Supabase keys required in the AI engine for normal use.

---

## Step 4 — Install dependencies

Open **three separate terminals** (PowerShell or CMD). Keep each running after you start the service.

### Terminal 1 — AI engine (Python)

```powershell
cd syngenx\ai_engine

python -m venv .venv
.\.venv\Scripts\activate

pip install -r requirements.txt

uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

**Success:** you should see:

```text
INFO:     Uvicorn running on http://0.0.0.0:8000
INFO:     Application startup complete.
```

**Test:** open [http://localhost:8000/health](http://localhost:8000/health) → `{"ok":true,"service":"datafabrix-ai-engine"}`

> Leave this terminal open. Press `Ctrl+C` to stop.

### Terminal 2 — Backend (Node)

```powershell
cd syngenx\backend

npm install
npm run dev
```

**Success:**

```text
DataFabriX backend listening on http://localhost:4000
```

**Test:** [http://localhost:4000/health](http://localhost:4000/health) and [http://localhost:4000/api/health](http://localhost:4000/api/health)

### Terminal 3 — Frontend (React)

```powershell
cd syngenx\frontend

npm install
npm run dev
```

**Success:** Vite prints a local URL, usually [http://localhost:5173](http://localhost:5173)

---

## Step 5 — Run the app (end-to-end workflow)

1. Open **http://localhost:5173** in your browser.
2. Go to **Upload & Generate**:
   - Upload a `.csv` file
   - Select a **target column** (required for model training)
   - Click **Upload to Supabase**
   - Set **synthetic rows** → **Generate synthetic & train models**
   - Use **Download Synthetic Dataset** when the button enables
3. Check other pages (they refresh after upload/training):
   - **Dashboard** — dataset count, quality score, best model
   - **Analytics** — quality and statistics
   - **Model Training** — train on selected dataset
   - **Model Comparison** — bar chart + metrics table
   - **Recommendation** — best model
   - **Reports** — generate and download PDF

---

## Quick reference — URLs

| Service | URL |
|---------|-----|
| Frontend | http://localhost:5173 |
| Backend API | http://localhost:4000/api |
| Backend health | http://localhost:4000/health |
| AI engine | http://localhost:8000 |
| AI health | http://localhost:8000/health |

---

## API endpoints (backend)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/health` | API health check |
| POST | `/api/upload-dataset` | Upload CSV (multipart `file`, optional `targetColumn`) |
| GET | `/api/datasets` | List datasets |
| GET | `/api/analytics?datasetId=` | Latest analytics for a dataset |
| POST | `/api/generate-synthetic-data` | Body: `{ datasetId, rows }` |
| GET | `/api/download-synthetic?datasetId=` | Signed URL for synthetic CSV |
| POST | `/api/train-models` | Body: `{ datasetId, nTrials }` |
| POST | `/api/datasets/:id/report` | Generate PDF report |
| GET | `/api/download-report?datasetId=` | Signed URL for PDF |

---

## Troubleshooting

### `Supabase is not configured`

- Create `backend/.env` from `.env.example`
- Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`
- Restart backend: `npm run dev`

### Upload fails / storage error

- Confirm buckets `datasets`, `synthetic-datasets`, `reports` exist in Supabase Storage
- Confirm `schema.sql` was run successfully

### AI engine / pip “stuck”

- Wait for downloads to finish (large packages: `torch`, `sdv`, `xgboost`)
- Use a stable network; retry: `pip install -r requirements.txt`

### `ModuleNotFoundError: fastapi`

- Activate the venv: `.\.venv\Scripts\activate`
- Install again inside the venv

### Frontend cannot reach API

- Backend must run on port **4000**
- Check `VITE_API_BASE_URL=http://localhost:4000/api` in `frontend/.env`
- Restart frontend after changing `.env`

### Model training fails — “Target column is not set”

- Re-upload the CSV and choose **target column** before training
- Or upload again with target selected in the Upload page

### Synthetic generation is slow

- CTGAN training is CPU-heavy; small CSVs are faster
- For demos, try **1000–5000** synthetic rows first

### Reports not generating

- Ensure AI engine is running on port **8000**
- Ensure dataset was uploaded and analyzed first
- Check backend terminal for error messages

---

## Project structure

```text
syngenx/
├── frontend/          # React dashboard
├── backend/           # Express API + Supabase
├── ai_engine/         # FastAPI ML service
├── database/
│   └── supabase/      # schema.sql + setup notes
├── modules/           # Module documentation
├── infra/             # docker-compose (optional)
└── README.md          # This file
```

---

## Production build (optional)

```powershell
# Frontend
cd frontend
npm run build
npm run preview

# Backend
cd backend
npm start

# AI engine (no reload)
cd ai_engine
.\.venv\Scripts\activate
uvicorn app.main:app --host 0.0.0.0 --port 8000
```

---

## Further reading

- [AI engine details](ai_engine/README.md)
- [Supabase schema setup](database/supabase/README.md)
- [Frontend (Vite)](frontend/README.md)

---

## License

Private / academic project — adjust as needed for your submission or deployment.
