from __future__ import annotations

import base64
import json
import logging
from typing import Any, Literal

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.modules.advanced_analytics import CorrMethod, compute_comprehensive_analytics
from app.modules.intelligence_engine import analyze_dataset_intelligence, answer_dataset_question
from app.modules.analytics import run_analytics
from app.modules.cleaning import basic_clean
from app.modules.insights import generate_insights
from app.modules.io_utils import df_info, preview_rows, read_csv_bytes
from app.modules.model_registry import (
    _json_safe,
    deploy_model,
    get_current_deployment,
    get_model_artifact,
    predict_with_deployed_model,
)
from app.modules.quality import dataset_quality_score
from app.modules.report import ReportPayload, generate_pdf
from app.modules.synthetic import (
    QualityPreset,
    df_to_csv_text,
    generate_synthetic_ctgan,
    generate_synthetic_ctgan_from_bytes,
)
from app.modules.synthetic_validation import validate_synthetic
from app.modules.automl import train_and_tune_models
from app.modules.column_detector import detect_column_types
from app.modules.embeddings import DEFAULT_EMBEDDING_MODEL
from app.modules.preprocessing import TextMode

router = APIRouter(prefix="/v1", tags=["pipeline"])
logger = logging.getLogger(__name__)


async def _read_upload_csv(file: UploadFile) -> bytes:
    if not file.filename or not file.filename.lower().endswith(".csv"):
        raise HTTPException(status_code=400, detail="Only CSV uploads are supported")
    await file.seek(0)
    data = await file.read()
    if not data or not data.strip():
        raise HTTPException(status_code=400, detail="Uploaded CSV file is empty")
    return data


