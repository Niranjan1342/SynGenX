from __future__ import annotations

from io import StringIO
from typing import Any

import pandas as pd


def generate_synthetic_ctgan(df: pd.DataFrame, rows: int) -> tuple[pd.DataFrame, dict[str, Any]]:
    """
    Train CTGAN on a single-table dataset and generate synthetic rows.
    Uses SDV (CTGAN). This can be slow; in production this should run async.
    """
    try:
        from sdv.metadata import SingleTableMetadata
        from sdv.single_table import CTGANSynthesizer
    except Exception as e:  # pragma: no cover
        raise RuntimeError(
            "SDV/CTGAN is not available in this environment. Install 'sdv' (and its dependencies)."
        ) from e

    metadata = SingleTableMetadata()
    metadata.detect_from_dataframe(data=df)

    synth = CTGANSynthesizer(metadata, enforce_min_max_values=True, enforce_rounding=False)
    synth.fit(df)
    sampled = synth.sample(num_rows=int(rows))

    meta = {
        "model": "CTGAN",
        "rows_requested": int(rows),
        "rows_generated": int(sampled.shape[0]),
        "columns": [str(c) for c in sampled.columns.tolist()],
    }
    return sampled, meta


def df_to_csv_text(df: pd.DataFrame) -> str:
    buf = StringIO()
    df.to_csv(buf, index=False)
    return buf.getvalue()

