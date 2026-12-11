from __future__ import annotations

import hashlib
import re
import threading
from collections import Counter, OrderedDict
from typing import Any, Literal

import numpy as np
import pandas as pd
from scipy.spatial.distance import jensenshannon
from scipy.stats import gaussian_kde, ks_2samp, wasserstein_distance
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier, RandomForestRegressor
from sklearn.impute import SimpleImputer
from sklearn.metrics import f1_score, r2_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from app.modules.column_detector import ColumnDetectionResult, detect_column_types
from app.modules.io_utils import read_csv_bytes
from app.modules.quality import dataset_quality_score
from app.modules.synthetic_validation import validate_synthetic

CorrMethod = Literal["pearson", "spearman", "cramers_v", "mixed"]

_STOPWORDS = {
    "the", "a", "an", "and", "or", "but", "in", "on", "at", "to", "for", "of",
    "with", "by", "from", "is", "are", "was", "were", "be", "been", "being",
    "have", "has", "had", "do", "does", "did", "will", "would", "could", "should",
    "this", "that", "these", "those", "it", "its", "as", "not", "no", "yes",
}

_ANALYTICS_CACHE_LOCK = threading.Lock()
_ANALYTICS_CACHE: OrderedDict[tuple[Any, ...], dict[str, Any]] = OrderedDict()
_MAX_CACHE_ENTRIES = 24
_MAX_CORR_COLS = 18
_MAX_SAMPLE_ROWS = 25000


def _cache_get(key: tuple[Any, ...]) -> dict[str, Any] | None:
    with _ANALYTICS_CACHE_LOCK:
        val = _ANALYTICS_CACHE.get(key)
        if val is not None:
            _ANALYTICS_CACHE.move_to_end(key)
        return val


def _cache_set(key: tuple[Any, ...], val: dict[str, Any]) -> None:
    with _ANALYTICS_CACHE_LOCK:
        _ANALYTICS_CACHE[key] = val
        _ANALYTICS_CACHE.move_to_end(key)
        while len(_ANALYTICS_CACHE) > _MAX_CACHE_ENTRIES:
            _ANALYTICS_CACHE.popitem(last=False)


def _sha256(data: bytes | None) -> str:
    if not data:
        return ""
    return hashlib.sha256(data).hexdigest()


def _safe_float(v: Any) -> float | None:
    if v is None:
        return None
    try:
        f = float(v)
        return f if np.isfinite(f) else None
    except Exception:
        return None


def _numeric_series(s: pd.Series) -> pd.Series:
    return pd.to_numeric(s, errors="coerce").replace([np.inf, -np.inf], np.nan)


def _apply_date_filter(
    df: pd.DataFrame,
    detection: ColumnDetectionResult,
    date_start: str | None,
    date_end: str | None,
) -> tuple[pd.DataFrame, dict[str, Any]]:
    if not date_start and not date_end:
        return df, {"applied": False}
    dt_cols = [c for c, t in detection.column_types.items() if t == "datetime" and c in df.columns]
    if not dt_cols:
        return df, {"applied": False, "reason": "No datetime column available for date range filtering"}
    dt_col = dt_cols[0]
    parsed = pd.to_datetime(df[dt_col], errors="coerce")
    mask = parsed.notna()
    if date_start:
        start_ts = pd.to_datetime(date_start, errors="coerce")
        if pd.notna(start_ts):
            mask &= parsed >= start_ts
    if date_end:
        end_ts = pd.to_datetime(date_end, errors="coerce")
        if pd.notna(end_ts):
            mask &= parsed <= end_ts
    filtered = df.loc[mask].copy()
    return filtered, {
        "applied": True,
        "column": dt_col,
        "date_start": date_start,
        "date_end": date_end,
        "rows_before": int(len(df)),
        "rows_after": int(len(filtered)),
    }


def _compute_overview(
    df: pd.DataFrame,
    detection: ColumnDetectionResult,
    quality: dict[str, Any],
    dataset_name: str,
) -> dict[str, Any]:
    rows = int(df.shape[0])
    cols = int(df.shape[1])
    total_cells = max(1, rows * cols)
    missing_total = int(df.isna().sum().sum()) if rows > 0 and cols > 0 else 0
    missing_rate = float(missing_total / total_cells) if rows > 0 and cols > 0 else 0.0
    duplicate_rows = int(df.duplicated().sum()) if rows > 0 else 0
    duplicate_rate = float(duplicate_rows / rows) if rows > 0 else 0.0
    memory_bytes = int(df.memory_usage(deep=True).sum()) if rows > 0 else 0

    columns_meta = []
    for c in df.columns:
        col_name = str(c)
        col_type = detection.column_types.get(col_name, "categorical")
        miss_cnt = int(df[c].isna().sum())
        columns_meta.append(
            {
                "name": col_name,
                "type": col_type,
                "dtype": str(df[c].dtype),
                "missing_count": miss_cnt,
                "missing_pct": round((miss_cnt / rows) * 100.0, 2) if rows > 0 else 0.0,
                "unique_count": int(df[c].nunique(dropna=True)),
            }
        )

    return {
        "dataset_name": dataset_name,
        "rows": rows,
        "columns": cols,
        "type_counts": dict(detection.counts),
        "missing_values_total": missing_total,
        "missing_rate": round(missing_rate, 6),
        "missing_pct": round(missing_rate * 100.0, 2),
        "duplicate_rows": duplicate_rows,
        "duplicate_rate": round(duplicate_rate, 6),
        "duplicate_pct": round(duplicate_rate * 100.0, 2),
        "memory_bytes": memory_bytes,
        "memory_mb": round(memory_bytes / (1024 * 1024), 3),
        "quality_score": quality.get("score"),
        "quality_breakdown": quality.get("breakdown"),
        "columns_meta": columns_meta,
    }


