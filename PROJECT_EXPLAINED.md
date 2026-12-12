# DataFabriX Project Explanation

## 1. What this project is

DataFabriX is a data-science platform for working with tabular datasets in a practical, product-style workflow:

- upload a CSV file
- profile the dataset
- score its quality
- generate synthetic tabular data that looks similar to the original
- validate how close the synthetic data is to the real data
- train machine-learning models on the dataset
- generate a PDF report for review

In simple terms, this is not just a dashboard. It is a full pipeline that connects a frontend, a Node backend, a Python AI engine, and a cloud database/storage layer.

---

## 2. High-level architecture

The system is split into four main layers:

1. Frontend
   - React + Vite + Tailwind app
   - User interface for uploading data, viewing analytics, training models, and generating reports

2. Backend
   - Node.js + Express
   - Handles API requests, validation, storage access, and orchestration with Supabase

3. AI engine
   - Python + FastAPI
   - Runs the actual ML/data processing work: cleaning, analytics, synthetic generation, validation, AutoML, and PDF generation

4. Database and storage
   - Supabase Postgres + Supabase Storage
   - Stores dataset metadata, analysis results, synthetic datasets, and generated reports

The important real-world behavior is this:

- the frontend never does heavy ML work directly
- the backend acts as the gateway
- the Python service does the actual intelligence
- Supabase stores raw and derived data for later retrieval

---

## 3. What actually happens when a user uploads a dataset

The workflow begins in the frontend, where the user uploads a CSV file.

### Backend upload flow
The backend route in [backend/src/routes/datasets.js](backend/src/routes/datasets.js) does the following:

- verifies the file exists and is a CSV
- computes a hash of the uploaded file
- previews the columns and a few rows
- uploads the raw CSV to Supabase Storage
- inserts dataset metadata into the `datasets` table in Supabase
- optionally updates Firebase metadata if configured

After the database record is created, the backend triggers AI profiling by sending the CSV to the Python service.

### AI profiling flow
The AI engine route in [ai_engine/app/api/routes/pipeline.py](ai_engine/app/api/routes/pipeline.py) receives a CSV and the optional target column.

It runs:

- `basic_clean(df)` to clean the raw dataset
- `df_info(cleaned)` to collect row/column metadata
- `run_analytics(cleaned)` to compute statistics
- `dataset_quality_score(cleaned, target_column)` to evaluate how usable the data is
- `generate_insights(cleaned, target_column)` to produce quick insights

The backend stores the returned JSON into `analysis_results` and updates the dataset status to `analyzed`.

---

## 4. What the AI engine is doing internally

The Python service is the actual intelligence layer. It breaks its work into modules such as:

- cleaning
- analytics
- quality scoring
- synthetic generation
- validation
- AutoML training
- report generation

### Cleaning
A dataset is typically messy:

- missing values
- duplicates
- mixed data types
- categorical vs numeric columns

The cleaning module normalizes the dataset before model training or synthetic generation.

### Analytics
The analytics layer computes dataset characteristics such as:

- row count
- column count
- column types
- distribution summaries
- statistics per feature

This is used to populate dashboards and reports.

### Quality scoring
The quality module in [ai_engine/app/modules/quality.py](ai_engine/app/modules/quality.py) gives a score from 0 to 100 based on issues such as:

- missing data rate
- duplicate rows
- outliers
- high correlation between features
- class imbalance when a target column exists

This is not a perfect business-quality health score, but it is a practical heuristic that helps the app rank a dataset's usability.

---

## 5. Synthetic data generation: what it really does

This is one of the core features.

When the user chooses a dataset and sets a row count, the backend:

- downloads the original CSV from Supabase
- sends it to the AI engine
- the AI engine calls `generate_synthetic_ctgan(cleaned, rows=rows)`
- the CTGAN model produces new synthetic rows that resemble the original dataset

The generated synthetic dataset is returned as:

- a preview of a few sample rows
- optional CSV text for smaller outputs
- a stored CSV in the synthetic dataset bucket

The backend then stores metadata in the `synthetic_datasets` table and marks the dataset as `synthetic_generated`.

### Why this matters
This is useful when you need:

- privacy-preserving substitutes for sensitive data
- demo/test datasets
- data augmentation for experimentation
- analysis without exposing real records

---

## 6. Validation of synthetic data

After synthetic data is produced, the app tries to validate quality and similarity.

The route in [ai_engine/app/api/routes/pipeline.py](ai_engine/app/api/routes/pipeline.py) compares the real dataframe and synthetic dataframe using `validate_synthetic(real_clean, synth_clean)`.

This validation typically looks at how similar the distributions and structure are between the two tables.

