from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy.stats import ks_2samp


def _numeric_cols(df: pd.DataFrame) -> list[str]:
    return [
        c
        for c in df.columns
        if pd.api.types.is_numeric_dtype(df[c]) and not pd.api.types.is_bool_dtype(df[c])
    ]


def _categorical_cols(df: pd.DataFrame) -> list[str]:
    return [c for c in df.columns if c not in _numeric_cols(df)]


def validate_synthetic(real_df: pd.DataFrame, synth_df: pd.DataFrame) -> dict[str, Any]:
    """
    Compare real vs synthetic datasets across:
    - schema consistency
    - missing-value comparison
    - numeric distribution similarity (KS test)
    - categorical distribution similarity (L1 distance)
    - correlation preservation
    - duplicate-row analysis
    - constraint violations (min/max range checks)
    """
    real_cols = [str(c) for c in real_df.columns]
    synth_cols = [str(c) for c in synth_df.columns]
    common_cols = [c for c in real_df.columns if c in synth_df.columns]
    missing_cols = [c for c in real_cols if c not in synth_cols]
    extra_cols = [c for c in synth_cols if c not in real_cols]

    real = real_df[common_cols].copy()
    synth = synth_df[common_cols].copy()

    per_col: dict[str, Any] = {}
    ks_stats: list[float] = []
    range_violations: dict[str, int] = {}

    for c in _numeric_cols(real):
        r = real[c].replace([np.inf, -np.inf], np.nan).dropna().to_numpy(dtype=float)
        s = synth[c].replace([np.inf, -np.inf], np.nan).dropna().to_numpy(dtype=float)
        if len(r) > 0 and len(s) > 0:
            r_min, r_max = float(np.min(r)), float(np.max(r))
            out_of_range = int(np.sum((s < r_min) | (s > r_max)))
            if out_of_range > 0:
                range_violations[str(c)] = out_of_range
        if len(r) < 10 or len(s) < 10:
            continue
        stat, p = ks_2samp(r, s)
        per_col[str(c)] = {"type": "numeric", "ks_stat": float(stat), "ks_pvalue": float(p)}
        ks_stats.append(float(stat))

    cat_dists: list[float] = []
    for c in _categorical_cols(real):
        r = real[c].astype("string").fillna("NA")
        s = synth[c].astype("string").fillna("NA")
        rvc = (r.value_counts(normalize=True).head(20)).to_dict()
        svc = (s.value_counts(normalize=True).head(20)).to_dict()
        keys = set(rvc.keys()) | set(svc.keys())
        l1 = float(sum(abs(float(rvc.get(k, 0.0)) - float(svc.get(k, 0.0))) for k in keys))
        per_col[str(c)] = {"type": "categorical", "l1_distance": l1, "top_values": list(keys)[:20]}
        cat_dists.append(l1)

    corr_sim = 1.0
    num = _numeric_cols(real)
    if len(num) >= 2:
        r_corr = real[num].corr(numeric_only=True).fillna(0.0).to_numpy()
        s_corr = synth[num].corr(numeric_only=True).fillna(0.0).to_numpy()
        denom = float(np.linalg.norm(r_corr)) + 1e-9
        delta = float(np.linalg.norm(r_corr - s_corr) / denom)
        corr_sim = float(max(0.0, 1.0 - delta))

    # Missing-value comparison
    real_missing_rate = float(real.isna().mean().mean()) if len(real) and len(common_cols) else 0.0
    synth_missing_rate = float(synth.isna().mean().mean()) if len(synth) and len(common_cols) else 0.0

    # Duplicate-row analysis
    real_dups = int(real.duplicated().sum()) if len(real) else 0
    synth_dups = int(synth.duplicated().sum()) if len(synth) else 0
    exact_overlap = 0
    if len(real) > 0 and len(synth) > 0 and len(common_cols) > 0:
        try:
            real_tuples = set(real.fillna("__NA__").astype(str).itertuples(index=False, name=None))
            synth_tuples = synth.fillna("__NA__").astype(str).itertuples(index=False, name=None)
            exact_overlap = sum(1 for row in synth_tuples if row in real_tuples)
        except Exception:
            exact_overlap = 0

    ks_component = 1.0 - float(np.mean(ks_stats)) if ks_stats else 0.75
    cat_component = 1.0 - min(1.0, float(np.mean(cat_dists)) / 1.0) if cat_dists else 0.75
    score = (0.5 * ks_component) + (0.25 * cat_component) + (0.25 * corr_sim)
    score_pct = int(max(0.0, min(100.0, round(score * 100.0))))

    return {
        "similarity_score": score_pct,
        "components": {
            "numeric_distribution": ks_component,
            "categorical_distribution": cat_component,
            "correlation_similarity": corr_sim,
        },
        "schema_consistency": {
            "columns_match": len(missing_cols) == 0 and len(extra_cols) == 0,
            "missing_columns": missing_cols,
            "extra_columns": extra_cols,
            "real_row_count": int(len(real_df)),
            "synthetic_row_count": int(len(synth_df)),
        },
        "missing_comparison": {
            "real_missing_rate": real_missing_rate,
            "synthetic_missing_rate": synth_missing_rate,
        },
        "duplicate_analysis": {
            "real_duplicates": real_dups,
            "real_duplicate_rate": float(real_dups / len(real)) if len(real) else 0.0,
            "synthetic_duplicates": synth_dups,
            "synthetic_duplicate_rate": float(synth_dups / len(synth)) if len(synth) else 0.0,
            "exact_row_overlap": int(exact_overlap),
        },
        "constraint_violations": {
            "out_of_range_columns": range_violations,
            "total_violations": int(sum(range_violations.values())),
        },
        "privacy_note": (
            "Statistical similarity measures distributional fidelity only and does not guarantee "
            "privacy or protection against re-identification."
        ),
        "per_column": per_col,
        "common_columns": common_cols,
    }
