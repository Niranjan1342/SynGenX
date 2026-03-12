from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd


@dataclass(frozen=True)
class CleaningSummary:
    missing_values_filled: int
    duplicate_rows_removed: int
    categorical_columns_encoded: int
    numeric_columns_normalized: int

    def as_text_lines(self) -> list[str]:
        return [
            f"{self.missing_values_filled} missing values filled",
            f"{self.duplicate_rows_removed} duplicate rows removed",
            f"{self.categorical_columns_encoded} columns encoded",
            f"{self.numeric_columns_normalized} numeric columns normalized",
        ]


def _is_numeric(series: pd.Series) -> bool:
    return pd.api.types.is_numeric_dtype(series)


def basic_clean(df: pd.DataFrame) -> tuple[pd.DataFrame, CleaningSummary, dict[str, Any]]:
    """
    Cleaning used for analytics/synthesis:
    - drop exact duplicates
    - fill missing values (numeric: median, categorical: mode/'Unknown')
    Returns a cleaned df, summary, and per-column fill strategy.
    """
    original_rows = len(df)
    df2 = df.copy()

    # Drop duplicates
    df2 = df2.drop_duplicates()
    dup_removed = original_rows - len(df2)

    fill_plan: dict[str, Any] = {}
    filled_count = 0

    for col in df2.columns:
        s = df2[col]
        missing = int(s.isna().sum())
        if missing == 0:
            continue

        if _is_numeric(s):
            median = float(np.nanmedian(s.to_numpy(dtype=float))) if len(s) else 0.0
            df2[col] = s.fillna(median)
            fill_plan[col] = {"type": "numeric_median", "value": median}
        else:
            mode = None
            try:
                mode_series = s.mode(dropna=True)
                mode = str(mode_series.iloc[0]) if len(mode_series) else None
            except Exception:
                mode = None
            value = mode if mode not in (None, "", "nan") else "Unknown"
            df2[col] = s.fillna(value)
            fill_plan[col] = {"type": "categorical_mode", "value": value}

        filled_count += missing

    summary = CleaningSummary(
        missing_values_filled=filled_count,
        duplicate_rows_removed=dup_removed,
        categorical_columns_encoded=0,
        numeric_columns_normalized=0,
    )
    return df2, summary, fill_plan


def model_ready_clean(df: pd.DataFrame, target_column: str | None) -> tuple[pd.DataFrame, CleaningSummary]:
    """
    Cleaning used for ML models:
    - basic_clean
    - one-hot encode categoricals (except target if categorical)
    - z-normalize numeric features (except target)
    """
    df2, base_summary, _ = basic_clean(df)

    target = target_column if target_column and target_column in df2.columns else None

    feature_df = df2.drop(columns=[target], errors="ignore")
    target_series = df2[target] if target else None

    cat_cols = [c for c in feature_df.columns if not _is_numeric(feature_df[c])]
    num_cols = [c for c in feature_df.columns if _is_numeric(feature_df[c])]

    encoded = 0
    if cat_cols:
        feature_df = pd.get_dummies(feature_df, columns=cat_cols, dummy_na=False)
        encoded = len(cat_cols)

    normalized = 0
    for c in num_cols:
        vals = feature_df[c].to_numpy(dtype=float)
        mu = float(np.mean(vals)) if len(vals) else 0.0
        sigma = float(np.std(vals)) if len(vals) else 1.0
        if sigma == 0:
            sigma = 1.0
        feature_df[c] = (vals - mu) / sigma
        normalized += 1

    if target_series is not None:
        out = feature_df.copy()
        out[target] = target_series
    else:
        out = feature_df

    summary = CleaningSummary(
        missing_values_filled=base_summary.missing_values_filled,
        duplicate_rows_removed=base_summary.duplicate_rows_removed,
        categorical_columns_encoded=encoded,
        numeric_columns_normalized=normalized,
    )
    return out, summary

