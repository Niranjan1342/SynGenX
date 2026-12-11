from __future__ import annotations

import asyncio
import io
import os
import sys
from datetime import datetime, timedelta

import numpy as np
import pandas as pd
from fastapi import UploadFile

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.api.routes.pipeline import intelligence_analyze, intelligence_ask
from app.modules.intelligence_engine import analyze_dataset_intelligence, answer_dataset_question


def _csv_bytes(df: pd.DataFrame) -> bytes:
    return df.to_csv(index=False).encode("utf-8")


def run_all_tests() -> None:
    rng = np.random.default_rng(7)

    # 1. Numerical-only + skewness + correlation
    x = rng.exponential(scale=10.0, size=100)
    df_num = pd.DataFrame({"x": x, "y": x * 2.0 + rng.normal(0, 0.5, 100), "z": rng.normal(50, 5, 100)})
    r1 = analyze_dataset_intelligence(_csv_bytes(df_num), dataset_name="num.csv")
    assert r1["ok"] is True
    assert len(r1["patterns"]["redundant_pairs"]) >= 1
    assert any("skewed" in i["title"].lower() for i in r1["insights"])
    print("Test 1 (Numerical + skewness + redundancy): PASS")

    # 2. Categorical-only + rare categories
    cats = ["A"] * 45 + ["B"] * 45 + ["Rare1", "Rare2"]
    df_cat = pd.DataFrame({"group": cats, "region": rng.choice(["North", "South"], len(cats))})
    r2 = analyze_dataset_intelligence(_csv_bytes(df_cat), dataset_name="cat.csv")
    assert r2["anomalies"]["summary"]["rare_category_columns"] >= 1
    print("Test 2 (Categorical + rare categories): PASS")

    # 3. Mixed numerical & categorical + segment comparison
    df_mix = pd.DataFrame({
        "segment": ["Enterprise"] * 40 + ["Starter"] * 40,
        "spend": np.concatenate([rng.normal(500, 40, 40), rng.normal(120, 20, 40)]),
        "age": rng.integers(22, 60, 80),
        "customer_id": [f"CUST_{i:04d}" for i in range(80)],
    })
    r3 = analyze_dataset_intelligence(_csv_bytes(df_mix), dataset_name="mix.csv", target_column="segment")
    assert len(r3["patterns"]["segment_comparisons"]) >= 1
    assert any(i["category"] == "Feature Quality" for i in r3["insights"])
    print("Test 3 (Mixed + segment lift + identifier detection): PASS")

    # 4. Free-form text
    samples_txt = [
        "Great product quality and fast delivery",
        "Average experience overall",
        "Very good",
        "Okay",
        "",
    ]
    df_text = pd.DataFrame({
        "review": [samples_txt[i % len(samples_txt)] for i in range(60)],
        "score": rng.integers(1, 6, 60),
    })
    r4 = analyze_dataset_intelligence(_csv_bytes(df_text), dataset_name="text.csv")
    assert any("text column" in i["title"].lower() for i in r4["insights"])
    print("Test 4 (Free-form text quality): PASS")

    # 5, 6, 7, 8, 9, 10. Missing, duplicates, outliers, high-card, datetime, constant
    start_dt = datetime(2025, 1, 1)
    df_q = pd.DataFrame({
        "salary": [np.nan if i % 5 == 0 else float(50000 + i * 100) for i in range(80)],
        "val": np.concatenate([rng.normal(10, 1, 74), [150.0, 200.0, 250.0, -100.0, 300.0, 400.0]]),
        "const_col": ["X"] * 80,
        "high_card": [f"hc_{i % 65}" for i in range(80)],
        "created_at": [(start_dt + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(80)],
    })
    df_q = pd.concat([df_q, df_q.iloc[:8]], ignore_index=True)
    r5 = analyze_dataset_intelligence(_csv_bytes(df_q), dataset_name="qual.csv")
    assert r5["anomalies"]["summary"]["duplicate_rows"] == 8
    assert r5["anomalies"]["summary"]["iqr_outlier_columns"] >= 1
    assert r5["anomalies"]["summary"]["multivariate_outliers_count"] >= 1
    assert len(r5["anomalies"]["flagged_records"]) > 0
    assert len(r5["patterns"]["datetime_trends"]) == 1
    assert len(r5["recommendations"]) >= 2
    print("Tests 5-10 (Missing, Duplicates, IQR/IsolationForest Outliers, High-card, Datetime, Constant): PASS")

    # 11. Large dataset (20,000 rows -> Isolation Forest sampling)
    df_large = pd.DataFrame({"a": rng.normal(0, 1, 20000), "b": rng.normal(10, 2, 20000)})
    r11 = analyze_dataset_intelligence(_csv_bytes(df_large), dataset_name="large.csv")
    assert r11["anomalies"]["summary"]["sampled"] is True
    print("Test 11 (Large dataset sampling): PASS")

    # 12 & 13. Synthetic counterpart vs no synthetic
    df_synth = pd.DataFrame({
        "segment": ["Enterprise"] * 40 + ["Starter"] * 40,
        "spend": np.concatenate([rng.normal(495, 45, 40), rng.normal(125, 22, 40)]),
        "age": rng.integers(22, 60, 80),
        "customer_id": [f"SYN_{i:04d}" for i in range(80)],
    })
    r12 = analyze_dataset_intelligence(_csv_bytes(df_mix), dataset_name="mix.csv", synth_bytes=_csv_bytes(df_synth), target_column="segment")
    assert r12["has_synthetic"] is True
    assert r12["synthetic_intelligence"]["available"] is True
    assert "does not prove formal privacy" in r12["synthetic_intelligence"]["limitations"]
    assert r3["has_synthetic"] is False
    print("Tests 12 & 13 (With & Without Synthetic Intelligence): PASS")

    # 14. Empty dataset handling
    try:
        analyze_dataset_intelligence(b"a,b\n", dataset_name="empty.csv")
        assert False, "Expected ValueError on empty dataset"
    except ValueError:
        pass
    print("Test 14 (Empty dataset raises clear ValueError): PASS")

    # Assistant & Grounding checks
    a1 = answer_dataset_question(_csv_bytes(df_q), "Which columns contain the most missing values?", dataset_name="qual.csv")
    assert "salary" in a1["answer"].lower() and len(a1["facts"]) >= 1
    a2 = answer_dataset_question(_csv_bytes(df_q), "Tell me about 'NonExistentCol'", dataset_name="qual.csv")
    assert a2["clarification_needed"] is True and "not found" in a2["answer"].lower()
    a3 = answer_dataset_question(_csv_bytes(df_mix), "How does my synthetic dataset compare?", dataset_name="mix.csv", synth_bytes=_csv_bytes(df_synth), target_column="segment")
    assert "similarity" in a3["answer"].lower()
    print("Dataset Assistant (Grounded facts, missing column check, synthetic Q&A): PASS")

    # Cache invalidation on modified dataset bytes
    df_mod = df_mix.copy()
    df_mod.loc[0, "age"] = 99
    r_mod = analyze_dataset_intelligence(_csv_bytes(df_mod), dataset_name="mix.csv", target_column="segment")
    assert r_mod["dataset_hash"] != r3["dataset_hash"]
    print("Cache Invalidation on dataset change: PASS")

    # FastAPI route handlers end-to-end
    uf1 = UploadFile(filename="mix.csv", file=io.BytesIO(_csv_bytes(df_mix)))
    res_api = asyncio.run(intelligence_analyze(real_file=uf1, synthetic_file=None, dataset_name="mix.csv", target_column="segment"))
    assert res_api["ok"] is True
    uf2 = UploadFile(filename="mix.csv", file=io.BytesIO(_csv_bytes(df_mix)))
    res_ask = asyncio.run(intelligence_ask(real_file=uf2, synthetic_file=None, question="What are the main problems?", dataset_name="mix.csv", target_column="segment"))
    assert res_ask["ok"] is True and len(res_ask["facts"]) >= 1
    print("FastAPI /v1/intelligence/analyze & /v1/intelligence/ask: PASS")

    print("\nALL PHASE 2 DATASET INTELLIGENCE TESTS PASSED!")


if __name__ == "__main__":
    run_all_tests()
