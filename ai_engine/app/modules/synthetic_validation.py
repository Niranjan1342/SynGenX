from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from scipy.stats import ks_2samp


def _numeric_cols(df: pd.DataFrame) -> list[str]:
    return [c for c in df.columns if pd.api.types.is_numeric_dtype(df[c])]


def _categorical_cols(df: pd.DataFrame) -> list[str]:
    return [c for c in df.columns if not pd.api.types.is_numeric_dtype(df[c])]


def validate_synthetic(real_df: pd.DataFrame, synth_df: pd.DataFrame) -> dict[str, Any]:
    """
    Compare real vs synthetic:
    - numeric: KS test p-value + statistic
    - categorical: top-k distribution L1 distance
    - correlation similarity (numeric)
    Returns an overall similarity score (0-100) + details.
    """
    common_cols = [c for c in real_df.columns if c in synth_df.columns]
    real = real_df[common_cols].copy()
    synth = synth_df[common_cols].copy()

    per_col: dict[str, Any] = {}
    ks_stats = []

    for c in _numeric_cols(real):
        r = real[c].dropna().to_numpy(dtype=float)
        s = synth[c].dropna().to_numpy(dtype=float)
        if len(r) < 10 or len(s) < 10:
            continue
        stat, p = ks_2samp(r, s)
        per_col[c] = {"type": "numeric", "ks_stat": float(stat), "ks_pvalue": float(p)}
        ks_stats.append(float(stat))

    cat_dists = []
    for c in _categorical_cols(real):
        r = real[c].astype("string").fillna("NA")
        s = synth[c].astype("string").fillna("NA")
        rvc = (r.value_counts(normalize=True).head(20)).to_dict()
        svc = (s.value_counts(normalize=True).head(20)).to_dict()
        keys = set(rvc.keys()) | set(svc.keys())
        l1 = float(sum(abs(float(rvc.get(k, 0.0)) - float(svc.get(k, 0.0))) for k in keys))
        per_col[c] = {"type": "categorical", "l1_distance": l1, "top_values": list(keys)[:20]}
        cat_dists.append(l1)

    corr_sim = 1.0
    num = _numeric_cols(real)
    if len(num) >= 2:
        r_corr = real[num].corr(numeric_only=True).fillna(0.0).to_numpy()
        s_corr = synth[num].corr(numeric_only=True).fillna(0.0).to_numpy()
        denom = float(np.linalg.norm(r_corr)) + 1e-9
        delta = float(np.linalg.norm(r_corr - s_corr) / denom)
        corr_sim = float(max(0.0, 1.0 - delta))

    # Aggregate to a 0-100 similarity score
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
        "per_column": per_col,
        "common_columns": common_cols,
    }

