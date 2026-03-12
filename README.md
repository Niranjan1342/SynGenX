<<<<<<< HEAD
## SynGenX

**SynGenX** is an ML-based intelligent synthetic database generation and validation platform.

It consists of:

- **`frontend/`**: React + Tailwind dashboard (UI)
- **`backend/`**: Node.js + Express API gateway (auth, upload orchestration, Supabase integration)
- **`ai_engine/`**: Python + FastAPI ML/analytics engine (cleaning, analytics, quality, CTGAN, AutoML, reports)
- **`database/supabase/`**: Supabase schema/migrations and setup notes
- **`modules/`**: cross-cutting module definitions (design notes, schemas, shared contracts)
- **`infra/`**: local/dev infrastructure helpers (compose, scripts)

### High-level flow

1. User uploads CSV from **frontend**
2. **backend** stores file in Supabase Storage + records metadata in Postgres
3. **backend** calls **ai_engine** to run analysis/cleaning/synthesis/training
4. Results (JSON + charts + PDF report) are stored back to Supabase
5. **frontend** renders dashboards and enables downloads

### Environment variables

Copy these templates and fill with your Supabase project values:

- `backend/.env.example` → `backend/.env`
- `ai_engine/.env.example` → `ai_engine/.env`

### Next steps (this build sequence)

1. Folder structure + skeleton (this step)
2. React dashboard UI
3. Upload + Supabase storage integration
4. FastAPI ML engine modules
5. End-to-end wiring across services
=======
# SynGenX
ML based intelligent synthetic dataset generation and validation platform
>>>>>>> d38f3e66ad0f49f2df02b1a5036de67d19b28df7

