## DataFabriX AI Engine (FastAPI)

> **Full project setup (Supabase, backend, frontend):** see [../README.md](../README.md)

This service performs:

- data cleaning automation
- dataset analytics + quality scoring
- CTGAN synthetic generation + validation
- AutoML training + best-model recommendation (Optuna)
- AI insight generation
- PDF report generation

### Run locally (Windows)

From `syngenx/ai_engine/`:

```bash
python -m venv .venv
.venv\\Scripts\\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

### API endpoints (Step 4)

- `GET /health`
- `POST /v1/profile` (multipart: `file` + optional `target_column`)
- `POST /v1/synthetic/generate` (multipart: `file` + `rows`)
- `POST /v1/synthetic/validate` (multipart: `real_file` + `synthetic_file`)
- `POST /v1/automl/train` (multipart: `file` + `target_column` + optional `n_trials`)
- `POST /v1/report` (multipart: `file` + optional `target_column` + options)

In **Step 5**, the Node backend will download CSVs from Supabase storage and call these endpoints.

