from __future__ import annotations

from dataclasses import dataclass
from typing import Any

import numpy as np
import pandas as pd


def _numeric_cols(df: pd.DataFrame) -> list[str]:
    return [
        c
        for c in df.columns
        if pd.api.types.is_numeric_dtype(df[c]) and not pd.api.types.is_bool_dtype(df[c])
    ]


def _categorical_cols(df: pd.DataFrame) -> list[str]:
    return [c for c in df.columns if not pd.api.types.is_numeric_dtype(df[c])]


def dataset_statistics(df: pd.DataFrame) -> dict[str, Any]:
    stats: dict[str, Any] = {
        "rows": int(df.shape[0]),
        "columns": int(df.shape[1]),
        "missing_total": int(df.isna().sum().sum()),
        "missing_rate": float(df.isna().mean().mean()) if len(df) else 0.0,
    }

    num = _numeric_cols(df)
    cat = _categorical_cols(df)
    stats["numeric_columns"] = num
    stats["categorical_columns"] = cat

    if num:
        num_df = df[num].replace([np.inf, -np.inf], np.nan)
        desc = num_df.describe().replace({np.nan: None}).to_dict()
        stats["numeric_describe"] = desc
    if cat:
        # Basic categorical summary
        cat_summary = {}
        for c in cat[:40]:
            s = df[c].astype("string")
            top = s.value_counts(dropna=True).head(10)
            cat_summary[c] = {
                "n_unique": int(s.nunique(dropna=True)),
                "top_values": [{"value": str(k), "count": int(v)} for k, v in top.items()],
            }
        stats["categorical_summary"] = cat_summary

    return stats


def missing_values_chart(df: pd.DataFrame) -> dict[str, Any]:
    missing = df.isna().sum().sort_values(ascending=False)
    return {
        "type": "bar",
        "labels": [str(c) for c in missing.index.tolist()],
        "values": [int(v) for v in missing.values.tolist()],
    }


def correlation_matrix(df: pd.DataFrame) -> dict[str, Any]:
    num = _numeric_cols(df)
    if len(num) < 2:
        return {"type": "heatmap", "labels": num, "matrix": []}
    corr = df[num].corr(numeric_only=True).fillna(0.0)
    return {
        "type": "heatmap",
        "labels": [str(c) for c in corr.columns.tolist()],
        "matrix": [[float(x) for x in row] for row in corr.to_numpy().tolist()],
    }


def distributions(df: pd.DataFrame, max_numeric: int = 12) -> dict[str, Any]:
    # Provide histogram bins for a few numeric columns
    out: dict[str, Any] = {"numeric": {}, "categorical": {}}
    num = _numeric_cols(df)[:max_numeric]
    for c in num:
        vals = df[c].replace([np.inf, -np.inf], np.nan).dropna().to_numpy(dtype=float)
        vals = vals[np.isfinite(vals)]
        if len(vals) == 0:
            continue
        hist, edges = np.histogram(vals, bins=20)
        out["numeric"][c] = {
            "edges": [float(x) for x in edges.tolist()],
            "counts": [int(x) for x in hist.tolist()],
        }

    cat = _categorical_cols(df)[:20]
    for c in cat:
        s = df[c].astype("string")
        vc = s.value_counts(dropna=True).head(15)
        out["categorical"][c] = [{"value": str(k), "count": int(v)} for k, v in vc.items()]

    return out


def outlier_summary(df: pd.DataFrame) -> dict[str, Any]:
    num = _numeric_cols(df)
    out: dict[str, Any] = {"columns": {}}
    for c in num[:30]:
        s = df[c].replace([np.inf, -np.inf], np.nan).dropna()
        if len(s) < 8:
            continue
        q1 = float(s.quantile(0.25))
        q3 = float(s.quantile(0.75))
        iqr = q3 - q1
        if iqr == 0:
            out["columns"][c] = {"outlier_rate": 0.0, "method": "iqr"}
            continue
        lo = q1 - 1.5 * iqr
        hi = q3 + 1.5 * iqr
        rate = float(((s < lo) | (s > hi)).mean())
        out["columns"][c] = {"outlier_rate": rate, "method": "iqr", "lo": lo, "hi": hi}
    return out


def run_analytics(df: pd.DataFrame) -> dict[str, Any]:
    return {
        "statistics": dataset_statistics(df),
        "missing": missing_values_chart(df),
        "correlation": correlation_matrix(df),
        "distributions": distributions(df),
        "outliers": outlier_summary(df),
    }

