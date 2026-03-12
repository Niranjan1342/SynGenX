from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Literal

import numpy as np
import optuna
import pandas as pd
from joblib import dump
from sklearn.compose import ColumnTransformer
from sklearn.impute import SimpleImputer
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_score,
    r2_score,
    recall_score,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from sklearn.linear_model import LinearRegression, LogisticRegression
from sklearn.neighbors import KNeighborsClassifier
from sklearn.svm import SVR, SVC
from sklearn.tree import DecisionTreeClassifier
from sklearn.ensemble import (
    GradientBoostingClassifier,
    GradientBoostingRegressor,
    RandomForestClassifier,
    RandomForestRegressor,
)


ProblemType = Literal["classification", "regression"]


def detect_problem_type(y: pd.Series) -> ProblemType:
    if pd.api.types.is_numeric_dtype(y):
        # Heuristic: if low unique count, treat as classification (e.g., 0/1, 0/1/2)
        nunique = int(y.nunique(dropna=True))
        if nunique <= 20:
            return "classification"
        return "regression"
    return "classification"


def _split_columns(df: pd.DataFrame, target: str) -> tuple[list[str], list[str]]:
    X = df.drop(columns=[target])
    num_cols = [c for c in X.columns if pd.api.types.is_numeric_dtype(X[c])]
    cat_cols = [c for c in X.columns if c not in num_cols]
    return num_cols, cat_cols


def _preprocessor(num_cols: list[str], cat_cols: list[str]) -> ColumnTransformer:
    numeric = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="median")),
            ("scaler", StandardScaler()),
        ]
    )
    categorical = Pipeline(
        steps=[
            ("imputer", SimpleImputer(strategy="most_frequent")),
            ("onehot", OneHotEncoder(handle_unknown="ignore")),
        ]
    )
    return ColumnTransformer(
        transformers=[
            ("num", numeric, num_cols),
            ("cat", categorical, cat_cols),
        ],
        remainder="drop",
    )


def _safe_xgb_classifier():
    try:
        from xgboost import XGBClassifier

        return XGBClassifier
    except Exception:  # pragma: no cover
        return None


def _safe_xgb_regressor():
    try:
        from xgboost import XGBRegressor

        return XGBRegressor
    except Exception:  # pragma: no cover
        return None


def _classification_models():
    models: dict[str, Any] = {
        "Logistic Regression": LogisticRegression(max_iter=2000),
        "Decision Tree": DecisionTreeClassifier(),
        "Random Forest": RandomForestClassifier(),
        "SVM": SVC(probability=True),
        "KNN": KNeighborsClassifier(),
        "Gradient Boosting": GradientBoostingClassifier(),
    }
    XGB = _safe_xgb_classifier()
    if XGB is not None:
        models["XGBoost"] = XGB(
            eval_metric="logloss",
            n_estimators=300,
            learning_rate=0.05,
            max_depth=6,
            subsample=0.9,
            colsample_bytree=0.9,
            tree_method="hist",
        )
    return models


def _regression_models():
    models: dict[str, Any] = {
        "Linear Regression": LinearRegression(),
        "Random Forest Regressor": RandomForestRegressor(),
        "SVR": SVR(),
        "Gradient Boosting Regressor": GradientBoostingRegressor(),
    }
    XGB = _safe_xgb_regressor()
    if XGB is not None:
        models["XGBoost Regressor"] = XGB(
            n_estimators=500,
            learning_rate=0.05,
            max_depth=6,
            subsample=0.9,
            colsample_bytree=0.9,
            tree_method="hist",
        )
    return models


def _classification_metrics(y_true, y_pred) -> dict[str, float]:
    return {
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "precision": float(precision_score(y_true, y_pred, average="weighted", zero_division=0)),
        "recall": float(recall_score(y_true, y_pred, average="weighted", zero_division=0)),
        "f1": float(f1_score(y_true, y_pred, average="weighted", zero_division=0)),
    }