def _compute_data_quality(
    df: pd.DataFrame,
    detection: ColumnDetectionResult,
    quality: dict[str, Any],
) -> dict[str, Any]:
    rows = int(df.shape[0])
    cols = int(df.shape[1])
    issues: list[dict[str, Any]] = []

    missing_by_col: list[dict[str, Any]] = []
    completeness_by_col: list[dict[str, Any]] = []
    outlier_by_col: list[dict[str, Any]] = []
    constant_columns: list[str] = []
    high_cardinality_columns: list[dict[str, Any]] = []

    for c in df.columns:
        col = str(c)
        col_type = detection.column_types.get(col, "categorical")
        miss_cnt = int(df[c].isna().sum()) if rows > 0 else 0
        miss_pct = round((miss_cnt / rows) * 100.0, 2) if rows > 0 else 0.0
        comp_pct = round(100.0 - miss_pct, 2) if rows > 0 else 0.0

        missing_by_col.append({"column": col, "missing_count": miss_cnt, "missing_pct": miss_pct})
        completeness_by_col.append({"column": col, "completeness_pct": comp_pct, "type": col_type})

        if miss_cnt > 0:
            sev = "high" if miss_pct >= 25.0 else ("medium" if miss_pct >= 5.0 else "low")
            issues.append(
                {
                    "issue_name": "Missing Values",
                    "column": col,
                    "affected_rows": miss_cnt,
                    "affected_pct": miss_pct,
                    "severity": sev,
                    "category": "quality_issue",
                    "suggested_solution": (
                        "Impute with median/mode or inspect upstream collection."
                        if miss_pct < 40.0
                        else "Consider dropping or flagging missingness as an indicator."
                    ),
                }
            )

        non_null = df[c].dropna()
        n_unique = int(non_null.nunique()) if len(non_null) > 0 else 0
        if rows > 0 and n_unique <= 1:
            constant_columns.append(col)
            issues.append(
                {
                    "issue_name": "Constant / Zero-Variance Column",
                    "column": col,
                    "affected_rows": rows,
                    "affected_pct": 100.0,
                    "severity": "medium",
                    "category": "quality_issue",
                    "suggested_solution": "Remove constant column before modeling or synthetic training.",
                }
            )

        if col_type == "categorical" and n_unique > 50:
            high_cardinality_columns.append({"column": col, "n_unique": n_unique})
            issues.append(
                {
                    "issue_name": "High-Cardinality Categorical",
                    "column": col,
                    "affected_rows": int(len(non_null)),
                    "affected_pct": round((len(non_null) / max(1, rows)) * 100.0, 2),
                    "severity": "low",
                    "category": "anomaly",
                    "suggested_solution": "Group rare categories or verify whether column is an identifier/free-text.",
                }
            )

        if col_type == "numerical":
            raw_num = pd.to_numeric(df[c], errors="coerce")
            invalid_non_null = int((raw_num.isna() & df[c].notna()).sum())
            if invalid_non_null > 0:
                pct = round((invalid_non_null / max(1, rows)) * 100.0, 2)
                issues.append(
                    {
                        "issue_name": "Non-Numeric / Invalid Values in Numeric Column",
                        "column": col,
                        "affected_rows": invalid_non_null,
                        "affected_pct": pct,
                        "severity": "high" if pct >= 5.0 else "medium",
                        "category": "quality_issue",
                        "suggested_solution": "Standardize formatting or coerce invalid strings to missing values.",
                    }
                )

            inf_cnt = int(np.isinf(raw_num.dropna().to_numpy(dtype=float)).sum()) if len(raw_num.dropna()) else 0
            if inf_cnt > 0:
                pct = round((inf_cnt / max(1, rows)) * 100.0, 2)
                issues.append(
                    {
                        "issue_name": "Infinite Values Detected",
                        "column": col,
                        "affected_rows": inf_cnt,
                        "affected_pct": pct,
                        "severity": "high",
                        "category": "quality_issue",
                        "suggested_solution": "Replace +/-inf with NaN and impute before model training.",
                    }
                )

            s = raw_num.replace([np.inf, -np.inf], np.nan).dropna()
            if len(s) >= 8:
                q1 = float(s.quantile(0.25))
                q3 = float(s.quantile(0.75))
                iqr = q3 - q1
                if iqr > 0:
                    lo = q1 - 1.5 * iqr
                    hi = q3 + 1.5 * iqr
                    out_cnt = int(((s < lo) | (s > hi)).sum())
                    out_pct = round((out_cnt / len(s)) * 100.0, 2)
                    outlier_by_col.append(
                        {
                            "column": col,
                            "outlier_count": out_cnt,
                            "outlier_pct": out_pct,
                            "q1": round(q1, 4),
                            "q3": round(q3, 4),
                            "iqr": round(iqr, 4),
                            "lower_fence": round(lo, 4),
                            "upper_fence": round(hi, 4),
                        }
                    )
                    if out_pct >= 5.0:
                        issues.append(
                            {
                                "issue_name": "Statistical Outliers (IQR)",
                                "column": col,
                                "affected_rows": out_cnt,
                                "affected_pct": out_pct,
                                "severity": "medium" if out_pct >= 12.0 else "low",
                                "category": "anomaly",
                                "suggested_solution": "Verify whether extreme values are genuine domain events or measurement errors.",
                            }
                        )
                else:
                    outlier_by_col.append(
                        {
                            "column": col,
                            "outlier_count": 0,
                            "outlier_pct": 0.0,
                            "q1": round(q1, 4),
                            "q3": round(q3, 4),
                            "iqr": 0.0,
                            "lower_fence": round(q1, 4),
                            "upper_fence": round(q3, 4),
                        }
                    )

        if col_type in ("categorical", "text"):
            s_str = df[c].dropna().astype(str)
            ws_cnt = int((s_str != s_str.str.strip()).sum())
            if ws_cnt > 0:
                pct = round((ws_cnt / max(1, rows)) * 100.0, 2)
                issues.append(
                    {
                        "issue_name": "Leading/Trailing Whitespace",
                        "column": col,
                        "affected_rows": ws_cnt,
                        "affected_pct": pct,
                        "severity": "low",
                        "category": "quality_issue",
                        "suggested_solution": "Trim whitespace during preprocessing to prevent duplicate category labels.",
                    }
                )

    dup_rows = int(df.duplicated().sum()) if rows > 0 else 0
    unique_rows = max(0, rows - dup_rows)
    if dup_rows > 0:
        dup_pct = round((dup_rows / max(1, rows)) * 100.0, 2)
        issues.append(
            {
                "issue_name": "Duplicate Records",
                "column": "All Columns",
                "affected_rows": dup_rows,
                "affected_pct": dup_pct,
                "severity": "high" if dup_pct >= 10.0 else "medium",
                "category": "quality_issue",
                "suggested_solution": "Deduplicate repeated rows unless repeats represent valid event logs.",
            }
        )

    sev_rank = {"high": 0, "medium": 1, "low": 2}
    issues.sort(key=lambda x: (sev_rank.get(x["severity"], 3), -x["affected_pct"]))

    missing_by_col.sort(key=lambda x: x["missing_count"], reverse=True)
    outlier_by_col.sort(key=lambda x: x["outlier_pct"], reverse=True)

    return {
        "quality_score": quality.get("score"),
        "missing_by_column": missing_by_col[:25],
        "completeness_by_column": completeness_by_col[:25],
        "duplicate_summary": {
            "unique_rows": unique_rows,
            "duplicate_rows": dup_rows,
            "unique_pct": round((unique_rows / max(1, rows)) * 100.0, 2) if rows > 0 else 0.0,
            "duplicate_pct": round((dup_rows / max(1, rows)) * 100.0, 2) if rows > 0 else 0.0,
        },
        "outlier_distribution": outlier_by_col[:20],
        "data_type_distribution": [
            {"type": k, "count": int(v)} for k, v in detection.counts.items() if int(v) > 0
        ],
        "constant_columns": constant_columns,
        "high_cardinality_columns": high_cardinality_columns,
        "issues": issues,
        "total_columns": cols,
    }


