from __future__ import annotations

import re
import warnings as py_warnings
from dataclasses import dataclass
from typing import Literal

import numpy as np
import pandas as pd

ColumnType = Literal["numerical", "categorical", "text", "boolean", "datetime", "identifier"]

_ID_NAME_RE = re.compile(
    r"(?:^id$|_id$|^id_|uuid|guid|txn_id|transaction_id|customer_id|record_id|order_id|user_id|session_id)",
    re.IGNORECASE,
)
_BOOL_TOKENS = {"true", "false", "yes", "no", "y", "n", "0", "1", "0.0", "1.0"}
_PURE_NUM_RE = re.compile(r"^[+-]?\d+(?:\.\d+)?$")


@dataclass(frozen=True)
class ColumnDetectionResult:
    column_types: dict[str, ColumnType]
    transformations: dict[str, str]
    counts: dict[str, int]
    details: dict[str, dict[str, object]]
    warnings: list[str]

    def to_dict(self) -> dict[str, object]:
        return {
            "column_types": dict(self.column_types),
            "transformations": dict(self.transformations),
            "counts": dict(self.counts),
            "details": dict(self.details),
            "warnings": list(self.warnings),
        }


def _transformation_label(col_type: ColumnType, text_mode: str = "embeddings") -> str:
    if col_type == "numerical":
        return "Numerical Scaling"
    if col_type == "categorical":
        return "One-Hot Encoding"
    if col_type == "text":
        return "TF-IDF Vectorization" if text_mode == "tfidf" else "Vector Embeddings"
    if col_type == "boolean":
        return "Boolean Normalization"
    if col_type == "datetime":
        return "Datetime Features"
    return "Excluded (Identifier)"


def _is_boolean_series(s: pd.Series) -> bool:
    if pd.api.types.is_bool_dtype(s):
        return True
    non_null = s.dropna()
    if len(non_null) == 0:
        return False
    tokens = {str(v).strip().lower() for v in non_null}
    if not tokens.issubset(_BOOL_TOKENS):
        return False
    # Avoid misclassifying a purely 0/1 numeric column? Actually 0/1 is binary boolean/numeric;
    # if dtype is object/string with True/False or Yes/No, definitely boolean.
    if pd.api.types.is_numeric_dtype(s):
        return tokens.issubset({"0", "1", "0.0", "1.0"}) and len(tokens) <= 2
    return True


def _is_datetime_series(s: pd.Series) -> bool:
    if pd.api.types.is_datetime64_any_dtype(s):
        return True
    if pd.api.types.is_numeric_dtype(s):
        return False
    non_null = s.dropna().astype(str).str.strip()
    non_null = non_null[non_null != ""]
    if len(non_null) == 0:
        return False
    sample = non_null.head(200)
    avg_len = float(sample.str.len().mean())
    if avg_len < 6:
        return False
    # Do not treat pure numbers like "123456" as timestamps
    if float(sample.str.match(_PURE_NUM_RE).mean()) > 0.5:
        return False
    with py_warnings.catch_warnings():
        py_warnings.simplefilter("ignore", UserWarning)
        parsed = pd.to_datetime(sample, errors="coerce")
    return float(parsed.notna().mean()) >= 0.80


def _is_numeric_like_string(s: pd.Series) -> bool:
    non_null = s.dropna().astype(str).str.strip()
    non_null = non_null[non_null != ""]
    if len(non_null) == 0:
        return False
    coerced = pd.to_numeric(non_null.head(300), errors="coerce")
    return float(coerced.notna().mean()) >= 0.85


def detect_column_types(
    df: pd.DataFrame,
    target_column: str,
    *,
    overrides: dict[str, ColumnType] | None = None,
    text_mode: str = "embeddings",
) -> ColumnDetectionResult:
    """
    Inspect non-target columns and classify each into:
    numerical, categorical, text (free-form), boolean, datetime, or identifier.
    """
    overrides = overrides or {}
    column_types: dict[str, ColumnType] = {}
    transformations: dict[str, str] = {}
    details: dict[str, dict[str, object]] = {}
    warnings: list[str] = []
    counts: dict[str, int] = {
        "numerical": 0,
        "categorical": 0,
        "text": 0,
        "boolean": 0,
        "datetime": 0,
        "identifier": 0,
    }

    for raw_col in df.columns:
        col = str(raw_col)
        if col == target_column:
            continue

        s = df[raw_col]
        n_total = len(s)
        n_missing = int(s.isna().sum())
        missing_rate = float(n_missing / n_total) if n_total else 0.0
        non_null = s.dropna()
        n_non_null = len(non_null)
        nunique = int(non_null.nunique()) if n_non_null else 0
        unique_ratio = float(nunique / n_non_null) if n_non_null else 0.0
        repeated_count = int(n_non_null - nunique)

        str_vals = non_null.astype(str).str.strip() if n_non_null else pd.Series(dtype=str)
        avg_len = float(str_vals.str.len().mean()) if n_non_null else 0.0
        avg_words = float(str_vals.str.split().str.len().mean()) if n_non_null else 0.0

        detected: ColumnType
        if col in overrides and overrides[col] in counts:
            detected = overrides[col]
        elif n_non_null == 0:
            detected = "categorical"
            warnings.append(f"Column '{col}' has 100% missing values.")
        elif _is_boolean_series(s):
            detected = "boolean"
        elif _is_datetime_series(s):
            detected = "datetime"
        elif _ID_NAME_RE.search(col) and unique_ratio >= 0.85 and n_non_null >= 5:
            detected = "identifier"
        elif pd.api.types.is_numeric_dtype(s):
            if pd.api.types.is_integer_dtype(s) and _ID_NAME_RE.search(col) and unique_ratio >= 0.80:
                detected = "identifier"
            else:
                detected = "numerical"
        elif _is_numeric_like_string(s):
            detected = "numerical"
        else:
            # Object/string/categorical column: distinguish identifier vs free-form text vs categorical
            if unique_ratio >= 0.95 and n_non_null >= 20 and avg_words <= 1.5 and avg_len <= 40:
                detected = "identifier"
            elif (avg_words >= 3.0 or avg_len >= 25.0) or (
                unique_ratio >= 0.50 and avg_words >= 2.0 and avg_len >= 15.0
            ):
                detected = "text"
            else:
                detected = "categorical"

        column_types[col] = detected
        transformations[col] = _transformation_label(detected, text_mode=text_mode)
        counts[detected] += 1
        details[col] = {
            "dtype": str(s.dtype),
            "detected_type": detected,
            "transformation": transformations[col],
            "nunique": nunique,
            "unique_ratio": round(unique_ratio, 4),
            "repeated_values": repeated_count,
            "missing_rate": round(missing_rate, 4),
            "avg_text_length": round(avg_len, 2),
            "avg_word_count": round(avg_words, 2),
        }

    if counts["identifier"] > 0:
        id_cols = [c for c, t in column_types.items() if t == "identifier"]
        warnings.append(
            f"Excluded {counts['identifier']} identifier-like column(s) from features: {', '.join(id_cols)}. Use manual overrides to include them."
        )

    return ColumnDetectionResult(
        column_types=column_types,
        transformations=transformations,
        counts=counts,
        details=details,
        warnings=warnings,
    )
