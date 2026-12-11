from __future__ import annotations

import os
import sys
from datetime import datetime, timedelta

import numpy as np
import pandas as pd

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from app.modules.advanced_analytics import compute_comprehensive_analytics


def _to_csv_bytes(df: pd.DataFrame) -> bytes:
    return df.to_csv(index=False).encode("utf-8")


def run_all_tests() -> None:
    rng = np.random.default_rng(42)

    # 1. Numerical-only dataset
    df_num = pd.DataFrame({
        "a": rng.normal(50, 10, 80),
        "b": rng.normal(100, 20, 80),
        "c": rng.uniform(0, 1, 80),
    })
    res1 = compute_comprehensive_analytics(_to_csv_bytes(df_num), dataset_name="num.csv", corr_method="pearson")
    assert res1["ok"] is True
    assert res1["overview"]["rows"] == 80
    assert res1["overview"]["type_counts"]["numerical"] == 3
    assert len(res1["correlation"]["labels"]) == 3
    print("Test 1 (Numerical-only): PASS")

    # 2. Categorical-only dataset + Cramér's V
    df_cat = pd.DataFrame({
        "city": rng.choice(["Pune", "Mumbai", "Delhi"], 80),
        "tier": rng.choice(["Gold", "Silver", "Bronze"], 80),
        "channel": rng.choice(["Web", "App"], 80),
    })
    res2 = compute_comprehensive_analytics(_to_csv_bytes(df_cat), dataset_name="cat.csv", corr_method="cramers_v")
    assert res2["overview"]["type_counts"]["categorical"] >= 2
    assert res2["correlation"]["method"] == "cramers_v"
    assert len(res2["correlation"]["labels"]) >= 2
    print("Test 2 (Categorical-only + Cramers V): PASS")

    # 3. Mixed numerical + categorical + Mixed correlation
    df_mix = pd.DataFrame({
        "age": rng.integers(20, 65, 90),
        "income": rng.normal(60000, 15000, 90),
        "segment": rng.choice(["A", "B", "C"], 90),
        "active": rng.choice([True, False], 90),
    })
    res3 = compute_comprehensive_analytics(_to_csv_bytes(df_mix), dataset_name="mix.csv", corr_method="mixed")
    assert res3["correlation"]["method"] == "mixed"
    assert len(res3["correlation"]["labels"]) >= 3
    print("Test 3 (Mixed + Mixed correlation): PASS")

    # 4. Free-form text dataset
    texts = [
        "Excellent product quality and very fast delivery to customer",
        "Poor packaging and delayed shipment caused frustration",
        "Average experience overall, works as expected for daily use",
        "Outstanding battery life and clear display performance",
    ]
    df_text = pd.DataFrame({
        "review": [texts[i % len(texts)] for i in range(60)],
        "rating": rng.integers(1, 6, 60),
    })
    res4 = compute_comprehensive_analytics(
        _to_csv_bytes(df_text),
        dataset_name="text.csv",
        selected_column="review",
    )
    assert res4["distribution_explorer"]["detail"]["feature_type"] == "text"
    assert len(res4["distribution_explorer"]["detail"]["text"]["top_terms"]) > 0
    print("Test 4 (Free-form text): PASS")

    # 5, 6, 7, 8, 9. Missing values, duplicates, outliers, constant col, high-cardinality
    base_rows = 80
    df_qual = pd.DataFrame({
        "val": np.concatenate([rng.normal(10, 2, 70), [250.0, 300.0, -150.0, 400.0, 500.0, 600.0, 700.0, 800.0, 900.0, 1000.0]]),
        "miss_col": [np.nan if i % 4 == 0 else float(i) for i in range(base_rows)],
        "const_col": ["SAME"] * base_rows,
        "high_card": [f"cat_val_{i % 65}" for i in range(base_rows)],
    })
    df_qual = pd.concat([df_qual, df_qual.iloc[:10]], ignore_index=True)  # duplicates
    res5 = compute_comprehensive_analytics(_to_csv_bytes(df_qual), dataset_name="qual.csv")
    issue_names = {iss["issue_name"] for iss in res5["quality_analysis"]["issues"]}
    assert "Missing Values" in issue_names
    assert "Duplicate Records" in issue_names
    assert "Constant / Zero-Variance Column" in issue_names
    assert "Statistical Outliers (IQR)" in issue_names
    assert "High-Cardinality Categorical" in issue_names
    print("Tests 5-9 (Missing, Duplicates, Outliers, Constant, High-cardinality): PASS")

    # 10. Datetime column + date range filtering
    start_dt = datetime(2025, 1, 1)
    df_dt = pd.DataFrame({
        "created_at": [(start_dt + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(60)],
        "sales": rng.normal(200, 40, 60),
    })
    res10 = compute_comprehensive_analytics(
        _to_csv_bytes(df_dt),
        dataset_name="dt.csv",
        selected_column="created_at",
        date_start="2025-01-15",
        date_end="2025-02-10",
    )
    assert res10["date_filter"]["applied"] is True
    assert res10["overview"]["rows"] < 60
    assert res10["distribution_explorer"]["detail"]["feature_type"] == "datetime"
    print("Test 10 (Datetime + Date filter): PASS")

    # 11 & 12. With synthetic data vs without synthetic data
    df_real = pd.DataFrame({
        "age": rng.normal(35, 8, 120),
        "salary": rng.normal(75000, 12000, 120),
        "dept": rng.choice(["Eng", "Sales", "Ops"], 120),
        "promoted": rng.choice(["Yes", "No"], 120),
    })
    df_synth = pd.DataFrame({
        "age": rng.normal(35.5, 8.2, 150),
        "salary": rng.normal(74500, 12500, 150),
        "dept": rng.choice(["Eng", "Sales", "Ops"], 150),
        "promoted": rng.choice(["Yes", "No"], 150),
    })
    res11 = compute_comprehensive_analytics(
        _to_csv_bytes(df_real),
        dataset_name="real_vs_synth.csv",
        synth_bytes=_to_csv_bytes(df_synth),
        target_column="promoted",
        data_source="synthetic",
    )
    assert res11["has_synthetic"] is True
    assert res11["data_source"] == "synthetic"
    assert res11["real_vs_synthetic"]["available"] is True
    assert len(res11["real_vs_synthetic"]["numeric_comparisons"]) == 2
    assert len(res11["real_vs_synthetic"]["categorical_comparisons"]) >= 1
    assert res11["synthetic_quality"]["available"] is True
    assert res11["synthetic_quality"]["ml_utility_tstr"]["available"] is True
    assert res11["synthetic_quality"]["privacy_diagnostics"]["dcr"]["available"] is True

    res12 = compute_comprehensive_analytics(_to_csv_bytes(df_real), dataset_name="no_synth.csv")
    assert res12["has_synthetic"] is False
    assert res12["real_vs_synthetic"]["available"] is False
    assert res12["synthetic_quality"]["available"] is False
    print("Tests 11 & 12 (With & Without Synthetic Data, KS/Wasserstein/JSD/TSTR/DCR): PASS")

    # 13. Small dataset
    df_small = pd.DataFrame({"x": [1, 2, 3, 4, 5], "y": ["a", "b", "a", "b", "a"]})
    res13 = compute_comprehensive_analytics(_to_csv_bytes(df_small), dataset_name="small.csv")
    assert res13["overview"]["rows"] == 5
    print("Test 13 (Small dataset): PASS")

    # 14. Large dataset (sampling check)
    df_large = pd.DataFrame({
        "x1": rng.normal(0, 1, 26000),
        "x2": rng.normal(5, 2, 26000),
    })
    res14 = compute_comprehensive_analytics(_to_csv_bytes(df_large), dataset_name="large.csv", corr_method="spearman")
    assert res14["sampled"] is True
    assert res14["correlation"]["method"] == "spearman"
    print("Test 14 (Large dataset sampling + Spearman): PASS")

    # 15. Mixed unusual values (whitespace, inf)
    df_unusual = pd.DataFrame({
        "score": [10.0, np.inf, 20.0, 30.0, 40.0, 50.0, 60.0, 70.0, 80.0, 90.0],
        "label": [" A ", "B", "A", " B ", "C", "A", "B", "C", "A", "B"],
    })
    res15 = compute_comprehensive_analytics(_to_csv_bytes(df_unusual), dataset_name="unusual.csv")
    unusual_issues = {iss["issue_name"] for iss in res15["quality_analysis"]["issues"]}
    assert "Infinite Values Detected" in unusual_issues
    assert "Leading/Trailing Whitespace" in unusual_issues
    print("Test 15 (Unusual values: Inf & Whitespace): PASS")

    print("\nALL 15 ADVANCED ANALYTICS TESTS PASSED!")


if __name__ == "__main__":
    run_all_tests()
