from __future__ import annotations

import sys
import tempfile
from pathlib import Path
from unittest.mock import patch

import joblib
import numpy as np
import optuna
import pandas as pd
from sklearn.ensemble import RandomForestClassifier

AI_ENGINE_DIR = Path(__file__).resolve().parents[1]
if str(AI_ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_ENGINE_DIR))

from app.core.settings import settings
from app.modules.automl import train_and_tune_models
from app.modules.column_detector import detect_column_types
from app.modules.embeddings import (
    DEFAULT_EMBEDDING_MODEL,
    clear_embedding_cache,
    encode_texts,
    get_embedding_cache_size,
)
from app.modules.model_registry import deploy_model, get_model_artifact, predict_with_deployed_model


def run_all_tests() -> None:
    rng = np.random.default_rng(42)

    with tempfile.TemporaryDirectory() as tmp_dir:
        settings.artifacts_dir = tmp_dir

        # 1. Numerical-only regression
        df_num = pd.DataFrame({
            "a": rng.normal(0, 10, 60),
            "b": rng.uniform(1, 5, 60),
        })
        df_num["y"] = 2.0 * df_num["a"] - 3.0 * df_num["b"] + rng.normal(0, 0.5, 60)
        res1 = train_and_tune_models(df_num, "y", n_trials=2)
        assert res1["problem_type"] == "regression"
        assert res1["best_model"]["metrics"]["r2"] > 0.8
        print("Test 1 (Numerical-only regression): PASS")

        # 2. Categorical-only classification
        cats = rng.choice(["Red", "Green", "Blue", "Yellow"], 80)
        sizes = rng.choice(["S", "M", "L", "XL"], 80)
        mats = rng.choice(["Cotton", "Wool", "Silk", "Linen"], 80)
        y_cat = np.where((cats == "Red") | (sizes == "L"), "Yes", "No")
        df_cat = pd.DataFrame({"color": cats, "size": sizes, "material": mats, "target": y_cat})
        res2 = train_and_tune_models(df_cat, "target", n_trials=2)
        assert res2["problem_type"] == "classification"
        assert res2["column_detection"]["counts"]["categorical"] == 3
        print("Test 2 (Categorical-only classification): PASS")

        # 3. Numerical + categorical dataset
        df_nc = pd.DataFrame({
            "age": rng.integers(20, 60, 80).astype(float),
            "city": rng.choice(["Pune", "Mumbai", "Delhi"], 80),
            "match_type": rng.choice(["ODI", "T20", "Test"], 80),
        })
        df_nc["outcome"] = np.where(df_nc["age"] > 40, "Win", "Loss")
        res3 = train_and_tune_models(df_nc, "outcome", n_trials=2)
        assert res3["column_detection"]["column_types"]["city"] == "categorical"
        assert res3["column_detection"]["column_types"]["match_type"] == "categorical"
        print("Test 3 (Numerical + categorical): PASS")

        # 4 & 5 & 6 & 7 & 16 & 17. Mixed dataset (num + cat + text + bool + datetime + id + missing)
        pos_reviews = [
            "Product quality is excellent and works wonderfully every day",
            "Outstanding performance and very reliable build quality",
            "Great value for money and fast delivery service",
        ]
        neg_reviews = [
            "Terrible experience broke after two days of normal use",
            "Very disappointing quality and poor customer support",
            "Stopped working immediately would not recommend to anyone",
        ]
        n_mix = 60
        is_pos = np.array([i % 2 == 0 for i in range(n_mix)])
        df_mix = pd.DataFrame({
            "customer_id": [f"CUST_{1000 + i}" for i in range(n_mix)],
            "age": np.where(is_pos, rng.integers(25, 45, n_mix), rng.integers(45, 65, n_mix)).astype(float),
            "city": rng.choice(["Pune", "Mumbai", "Delhi"], n_mix),
            "is_active": np.where(is_pos, "True", "False"),
            "created_at": pd.date_range("2025-01-01", periods=n_mix, freq="D").astype(str),
            "description": [
                pos_reviews[i % 3] if p else neg_reviews[i % 3] for i, p in enumerate(is_pos)
            ],
            "sentiment": np.where(is_pos, "Positive", "Negative"),
        })
        # Inject missing values
        df_mix.loc[0, "age"] = np.nan
        df_mix.loc[1, "city"] = None
        df_mix.loc[2, "description"] = None
        df_mix.loc[3, "is_active"] = None

        res_mix = train_and_tune_models(df_mix, "sentiment", n_trials=2, text_mode="embeddings")
        cd = res_mix["column_detection"]
        assert cd["column_types"]["customer_id"] == "identifier"
        assert cd["column_types"]["age"] == "numerical"
        assert cd["column_types"]["city"] == "categorical"
        assert cd["column_types"]["is_active"] == "boolean"
        assert cd["column_types"]["created_at"] == "datetime"
        assert cd["column_types"]["description"] == "text"
        assert "customer_id" not in res_mix["feature_names"]
        assert len(res_mix["feature_importance"]) > 0
        print("Tests 4, 5, 6 (Mixed + embeddings + missing + col detection): PASS")

        # 16 & 17 & 7. Export, reload with joblib.load, deploy, predict with unseen category, empty text, reordered cols, extra id
        best_id = res_mix["best_model"]["model_id"]
        pkl_path, meta = get_model_artifact(best_id)
        loaded_pipe = joblib.load(pkl_path)
        new_df = pd.DataFrame([{
            "description": "",
            "created_at": "2026-05-01",
            "is_active": "Yes",
            "city": "Chennai_Unseen",
            "age": 30.0,
        }])
        raw_pred = loaded_pipe.predict(new_df[meta["feature_names"]])
        assert len(raw_pred) == 1

        deploy_model(best_id)
        pred_res = predict_with_deployed_model([{
            "customer_id": "CUST_9999",
            "description": "Outstanding performance and very reliable build quality",
            "created_at": "2026-05-01",
            "is_active": "Yes",
            "city": "Chennai_Unseen",
            "age": 30.0,
        }])
        assert pred_res["count"] == 1
        assert pred_res["predictions"][0] in ("Positive", "Negative")
        assert pred_res["ignored_identifier_columns"] == ["customer_id"]
        print("Tests 7, 16, 17 (Export, reload, deploy, unseen cat, empty text, col reorder): PASS")

        # 8, 9, 10, 11. Binary, Multiclass, Regression, Numeric classification target (0/1)
        df_mc = pd.DataFrame({
            "x1": rng.normal(0, 1, 90),
            "x2": rng.normal(0, 1, 90),
            "cls": rng.choice(["Win", "Loss", "Draw"], 90),
        })
        res_mc = train_and_tune_models(df_mc, "cls", n_trials=2)
        assert res_mc["problem_type"] == "classification"

        df_fraud = pd.DataFrame({
            "amt": rng.uniform(10, 1000, 80),
            "cnt": rng.integers(1, 10, 80),
            "is_fraud": rng.choice([0, 1], 80),
        })
        res_fraud = train_and_tune_models(df_fraud, "is_fraud", n_trials=2)
        assert res_fraud["problem_type"] == "classification"
        print("Tests 8, 9, 10, 11 (Binary, multiclass, regression, numeric class target): PASS")

        # 12. High-cardinality categorical columns
        df_hc = pd.DataFrame({
            "merchant": [f"M_{i % 65}" for i in range(100)],
            "amt": rng.normal(100, 20, 100),
            "y": rng.choice(["A", "B"], 100),
        })
        res_hc = train_and_tune_models(df_hc, "y", n_trials=2)
        assert len(res_hc["metrics"]) > 0
        print("Test 12 (High-cardinality categorical): PASS")

        # 13 & 14. Empty text column & multiple free-form text columns
        df_multi_txt = pd.DataFrame({
            "title": [f"Great item number {i} for daily work" for i in range(40)],
            "notes": ["", None] * 20,
            "score": rng.uniform(1, 5, 40),
            "label": ["Good" if i % 2 == 0 else "Bad" for i in range(40)],
        })
        res_mt = train_and_tune_models(
            df_multi_txt,
            "label",
            n_trials=2,
            column_overrides={"notes": "text"},
        )
        assert res_mt["column_detection"]["counts"]["text"] == 2
        print("Tests 13, 14 (Empty text + multiple text columns): PASS")

        # 15. Small dataset with rare classes
        df_rare = pd.DataFrame({
            "x": rng.normal(0, 1, 25),
            "y": ["A"] * 12 + ["B"] * 12 + ["Rare"],
        })
        res_rare = train_and_tune_models(df_rare, "y", n_trials=2)
        assert any("1 sample" in w for w in res_rare["warnings"])
        print("Test 15 (Small dataset with rare class): PASS")

        # 18. Embedding cache reuse and invalidation
        clear_embedding_cache()
        assert get_embedding_cache_size() == 0
        e1 = encode_texts(["hello world test sentence", ""], model_name=DEFAULT_EMBEDDING_MODEL)
        assert e1.shape == (2, 384)
        assert np.allclose(e1[1], 0.0)
        size_after_1 = get_embedding_cache_size()
        assert size_after_1 == 1
        e2 = encode_texts(["hello world test sentence"], model_name=DEFAULT_EMBEDDING_MODEL, max_text_length=256)
        assert get_embedding_cache_size() == 2  # invalidated by different max_text_length
        clear_embedding_cache()
        assert get_embedding_cache_size() == 0
        print("Test 18 (Embedding cache reuse & invalidation): PASS")

        # 19 & 20. Failed model while others continue + Failed Optuna trial while optimization continues
        with patch("app.modules.automl.LogisticRegression.fit", side_effect=RuntimeError("Simulated LR failure")):
            res_partial = train_and_tune_models(df_nc, "outcome", n_trials=2)
            assert any(f["model"] == "Logistic Regression" for f in res_partial["failed_models"])
            assert len(res_partial["metrics"]) >= 4
        print("Test 19 (Failed model continues cleanly): PASS")

        call_counter = {"n": 0}
        orig_rf_fit = RandomForestClassifier.fit

        def flaky_rf_fit(self, X, y, sample_weight=None):
            call_counter["n"] += 1
            if call_counter["n"] <= 5:
                raise RuntimeError("Simulated trial 0 failure")
            return orig_rf_fit(self, X, y, sample_weight=sample_weight)

        with patch.object(RandomForestClassifier, "fit", flaky_rf_fit):
            res_opt = train_and_tune_models(df_nc, "outcome", n_trials=3)
            assert res_opt["optuna"]["n_trials_failed"] >= 1
            assert res_opt["optuna"]["n_trials_completed"] >= 1
        print("Test 20 (Failed Optuna trial continues cleanly): PASS")

        # Bonus: TF-IDF vs Embeddings comparison mode
        res_cmp = train_and_tune_models(df_mix, "sentiment", n_trials=2, text_mode="compare")
        assert res_cmp["text_processing"]["comparison"] is not None
        assert res_cmp["text_processing"]["selected_mode"] in ("embeddings", "tfidf")
        print("Bonus Test (TF-IDF vs Embeddings comparison): PASS ->", res_cmp["text_processing"]["selected_mode"])

    print("\nALL 20+ MIXED-DATA AUTOML & EMBEDDING TESTS PASSED!")


if __name__ == "__main__":
    run_all_tests()