def _kde_points(vals: np.ndarray, grid: np.ndarray) -> list[float] | None:
    if len(vals) < 5 or float(np.std(vals)) <= 1e-9:
        return None
    try:
        kde = gaussian_kde(vals)
        dens = kde(grid)
        return [round(float(x), 6) for x in dens]
    except Exception:
        return None


def _numeric_box_stats(vals: np.ndarray) -> dict[str, Any]:
    q1, med, q3 = np.percentile(vals, [25, 50, 75])
    iqr = float(q3 - q1)
    lo = float(q1 - 1.5 * iqr)
    hi = float(q3 + 1.5 * iqr)
    outliers = int(np.sum((vals < lo) | (vals > hi))) if iqr > 0 else 0
    return {
        "count": int(len(vals)),
        "mean": round(float(np.mean(vals)), 4),
        "median": round(float(med), 4),
        "std": round(float(np.std(vals, ddof=1)) if len(vals) > 1 else 0.0, 4),
        "min": round(float(np.min(vals)), 4),
        "q25": round(float(q1), 4),
        "q75": round(float(q3), 4),
        "max": round(float(np.max(vals)), 4),
        "iqr": round(iqr, 4),
        "outliers_count": outliers,
        "outlier_pct": round((outliers / max(1, len(vals))) * 100.0, 2),
    }


def _compute_distribution_explorer(
    df: pd.DataFrame,
    detection: ColumnDetectionResult,
    selected_column: str | None,
    feature_type_filter: str | None,
    data_source: str,
) -> dict[str, Any]:
    eligible_cols = [
        str(c)
        for c in df.columns
        if not feature_type_filter
        or feature_type_filter == "all"
        or detection.column_types.get(str(c)) == feature_type_filter
    ]
    if not eligible_cols:
        eligible_cols = [str(c) for c in df.columns]

    col = selected_column if selected_column in df.columns else (eligible_cols[0] if eligible_cols else None)
    if col is None:
        return {"available": False, "data_source": data_source, "columns": []}

    col_type = detection.column_types.get(col, "categorical")
    series = df[col]
    missing_count = int(series.isna().sum())
    total_rows = int(len(df))

    detail: dict[str, Any] = {
        "column": col,
        "feature_type": col_type,
        "total_rows": total_rows,
        "missing_count": missing_count,
        "missing_pct": round((missing_count / max(1, total_rows)) * 100.0, 2),
    }

    if col_type == "numerical":
        s = _numeric_series(series).dropna()
        vals = s.to_numpy(dtype=float)
        if len(vals) == 0:
            detail["empty"] = True
        else:
            stats = _numeric_box_stats(vals)
            vmin, vmax = float(np.min(vals)), float(np.max(vals))
            if vmin == vmax:
                edges = [vmin - 0.5, vmax + 0.5]
                counts = [int(len(vals))]
            else:
                hist_counts, hist_edges = np.histogram(vals, bins=min(24, max(6, int(np.sqrt(len(vals))))))
                edges = [float(x) for x in hist_edges]
                counts = [int(x) for x in hist_counts]

            bins = []
            for i in range(len(counts)):
                lo_e, hi_e = edges[i], edges[i + 1]
                bins.append(
                    {
                        "label": f"{lo_e:.2f}–{hi_e:.2f}",
                        "mid": round((lo_e + hi_e) / 2.0, 4),
                        "count": counts[i],
                    }
                )

            kde_curve = []
            if vmax > vmin and len(vals) >= 5:
                grid = np.linspace(vmin, vmax, 40)
                kde_vals = _kde_points(vals, grid)
                if kde_vals is not None:
                    kde_curve = [
                        {"x": round(float(gx), 4), "density": dv}
                        for gx, dv in zip(grid, kde_vals)
                    ]

            detail["numeric"] = {
                "stats": stats,
                "histogram": bins,
                "kde": kde_curve,
            }

    elif col_type in ("categorical", "boolean", "identifier"):
        s = series.dropna().astype(str)
        vc = s.value_counts()
        n_unique = int(len(vc))
        total_valid = max(1, int(len(s)))
        top_items = [
            {"value": str(k), "count": int(v), "pct": round((int(v) / total_valid) * 100.0, 2)}
            for k, v in vc.head(20).items()
        ]
        rare_items = [
            {"value": str(k), "count": int(v), "pct": round((int(v) / total_valid) * 100.0, 2)}
            for k, v in vc[vc <= max(2, int(0.02 * total_valid))].tail(10).items()
        ]
        detail["categorical"] = {
            "n_unique": n_unique,
            "top_categories": top_items,
            "rare_categories": rare_items,
        }

    elif col_type == "text":
        s_raw = series.fillna("").astype(str)
        lengths = s_raw.str.len().to_numpy(dtype=float)
        empty_count = int((s_raw.str.strip() == "").sum())
        non_empty = s_raw[s_raw.str.strip() != ""]
        hist_counts, hist_edges = np.histogram(lengths, bins=16) if len(lengths) > 0 else ([], [])
        length_bins = [
            {
                "label": f"{int(hist_edges[i])}–{int(hist_edges[i+1])}",
                "count": int(hist_counts[i]),
            }
            for i in range(len(hist_counts))
        ]
        token_counter: Counter[str] = Counter()
        for txt in non_empty.head(3000):
            for tok in re.findall(r"[a-zA-Z]{3,}", txt.lower()):
                if tok not in _STOPWORDS:
                    token_counter[tok] += 1
        top_terms = [{"term": t, "count": int(c)} for t, c in token_counter.most_common(15)]
        detail["text"] = {
            "avg_length": round(float(np.mean(lengths)) if len(lengths) else 0.0, 2),
            "min_length": int(np.min(lengths)) if len(lengths) else 0,
            "max_length": int(np.max(lengths)) if len(lengths) else 0,
            "empty_count": empty_count,
            "empty_pct": round((empty_count / max(1, total_rows)) * 100.0, 2),
            "length_histogram": length_bins,
            "top_terms": top_terms,
        }

    elif col_type == "datetime":
        parsed = pd.to_datetime(series, errors="coerce").dropna()
        if len(parsed) == 0:
            detail["empty"] = True
        else:
            span_days = int((parsed.max() - parsed.min()).days)
            freq = "YE" if span_days > 1400 else ("ME" if span_days > 90 else "D")
            counts = parsed.dt.to_period("M" if freq == "ME" else ("Y" if freq == "YE" else "D")).value_counts().sort_index()
            timeline = [{"period": str(p), "count": int(c)} for p, c in counts.tail(36).items()]
            dow_counts = parsed.dt.day_name().value_counts()
            dow_order = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
            by_weekday = [{"day": d, "count": int(dow_counts.get(d, 0))} for d in dow_order]
            detail["datetime"] = {
                "min_date": str(parsed.min()),
                "max_date": str(parsed.max()),
                "valid_count": int(len(parsed)),
                "timeline": timeline,
                "by_weekday": by_weekday,
            }

    return {
        "available": True,
        "data_source": data_source,
        "selected_column": col,
        "feature_type_filter": feature_type_filter or "all",
        "columns": [
            {"name": c, "type": detection.column_types.get(c, "categorical")}
            for c in eligible_cols
        ],
        "detail": detail,
    }


