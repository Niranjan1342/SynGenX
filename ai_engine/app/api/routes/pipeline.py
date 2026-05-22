from __future__ import annotations

import base64
from typing import Any

from fastapi import APIRouter, File, Form, HTTPException, UploadFile

from app.modules.analytics import run_analytics
from app.modules.cleaning import basic_clean
from app.modules.insights import generate_insights
from app.modules.io_utils import df_info, preview_rows, read_csv_bytes
from app.modules.quality import dataset_quality_score
from app.modules.report import ReportPayload, generate_pdf
from app.modules.synthetic import df_to_csv_text, generate_synthetic_ctgan
from app.modules.synthetic_validation import validate_synthetic
from app.modules.automl import train_and_tune_models

router = APIRouter(prefix="/v1", tags=["pipeline"])


async def _read_upload_csv(file: UploadFile) -> bytes:
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV uploads are supported")
    return await file.read()


@router.post("/profile")
async def profile_dataset(
    file: UploadFile = File(...),
    target_column: str | None = Form(default=None),
):
    csv_bytes = await _read_upload_csv(file)
    df = read_csv_bytes(csv_bytes)

    cleaned, cleaning_summary, _ = basic_clean(df)
    info = df_info(cleaned)
    analytics = run_analytics(cleaned)
    quality = dataset_quality_score(cleaned, target_column)
    insights = generate_insights(cleaned, target_column)

    return {
        "ok": True,
        "dataset": {
            "info": {"rows": info.rows, "cols": info.cols, "columns": info.columns},
            "preview": {"rows": preview_rows(cleaned, max_rows=25)},
        },
        "preprocessing_summary": {
            "lines": cleaning_summary.as_text_lines(),
            "raw": {
                "missing_values_filled": cleaning_summary.missing_values_filled,
                "duplicate_rows_removed": cleaning_summary.duplicate_rows_removed,
                "categorical_columns_encoded": cleaning_summary.categorical_columns_encoded,
                "numeric_columns_normalized": cleaning_summary.numeric_columns_normalized,
            },
        },
        "analytics": analytics,
        "dataset_quality": quality,
        "insights": insights,
    }


@router.post("/synthetic/generate")
async def synthetic_generate(
    file: UploadFile = File(...),
    rows: int = Form(...),
):
    if rows < 1 or rows > 1_000_000:
        raise HTTPException(status_code=400, detail="rows must be between 1 and 1,000,000")

    csv_bytes = await _read_upload_csv(file)
    df = read_csv_bytes(csv_bytes)
    cleaned, _, _ = basic_clean(df)

    try:
        synth_df, meta = generate_synthetic_ctgan(cleaned, rows=rows)
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e

    # Return a small preview + optional CSV for small responses
    csv_text = None
    if rows <= 50_000:
        csv_text = df_to_csv_text(synth_df)

    return {
        "ok": True,
        "meta": meta,
        "preview": {"rows": preview_rows(synth_df, max_rows=25)},
        "csv_text": csv_text,
    }


@router.post("/synthetic/validate")
async def synthetic_validate(
    real_file: UploadFile = File(...),
    synthetic_file: UploadFile = File(...),
):
    real_bytes = await _read_upload_csv(real_file)
    synth_bytes = await _read_upload_csv(synthetic_file)

    real_df = read_csv_bytes(real_bytes)
    synth_df = read_csv_bytes(synth_bytes)

    real_clean, _, _ = basic_clean(real_df)
    synth_clean, _, _ = basic_clean(synth_df)

    result = validate_synthetic(real_clean, synth_clean)
    return {"ok": True, "validation": result}


@router.post("/automl/train")
async def automl_train(
    file: UploadFile = File(...),
    target_column: str = Form(...),
    n_trials: int = Form(default=15),
):
    if n_trials < 1 or n_trials > 100:
        raise HTTPException(status_code=400, detail="n_trials must be between 1 and 100")

    csv_bytes = await _read_upload_csv(file)
    df = read_csv_bytes(csv_bytes)
    cleaned, _, _ = basic_clean(df)

    try:
        result = train_and_tune_models(cleaned, target_column=target_column, n_trials=n_trials)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e)) from e

    return {"ok": True, "result": result}


@router.post("/report")
async def generate_report(
    file: UploadFile = File(...),
    target_column: str | None = Form(default=None),
    include_synthetic: bool = Form(default=False),
    synthetic_rows: int = Form(default=5000),
):
    csv_bytes = await _read_upload_csv(file)
    df = read_csv_bytes(csv_bytes)
    cleaned, cleaning_summary, _ = basic_clean(df)

    analytics = run_analytics(cleaned)
    quality = dataset_quality_score(cleaned, target_column)
    insights = generate_insights(cleaned, target_column)

    synthetic_validation = None
    if include_synthetic:
        try:
            synth_df, _ = generate_synthetic_ctgan(cleaned, rows=synthetic_rows)
            synthetic_validation = validate_synthetic(cleaned, synth_df)
        except Exception:
            synthetic_validation = {"warning": "Synthetic generation/validation failed in this environment."}

    model_results = None
    if target_column and target_column in cleaned.columns:
        try:
            model_results = train_and_tune_models(cleaned, target_column=target_column, n_trials=8)
        except Exception:
            model_results = None

    payload = ReportPayload(
        title="SynGenX Dataset Report",
        dataset_summary=analytics.get("statistics", {}),
        dataset_quality=quality,
        synthetic_validation=synthetic_validation,
        model_results=model_results,
        insights=insights,
        filename=file.filename,
        target_column=target_column,
        column_names=[str(c) for c in cleaned.columns.tolist()],
        cleaning_summary=cleaning_summary,
        analytics=analytics,
    )
    pdf_bytes = generate_pdf(payload)
    b64 = base64.b64encode(pdf_bytes).decode("ascii")

    return {
        "ok": True,
        "report": {
            "mime": "application/pdf",
            "filename": "syngenx_report.pdf",
            "base64": b64,
            "meta": {
                "preprocessing_summary": cleaning_summary.as_text_lines(),
                "quality_score": quality.get("score"),
            },
        },
    }

