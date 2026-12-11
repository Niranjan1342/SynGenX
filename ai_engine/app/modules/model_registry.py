from __future__ import annotations

import json
import re
import shutil
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import joblib
import numpy as np
import pandas as pd

from app.core.settings import settings

_SAFE_ID_RE = re.compile(r"^[a-zA-Z0-9_-]{8,128}$")
_LOCK = threading.RLock()
_DEPLOYED_CACHE: dict[str, Any] = {
    "model_id": None,
    "pipeline": None,
    "metadata": None,
}


def _artifacts_root() -> Path:
    root = Path(settings.artifacts_dir).resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


def _runs_dir() -> Path:
    d = _artifacts_root() / "runs"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _deployed_dir() -> Path:
    d = _artifacts_root() / "deployed"
    d.mkdir(parents=True, exist_ok=True)
    return d


def validate_safe_id(value: str, label: str = "model_id") -> str:
    if not isinstance(value, str) or not _SAFE_ID_RE.match(value):
        raise ValueError(f"Invalid {label} format")
    return value


def _safe_slug(name: str) -> str:
    slug = re.sub(r"[^a-zA-Z0-9]+", "_", name.strip().lower()).strip("_")
    return slug[:40] or "model"


def _library_versions() -> dict[str, str]:
    versions: dict[str, str] = {}
    for mod_name in ("scikit-learn", "joblib", "pandas", "numpy", "xgboost", "optuna"):
        try:
            import importlib.metadata as importlib_meta

            versions[mod_name] = importlib_meta.version(mod_name)
        except Exception:
            pass
    return versions