The backend then stores a `similarity` value alongside the synthetic dataset record. This allows the UI to show whether the generated synthetic dataset is close to the original.

In other words:

- generation creates fake data
- validation checks whether the fake data preserves key patterns

---

## 7. AutoML and model training

The project includes a training pipeline based on scikit-learn and Optuna.

The model logic in [ai_engine/app/modules/automl.py](ai_engine/app/modules/automl.py) does this:

- detects whether the target column is classification or regression
- splits the data into train/test sets
- preprocesses numeric and categorical columns
- tries multiple model types
- tunes a Random Forest model using Optuna - Tree Structured Parzen Estimator ( find the best settings (like n_estimators, max_depth, and min_samples_split) to improve model accuracy and generalization. )
- compares model performance
- picks the best model based on accuracy or R² depending on the problem type

The backend calls this when either:

- the user manually trains a model
- the system automatically trains models after synthetic generation

The best results are then attached to the latest `analysis_results` record and updated in the dataset status as `models_trained`.

---

## 8. Report generation

The report process is another end-to-end pipeline.

The backend sends the real dataset to the AI engine with options such as:

- target column
- include synthetic data generation
- synthetic row count

The AI engine then:

- runs analytics and quality scoring again
- optionally generates synthetic validation data
- optionally trains a model
- assembles a `ReportPayload`
- generates a PDF using `reportlab`
- returns base64-encoded PDF content

The backend uploads the PDF to Supabase Storage and persists a report row in the `reports` table.

This is why the app can later provide a downloadable PDF report from the UI.

---

## 9. Data flow in one end-to-end example

Here is the actual flow for a normal dataset:

1. User uploads CSV in the React app.
2. Backend validates the file and saves it to Supabase Storage.
3. Backend stores dataset metadata in `datasets`.
4. Backend calls the AI engine `/v1/profile` endpoint.
5. AI engine cleans, analyzes, scores, and inspects the dataset.
6. Backend saves the profile in `analysis_results`.
7. User requests synthetic generation.
8. Backend downloads the real CSV from storage and calls `/v1/synthetic/generate`.
9. AI engine creates synthetic rows with CTGAN.
10. Backend saves synthetic CSV and similarity metadata.
11. User selects a target column and trains models.
12. AI engine runs AutoML and returns benchmarks.
13. User generates a PDF report.
14. Backend saves the report and exposes a download URL.

This is the actual product lifecycle of the project.

---

## 10. Storage and database model

The project is designed around Supabase as its operational database layer.

Main tables include:

- `users`
- `datasets`
- `analysis_results`
- `synthetic_datasets`
- `reports`

Buckets include:

- `datasets`
- `synthetic-datasets`
- `reports`

This means the app stores:

- raw uploaded files
- generated synthetic files
- generated reports
- metadata and scores

The backend is the glue that fetches from storage, invokes ML processing, and records the outputs back into the database.

---

## 11. What the frontend is really doing

The frontend is mainly a control plane and visualization layer.

It provides pages for:

- upload and dataset management
- dashboard overview
- analytics review
- synthetic generation actions
- model training
- report preview and download

The UI does not compute the heavy machine learning results itself; instead, it consumes backend API responses and displays them.

---

## 12. Main implementation files to understand the project

These files are the most important to read if you want the real logic:

- [README.md](README.md) — project overview and setup
- [backend/src/server.js](backend/src/server.js) — backend bootstrapping and API routing
- [backend/src/routes/datasets.js](backend/src/routes/datasets.js) — upload, profiling, synthetic generation, training, report endpoints
- [ai_engine/app/main.py](ai_engine/app/main.py) — FastAPI app creation
- [ai_engine/app/api/routes/pipeline.py](ai_engine/app/api/routes/pipeline.py) — actual AI pipeline endpoints
- [ai_engine/app/modules/quality.py](ai_engine/app/modules/quality.py) — quality scoring logic
- [ai_engine/app/modules/automl.py](ai_engine/app/modules/automl.py) — model training and comparison logic
- [database/supabase/schema.sql](database/supabase/schema.sql) — database schema

---

## 13. Practical summary

DataFabriX is essentially a synthetic-data lab for tabular datasets:

- you upload real data
- the app analyzes and scores it
- the AI engine generates realistic synthetic rows
- the system validates if the synthetic data is close enough
- it trains predictive models for a selected target column
- it packages the results into a PDF report

So the core product story is:

> turn raw tabular data into a cleaner, more usable, privacy-safe, and machine-learning-ready dataset with analytics and reporting built into the workflow.

This is a real end-to-end ML workflow application, even though it is still a prototype in some places and depends on Supabase and local AI service orchestration.
