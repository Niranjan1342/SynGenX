from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd


def _numeric_cols(df: pd.DataFrame) -> list[str]:
    return [
        c
        for c in df.columns
        if pd.api.types.is_numeric_dtype(df[c]) and not pd.api.types.is_bool_dtype(df[c])
    ]


def _outlier_rate(series: pd.Series) -> float:
    s = series.dropna()
    if len(s) < 8:
        return 0.0
    q1 = float(s.quantile(0.25))
    q3 = float(s.quantile(0.75))
    iqr = q3 - q1
    if iqr == 0:
        return 0.0
    lo = q1 - 1.5 * iqr
    hi = q3 + 1.5 * iqr
    return float(((s < lo) | (s > hi)).mean())


def dataset_quality_score(df: pd.DataFrame, target_column: str | None = None) -> dict[str, Any]:
    """
    Score 0-100 with weighted deductions. Also returns a breakdown for the UI.
    """
    n = len(df)
    if n == 0:
        return {"score": 0, "breakdown": {"reason": "empty dataset"}}

    missing_rate = float(df.isna().mean().mean())
    dup_rate = float(df.duplicated().mean())

    num = _numeric_cols(df)
    outlier_rates = [_outlier_rate(df[c]) for c in num[:30]] if num else [0.0]
    outlier_rate = float(np.mean(outlier_rates)) if outlier_rates else 0.0

    corr_penalty = 0.0
    if len(num) >= 2:
        corr = df[num].corr(numeric_only=True).abs().fillna(0.0)
        upper = corr.where(np.triu(np.ones(corr.shape), k=1).astype(bool))
        high = (upper > 0.9).sum().sum()
        pairs = (corr.shape[0] * (corr.shape[0] - 1)) / 2
        corr_penalty = float(high / pairs) if pairs else 0.0

    imbalance = 0.0
    if target_column and target_column in df.columns:
        y = df[target_column]
        # Only for categorical/classification-like target
        if not pd.api.types.is_numeric_dtype(y) or y.nunique(dropna=True) <= 25:
            vc = y.value_counts(dropna=True)
            if len(vc) >= 2:
                imbalance = float((vc.max() / max(1, vc.min())) - 1.0)  # 0 = perfect

    # Weighted deductions (tunable)
    # - missing: up to 35 points
    # - duplicates: up to 15 points
    # - outliers: up to 20 points
    # - correlation issues: up to 15 points
    # - imbalance: up to 15 points
    d_missing = min(35.0, 35.0 * missing_rate * 2.0)
    d_dups = min(15.0, 15.0 * dup_rate * 3.0)
    d_out = min(20.0, 20.0 * outlier_rate * 2.5)
    d_corr = min(15.0, 15.0 * corr_penalty * 2.0)
    d_imb = min(15.0, 15.0 * min(1.0, imbalance / 5.0))

    score = 100.0 - (d_missing + d_dups + d_out + d_corr + d_imb)
    score = int(max(0.0, min(100.0, round(score))))

    return {
        "score": score,
        "breakdown": {
            "missing_rate": missing_rate,
            "duplicate_rate": dup_rate,
            "outlier_rate": outlier_rate,
            "high_corr_ratio": corr_penalty,
            "class_imbalance": imbalance,
            "deductions": {
                "missing": d_missing,
                "duplicates": d_dups,
                "outliers": d_out,
                "correlation": d_corr,
                "imbalance": d_imb,
            },
        },
    }