def _cramers_v(x: pd.Series, y: pd.Series) -> float:
    confusion = pd.crosstab(x.fillna("__NA__").astype(str), y.fillna("__NA__").astype(str))
    n = confusion.to_numpy().sum()
    if n <= 1 or confusion.shape[0] < 2 or confusion.shape[1] < 2:
        return 0.0
    from scipy.stats import chi2_contingency

    chi2 = float(chi2_contingency(confusion, correction=False)[0])
    phi2 = chi2 / n
    r, k = confusion.shape
    phi2corr = max(0.0, phi2 - ((k - 1) * (r - 1)) / max(1, n - 1))
    rcorr = r - ((r - 1) ** 2) / max(1, n - 1)
    kcorr = k - ((k - 1) ** 2) / max(1, n - 1)
    denom = min(kcorr - 1, rcorr - 1)
    if denom <= 0:
        return 0.0
    return float(np.sqrt(phi2corr / denom))


def _correlation_ratio(categories: pd.Series, measurements: pd.Series) -> float:
    valid = categories.notna() & measurements.notna()
    if int(valid.sum()) < 3:
        return 0.0
    cats = categories[valid].astype(str)
    vals = measurements[valid].to_numpy(dtype=float)
    y_mean = float(np.mean(vals))
    ss_total = float(np.sum((vals - y_mean) ** 2))
    if ss_total <= 1e-12:
        return 0.0
    ss_between = 0.0
    for _, idx in cats.groupby(cats).groups.items():
        grp = measurements.loc[idx].to_numpy(dtype=float)
        if len(grp) > 0:
            ss_between += len(grp) * (float(np.mean(grp)) - y_mean) ** 2
    return float(np.sqrt(max(0.0, min(1.0, ss_between / ss_total))))


def _compute_correlation(
    df: pd.DataFrame,
    detection: ColumnDetectionResult,
    method: CorrMethod,
) -> dict[str, Any]:
    warnings_list: list[str] = []
    work_df = df.sample(n=_MAX_SAMPLE_ROWS, random_state=42) if len(df) > _MAX_SAMPLE_ROWS else df
    if len(df) > _MAX_SAMPLE_ROWS:
        warnings_list.append(f"Correlation computed on a {_MAX_SAMPLE_ROWS:,}-row sample for speed.")

    num_cols = [
        c for c, t in detection.column_types.items()
        if t == "numerical" and c in work_df.columns and work_df[c].nunique(dropna=True) > 1
    ]
    cat_cols = [
        c for c, t in detection.column_types.items()
        if t in ("categorical", "boolean")
        and c in work_df.columns
        and 1 < work_df[c].nunique(dropna=True) <= 40
    ]

    if method in ("pearson", "spearman"):
        selected = num_cols[:_MAX_CORR_COLS]
        if len(num_cols) > _MAX_CORR_COLS:
            warnings_list.append(f"Showing top {_MAX_CORR_COLS} non-constant numerical columns.")
        if len(selected) < 2:
            warnings_list.append(
                f"{method.title()} correlation requires at least 2 non-constant numerical columns. "
                "Switch to Cramér's V or Mixed Association for categorical features."
            )
            return {
                "method": method,
                "labels": selected,
                "matrix": [],
                "top_positive": [],
                "top_negative": [],
                "strong_associations": [],
                "warnings": warnings_list,
                "signed": True,
            }
        num_df = work_df[selected].apply(_numeric_series)
        corr = num_df.corr(method=method).fillna(0.0)
        labels = [str(c) for c in corr.columns]
        matrix = [[round(float(x), 4) for x in row] for row in corr.to_numpy()]
        signed = True

    elif method == "cramers_v":
        selected = cat_cols[:_MAX_CORR_COLS]
        if len(cat_cols) > _MAX_CORR_COLS:
            warnings_list.append(f"Showing top {_MAX_CORR_COLS} categorical/boolean columns (<=40 categories).")
        if len(selected) < 2:
            warnings_list.append(
                "Cramér's V requires at least 2 categorical or boolean columns with 2–40 unique values."
            )
            return {
                "method": method,
                "labels": selected,
                "matrix": [],
                "top_positive": [],
                "top_negative": [],
                "strong_associations": [],
                "warnings": warnings_list,
                "signed": False,
            }
        n = len(selected)
        mat = np.eye(n, dtype=float)
        for i in range(n):
            for j in range(i + 1, n):
                v = _cramers_v(work_df[selected[i]], work_df[selected[j]])
                mat[i, j] = v
                mat[j, i] = v
        labels = selected
        matrix = [[round(float(x), 4) for x in row] for row in mat.tolist()]
        signed = False

    else:  # mixed
        selected = (num_cols[:10] + cat_cols[:8])[:_MAX_CORR_COLS]
        if len(selected) < 2:
            warnings_list.append("Mixed association requires at least 2 non-constant numerical or categorical columns.")
            return {
                "method": "mixed",
                "labels": selected,
                "matrix": [],
                "top_positive": [],
                "top_negative": [],
                "strong_associations": [],
                "warnings": warnings_list,
                "signed": False,
            }
        warnings_list.append(
            "Mixed matrix uses |Pearson| for numeric–numeric, Correlation Ratio (eta) for numeric–categorical, and Cramér's V for categorical–categorical (0 to 1 scale)."
        )
        n = len(selected)
        mat = np.eye(n, dtype=float)
        num_set = set(num_cols)
        num_cache = {c: _numeric_series(work_df[c]) for c in selected if c in num_set}
        for i in range(n):
            for j in range(i + 1, n):
                ci, cj = selected[i], selected[j]
                if ci in num_set and cj in num_set:
                    v = abs(float(num_cache[ci].corr(num_cache[cj]) or 0.0))
                elif ci in num_set and cj not in num_set:
                    v = _correlation_ratio(work_df[cj], num_cache[ci])
                elif cj in num_set and ci not in num_set:
                    v = _correlation_ratio(work_df[ci], num_cache[cj])
                else:
                    v = _cramers_v(work_df[ci], work_df[cj])
                if not np.isfinite(v):
                    v = 0.0
                mat[i, j] = v
                mat[j, i] = v
        labels = selected
        matrix = [[round(float(x), 4) for x in row] for row in mat.tolist()]
        signed = False

    pairs = []
    for i in range(len(labels)):
        for j in range(i + 1, len(labels)):
            val = matrix[i][j]
            pairs.append({"feature_a": labels[i], "feature_b": labels[j], "score": val, "abs_score": abs(val)})

    top_positive = sorted([p for p in pairs if p["score"] > 0], key=lambda x: x["score"], reverse=True)[:8]
    top_negative = sorted([p for p in pairs if p["score"] < 0], key=lambda x: x["score"])[:8] if signed else []
    strong = sorted([p for p in pairs if p["abs_score"] >= 0.35], key=lambda x: x["abs_score"], reverse=True)[:10]

    return {
        "method": method,
        "labels": labels,
        "matrix": matrix,
        "top_positive": top_positive,
        "top_negative": top_negative,
        "strong_associations": strong,
        "warnings": warnings_list,
        "signed": signed,
    }