def _run_profile_sync(csv_bytes: bytes, target_column: str | None, req_id: str) -> dict[str, Any]:
    df = read_csv_bytes(csv_bytes)
    cleaned, cleaning_summary, _ = basic_clean(df)
    info = df_info(cleaned)
    analytics = run_analytics(cleaned)
    quality = dataset_quality_score(cleaned, target_column)
    insights = generate_insights(cleaned, target_column)

    return _json_safe(
        {
            "ok": True,
            "request_id": req_id,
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
    )


@router.post("/profile")
async def profile_dataset(
    request: Request,
    file: UploadFile = File(...),
    target_column: str | None = Form(default=None),
):
    req_id = getattr(request.state, "request_id", None) or request.headers.get("x-request-id") or "-"
    csv_bytes = await _read_upload_csv(file)
    try:
        return await run_in_threadpool(_run_profile_sync, csv_bytes, target_column, req_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except HTTPException:
        raise
    except Exception as e:
        logger.exception("Dataset profiling failed [request_id=%s, filename=%s]", req_id, file.filename)
        raise HTTPException(status_code=500, detail=f"Dataset profiling failed: {e}") from e


@router.post("/analytics/comprehensive")
async def analytics_comprehensive(
    real_file: UploadFile = File(...),
    synthetic_file: UploadFile | None = File(default=None),
    dataset_name: str = Form(default="dataset.csv"),
    target_column: str | None = Form(default=None),
    selected_column: str | None = Form(default=None),
    data_source: Literal["real", "synthetic"] = Form(default="real"),
    corr_method: CorrMethod = Form(default="pearson"),
    feature_type_filter: str | None = Form(default=None),
    date_start: str | None = Form(default=None),
    date_end: str | None = Form(default=None),
):
    real_bytes = await _read_upload_csv(real_file)
    synth_bytes = None
    if synthetic_file is not None and synthetic_file.filename:
        synth_bytes = await _read_upload_csv(synthetic_file)

    try:
        result = await run_in_threadpool(
            compute_comprehensive_analytics,
            real_bytes,
            dataset_name=dataset_name,
            synth_bytes=synth_bytes,
            target_column=target_column,
            selected_column=selected_column,
            data_source=data_source,
            corr_method=corr_method,
            feature_type_filter=feature_type_filter,
            date_start=date_start,
            date_end=date_end,
        )
        return _json_safe(result)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:
        logger.exception("Comprehensive analytics failed")
        raise HTTPException(status_code=500, detail=f"Comprehensive analytics failed: {e}") from e


@router.post("/intelligence/analyze")
async def intelligence_analyze(
    real_file: UploadFile = File(...),
    synthetic_file: UploadFile | None = File(default=None),
    dataset_name: str = Form(default="dataset.csv"),
    target_column: str | None = Form(default=None),
):
    real_bytes = await _read_upload_csv(real_file)
    synth_bytes = None
    if synthetic_file is not None and synthetic_file.filename:
        synth_bytes = await _read_upload_csv(synthetic_file)
    try:
        result = await run_in_threadpool(
            analyze_dataset_intelligence,
            real_bytes,
            dataset_name=dataset_name,
            synth_bytes=synth_bytes,
            target_column=target_column,
        )
        return _json_safe(result)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:
        logger.exception("Dataset intelligence analysis failed")
        raise HTTPException(status_code=500, detail=f"Dataset intelligence analysis failed: {e}") from e


@router.post("/intelligence/ask")
async def intelligence_ask(
    real_file: UploadFile = File(...),
    synthetic_file: UploadFile | None = File(default=None),
    question: str = Form(...),
    dataset_name: str = Form(default="dataset.csv"),
    target_column: str | None = Form(default=None),
):
    real_bytes = await _read_upload_csv(real_file)
    synth_bytes = None
    if synthetic_file is not None and synthetic_file.filename:
        synth_bytes = await _read_upload_csv(synthetic_file)
    try:
        result = await run_in_threadpool(
            answer_dataset_question,
            real_bytes,
            question,
            dataset_name=dataset_name,
            synth_bytes=synth_bytes,
            target_column=target_column,
        )
        return _json_safe(result)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:
        logger.exception("Dataset assistant failed")
        raise HTTPException(status_code=500, detail=f"Dataset assistant failed: {e}") from e


@router.post("/synthetic/generate")
async def synthetic_generate(
    file: UploadFile = File(...),
    rows: int = Form(...),
    quality: QualityPreset = Form(default="balanced"),
    epochs: int | None = Form(default=None),
    batch_size: int | None = Form(default=None),
    include_validation: bool = Form(default=True),
):
    if rows < 1 or rows > 1_000_000:
        raise HTTPException(status_code=400, detail="rows must be between 1 and 1,000,000")
    if epochs is not None and (epochs < 10 or epochs > 1000):
        raise HTTPException(status_code=400, detail="epochs must be between 10 and 1000")
    if batch_size is not None and (batch_size < 10 or batch_size > 5000):
        raise HTTPException(status_code=400, detail="batch_size must be between 10 and 5000")

    csv_bytes = await _read_upload_csv(file)
    try:
        def _run_synth():
            df = read_csv_bytes(csv_bytes)
            return generate_synthetic_ctgan_from_bytes(
                csv_bytes,
                df,
                rows=rows,
                quality=quality,
                epochs=epochs,
                batch_size=batch_size,
                include_validation=include_validation,
            )

        synth_df, meta, validation = await run_in_threadpool(_run_synth)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except RuntimeError as e:
        raise HTTPException(status_code=503, detail=str(e)) from e
    except Exception as e:
        logger.exception("CTGAN synthetic generation failed")
        raise HTTPException(status_code=500, detail=f"CTGAN synthetic generation failed: {e}") from e

    # Return a small preview + optional CSV for small responses
    csv_text = None
    if rows <= 50_000:
        csv_text = df_to_csv_text(synth_df)

    return _json_safe(
        {
            "ok": True,
            "meta": meta,
            "validation": validation,
            "preview": {"rows": preview_rows(synth_df, max_rows=25)},
            "csv_text": csv_text,
        }
    )


@router.post("/synthetic/validate")
async def synthetic_validate(
    real_file: UploadFile = File(...),
    synthetic_file: UploadFile = File(...),
):
    real_bytes = await _read_upload_csv(real_file)
    synth_bytes = await _read_upload_csv(synthetic_file)

    def _run_validate():
        real_df = read_csv_bytes(real_bytes)
        synth_df = read_csv_bytes(synth_bytes)
        real_clean, _, _ = basic_clean(real_df)
        synth_clean, _, _ = basic_clean(synth_df)
        return validate_synthetic(real_clean, synth_clean)

    result = await run_in_threadpool(_run_validate)
    return {"ok": True, "validation": result}


class DeployModelRequest(BaseModel):
    model_id: str


class PredictRequest(BaseModel):
    records: list[dict[str, Any]] | None = None
    features: dict[str, Any] | None = None


@router.post("/automl/inspect-columns")
async def automl_inspect_columns(
    file: UploadFile = File(...),
    target_column: str = Form(...),
    text_mode: TextMode = Form(default="embeddings"),
    column_overrides: str | None = Form(default=None),
):
    csv_bytes = await _read_upload_csv(file)
    try:
        overrides = json.loads(column_overrides) if column_overrides else None
        if overrides is not None and not isinstance(overrides, dict):
            raise ValueError("column_overrides must be a JSON object")

        def _inspect():
            df = read_csv_bytes(csv_bytes)
            if target_column not in df.columns:
                raise ValueError(f"Target column '{target_column}' not found in dataset.")
            det = detect_column_types(
                df,
                target_column,
                overrides=overrides,
                text_mode="tfidf" if text_mode == "tfidf" else "embeddings",
            )
            return _json_safe(det.to_dict())

        result = await run_in_threadpool(_inspect)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except Exception as e:
        logger.exception("Column inspection failed")
        raise HTTPException(status_code=500, detail=f"Column inspection failed: {e}") from e

    return {"ok": True, "detection": result}


@router.post("/automl/train")
async def automl_train(
    file: UploadFile = File(...),
    target_column: str = Form(...),
    n_trials: int = Form(default=15),
    problem_type: Literal["auto", "classification", "regression"] = Form(default="auto"),
    text_mode: TextMode = Form(default="embeddings"),
    embedding_model: str = Form(default=DEFAULT_EMBEDDING_MODEL),
    embedding_batch_size: int = Form(default=32),
    column_overrides: str | None = Form(default=None),
):
    if n_trials < 1 or n_trials > 100:
        raise HTTPException(status_code=400, detail="n_trials must be between 1 and 100")
    if embedding_batch_size < 1 or embedding_batch_size > 256:
        raise HTTPException(status_code=400, detail="embedding_batch_size must be between 1 and 256")

    csv_bytes = await _read_upload_csv(file)

    try:
        overrides = json.loads(column_overrides) if column_overrides else None
        if overrides is not None and not isinstance(overrides, dict):
            raise ValueError("column_overrides must be a JSON object")

        def _run_train():
            df = read_csv_bytes(csv_bytes)
            return train_and_tune_models(
                df,
                target_column=target_column,
                n_trials=n_trials,
                problem_type=problem_type,
                text_mode=text_mode,
                embedding_model=embedding_model,
                embedding_batch_size=embedding_batch_size,
                column_overrides=overrides,
            )

        result = await run_in_threadpool(_run_train)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except RuntimeError as e:
        raise HTTPException(status_code=502, detail=str(e)) from e
    except Exception as e:
        logger.exception("AutoML training failed unexpectedly")
        raise HTTPException(status_code=500, detail=f"AutoML training failed: {e}") from e

    return {"ok": True, "result": result}


@router.get("/automl/models/{model_id}/export")
async def automl_export_model(model_id: str):
    try:
        pkl_path, metadata = get_model_artifact(model_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e

    filename = metadata.get("artifact_filename") or f"{model_id}.pkl"
    return FileResponse(
        path=str(pkl_path),
        media_type="application/octet-stream",
        filename=filename,
    )


@router.get("/automl/models/{model_id}/metadata")
async def automl_model_metadata(model_id: str):
    try:
        _, metadata = get_model_artifact(model_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e

    return {"ok": True, "metadata": metadata}


@router.post("/automl/deploy")
async def automl_deploy_model(payload: DeployModelRequest):
    try:
        deployment = deploy_model(payload.model_id)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except FileNotFoundError as e:
        raise HTTPException(status_code=404, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Deployment failed: {e}") from e

    return {"ok": True, "deployment": deployment}


@router.get("/automl/deployment")
async def automl_get_deployment():
    deployment = get_current_deployment()
    return {
        "ok": True,
        "deployed": deployment is not None,
        "deployment": deployment,
    }


@router.post("/automl/predict")
async def automl_predict(payload: PredictRequest):
    if payload.records is not None:
        records = payload.records
    elif payload.features is not None:
        records = [payload.features]
    else:
        raise HTTPException(
            status_code=400,
            detail="Request body must include 'records' (list of feature objects) or 'features' (single feature object).",
        )

    try:
        result = predict_with_deployed_model(records)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e)) from e
    except RuntimeError as e:
        raise HTTPException(status_code=409, detail=str(e)) from e
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Prediction failed: {e}") from e

    return {"ok": True, **result}


@router.post("/report")
async def generate_report(
    file: UploadFile = File(...),
    target_column: str | None = Form(default=None),
    include_synthetic: bool = Form(default=False),
    synthetic_rows: int = Form(default=5000),
):
    csv_bytes = await _read_upload_csv(file)

    def _build_report():
        df = read_csv_bytes(csv_bytes)

        num_orig = [c for c in df.columns if df[c].dtype.kind in "iufb"]
        cat_orig = [c for c in df.columns if c not in num_orig]
        original_summary = {
            "rows": int(df.shape[0]),
            "columns": int(df.shape[1]),
            "missing_total": int(df.isna().sum().sum()),
            "duplicate_rows": int(df.duplicated().sum()),
            "numeric_columns_count": len(num_orig),
            "categorical_columns_count": len(cat_orig),
        }

        quality = dataset_quality_score(df, target_column)
        cleaned, cleaning_summary, _ = basic_clean(df)
        post_cleaning_summary = {
            "rows": int(cleaned.shape[0]),
            "columns": int(cleaned.shape[1]),
            "missing_total": int(cleaned.isna().sum().sum()),
        }

        analytics = run_analytics(cleaned)
        insights = generate_insights(cleaned, target_column)

        synthetic_validation = None
        synthetic_comparison = None
        if include_synthetic:
            try:
                synth_df, synth_meta = generate_synthetic_ctgan(df, rows=synthetic_rows, quality="fast")
                synthetic_validation = validate_synthetic(df, synth_df)
                comp_cols = []
                for col in num_orig[:8]:
                    if col in df.columns and col in synth_df.columns:
                        r_vals = df[col].dropna()
                        s_vals = synth_df[col].dropna()
                        if len(r_vals) and len(s_vals):
                            comp_cols.append(
                                {
                                    "column": str(col),
                                    "real_mean": float(r_vals.mean()),
                                    "synthetic_mean": float(s_vals.mean()),
                                }
                            )
                synthetic_comparison = {
                    "synthetic_rows_generated": int(len(synth_df)),
                    "meta": synth_meta,
                    "columns": comp_cols,
                }
            except Exception as syn_err:
                synthetic_validation = {"warning": f"CTGAN synthetic generation/validation failed: {syn_err}"}

        model_results = None
        if target_column and target_column in df.columns:
            try:
                model_results = train_and_tune_models(df, target_column=target_column, n_trials=8)
            except Exception:
                model_results = None

        payload = ReportPayload(
            title="SynGenX Dataset Analytics Report",
            dataset_summary=analytics.get("statistics", {}),
            dataset_quality=quality,
            synthetic_validation=synthetic_validation,
            model_results=model_results,
            insights=insights,
            filename=file.filename,
            target_column=target_column,
            column_names=[str(c) for c in df.columns.tolist()],
            cleaning_summary=cleaning_summary,
            analytics=analytics,
            original_summary=original_summary,
            post_cleaning_summary=post_cleaning_summary,
            synthetic_comparison=synthetic_comparison,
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

    return await run_in_threadpool(_build_report)

