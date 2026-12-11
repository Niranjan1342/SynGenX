from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.impute import SimpleImputer
from sklearn.preprocessing import StandardScaler

from app.modules.column_detector import ColumnDetectionResult

_MAX_ISOLATION_ROWS = 15000


def detect_anomalies(
    df: pd.DataFrame,
    detection: ColumnDetectionResult,
) -> dict[str, Any]:
    """
    Dedicated anomaly detection across numerical, categorical, duplicate, and invalid-value dimensions.
    Does not mutate or delete any rows from the input DataFrame.
    """
    rows = int(len(df))
    if rows == 0 or df.shape[1] == 0:
        return {
            "summary": {
                "total_anomalous_rows": 0,
                "multivariate_outliers_count": 0,
                "iqr_outlier_columns": 0,
                "zscore_outlier_columns": 0,
                "rare_category_columns": 0,
                "duplicate_rows": 0,
                "invalid_value_columns": 0,
                "sampled": False,
                "sample_rows": 0,
            },
            "column_anomalies": [],
            "flagged_records": [],
        }

    df = df.reset_index(drop=True)
    column_anomalies: list[dict[str, Any]] = []
    row_reasons: dict[int, list[str]] = {}

    def _flag_row(idx: int, reason: str) -> None:
        if idx not in row_reasons:
            row_reasons[idx] = []
        if reason not in row_reasons[idx]:
            row_reasons[idx].append(reason)

    iqr_cols = 0
    zscore_cols = 0
    rare_cat_cols = 0
    invalid_cols = 0

    num_cols = [c for c, t in detection.column_types.items() if t == "numerical" and c in df.columns]
    cat_cols = [c for c, t in detection.column_types.items() if t == "categorical" and c in df.columns]

    # 1. Numerical IQR, Z-score, and invalid-value checks
    for col in num_cols:
        raw_num = pd.to_numeric(df[col], errors="coerce")
        invalid_mask = raw_num.isna() & df[col].notna()
        invalid_cnt = int(invalid_mask.sum())
        if invalid_cnt > 0:
            invalid_cols += 1
            bad_idxs = df.index[invalid_mask].tolist()[:10]
            for idx in bad_idxs:
                _flag_row(int(idx), f"Non-numeric value in '{col}'")
            column_anomalies.append(
                {
                    "method": "Invalid Numeric Value",
                    "column": col,
                    "affected_rows": invalid_cnt,
                    "affected_pct": round((invalid_cnt / rows) * 100.0, 2),
                    "severity": "High" if (invalid_cnt / rows) >= 0.05 else "Medium",
                    "why_flagged": f"Found {invalid_cnt} non-numeric string(s) inside numerical column '{col}'.",
                    "sample_values": [str(v) for v in df.loc[invalid_mask, col].head(5).tolist()],
                    "sample_row_indices": [int(i) for i in bad_idxs[:5]],
                }
            )

        clean_num = raw_num.replace([np.inf, -np.inf], np.nan).dropna()
        if len(clean_num) < 8:
            continue

        q1 = float(clean_num.quantile(0.25))
        q3 = float(clean_num.quantile(0.75))
        iqr = q3 - q1
        if iqr > 0:
            lo = q1 - 1.5 * iqr
            hi = q3 + 1.5 * iqr
            iqr_mask = (raw_num < lo) | (raw_num > hi)
            iqr_cnt = int(iqr_mask.sum())
            if iqr_cnt > 0:
                iqr_cols += 1
                iqr_idxs = df.index[iqr_mask].tolist()[:10]
                for idx in iqr_idxs:
                    _flag_row(int(idx), f"IQR outlier in '{col}'")
                pct = round((iqr_cnt / len(clean_num)) * 100.0, 2)
                column_anomalies.append(
                    {
                        "method": "IQR Outlier Detection",
                        "column": col,
                        "affected_rows": iqr_cnt,
                        "affected_pct": pct,
                        "severity": "High" if pct >= 15.0 else ("Medium" if pct >= 5.0 else "Low"),
                        "why_flagged": f"Values fall outside 1.5×IQR fences [{lo:.2f}, {hi:.2f}]. Note: extreme values may be legitimate domain events.",
                        "sample_values": [round(float(v), 4) for v in raw_num.loc[iqr_mask].head(5).tolist()],
                        "sample_row_indices": [int(i) for i in iqr_idxs[:5]],
                    }
                )

        # Z-score only when distribution is not heavily skewed (|skew| < 2.0)
        std = float(clean_num.std(ddof=1))
        skew = float(clean_num.skew()) if len(clean_num) >= 10 else 0.0
        if std > 1e-9 and abs(skew) < 2.0:
            mean = float(clean_num.mean())
            z_scores = (raw_num - mean).abs() / std
            z_mask = z_scores > 3.0
            z_cnt = int(z_mask.sum())
            if z_cnt > 0:
                zscore_cols += 1
                z_idxs = df.index[z_mask].tolist()[:10]
                for idx in z_idxs:
                    _flag_row(int(idx), f"|Z-score| > 3 in '{col}'")
                pct = round((z_cnt / len(clean_num)) * 100.0, 2)
                column_anomalies.append(
                    {
                        "method": "Z-Score (|z| > 3)",
                        "column": col,
                        "affected_rows": z_cnt,
                        "affected_pct": pct,
                        "severity": "Medium" if pct >= 3.0 else "Low",
                        "why_flagged": f"Values deviate more than 3 standard deviations from mean ({mean:.2f}, skew={skew:.2f}).",
                        "sample_values": [round(float(v), 4) for v in raw_num.loc[z_mask].head(5).tolist()],
                        "sample_row_indices": [int(i) for i in z_idxs[:5]],
                    }
                )

    # 2. Multivariate Isolation Forest on numerical columns
    multivariate_count = 0
    sampled = False
    sample_rows = rows
    if len(num_cols) >= 2 and rows >= 20:
        work_df = df[num_cols].apply(pd.to_numeric, errors="coerce").replace([np.inf, -np.inf], np.nan)
        if rows > _MAX_ISOLATION_ROWS:
            sampled = True
            sample_rows = _MAX_ISOLATION_ROWS
            work_df = work_df.sample(n=_MAX_ISOLATION_ROWS, random_state=42)

        # Keep columns with at least some non-null values
        valid_num_cols = [c for c in work_df.columns if work_df[c].notna().sum() >= 10 and work_df[c].nunique(dropna=True) > 1]
        if len(valid_num_cols) >= 2:
            try:
                X = SimpleImputer(strategy="median").fit_transform(work_df[valid_num_cols])
                X = StandardScaler().fit_transform(X)
                iso = IsolationForest(contamination=0.05, random_state=42, n_estimators=100, n_jobs=-1)
                preds = iso.fit_predict(X)
                anom_mask = preds == -1
                multivariate_count = int(anom_mask.sum())
                if multivariate_count > 0:
                    iso_idxs = work_df.index[anom_mask].tolist()[:15]
                    for idx in iso_idxs:
                        _flag_row(int(idx), "Multivariate Isolation Forest anomaly")
                    column_anomalies.append(
                        {
                            "method": "Isolation Forest (Multivariate)",
                            "column": f"{len(valid_num_cols)} numeric features",
                            "affected_rows": multivariate_count,
                            "affected_pct": round((multivariate_count / len(work_df)) * 100.0, 2),
                            "severity": "Low",
                            "why_flagged": "Combination of numerical feature values is unusual relative to the rest of the dataset.",
                            "sample_values": [],
                            "sample_row_indices": [int(i) for i in iso_idxs[:5]],
                        }
                    )
            except Exception:
                pass

    # 3. Frequency-based rare-category detection
    for col in cat_cols:
        s = df[col].dropna().astype(str).str.strip()
        if len(s) < 20 or s.nunique() <= 1 or s.nunique() > 100:
            continue
        vc = s.value_counts()
        rare = vc[(vc / len(s) < 0.02) & (vc <= 3)]
        if len(rare) > 0:
            rare_cat_cols += 1
            rare_vals = set(rare.index.tolist())
            rare_mask = df[col].astype(str).str.strip().isin(rare_vals)
            rare_cnt = int(rare_mask.sum())
            rare_idxs = df.index[rare_mask].tolist()[:8]
            for idx in rare_idxs:
                _flag_row(int(idx), f"Rare category in '{col}'")
            column_anomalies.append(
                {
                    "method": "Rare Category Detection",
                    "column": col,
                    "affected_rows": rare_cnt,
                    "affected_pct": round((rare_cnt / rows) * 100.0, 2),
                    "severity": "Low",
                    "why_flagged": f"{len(rare)} category label(s) appear in <2% of rows (<=3 occurrences each), which may be typos or minority classes.",
                    "sample_values": list(rare.index[:5]),
                    "sample_row_indices": [int(i) for i in rare_idxs[:5]],
                }
            )

    # 4. Duplicate & near-duplicate checks
    dup_mask = df.duplicated(keep="first")
    dup_cnt = int(dup_mask.sum())
    if dup_cnt > 0:
        dup_idxs = df.index[dup_mask].tolist()[:10]
        for idx in dup_idxs:
            _flag_row(int(idx), "Exact duplicate row")
        pct = round((dup_cnt / rows) * 100.0, 2)
        column_anomalies.append(
            {
                "method": "Duplicate Record Detection",
                "column": "All Columns",
                "affected_rows": dup_cnt,
                "affected_pct": pct,
                "severity": "High" if pct >= 10.0 else ("Medium" if pct >= 2.0 else "Low"),
                "why_flagged": f"Found {dup_cnt} exact duplicate rows across all columns.",
                "sample_values": [],
                "sample_row_indices": [int(i) for i in dup_idxs[:5]],
            }
        )

    # Build inspectable flagged records (up to 25)
    flagged_records: list[dict[str, Any]] = []
    for idx in sorted(row_reasons.keys())[:25]:
        if idx in df.index:
            row_dict = {}
            for col in list(df.columns)[:12]:
                val = df.loc[idx, col]
                row_dict[str(col)] = None if pd.isna(val) else (str(val) if not isinstance(val, (int, float, bool)) else val)
            flagged_records.append(
                {
                    "row_index": int(idx),
                    "reasons": row_reasons[idx],
                    "values": row_dict,
                }
            )

    sev_rank = {"Critical": 0, "High": 1, "Medium": 2, "Low": 3}
    column_anomalies.sort(key=lambda a: (sev_rank.get(a["severity"], 4), -a["affected_pct"]))

    return {
        "summary": {
            "total_anomalous_rows": len(row_reasons),
            "multivariate_outliers_count": multivariate_count,
            "iqr_outlier_columns": iqr_cols,
            "zscore_outlier_columns": zscore_cols,
            "rare_category_columns": rare_cat_cols,
            "duplicate_rows": dup_cnt,
            "invalid_value_columns": invalid_cols,
            "sampled": sampled,
            "sample_rows": sample_rows,
        },
        "column_anomalies": column_anomalies,
        "flagged_records": flagged_records,
    }
