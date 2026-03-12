from __future__ import annotations

from dataclasses import dataclass
from io import BytesIO
from typing import Any

import pandas as pd


@dataclass(frozen=True)
class DataFrameInfo:
    rows: int
    cols: int
    columns: list[dict[str, Any]]


def read_csv_bytes(csv_bytes: bytes) -> pd.DataFrame:
    # Keep strings as strings; avoid aggressive dtype inference.
    return pd.read_csv(BytesIO(csv_bytes))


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
    return df.head(max_rows).where(pd.notnull(df), None).to_dict(orient="records")

