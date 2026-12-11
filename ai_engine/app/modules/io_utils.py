from __future__ import annotations

from dataclasses import dataclass
from io import BytesIO
from typing import Any

import numpy as np
import pandas as pd


@dataclass(frozen=True)
class DataFrameInfo:
    rows: int
    cols: int
    columns: list[dict[str, Any]]


def read_csv_bytes(csv_bytes: bytes) -> pd.DataFrame:
    if not csv_bytes or not csv_bytes.strip():
        raise ValueError("Uploaded CSV file is empty.")

    last_err: Exception | None = None
    df: pd.DataFrame | None = None

    for encoding in ("utf-8-sig", "utf-8", "cp1252", "latin1"):
        try:
            df = pd.read_csv(BytesIO(csv_bytes), encoding=encoding)
            break
        except UnicodeDecodeError as exc:
            last_err = exc
            continue
        except pd.errors.EmptyDataError as exc:
            raise ValueError("Uploaded CSV file has no readable columns or rows.") from exc
        except pd.errors.ParserError as exc:
            raise ValueError(f"Malformed CSV file: {exc}") from exc

    if df is None:
        raise ValueError(f"Could not decode CSV file with supported encodings: {last_err}")

    if df.shape[1] == 0:
        raise ValueError("Uploaded CSV file has no columns.")
    if df.shape[0] == 0:
        raise ValueError("Uploaded CSV file has headers but no data rows.")

    return df


def df_info(df: pd.DataFrame) -> DataFrameInfo:
    cols: list[dict[str, Any]] = []
    for c in df.columns:
        s = df[c]
        cols.append(
            {
                "name": str(c),
                "dtype": str(s.dtype),
                "missing": int(s.isna().sum()),
                "missing_rate": float(s.isna().mean()) if len(s) else 0.0,
                "n_unique": int(s.nunique(dropna=True)),
            }
        )
    return DataFrameInfo(rows=int(df.shape[0]), cols=int(df.shape[1]), columns=cols)


def preview_rows(df: pd.DataFrame, max_rows: int = 25) -> list[dict[str, Any]]:
    if df.empty:
        return []
    head_df = df.head(max_rows).copy()
    num_cols = head_df.select_dtypes(include=[np.number]).columns
    if len(num_cols) > 0:
        head_df[num_cols] = head_df[num_cols].replace([np.inf, -np.inf], np.nan)
    return head_df.where(pd.notnull(head_df), None).to_dict(orient="records")
