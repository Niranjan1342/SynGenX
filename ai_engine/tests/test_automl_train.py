from __future__ import annotations

import asyncio
import io
import sys
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd
from fastapi import UploadFile

AI_ENGINE_DIR = Path(__file__).resolve().parents[1]
if str(AI_ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_ENGINE_DIR))

from app.api.routes.pipeline import (
    DeployModelRequest,
    PredictRequest,
    automl_deploy_model,
    automl_export_model,
    automl_predict,
    automl_train,
)
from app.core.settings import settings


async def test_automl_train_mixed_csv_regression() -> None:
    """Regression test: calling /v1/automl/train with UploadFile (csv_bytes) must succeed."""
    with tempfile.TemporaryDirectory() as tmp_dir:
        settings.artifacts_dir = tmp_dir
        rng = np.random.default_rng(42)
        n = 100
        df = pd.DataFrame(
            {
                "team": rng.choice(["IND", "AUS", "ENG", "SA"], size=n),
                "role": rng.choice(["Batsman", "All-Rounder", "Bowler"], size=n),
                "balls_faced": rng.integers(5, 90, size=n),
                "strike_rate": rng.uniform(70.0, 175.0, size=n),
                "match_venue": rng.choice(["Mumbai", "Melbourne", "London"], size=n),
            }
        )
        df["runs_scored"] = np.round(df["balls_faced"] * (df["strike_rate"] / 100.0)).astype(int)

        buf = io.BytesIO()
        df.to_csv(buf, index=False)
        buf.seek(0)

        upload = UploadFile(filename="cricket_dataset_100_rows.csv", file=buf)
        resp = await automl_train(
            file=upload,
            target_column="runs_scored",
            n_trials=5,
            problem_type="auto",
        )
        assert resp["ok"] is True
        res = resp["result"]
        assert res["problem_type"] == "regression"
        assert res["target_column"] == "runs_scored"
        assert len(res["top_models"]) == 2
        assert "r2" in res["best_model"]["metrics"]
        assert "rmse" in res["best_model"]["metrics"]

        top1 = res["top_models"][0]
        exp = await automl_export_model(top1["model_id"])
        assert Path(exp.path).is_file()

        dep = await automl_deploy_model(DeployModelRequest(model_id=top1["model_id"]))
        assert dep["ok"] is True

        pred = await automl_predict(
            PredictRequest(
                features={
                    "team": "IND",
                    "role": "Batsman",
                    "balls_faced": 50,
                    "strike_rate": 140.0,
                    "match_venue": "Mumbai",
                }
            )
        )
        assert pred["ok"] is True and pred["count"] == 1
        print("Regression test PASSED:", top1["model"], "R2=", round(top1["metrics"]["r2"], 4))


if __name__ == "__main__":
    asyncio.run(test_automl_train_mixed_csv_regression())
