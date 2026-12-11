from __future__ import annotations

import hashlib
import importlib.metadata as importlib_meta
import threading
import time
import tracemalloc
from collections import OrderedDict
from io import StringIO
from typing import Any, Literal

import pandas as pd

from app.modules.synthetic_validation import validate_synthetic

QualityPreset = Literal["fast", "balanced", "high_quality"]

PRESET_CONFIG: dict[str, dict[str, int]] = {
    "fast": {"epochs": 100, "batch_size": 500},
    "balanced": {"epochs": 300, "batch_size": 500},
    "high_quality": {"epochs": 500, "batch_size": 500},
}

_CACHE_LOCK = threading.RLock()
_SYNTH_CACHE: OrderedDict[str, tuple[Any, pd.DataFrame, dict[str, Any]]] = OrderedDict()
_MAX_CACHE_ENTRIES = 6


def _package_version(name: str) -> str:
    try:
        return importlib_meta.version(name)
    except Exception:
        return "unknown"


def _normalize_batch_size(batch_size: int) -> int:
    # SDV CTGANSynthesizer requires batch_size to be a positive multiple of pac (default pac=10).
    clamped = max(10, min(5000, int(batch_size)))
    return max(10, (clamped // 10) * 10)


def resolve_ctgan_config(
    quality: QualityPreset = "balanced",
    epochs: int | None = None,
    batch_size: int | None = None,
) -> tuple[str, int, int]:
    preset_key = quality if quality in PRESET_CONFIG else "balanced"
    defaults = PRESET_CONFIG[preset_key]
    resolved_epochs = int(epochs) if epochs is not None else defaults["epochs"]
    resolved_epochs = max(10, min(1000, resolved_epochs))
    resolved_batch = _normalize_batch_size(batch_size if batch_size is not None else defaults["batch_size"])
    return preset_key, resolved_epochs, resolved_batch


def _cache_key(
    csv_hash: str,
    schema_sig: str,
    epochs: int,
    batch_size: int,
) -> str:
    return f"{csv_hash}:{schema_sig}:{epochs}:{batch_size}"


def _get_cached(key: str) -> tuple[Any, pd.DataFrame, dict[str, Any]] | None:
    with _CACHE_LOCK:
        item = _SYNTH_CACHE.get(key)
        if item is not None:
            _SYNTH_CACHE.move_to_end(key)
        return item


def _put_cached(key: str, synth: Any, train_df: pd.DataFrame, fit_info: dict[str, Any]) -> None:
    with _CACHE_LOCK:
        _SYNTH_CACHE[key] = (synth, train_df, fit_info)
        _SYNTH_CACHE.move_to_end(key)
        while len(_SYNTH_CACHE) > _MAX_CACHE_ENTRIES:
            _SYNTH_CACHE.popitem(last=False)


def _prepare_dataframe_for_ctgan(df_raw: pd.DataFrame) -> tuple[pd.DataFrame, list[str], dict[str, str]]:
    """
    Prepare raw dataframe for CTGAN without losing original column names or schema:
    - drop all-null columns? No, preserve schema; fill 100% null columns with placeholder if needed.
    - detect high-cardinality categorical columns and constant columns for warnings.
    """
    if df_raw is None or df_raw.empty:
        raise ValueError("Dataset is empty and cannot be used for CTGAN synthesis.")
    if len(df_raw) < 10:
        raise ValueError(
            f"Dataset has only {len(df_raw)} row(s); at least 10 rows are required for CTGAN training."
        )
    if df_raw.shape[1] < 1:
        raise ValueError("Dataset must contain at least 1 column.")

    df = df_raw.copy()
    warnings: list[str] = []
    original_dtypes = {str(c): str(df[c].dtype) for c in df.columns}

    all_null = [str(c) for c in df.columns if df[c].isna().all()]
    if all_null:
        for col in all_null:
            df[col] = "Unknown"
        warnings.append(
            f"All-null column(s) filled with placeholder for CTGAN: {', '.join(all_null)}."
        )

    constant_cols = [str(c) for c in df.columns if df[c].nunique(dropna=True) <= 1]
    if len(constant_cols) == df.shape[1]:
        raise ValueError("Dataset has no column variation (all columns are constant).")
    if constant_cols:
        warnings.append(f"Constant column(s) detected: {', '.join(constant_cols[:5])}.")

    high_card = [
        str(c)
        for c in df.columns
        if not pd.api.types.is_numeric_dtype(df[c]) and int(df[c].nunique(dropna=True)) > 50
    ]
    if high_card:
        warnings.append(
            f"High-cardinality categorical column(s) ({', '.join(high_card[:5])}) may increase CTGAN training time."
        )

    return df, warnings, original_dtypes


def generate_synthetic_ctgan_from_bytes(
    csv_bytes: bytes,
    df_raw: pd.DataFrame,
    *,
    rows: int,
    quality: QualityPreset = "balanced",
    epochs: int | None = None,
    batch_size: int | None = None,
    include_validation: bool = True,
) -> tuple[pd.DataFrame, dict[str, Any], dict[str, Any] | None]:
    """
    Train (or reuse cached) SDV CTGANSynthesizer and sample `rows` synthetic rows.
    CTGAN is the sole synthetic generator; no fallback to Gaussian Copula.
    """
    try:
        from sdv.metadata import Metadata
        from sdv.single_table import CTGANSynthesizer
    except Exception as e:  # pragma: no cover
        raise RuntimeError(
            "SDV/CTGAN is not available in this environment. Install 'sdv' and 'ctgan'."
        ) from e

    t_start = time.perf_counter()
    tracemalloc.start()
    try:
        preset_key, used_epochs, used_batch_size = resolve_ctgan_config(quality, epochs, batch_size)
        csv_hash = hashlib.sha256(csv_bytes).hexdigest()
        schema_sig = "|".join(f"{c}:{df_raw[c].dtype}" for c in df_raw.columns)
        key = _cache_key(csv_hash, schema_sig, used_epochs, used_batch_size)

        cached = _get_cached(key)
        prepare_ms = 0.0
        metadata_ms = 0.0
        fit_ms = 0.0
        cache_hit = False

        if cached is not None:
            synth, train_df, fit_info = cached
            warnings = list(fit_info.get("warnings", []))
            use_gpu = bool(fit_info.get("use_gpu", False))
            cache_hit = True
        else:
            t0 = time.perf_counter()
            train_df, warnings, _ = _prepare_dataframe_for_ctgan(df_raw)
            t1 = time.perf_counter()
            prepare_ms = round((t1 - t0) * 1000, 1)

            md = Metadata.detect_from_dataframe(data=train_df)
            t2 = time.perf_counter()
            metadata_ms = round((t2 - t1) * 1000, 1)

            try:
                import torch

                use_gpu = bool(torch.cuda.is_available())
            except Exception:
                use_gpu = False

            synth = CTGANSynthesizer(
                md,
                epochs=used_epochs,
                batch_size=used_batch_size,
                enforce_min_max_values=True,
                enforce_rounding=False,
                verbose=False,
                enable_gpu=use_gpu,
            )
            synth.fit(train_df)
            t3 = time.perf_counter()
            fit_ms = round((t3 - t2) * 1000, 1)

            _put_cached(key, synth, train_df, {"warnings": warnings, "use_gpu": use_gpu})

        t_sample_start = time.perf_counter()
        sampled = synth.sample(num_rows=int(rows))
        # Ensure original column order is preserved
        sampled = sampled[list(train_df.columns)]
        sample_ms = round((time.perf_counter() - t_sample_start) * 1000, 1)

        validation: dict[str, Any] | None = None
        validate_ms = 0.0
        if include_validation:
            t_val_start = time.perf_counter()
            validation = validate_synthetic(train_df, sampled)
            validate_ms = round((time.perf_counter() - t_val_start) * 1000, 1)

        _, peak_bytes = tracemalloc.get_traced_memory()
        total_ms = round((time.perf_counter() - t_start) * 1000, 1)

        meta = {
            "model": "CTGAN",
            "versions": {
                "sdv": _package_version("sdv"),
                "ctgan": _package_version("ctgan"),
            },
            "quality": preset_key,
            "epochs": used_epochs,
            "batch_size": used_batch_size,
            "device": "cuda" if use_gpu else "cpu",
            "cache_hit": cache_hit,
            "original_rows": int(len(df_raw)),
            "rows_requested": int(rows),
            "rows_generated": int(sampled.shape[0]),
            "columns": [str(c) for c in sampled.columns.tolist()],
            "warnings": warnings,
            "peak_memory_mb": round(peak_bytes / (1024 * 1024), 2),
            "stage_timings_ms": {
                "prepare": prepare_ms,
                "metadata": metadata_ms,
                "fit": fit_ms,
                "sample": sample_ms,
                "validate": validate_ms,
                "total": total_ms,
            },
        }
        return sampled, meta, validation
    finally:
        if tracemalloc.is_tracing():
            tracemalloc.stop()


def generate_synthetic_ctgan(
    df: pd.DataFrame,
    rows: int,
    *,
    quality: QualityPreset = "balanced",
    epochs: int | None = None,
    batch_size: int | None = None,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    """Helper used by /v1/report and direct callers."""
    csv_bytes = df_to_csv_text(df).encode("utf-8")
    sampled, meta, _ = generate_synthetic_ctgan_from_bytes(
        csv_bytes,
        df,
        rows=rows,
        quality=quality,
        epochs=epochs,
        batch_size=batch_size,
        include_validation=False,
    )
    return sampled, meta


def df_to_csv_text(df: pd.DataFrame) -> str:
    buf = StringIO()
    df.to_csv(buf, index=False)
    return buf.getvalue()