def _compute_real_vs_synthetic(
    real_df: pd.DataFrame,
    synth_df: pd.DataFrame,
    detection: ColumnDetectionResult,
) -> dict[str, Any]:
    validation = validate_synthetic(real_df, synth_df)
    common_cols = [c for c in real_df.columns if c in synth_df.columns]

    numeric_comparisons: list[dict[str, Any]] = []
    categorical_comparisons: list[dict[str, Any]] = []

    for col in common_cols:
        col_type = detection.column_types.get(str(col), "categorical")
        if col_type == "numerical":
            r = _numeric_series(real_df[col]).dropna().to_numpy(dtype=float)
            s = _numeric_series(synth_df[col]).dropna().to_numpy(dtype=float)
            if len(r) == 0 or len(s) == 0:
                continue
            r_stats = _numeric_box_stats(r)
            s_stats = _numeric_box_stats(s)

            ks_stat, ks_p = ks_2samp(r, s) if len(r) >= 2 and len(s) >= 2 else (0.0, 1.0)
            w_dist = float(wasserstein_distance(r, s))
            combined_min = float(min(np.min(r), np.min(s)))
            combined_max = float(max(np.max(r), np.max(s)))

            if combined_max > combined_min:
                edges = np.linspace(combined_min, combined_max, 17)
                r_hist, _ = np.histogram(r, bins=edges, density=False)
                s_hist, _ = np.histogram(s, bins=edges, density=False)
                r_total = max(1, len(r))
                s_total = max(1, len(s))
                hist_points = [
                    {
                        "label": f"{edges[i]:.2f}–{edges[i+1]:.2f}",
                        "real_pct": round((int(r_hist[i]) / r_total) * 100.0, 2),
                        "synthetic_pct": round((int(s_hist[i]) / s_total) * 100.0, 2),
                    }
                    for i in range(len(r_hist))
                ]
                grid = np.linspace(combined_min, combined_max, 36)
                r_kde = _kde_points(r, grid)
                s_kde = _kde_points(s, grid)
                kde_points = (
                    [
                        {
                            "x": round(float(gx), 4),
                            "real_density": r_kde[idx],
                            "synthetic_density": s_kde[idx],
                        }
                        for idx, gx in enumerate(grid)
                    ]
                    if r_kde is not None and s_kde is not None
                    else []
                )
            else:
                hist_points = [{"label": f"{combined_min:.2f}", "real_pct": 100.0, "synthetic_pct": 100.0}]
                kde_points = []

            numeric_comparisons.append(
                {
                    "column": str(col),
                    "real": r_stats,
                    "synthetic": s_stats,
                    "ks_stat": round(float(ks_stat), 4),
                    "ks_pvalue": round(float(ks_p), 4),
                    "wasserstein_distance": round(w_dist, 4),
                    "distribution_similarity_pct": round(max(0.0, min(100.0, (1.0 - float(ks_stat)) * 100.0)), 1),
                    "histogram": hist_points,
                    "kde": kde_points,
                }
            )
        elif col_type in ("categorical", "boolean"):
            r_ser = real_df[col].fillna("__NA__").astype(str)
            s_ser = synth_df[col].fillna("__NA__").astype(str)
            r_vc = r_ser.value_counts(normalize=True)
            s_vc = s_ser.value_counts(normalize=True)
            r_cnt = r_ser.value_counts()
            s_cnt = s_ser.value_counts()

            r_cats = set(r_vc.index)
            s_cats = set(s_vc.index)
            missing_in_synth = sorted(list(r_cats - s_cats))[:20]
            new_in_synth = sorted(list(s_cats - r_cats))[:20]

            top_cats = list(dict.fromkeys(list(r_vc.head(12).index) + list(s_vc.head(12).index)))[:14]
            all_cats = sorted(list(r_cats | s_cats))
            p = np.array([float(r_vc.get(k, 0.0)) for k in all_cats], dtype=float)
            q = np.array([float(s_vc.get(k, 0.0)) for k in all_cats], dtype=float)
            jsd = float(jensenshannon(p, q, base=2.0)) if (p.sum() > 0 and q.sum() > 0) else 0.0
            if not np.isfinite(jsd):
                jsd = 0.0

            cat_bars = [
                {
                    "category": str(k),
                    "real_count": int(r_cnt.get(k, 0)),
                    "synthetic_count": int(s_cnt.get(k, 0)),
                    "real_pct": round(float(r_vc.get(k, 0.0)) * 100.0, 2),
                    "synthetic_pct": round(float(s_vc.get(k, 0.0)) * 100.0, 2),
                }
                for k in top_cats
            ]
            categorical_comparisons.append(
                {
                    "column": str(col),
                    "real_unique": int(len(r_cats)),
                    "synthetic_unique": int(len(s_cats)),
                    "js_divergence": round(jsd, 4),
                    "missing_in_synthetic": missing_in_synth,
                    "new_in_synthetic": new_in_synth,
                    "bars": cat_bars,
                }
            )

    return {
        "available": True,
        "validation": validation,
        "numeric_comparisons": numeric_comparisons[:25],
        "categorical_comparisons": categorical_comparisons[:25],
        "metric_explanations": {
            "ks_stat": "Kolmogorov-Smirnov (0 to 1): maximum gap between real and synthetic cumulative distributions. Lower is better.",
            "wasserstein": "Wasserstein Distance: earth-mover effort to transform synthetic values into real values (in column units). Lower is better.",
            "js_divergence": "Jensen-Shannon Divergence (0 to 1): symmetric divergence between category probability distributions. Lower is better.",
            "correlation_similarity": "Correlation Similarity (0 to 1): how closely pairwise numeric correlations match between real and synthetic data.",
        },
    }