def _regression_metrics(y_true, y_pred) -> dict[str, float]:
    return {
        "mae": float(mean_absolute_error(y_true, y_pred)),
        "mse": float(mean_squared_error(y_true, y_pred)),
        "r2": float(r2_score(y_true, y_pred)),
    }


def _score_key(problem: ProblemType) -> str:
    return "accuracy" if problem == "classification" else "r2"


def _tune_rf_classifier(trial: optuna.Trial):
    return RandomForestClassifier(
        n_estimators=trial.suggest_int("n_estimators", 100, 600),
        max_depth=trial.suggest_int("max_depth", 2, 30),
        min_samples_split=trial.suggest_int("min_samples_split", 2, 10),
        min_samples_leaf=trial.suggest_int("min_samples_leaf", 1, 6),
        max_features=trial.suggest_categorical("max_features", ["sqrt", "log2", None]),
    )


def _tune_rf_regressor(trial: optuna.Trial):
    return RandomForestRegressor(
        n_estimators=trial.suggest_int("n_estimators", 100, 700),
        max_depth=trial.suggest_int("max_depth", 2, 32),
        min_samples_split=trial.suggest_int("min_samples_split", 2, 10),
        min_samples_leaf=trial.suggest_int("min_samples_leaf", 1, 6),
        max_features=trial.suggest_categorical("max_features", ["sqrt", "log2", 1.0]),
    )


def train_and_tune_models(
    df: pd.DataFrame,
    target_column: str,
    *,
    n_trials: int = 15,
    test_size: float = 0.2,
    random_state: int = 42,
) -> dict[str, Any]:
    if target_column not in df.columns:
        raise ValueError(f"Target column '{target_column}' not found in dataset")

    df2 = df.copy()
    y = df2[target_column]
    problem = detect_problem_type(y)

    num_cols, cat_cols = _split_columns(df2, target_column)
    pre = _preprocessor(num_cols, cat_cols)

    X = df2.drop(columns=[target_column])

    # For classification, coerce to string labels to avoid accidental regression
    if problem == "classification":
        y = y.astype("string")

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=test_size, random_state=random_state, stratify=y if problem == "classification" else None
    )

    base_models = _classification_models() if problem == "classification" else _regression_models()
    results = []

    # Tune only a strong baseline (RF) by default to keep runtime sane.
    def objective(trial: optuna.Trial):
        if problem == "classification":
            model = _tune_rf_classifier(trial)
        else:
            model = _tune_rf_regressor(trial)

        pipe = Pipeline(steps=[("pre", pre), ("model", model)])
        pipe.fit(X_train, y_train)
        pred = pipe.predict(X_test)
        if problem == "classification":
            return accuracy_score(y_test, pred)
        return r2_score(y_test, pred)

    study = optuna.create_study(direction="maximize")
    study.optimize(objective, n_trials=n_trials, show_progress_bar=False)

    tuned_model = _tune_rf_classifier(study.best_trial) if problem == "classification" else _tune_rf_regressor(study.best_trial)
    base_models["Random Forest (tuned)"] = tuned_model

    for name, model in base_models.items():
        pipe = Pipeline(steps=[("pre", pre), ("model", model)])
        pipe.fit(X_train, y_train)
        pred = pipe.predict(X_test)
        metrics = _classification_metrics(y_test, pred) if problem == "classification" else _regression_metrics(y_test, pred)
        results.append({"model": name, "metrics": metrics})

    score_key = _score_key(problem)
    best = max(results, key=lambda r: float(r["metrics"].get(score_key, -1e9)))

    return {
        "problem_type": problem,
        "target_column": target_column,
        "metrics": results,
        "best_model": {"name": best["model"], "metrics": best["metrics"], "score_key": score_key},
        "optuna": {
            "n_trials": int(n_trials),
            "best_params": dict(study.best_params),
            "best_value": float(study.best_value),
        },
    }