def _json_safe(obj: Any) -> Any:
    if isinstance(obj, dict):
        return {str(k): _json_safe(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [_json_safe(v) for v in obj]
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (np.floating,)):
        val = float(obj)
        return None if not np.isfinite(val) else val
    if isinstance(obj, float):
        return None if not np.isfinite(obj) else obj
    if isinstance(obj, (np.bool_,)):
        return bool(obj)
    if isinstance(obj, (str, int, bool)) or obj is None:
        return obj
    return str(obj)


def save_model_artifact(
    *,
    run_id: str,
    model_name: str,
    pipeline: Any,
    problem_type: str,
    target_column: str,
    feature_names: list[str],
    numeric_features: list[str],
    categorical_features: list[str],
    metrics: dict[str, Any],
    cv_score: float | None,
    hyperparameters: dict[str, Any],
    tuned: bool,
    class_labels: list[str] | None = None,
    label_encoded: bool = False,
    feature_examples: dict[str, Any] | None = None,
    extra_metadata: dict[str, Any] | None = None,
) -> tuple[str, dict[str, Any]]:
    validate_safe_id(run_id, "run_id")
    model_id = f"{run_id}__{_safe_slug(model_name)}"
    validate_safe_id(model_id, "model_id")

    run_dir = (_runs_dir() / run_id).resolve()
    if run_dir.parent != _runs_dir():
        raise ValueError("Invalid run directory")
    run_dir.mkdir(parents=True, exist_ok=True)

    pkl_path = (run_dir / f"{model_id}.pkl").resolve()
    meta_path = (run_dir / f"{model_id}.meta.json").resolve()
    if pkl_path.parent != run_dir or meta_path.parent != run_dir:
        raise ValueError("Invalid artifact path")

    joblib.dump(pipeline, pkl_path, compress=3)

    metadata: dict[str, Any] = {
        "model_id": model_id,
        "run_id": run_id,
        "model_name": model_name,
        "problem_type": problem_type,
        "target_column": target_column,
        "feature_names": list(feature_names),
        "numeric_features": list(numeric_features),
        "categorical_features": list(categorical_features),
        "feature_examples": _json_safe(feature_examples or {}),
        "metrics": _json_safe(metrics),
        "cv_score": _json_safe(cv_score),
        "hyperparameters": _json_safe(hyperparameters),
        "tuned": bool(tuned),
        "class_labels": list(class_labels) if class_labels else None,
        "label_encoded": bool(label_encoded),
        "training_timestamp": datetime.now(timezone.utc).isoformat(),
        "library_versions": _library_versions(),
        "artifact_filename": f"{_safe_slug(model_name)}_{run_id[:8]}.pkl",
    }

    if extra_metadata:
        for k, v in extra_metadata.items():
            metadata[str(k)] = _json_safe(v)

    meta_path.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return model_id, metadata


def get_model_artifact(model_id: str) -> tuple[Path, dict[str, Any]]:
    validate_safe_id(model_id, "model_id")
    if "__" not in model_id:
        raise FileNotFoundError(f"Model artifact '{model_id}' not found")
    run_id = model_id.split("__", 1)[0]
    validate_safe_id(run_id, "run_id")

    run_dir = (_runs_dir() / run_id).resolve()
    pkl_path = (run_dir / f"{model_id}.pkl").resolve()
    meta_path = (run_dir / f"{model_id}.meta.json").resolve()

    if pkl_path.parent != run_dir or meta_path.parent != run_dir:
        raise ValueError("Invalid model artifact path")
    if not pkl_path.is_file() or not meta_path.is_file():
        raise FileNotFoundError(f"Model artifact '{model_id}' not found")

    metadata = json.loads(meta_path.read_text(encoding="utf-8"))
    return pkl_path, metadata


def deploy_model(model_id: str) -> dict[str, Any]:
    with _LOCK:
        src_pkl, metadata = get_model_artifact(model_id)
        dep_dir = _deployed_dir()
        staging_pkl = dep_dir / "staging.pkl"
        staging_meta = dep_dir / "staging.json"
        current_pkl = dep_dir / "current.pkl"
        current_meta = dep_dir / "current.json"

        try:
            shutil.copy2(src_pkl, staging_pkl)
            loaded_pipeline = joblib.load(staging_pkl)
            if not hasattr(loaded_pipeline, "predict"):
                raise ValueError("Loaded artifact does not expose a predict() method")

            deployment_record = {
                **metadata,
                "status": "deployed",
                "mode": "local_api",
                "deployed_at": datetime.now(timezone.utc).isoformat(),
            }
            staging_meta.write_text(json.dumps(deployment_record, indent=2), encoding="utf-8")

            # Atomically replace current deployment files so previous working deployment is preserved on failure.
            staging_pkl.replace(current_pkl)
            staging_meta.replace(current_meta)

            _DEPLOYED_CACHE["model_id"] = model_id
            _DEPLOYED_CACHE["pipeline"] = loaded_pipeline
            _DEPLOYED_CACHE["metadata"] = deployment_record
            return deployment_record
        except Exception:
            for tmp in (staging_pkl, staging_meta):
                if tmp.exists():
                    try:
                        tmp.unlink()
                    except OSError:
                        pass
            raise


def _load_deployed_into_cache() -> tuple[Any, dict[str, Any]] | tuple[None, None]:
    with _LOCK:
        if _DEPLOYED_CACHE["pipeline"] is not None and _DEPLOYED_CACHE["metadata"] is not None:
            return _DEPLOYED_CACHE["pipeline"], _DEPLOYED_CACHE["metadata"]

        dep_dir = _deployed_dir()
        current_pkl = dep_dir / "current.pkl"
        current_meta = dep_dir / "current.json"
        if not current_pkl.is_file() or not current_meta.is_file():
            return None, None

        metadata = json.loads(current_meta.read_text(encoding="utf-8"))
        pipeline = joblib.load(current_pkl)
        _DEPLOYED_CACHE["model_id"] = metadata.get("model_id")
        _DEPLOYED_CACHE["pipeline"] = pipeline
        _DEPLOYED_CACHE["metadata"] = metadata
        return pipeline, metadata


def get_current_deployment() -> dict[str, Any] | None:
    _, metadata = _load_deployed_into_cache()
    return metadata


def predict_with_deployed_model(records: list[dict[str, Any]]) -> dict[str, Any]:
    if not isinstance(records, list) or len(records) == 0:
        raise ValueError("At least one input record is required for prediction")
    if len(records) > 1000:
        raise ValueError("Batch prediction is limited to 1,000 records per request")

    pipeline, metadata = _load_deployed_into_cache()
    if pipeline is None or metadata is None:
        raise RuntimeError("No model is currently deployed. Deploy a trained model first.")

    feature_names: list[str] = metadata.get("feature_names") or []
    numeric_set = set(metadata.get("numeric_features") or [])
    expected_set = set(feature_names)
    col_det = metadata.get("column_detection") or {}
    col_types = col_det.get("column_types") or {}
    identifier_cols = {c for c, t in col_types.items() if t == "identifier"}

    normalized_rows: list[dict[str, Any]] = []
    ignored_identifiers: set[str] = set()
    for idx, rec in enumerate(records):
        if not isinstance(rec, dict):
            raise ValueError(f"Record at index {idx} must be a JSON object")

        rec_keys = set(rec.keys())
        missing = [f for f in feature_names if f not in rec_keys]
        unexpected_raw = rec_keys - expected_set
        for k in list(unexpected_raw):
            if k in identifier_cols:
                ignored_identifiers.add(k)
        unexpected = sorted(unexpected_raw - identifier_cols)

        if missing:
            raise ValueError(f"Record {idx} is missing required feature(s): {', '.join(missing)}")
        if unexpected:
            raise ValueError(f"Record {idx} has unexpected field(s): {', '.join(unexpected)}")

        row: dict[str, Any] = {}
        for feat in feature_names:
            val = rec[feat]
            if feat in numeric_set:
                if val is None or val == "":
                    row[feat] = np.nan
                elif isinstance(val, bool):
                    row[feat] = float(int(val))
                else:
                    try:
                        num = float(val)
                    except (TypeError, ValueError) as exc:
                        raise ValueError(
                            f"Record {idx}: feature '{feat}' expects a numeric value, got {val!r}"
                        ) from exc
                    if not np.isfinite(num):
                        raise ValueError(f"Record {idx}: feature '{feat}' must be a finite number")
                    row[feat] = num
            else:
                row[feat] = None if val is None else str(val)
        normalized_rows.append(row)

    input_df = pd.DataFrame(normalized_rows, columns=feature_names)
    raw_preds = pipeline.predict(input_df)

    class_labels: list[str] | None = metadata.get("class_labels")
    label_encoded: bool = bool(metadata.get("label_encoded"))
    problem_type: str = metadata.get("problem_type", "classification")

    predictions: list[Any] = []
    for p in raw_preds:
        if problem_type == "classification":
            if label_encoded and class_labels is not None:
                idx_val = int(p)
                if 0 <= idx_val < len(class_labels):
                    predictions.append(class_labels[idx_val])
                else:
                    predictions.append(str(p))
            else:
                predictions.append(str(p))
        else:
            predictions.append(float(p))

    probabilities: list[dict[str, float]] | None = None
    if problem_type == "classification" and hasattr(pipeline, "predict_proba"):
        try:
            proba = pipeline.predict_proba(input_df)
            model_classes = getattr(pipeline, "classes_", None)
            if model_classes is None and hasattr(pipeline, "named_steps"):
                model_classes = getattr(pipeline.named_steps.get("model"), "classes_", None)

            if label_encoded and class_labels is not None:
                labels = [
                    class_labels[int(c)] if 0 <= int(c) < len(class_labels) else str(c)
                    for c in (model_classes if model_classes is not None else range(proba.shape[1]))
                ]
            elif model_classes is not None:
                labels = [str(c) for c in model_classes]
            else:
                labels = [f"class_{i}" for i in range(proba.shape[1])]

            probabilities = [
                {lbl: round(float(prob), 6) for lbl, prob in zip(labels, row_proba)}
                for row_proba in proba
            ]
        except Exception:
            probabilities = None

    return {
        "model_id": metadata.get("model_id"),
        "model_name": metadata.get("model_name"),
        "problem_type": problem_type,
        "target_column": metadata.get("target_column"),
        "count": len(predictions),
        "predictions": predictions,
        "probabilities": probabilities,
        "ignored_identifier_columns": sorted(ignored_identifiers) if ignored_identifiers else None,
    }