def _compute_tstr_utility(
    real_df: pd.DataFrame,
    synth_df: pd.DataFrame,
    detection: ColumnDetectionResult,
    target_column: str | None,
) -> dict[str, Any]:
    if not target_column or target_column not in real_df.columns or target_column not in synth_df.columns:
        return {
            "available": False,
            "reason": "Select a target column present in both real and synthetic datasets to evaluate TSTR ML utility.",
        }

    common_features = [
        c for c in real_df.columns
        if c in synth_df.columns
        and c != target_column
        and detection.column_types.get(str(c)) in ("numerical", "categorical", "boolean")
    ]
    if not common_features:
        return {"available": False, "reason": "No compatible numerical/categorical features for TSTR evaluation."}

    r_work = real_df[common_features + [target_column]].dropna(subset=[target_column]).copy()
    s_work = synth_df[common_features + [target_column]].dropna(subset=[target_column]).copy()
    if len(r_work) < 25 or len(s_work) < 20:
        return {"available": False, "reason": "At least 25 real rows and 20 synthetic rows are needed for TSTR."}

    if len(r_work) > 8000:
        r_work = r_work.sample(n=8000, random_state=42)
    if len(s_work) > 8000:
        s_work = s_work.sample(n=8000, random_state=42)

    y_real = r_work[target_column]
    y_synth = s_work[target_column]
    is_reg = (
        detection.column_types.get(target_column) == "numerical"
        and y_real.nunique(dropna=True) > 15
    )

    num_f = [c for c in common_features if detection.column_types.get(str(c)) == "numerical"]
    cat_f = [c for c in common_features if c not in num_f]

    transformers = []
    if num_f:
        transformers.append(
            ("num", Pipeline([("imp", SimpleImputer(strategy="median")), ("sc", StandardScaler())]), num_f)
        )
    if cat_f:
        transformers.append(
            (
                "cat",
                Pipeline([
                    ("imp", SimpleImputer(strategy="most_frequent")),
                    ("ohe", OneHotEncoder(handle_unknown="ignore", max_categories=30)),
                ]),
                cat_f,
            )
        )
    pre = ColumnTransformer(transformers, remainder="drop")

    try:
        if is_reg:
            y_r = pd.to_numeric(y_real, errors="coerce")
            y_s = pd.to_numeric(y_synth, errors="coerce")
            r_mask = y_r.notna()
            s_mask = y_s.notna()
            X_r, y_r = r_work.loc[r_mask, common_features], y_r.loc[r_mask]
            X_s, y_s = s_work.loc[s_mask, common_features], y_s.loc[s_mask]
            X_tr, X_te, y_tr, y_te = train_test_split(X_r, y_r, test_size=0.25, random_state=42)

            real_pipe = Pipeline([("pre", pre), ("m", RandomForestRegressor(n_estimators=60, max_depth=10, random_state=42, n_jobs=-1))])
            synth_pipe = Pipeline([("pre", pre), ("m", RandomForestRegressor(n_estimators=60, max_depth=10, random_state=42, n_jobs=-1))])
            real_pipe.fit(X_tr, y_tr)
            synth_pipe.fit(X_s, y_s)

            real_score = float(r2_score(y_te, real_pipe.predict(X_te)))
            tstr_score = float(r2_score(y_te, synth_pipe.predict(X_te)))
            metric_name = "R2"
            task_type = "regression"
        else:
            y_r = y_real.astype(str)
            y_s = y_synth.astype(str)
            vc = y_r.value_counts()
            strat = y_r if vc.min() >= 2 and len(vc) >= 2 else None
            X_tr, X_te, y_tr, y_te = train_test_split(
                r_work[common_features], y_r, test_size=0.25, random_state=42, stratify=strat
            )
            real_pipe = Pipeline([("pre", pre), ("m", RandomForestClassifier(n_estimators=60, max_depth=10, random_state=42, n_jobs=-1))])
            synth_pipe = Pipeline([("pre", pre), ("m", RandomForestClassifier(n_estimators=60, max_depth=10, random_state=42, n_jobs=-1))])
            real_pipe.fit(X_tr, y_tr)
            synth_pipe.fit(s_work[common_features], y_s)

            real_score = float(f1_score(y_te, real_pipe.predict(X_te), average="weighted", zero_division=0))
            tstr_score = float(f1_score(y_te, synth_pipe.predict(X_te), average="weighted", zero_division=0))
            metric_name = "Weighted F1"
            task_type = "classification"

        ratio = (tstr_score / real_score) if abs(real_score) > 1e-6 else None
        return {
            "available": True,
            "target_column": target_column,
            "task_type": task_type,
            "metric_name": metric_name,
            "real_baseline_score": round(real_score, 4),
            "tstr_score": round(tstr_score, 4),
            "utility_ratio": round(float(ratio), 4) if ratio is not None else None,
            "explanation": (
                f"Trains a Random Forest baseline on synthetic data and evaluates on held-out real test rows ({len(X_te)} rows)."
            ),
        }
    except Exception as exc:
        return {"available": False, "reason": f"TSTR evaluation skipped: {exc}"}


def _compute_privacy_diagnostics(
    real_df: pd.DataFrame,
    synth_df: pd.DataFrame,
    detection: ColumnDetectionResult,
    validation: dict[str, Any],
) -> dict[str, Any]:
    dup_info = validation.get("duplicate_analysis", {})
    exact_overlap = int(dup_info.get("exact_row_overlap", 0))
    exact_overlap_rate = round(exact_overlap / max(1, len(synth_df)), 4)

    num_cols = [c for c, t in detection.column_types.items() if t == "numerical" and c in real_df.columns and c in synth_df.columns]
    dcr_summary: dict[str, Any] = {"available": False}
    if num_cols and len(real_df) > 0 and len(synth_df) > 0:
        r_mat = real_df[num_cols].apply(_numeric_series).dropna()
        s_mat = synth_df[num_cols].apply(_numeric_series).dropna()
        if len(r_mat) >= 5 and len(s_mat) >= 5:
            r_sample = r_mat.sample(n=min(1500, len(r_mat)), random_state=42).to_numpy(dtype=float)
            s_sample = s_mat.sample(n=min(800, len(s_mat)), random_state=42).to_numpy(dtype=float)
            mean = np.mean(r_sample, axis=0)
            std = np.where(np.std(r_sample, axis=0) > 1e-9, np.std(r_sample, axis=0), 1.0)
            r_norm = (r_sample - mean) / std
            s_norm = (s_sample - mean) / std
            from sklearn.neighbors import NearestNeighbors

            nn = NearestNeighbors(n_neighbors=1, metric="euclidean", n_jobs=-1)
            nn.fit(r_norm)
            min_dists, _ = nn.kneighbors(s_norm)
            min_dists = min_dists.ravel()
            near_dups = int(np.sum(min_dists < 1e-3))
            dcr_summary = {
                "available": True,
                "p5_dcr": round(float(np.percentile(min_dists, 5)), 4),
                "median_dcr": round(float(np.median(min_dists)), 4),
                "mean_dcr": round(float(np.mean(min_dists)), 4),
                "near_duplicate_count": near_dups,
                "near_duplicate_pct": round((near_dups / len(min_dists)) * 100.0, 2),
                "evaluated_rows": int(len(min_dists)),
            }

    return {
        "exact_row_overlap": exact_overlap,
        "exact_overlap_rate": exact_overlap_rate,
        "real_duplicate_rate": round(float(dup_info.get("real_duplicate_rate", 0.0)), 4),
        "synthetic_duplicate_rate": round(float(dup_info.get("synthetic_duplicate_rate", 0.0)), 4),
        "dcr": dcr_summary,
        "disclaimer": (
            "Privacy metrics are heuristic diagnostic indicators (exact/near-duplicate checks) and do NOT constitute a formal privacy guarantee such as Differential Privacy."
        ),
    }


def _compute_synthetic_quality_eval(
    real_df: pd.DataFrame,
    synth_df: pd.DataFrame,
    detection: ColumnDetectionResult,
    target_column: str | None,
    real_vs_synth: dict[str, Any],
) -> dict[str, Any]:
    validation = real_vs_synth["validation"]
    num_comps = real_vs_synth["numeric_comparisons"]
    cat_comps = real_vs_synth["categorical_comparisons"]

    mean_abs_mean_diff = (
        round(float(np.mean([abs(c["real"]["mean"] - c["synthetic"]["mean"]) for c in num_comps])), 4)
        if num_comps
        else None
    )
    mean_ks = round(float(np.mean([c["ks_stat"] for c in num_comps])), 4) if num_comps else None
    mean_jsd = round(float(np.mean([c["js_divergence"] for c in cat_comps])), 4) if cat_comps else None

    unseen_cat_cols = sum(1 for c in cat_comps if len(c["new_in_synthetic"]) > 0)
    tstr = _compute_tstr_utility(real_df, synth_df, detection, target_column)
    privacy = _compute_privacy_diagnostics(real_df, synth_df, detection, validation)

    return {
        "available": True,
        "statistical_fidelity": {
            "similarity_score": validation.get("similarity_score"),
            "correlation_similarity": validation.get("components", {}).get("correlation_similarity"),
            "mean_ks_statistic": mean_ks,
            "mean_js_divergence": mean_jsd,
            "mean_absolute_mean_shift": mean_abs_mean_diff,
        },
        "structural_validity": {
            "columns_match": validation.get("schema_consistency", {}).get("columns_match"),
            "missing_columns": validation.get("schema_consistency", {}).get("missing_columns", []),
            "extra_columns": validation.get("schema_consistency", {}).get("extra_columns", []),
            "real_missing_rate": validation.get("missing_comparison", {}).get("real_missing_rate"),
            "synthetic_missing_rate": validation.get("missing_comparison", {}).get("synthetic_missing_rate"),
            "out_of_range_violations": validation.get("constraint_violations", {}).get("total_violations", 0),
            "out_of_range_columns": validation.get("constraint_violations", {}).get("out_of_range_columns", {}),
            "columns_with_unseen_categories": unseen_cat_cols,
        },
        "ml_utility_tstr": tstr,
        "privacy_diagnostics": privacy,
    }


def _generate_structured_insights(
    overview: dict[str, Any],
    quality_analysis: dict[str, Any],
    correlation: dict[str, Any],
    real_vs_synth: dict[str, Any],
    synth_eval: dict[str, Any],
) -> list[dict[str, Any]]:
    insights: list[dict[str, Any]] = []

    # 1. Missing values
    for m in quality_analysis.get("missing_by_column", [])[:3]:
        if m["missing_pct"] >= 5.0:
            insights.append(
                {
                    "observation": f"Column '{m['column']}' has {m['missing_pct']}% missing values ({m['missing_count']} rows).",
                    "evidence": f"Missing rate: {m['missing_pct']}% out of {overview['rows']} rows",
                    "why_it_matters": "High missingness can bias summary statistics and degrade downstream ML accuracy.",
                    "recommended_action": "Use median/mode imputation or verify upstream data extraction for this field.",
                    "severity": "critical" if m["missing_pct"] >= 25.0 else "warning",
                    "category": "quality",
                }
            )

    # 2. Duplicates
    dup_pct = overview.get("duplicate_pct", 0.0)
    if dup_pct >= 2.0:
        insights.append(
            {
                "observation": f"Dataset contains {overview['duplicate_rows']} exact duplicate rows ({dup_pct}%).",
                "evidence": f"{overview['duplicate_rows']} duplicate rows across {overview['rows']} total records",
                "why_it_matters": "Duplicate rows can leak between train and test splits and inflate apparent model accuracy.",
                "recommended_action": "Review whether repeats are valid repeated events or deduplicate before AutoML training.",
                "severity": "warning" if dup_pct < 10.0 else "critical",
                "category": "quality",
            }
        )

    # 3. Outliers
    for o in quality_analysis.get("outlier_distribution", [])[:2]:
        if o["outlier_pct"] >= 5.0:
            insights.append(
                {
                    "observation": f"Numerical column '{o['column']}' shows {o['outlier_pct']}% extreme values ({o['outlier_count']} rows outside IQR fences).",
                    "evidence": f"IQR bounds [{o['lower_fence']}, {o['upper_fence']}]; {o['outlier_count']} points outside",
                    "why_it_matters": "Extreme values skew means, standard deviations, and linear model coefficients.",
                    "recommended_action": "Confirm if these are valid high-magnitude cases; consider robust scaling or tree-based models.",
                    "severity": "info",
                    "category": "distribution",
                }
            )

    # 4. Constant columns
    const_cols = quality_analysis.get("constant_columns", [])
    if const_cols:
        insights.append(
            {
                "observation": f"Detected {len(const_cols)} constant column(s): {', '.join(const_cols[:4])}.",
                "evidence": f"Unique non-null count <= 1 in {', '.join(const_cols[:4])}",
                "why_it_matters": "Zero-variance columns add no predictive signal and cannot have correlations computed.",
                "recommended_action": "Drop constant columns before training or synthetic data generation.",
                "severity": "warning",
                "category": "quality",
            }
        )

    # 5. Strong correlations
    for pair in correlation.get("strong_associations", [])[:2]:
        insights.append(
            {
                "observation": f"Strong relationship between '{pair['feature_a']}' and '{pair['feature_b']}' (score = {pair['score']:.2f}).",
                "evidence": f"Measured via {correlation['method']} association",
                "why_it_matters": "Strongly coupled features may indicate redundancy or key domain drivers.",
                "recommended_action": "Inspect whether one feature is derived from the other before interpreting feature importance.",
                "severity": "info",
                "category": "correlation",
            }
        )

    # 6. Real vs Synthetic drift
    if real_vs_synth.get("available"):
        sim = real_vs_synth["validation"].get("similarity_score")
        insights.append(
            {
                "observation": f"Generated synthetic data achieved an overall statistical similarity score of {sim}%.",
                "evidence": f"KS + Categorical + Correlation composite fidelity = {sim}%",
                "why_it_matters": "Higher distributional alignment improves downstream synthetic utility.",
                "recommended_action": (
                    "Quality is strong; proceed to TSTR evaluation."
                    if (sim or 0) >= 75
                    else "Consider regenerating with 'High Quality' CTGAN preset (more epochs)."
                ),
                "severity": "info" if (sim or 0) >= 75 else "warning",
                "category": "synthetic",
            }
        )
        for nc in sorted(real_vs_synth.get("numeric_comparisons", []), key=lambda x: x["ks_stat"], reverse=True)[:1]:
            if nc["ks_stat"] >= 0.25:
                insights.append(
                    {
                        "observation": f"Synthetic distribution for '{nc['column']}' diverges noticeably from real data (KS = {nc['ks_stat']:.2f}).",
                        "evidence": f"Real mean={nc['real']['mean']} vs Synthetic mean={nc['synthetic']['mean']}",
                        "why_it_matters": "Distributional drift in a key column can reduce synthetic training utility.",
                        "recommended_action": "Inspect the overlapping histogram and increase CTGAN training epochs if needed.",
                        "severity": "warning",
                        "category": "synthetic",
                    }
                )
        priv = synth_eval.get("privacy_diagnostics", {})
        if priv.get("exact_row_overlap", 0) > 0:
            insights.append(
                {
                    "observation": f"Synthetic dataset contains {priv['exact_row_overlap']} exact row match(es) with the original dataset.",
                    "evidence": f"Exact overlap rate: {priv['exact_overlap_rate'] * 100:.2f}%",
                    "why_it_matters": "Exact row copies indicate potential memorization risk.",
                    "recommended_action": "Remove overlapping rows or retrain CTGAN with different regularization/epochs before sharing.",
                    "severity": "critical",
                    "category": "privacy",
                }
            )

    if not insights:
        insights.append(
            {
                "observation": "Dataset passed baseline completeness, uniqueness, and structural checks with no critical anomalies.",
                "evidence": f"{overview['rows']} rows, {overview['columns']} columns, {overview['missing_pct']}% missingness",
                "why_it_matters": "Clean, consistent inputs produce more reliable synthetic data and AutoML models.",
                "recommended_action": "Proceed with synthetic generation or AutoML training.",
                "severity": "info",
                "category": "quality",
            }
        )

    return insights


def compute_comprehensive_analytics(
    real_bytes: bytes,
    *,
    dataset_name: str = "dataset.csv",
    synth_bytes: bytes | None = None,
    target_column: str | None = None,
    selected_column: str | None = None,
    data_source: str = "real",
    corr_method: CorrMethod = "pearson",
    feature_type_filter: str | None = None,
    date_start: str | None = None,
    date_end: str | None = None,
) -> dict[str, Any]:
    cache_key = (
        _sha256(real_bytes),
        _sha256(synth_bytes),
        target_column or "",
        data_source,
        corr_method,
        date_start or "",
        date_end or "",
    )
    cached_base = _cache_get(cache_key)

    real_df_raw = read_csv_bytes(real_bytes)
    synth_df_raw = read_csv_bytes(synth_bytes) if synth_bytes else None

    detection = detect_column_types(real_df_raw, target_column=None)
    real_df, date_filter_info = _apply_date_filter(real_df_raw, detection, date_start, date_end)
    if synth_df_raw is not None:
        synth_df, _ = _apply_date_filter(synth_df_raw, detection, date_start, date_end)
    else:
        synth_df = None

    active_df = synth_df if (data_source == "synthetic" and synth_df is not None) else real_df

    if cached_base is None:
        quality = dataset_quality_score(active_df, target_column)
        overview = _compute_overview(active_df, detection, quality, dataset_name)
        quality_analysis = _compute_data_quality(active_df, detection, quality)
        correlation = _compute_correlation(active_df, detection, corr_method)

        if synth_df is not None and len(synth_df) > 0:
            real_vs_synth = _compute_real_vs_synthetic(real_df, synth_df, detection)
            synth_eval = _compute_synthetic_quality_eval(real_df, synth_df, detection, target_column, real_vs_synth)
        else:
            real_vs_synth = {"available": False}
            synth_eval = {"available": False}

        structured_insights = _generate_structured_insights(
            overview, quality_analysis, correlation, real_vs_synth, synth_eval
        )

        cached_base = {
            "overview": overview,
            "quality_analysis": quality_analysis,
            "correlation": correlation,
            "real_vs_synthetic": real_vs_synth,
            "synthetic_quality": synth_eval,
            "structured_insights": structured_insights,
            "date_filter": date_filter_info,
        }
        _cache_set(cache_key, cached_base)

    distribution = _compute_distribution_explorer(
        active_df,
        detection,
        selected_column=selected_column,
        feature_type_filter=feature_type_filter,
        data_source="synthetic" if (data_source == "synthetic" and synth_df is not None) else "real",
    )

    return {
        "ok": True,
        "data_source": "synthetic" if (data_source == "synthetic" and synth_df is not None) else "real",
        "has_synthetic": synth_df is not None and len(synth_df) > 0,
        "sampled": len(active_df) > _MAX_SAMPLE_ROWS,
        "sample_rows": _MAX_SAMPLE_ROWS if len(active_df) > _MAX_SAMPLE_ROWS else int(len(active_df)),
        **cached_base,
        "distribution_explorer": distribution,
    }
