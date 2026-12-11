from __future__ import annotations

import uuid
from typing import Any, Literal

import numpy as np
import optuna
import pandas as pd
from sklearn.ensemble import (
    GradientBoostingClassifier,
    GradientBoostingRegressor,
    RandomForestClassifier,
    RandomForestRegressor,
)
from sklearn.linear_model import LinearRegression, LogisticRegression
from sklearn.metrics import (
    accuracy_score,
    f1_score,
    mean_absolute_error,
    mean_squared_error,
    precision_score,
    r2_score,
    recall_score,
)
from sklearn.model_selection import KFold, StratifiedKFold, cross_val_score, train_test_split
from sklearn.neighbors import KNeighborsClassifier
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import LabelEncoder
from sklearn.svm import SVC, SVR
from sklearn.tree import DecisionTreeClassifier

from app.modules.column_detector import ColumnDetectionResult, ColumnType, detect_column_types
from app.modules.embeddings import DEFAULT_EMBEDDING_MODEL, get_sentence_transformers_version
from app.modules.model_registry import _json_safe, save_model_artifact
from app.modules.preprocessing import TextMode, build_mixed_preprocessor, make_model_pipeline

ProblemType = Literal["classification", "regression"]
ProblemTypeOption = Literal["auto", "classification", "regression"]


def detect_problem_type(y: pd.Series) -> ProblemType:
    if pd.api.types.is_bool_dtype(y):
        return "classification"
    if pd.api.types.is_numeric_dtype(y):
        clean = y.dropna()
        if len(clean) == 0:
            return "regression"
        nunique = int(clean.nunique())
        if pd.api.types.is_integer_dtype(clean):
            if nunique <= 20 and (nunique / max(len(clean), 1)) <= 0.2:
                return "classification"
            return "regression"
        vals = clean.to_numpy(dtype=float)
        if np.all(np.isfinite(vals)) and np.all(np.isclose(vals, np.round(vals))):
            if nunique <= 15 and (nunique / max(len(clean), 1)) <= 0.1:
                return "classification"
        return "regression"
    return "classification"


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


def _classification_models(random_state: int) -> dict[str, tuple[Any, bool]]:
    """Return mapping of model_name -> (estimator, requires_dense)."""
    models: dict[str, tuple[Any, bool]] = {
        "Logistic Regression": (LogisticRegression(max_iter=2000, random_state=random_state), False),
        "Decision Tree": (DecisionTreeClassifier(random_state=random_state), False),
        "Random Forest": (RandomForestClassifier(random_state=random_state), False),
        "SVM": (SVC(probability=True, random_state=random_state), False),
        "KNN": (KNeighborsClassifier(), False),
        "Gradient Boosting": (GradientBoostingClassifier(random_state=random_state), True),
    }
    XGB = _safe_xgb_classifier()
    if XGB is not None:
        models["XGBoost"] = (
            XGB(
                eval_metric="logloss",
                n_estimators=250,
                learning_rate=0.05,
                max_depth=6,
                subsample=0.9,
                colsample_bytree=0.9,
                tree_method="hist",
                random_state=random_state,
            ),
            False,
        )
    return models


def _regression_models(random_state: int) -> dict[str, tuple[Any, bool]]:
    """Return mapping of model_name -> (estimator, requires_dense)."""
    models: dict[str, tuple[Any, bool]] = {
        "Linear Regression": (LinearRegression(), False),
        "Random Forest Regressor": (RandomForestRegressor(random_state=random_state), False),
        "SVR": (SVR(), False),
        "Gradient Boosting Regressor": (GradientBoostingRegressor(random_state=random_state), True),
    }
    XGB = _safe_xgb_regressor()
    if XGB is not None:
        models["XGBoost Regressor"] = (
            XGB(
                n_estimators=300,
                learning_rate=0.05,
                max_depth=6,
                subsample=0.9,
                colsample_bytree=0.9,
                tree_method="hist",
                random_state=random_state,
            ),
            False,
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
    mse = float(mean_squared_error(y_true, y_pred))
    return {
        "r2": float(r2_score(y_true, y_pred)),
        "mae": float(mean_absolute_error(y_true, y_pred)),
        "rmse": float(np.sqrt(mse)),
        "mse": mse,
    }


def _score_key(problem: ProblemType) -> str:
    return "accuracy" if problem == "classification" else "r2"


def _tune_rf_classifier(trial: optuna.Trial, random_state: int, *, high_dim: bool = False):
    max_est = 250 if high_dim else 500
    return RandomForestClassifier(
        n_estimators=trial.suggest_int("n_estimators", 80, max_est),
        max_depth=trial.suggest_int("max_depth", 2, 28),
        min_samples_split=trial.suggest_int("min_samples_split", 2, 10),
        min_samples_leaf=trial.suggest_int("min_samples_leaf", 1, 6),
        max_features=trial.suggest_categorical("max_features", ["sqrt", "log2"]),
        random_state=random_state,
    )


def _tune_rf_regressor(trial: optuna.Trial, random_state: int, *, high_dim: bool = False):
    max_est = 250 if high_dim else 500
    return RandomForestRegressor(
        n_estimators=trial.suggest_int("n_estimators", 80, max_est),
        max_depth=trial.suggest_int("max_depth", 2, 30),
        min_samples_split=trial.suggest_int("min_samples_split", 2, 10),
        min_samples_leaf=trial.suggest_int("min_samples_leaf", 1, 6),
        max_features=trial.suggest_categorical("max_features", ["sqrt", "log2", 1.0]),
        random_state=random_state,
    )


def _safe_model_params(model: Any) -> dict[str, Any]:
    try:
        params = model.get_params(deep=False)
        out: dict[str, Any] = {}
        for k, v in params.items():
            if isinstance(v, (str, int, float, bool)) or v is None:
                out[k] = v
            else:
                out[k] = str(v)
        return out
    except Exception:
        return {}


def _extract_feature_importance(
    pipe: Pipeline, detection: ColumnDetectionResult
) -> tuple[list[dict[str, Any]], str]:
    """Extract aggregated per-feature importances from a fitted mixed-data Pipeline."""
    try:
        model = pipe.named_steps.get("model")
        pre = pipe.named_steps.get("pre")
        if model is None or pre is None:
            return [], "unavailable"

        if hasattr(model, "feature_importances_"):
            raw = np.asarray(model.feature_importances_, dtype=float).ravel()
            source = "model_feature_importances"
        elif hasattr(model, "coef_"):
            coef = np.asarray(model.coef_, dtype=float)
            raw = np.mean(np.abs(coef), axis=0).ravel() if coef.ndim > 1 else np.abs(coef).ravel()
            source = "linear_coefficients"
        else:
            return [], "unavailable"

        raw = np.where(np.isfinite(raw), np.abs(raw), 0.0)

        col_slices: list[str] = []
        for name, transformer, cols in pre.transformers_:
            if name == "remainder" or transformer == "drop":
                continue
            if name == "num":
                col_slices.extend([str(c) for c in cols])
            elif name == "cat":
                ohe = transformer.named_steps.get("onehot") if hasattr(transformer, "named_steps") else None
                if ohe is not None and hasattr(ohe, "categories_"):
                    # Account for infrequent categories if max_categories grouped them
                    for col_idx, col in enumerate(cols):
                        if hasattr(ohe, "infrequent_categories_") and ohe.infrequent_categories_[col_idx] is not None:
                            n_cats = len(ohe.categories_[col_idx]) - len(ohe.infrequent_categories_[col_idx]) + 1
                        else:
                            n_cats = len(ohe.categories_[col_idx])
                        col_slices.extend([str(col)] * max(1, n_cats))
                else:
                    col_slices.extend([str(c) for c in cols])
            elif name == "bool":
                col_slices.extend([str(c) for c in cols])
            elif name == "dt":
                for c in cols:
                    col_slices.extend([str(c)] * 5)
            elif name == "text_embed":
                n_text = len(cols)
                if n_text > 0:
                    # Each text column contributes an equal embedding dimension (e.g. 384)
                    remaining_est = max(1, len(raw) - len(col_slices))
                    per_col = remaining_est // n_text
                    for c in cols:
                        col_slices.extend([str(c)] * per_col)
            elif name.startswith("tfidf_"):
                vec = getattr(transformer, "vectorizer_", None)
                n_vocab = len(vec.vocabulary_) if vec is not None and hasattr(vec, "vocabulary_") else 0
                if n_vocab > 0:
                    col_slices.extend([str(cols[0])] * n_vocab)

        if len(col_slices) != len(raw):
            return [], "unavailable"

        agg: dict[str, float] = {}
        for feat, val in zip(col_slices, raw):
            agg[feat] = agg.get(feat, 0.0) + float(val)

        total = sum(agg.values())
        if total <= 0:
            return [], "unavailable"

        rows = [
            {
                "feature": feat,
                "importance": float(val),
                "percent": float((val / total) * 100.0),
            }
            for feat, val in sorted(agg.items(), key=lambda kv: kv[1], reverse=True)
        ]
        return rows, source
    except Exception:
        return [], "unavailable"


def _format_score(val: float, score_key: str) -> str:
    if score_key in ("accuracy", "f1", "precision", "recall"):
        return f"{val * 100:.1f}%"
    return f"{val:.3f}"


def _build_rank_reason(
    *,
    rank: int,
    entry: dict[str, Any],
    other: dict[str, Any] | None,
    score_key: str,
    problem: ProblemType,
) -> str:
    score = float(entry["metrics"][score_key])
    metric_label = "Accuracy" if score_key == "accuracy" else "R²"
    tuned_note = (
        "Hyperparameters were tuned via Optuna cross-validation on the training split."
        if entry["tuned"]
        else "Trained with default/predefined hyperparameters on the same train/test split."
    )

    if problem == "classification":
        secondary = f"F1 (weighted)={entry['metrics']['f1'] * 100:.1f}%"
    else:
        secondary = f"RMSE={entry['metrics']['rmse']:.3f}, MAE={entry['metrics']['mae']:.3f}"

    if rank == 1:
        if other is not None:
            gap = score - float(other["metrics"][score_key])
            comp = (
                f"Outperformed runner-up {other['model']} by {_format_score(abs(gap), score_key)} on {metric_label}."
            )
        else:
            comp = "Only model that trained successfully on this dataset."
        reliability = ""
        if (problem == "regression" and score < 0.3) or (problem == "classification" and score < 0.5):
            reliability = " Note: absolute score is low, so treat predictions with caution."
        return f"Ranked #1 with {metric_label} of {_format_score(score, score_key)} ({secondary}). {comp} {tuned_note}{reliability}"

    gap = float(other["metrics"][score_key]) - score if other is not None else 0.0
    return (
        f"Ranked #2 with {metric_label} of {_format_score(score, score_key)} ({secondary}), "
        f"trailing #1 by {_format_score(max(0.0, gap), score_key)}. {tuned_note}"
    )


def train_and_tune_models(
    df: pd.DataFrame,
    target_column: str,
    *,
    n_trials: int = 15,
    test_size: float = 0.2,
    random_state: int = 42,
    problem_type: ProblemTypeOption = "auto",
    text_mode: TextMode = "embeddings",
    embedding_model: str = DEFAULT_EMBEDDING_MODEL,
    embedding_batch_size: int = 32,
    max_text_length: int = 512,
    column_overrides: dict[str, ColumnType] | None = None,
) -> dict[str, Any]:
    if df is None or df.empty:
        raise ValueError("Dataset is empty.")
    if target_column not in df.columns:
        raise ValueError(f"Target column '{target_column}' not found in dataset.")

    df2 = df.copy()
    num_existing = df2.select_dtypes(include=[np.number]).columns
    if len(num_existing) > 0:
        df2[num_existing] = df2[num_existing].replace([np.inf, -np.inf], np.nan)

    validation_actions: list[str] = []
    warnings: list[str] = []
    original_rows = len(df2)

    target_series = df2[target_column]
    if pd.api.types.is_object_dtype(target_series) or pd.api.types.is_string_dtype(target_series):
        blank_mask = target_series.isna() | (target_series.astype(str).str.strip() == "")
    else:
        blank_mask = target_series.isna()
    dropped_missing_target = int(blank_mask.sum())
    if dropped_missing_target > 0:
        df2 = df2.loc[~blank_mask].copy()
        validation_actions.append(
            f"Dropped {dropped_missing_target} row(s) with missing target '{target_column}'."
        )

    before_dedup = len(df2)
    df2 = df2.drop_duplicates().reset_index(drop=True)
    dup_removed = before_dedup - len(df2)
    if dup_removed > 0:
        validation_actions.append(f"Removed {dup_removed} duplicate row(s) prior to splitting.")

    if len(df2) < 20:
        raise ValueError(
            f"Dataset has only {len(df2)} usable row(s) after removing missing-target and duplicate rows; at least 20 rows are required."
        )

    X_all = df2.drop(columns=[target_column])
    y = df2[target_column]

    all_null_cols = [c for c in X_all.columns if X_all[c].isna().all()]
    if all_null_cols:
        X_all = X_all.drop(columns=all_null_cols)
        validation_actions.append(
            f"Dropped {len(all_null_cols)} all-null feature column(s): {', '.join(map(str, all_null_cols))}."
        )

    if X_all.shape[1] == 0:
        raise ValueError("No usable feature columns remain after excluding the target and all-null columns.")

    if problem_type in ("classification", "regression"):
        problem: ProblemType = problem_type
        problem_source = "user_override"
    else:
        problem = detect_problem_type(y)
        problem_source = "auto_detected"

    if problem == "regression":
        if not pd.api.types.is_numeric_dtype(y):
            coerced = pd.to_numeric(y, errors="coerce")
            if coerced.isna().any():
                raise ValueError(
                    f"Target column '{target_column}' cannot be used for regression because it contains non-numeric values."
                )
            y = coerced
        if int(y.nunique(dropna=True)) < 2:
            raise ValueError(f"Target column '{target_column}' has fewer than 2 unique values.")
    else:
        y = y.astype(str)
        if int(y.nunique(dropna=True)) < 2:
            raise ValueError(f"Target column '{target_column}' must have at least 2 distinct classes.")

    # Intelligent column type detection
    detection = detect_column_types(
        X_all,
        target_column,
        overrides=column_overrides,
        text_mode="tfidf" if text_mode == "tfidf" else "embeddings",
    )
    warnings.extend(detection.warnings)

    usable_feature_names = [c for c, t in detection.column_types.items() if t != "identifier"]
    if not usable_feature_names:
        raise ValueError(
            "No usable feature columns remain after excluding identifier columns. Override column types to include features."
        )

    X = X_all[usable_feature_names].copy()

    stratify_target = None
    if problem == "classification":
        counts = y.value_counts(dropna=False)
        if len(counts) > 1 and int(counts.min()) >= 2:
            stratify_target = y
        elif int(counts.min()) < 2:
            warnings.append(
                "Some target classes have only 1 sample; stratified splitting and stratified CV were relaxed."
            )

    X_train, X_test, y_train, y_test = train_test_split(
        X, y, test_size=test_size, random_state=random_state, stratify=stratify_target
    )

    if len(X_train) < 10 or len(X_test) < 4:
        raise ValueError("Dataset is too small to form valid train and test splits.")

    # Capture sample feature values for UI prediction form defaults (from training rows only).
    num_set = {c for c, t in detection.column_types.items() if t == "numerical"}
    cat_set = {c for c, t in detection.column_types.items() if t in ("categorical", "text", "boolean", "datetime")}
    feature_examples: dict[str, Any] = {}
    for col in usable_feature_names:
        non_null = X_train[col].dropna()
        if len(non_null) > 0:
            val = non_null.iloc[0]
            if col in num_set:
                try:
                    feature_examples[col] = float(val)
                except (TypeError, ValueError):
                    feature_examples[col] = 0.0
            else:
                feature_examples[col] = str(val)
        else:
            feature_examples[col] = 0.0 if col in num_set else ""

    # Determine CV strategy on X_train ONLY (never touching X_test).
    if problem == "classification":
        train_counts = y_train.value_counts()
        min_train_class = int(train_counts.min())
        if min_train_class >= 2:
            cv_folds = min(5, max(2, min_train_class))
            cv_splitter: Any = StratifiedKFold(n_splits=cv_folds, shuffle=True, random_state=random_state)
        else:
            cv_folds = min(3, len(X_train))
            cv_splitter = KFold(n_splits=cv_folds, shuffle=True, random_state=random_state)
        cv_scoring = "accuracy"
    else:
        cv_folds = 5 if len(X_train) >= 100 else (3 if len(X_train) >= 30 else 2)
        cv_splitter = KFold(n_splits=cv_folds, shuffle=True, random_state=random_state)
        cv_scoring = "r2"

    # Optional validation-based comparison between Sentence Embeddings and TF-IDF on X_train ONLY.
    has_text_cols = detection.counts.get("text", 0) > 0
    resolved_text_mode: Literal["embeddings", "tfidf"] = "tfidf" if text_mode == "tfidf" else "embeddings"
    text_comparison: dict[str, Any] | None = None

    if text_mode == "compare" and has_text_cols:
        cmp_scores: dict[str, float | None] = {"embeddings": None, "tfidf": None}
        for candidate_mode in ("embeddings", "tfidf"):
            try:
                pre_cmp = build_mixed_preprocessor(
                    detection,
                    text_mode=candidate_mode,
                    embedding_model=embedding_model,
                    embedding_batch_size=embedding_batch_size,
                    max_text_length=max_text_length,
                )
                base_est = (
                    LogisticRegression(max_iter=1000, random_state=random_state)
                    if problem == "classification"
                    else LinearRegression()
                )
                cmp_pipe = make_model_pipeline(pre_cmp, base_est, requires_dense=False)
                sc = cross_val_score(cmp_pipe, X_train, y_train, cv=cv_splitter, scoring=cv_scoring)
                fin = sc[np.isfinite(sc)]
                cmp_scores[candidate_mode] = float(np.mean(fin)) if len(fin) > 0 else None
            except Exception:
                cmp_scores[candidate_mode] = None

        emb_sc = cmp_scores["embeddings"]
        tf_sc = cmp_scores["tfidf"]
        if tf_sc is not None and (emb_sc is None or tf_sc > emb_sc):
            resolved_text_mode = "tfidf"
        else:
            resolved_text_mode = "embeddings"
        text_comparison = {
            "embeddings_cv_score": emb_sc,
            "tfidf_cv_score": tf_sc,
            "selected_mode": resolved_text_mode,
        }
        # Refresh transformation labels to reflect chosen text mode
        detection = detect_column_types(
            X_all,
            target_column,
            overrides=column_overrides,
            text_mode=resolved_text_mode,
        )

    def _make_pre():
        return build_mixed_preprocessor(
            detection,
            text_mode=resolved_text_mode,
            embedding_model=embedding_model,
            embedding_batch_size=embedding_batch_size,
            max_text_length=max_text_length,
        )

    high_dim_features = has_text_cols
    optuna.logging.set_verbosity(optuna.logging.WARNING)
    failed_trials: list[dict[str, Any]] = []
    optuna_info: dict[str, Any] = {
        "tuned_model": "Random Forest (tuned)",
        "n_trials_requested": int(n_trials),
        "n_trials_completed": 0,
        "n_trials_failed": 0,
        "failed_trials": failed_trials,
        "cv_folds": int(cv_folds),
        "cv_scoring": cv_scoring,
        "best_params": None,
        "best_value": None,
        "status": "skipped",
    }

    tuned_model = None
    try:
        def objective(trial: optuna.Trial) -> float:
            try:
                model = (
                    _tune_rf_classifier(trial, random_state, high_dim=high_dim_features)
                    if problem == "classification"
                    else _tune_rf_regressor(trial, random_state, high_dim=high_dim_features)
                )
                pipe = make_model_pipeline(_make_pre(), model, requires_dense=False)
                scores = cross_val_score(pipe, X_train, y_train, cv=cv_splitter, scoring=cv_scoring)
                finite_scores = scores[np.isfinite(scores)]
                if len(finite_scores) == 0:
                    raise ValueError("All cross-validation folds returned non-finite scores.")
                return float(np.mean(finite_scores))
            except Exception as trial_err:
                failed_trials.append({"trial": int(trial.number), "error": str(trial_err)})
                raise

        sampler = optuna.samplers.TPESampler(seed=random_state)
        study = optuna.create_study(direction="maximize", sampler=sampler)
        study.optimize(
            objective,
            n_trials=n_trials,
            timeout=90,
            show_progress_bar=False,
            catch=(Exception,),
        )

        completed = [t for t in study.trials if t.state == optuna.trial.TrialState.COMPLETE]
        optuna_info["n_trials_failed"] = len(failed_trials)
        if completed:
            tuned_model = (
                _tune_rf_classifier(study.best_trial, random_state, high_dim=high_dim_features)
                if problem == "classification"
                else _tune_rf_regressor(study.best_trial, random_state, high_dim=high_dim_features)
            )
            optuna_info.update(
                {
                    "n_trials_completed": len(completed),
                    "best_params": dict(study.best_params),
                    "best_value": float(study.best_value),
                    "status": "completed",
                }
            )
        else:
            optuna_info["status"] = "no_completed_trials"
            warnings.append("Optuna tuning did not complete any trials; continuing with default models.")
    except Exception as opt_err:
        optuna_info["status"] = "failed"
        optuna_info["error"] = str(opt_err)
        warnings.append(f"Optuna hyperparameter tuning failed ({opt_err}); continuing with untuned models.")

    base_models = _classification_models(random_state) if problem == "classification" else _regression_models(random_state)
    if tuned_model is not None:
        base_models["Random Forest (tuned)"] = (tuned_model, False)

    run_id = uuid.uuid4().hex
    trained_entries: list[dict[str, Any]] = []
    failed_models: list[dict[str, str]] = []

    for name, (model, requires_dense) in base_models.items():
        try:
            pipe = make_model_pipeline(_make_pre(), model, requires_dense=requires_dense)
            is_xgb_clf = problem == "classification" and "xgboost" in name.lower()

            class_labels: list[str] | None = None
            label_encoded = False
            cv_score: float | None = None

            if is_xgb_clf:
                le = LabelEncoder()
                y_train_fit = le.fit_transform(y_train)
                class_labels = [str(c) for c in le.classes_.tolist()]
                label_encoded = True

                try:
                    cv_vals = cross_val_score(pipe, X_train, y_train_fit, cv=cv_splitter, scoring=cv_scoring)
                    finite_cv = cv_vals[np.isfinite(cv_vals)]
                    cv_score = float(np.mean(finite_cv)) if len(finite_cv) > 0 else None
                except Exception:
                    cv_score = None

                pipe.fit(X_train, y_train_fit)
                pred_enc = pipe.predict(X_test)
                pred = le.inverse_transform(np.asarray(pred_enc, dtype=int))
            else:
                try:
                    cv_vals = cross_val_score(pipe, X_train, y_train, cv=cv_splitter, scoring=cv_scoring)
                    finite_cv = cv_vals[np.isfinite(cv_vals)]
                    cv_score = float(np.mean(finite_cv)) if len(finite_cv) > 0 else None
                except Exception:
                    cv_score = None

                pipe.fit(X_train, y_train)
                pred = pipe.predict(X_test)

            metrics = (
                _classification_metrics(y_test, pred)
                if problem == "classification"
                else _regression_metrics(y_test, pred)
            )
            is_tuned = name == "Random Forest (tuned)"
            hyperparams = (
                dict(optuna_info["best_params"])
                if is_tuned and optuna_info.get("best_params")
                else _safe_model_params(model)
            )

            model_id, _ = save_model_artifact(
                run_id=run_id,
                model_name=name,
                pipeline=pipe,
                problem_type=problem,
                target_column=target_column,
                feature_names=usable_feature_names,
                numeric_features=sorted(num_set),
                categorical_features=sorted(cat_set),
                metrics=metrics,
                cv_score=cv_score,
                hyperparameters=hyperparams,
                tuned=is_tuned,
                class_labels=class_labels,
                label_encoded=label_encoded,
                feature_examples=feature_examples,
                extra_metadata={
                    "column_detection": detection.to_dict(),
                    "text_mode": resolved_text_mode if has_text_cols else None,
                    "embedding_model": embedding_model if (has_text_cols and resolved_text_mode == "embeddings") else None,
                    "embedding_batch_size": embedding_batch_size if (has_text_cols and resolved_text_mode == "embeddings") else None,
                    "sentence_transformers_version": get_sentence_transformers_version() if (has_text_cols and resolved_text_mode == "embeddings") else None,
                },
            )

            trained_entries.append(
                {
                    "model_id": model_id,
                    "model": name,
                    "metrics": metrics,
                    "cv_score": cv_score,
                    "tuned": is_tuned,
                    "hyperparameters": hyperparams,
                    "_pipe": pipe,
                }
            )
        except Exception as model_err:
            failed_models.append({"model": name, "error": str(model_err)})

    if not trained_entries:
        err_summary = "; ".join(f"{f['model']}: {f['error']}" for f in failed_models)
        raise RuntimeError(f"All candidate models failed to train. Details: {err_summary}")

    if failed_models:
        warnings.append(
            f"{len(failed_models)} model(s) failed during training and were skipped: "
            + ", ".join(f["model"] for f in failed_models)
            + "."
        )

    score_key = _score_key(problem)
    trained_entries.sort(key=lambda r: float(r["metrics"].get(score_key, -1e9)), reverse=True)

    best = trained_entries[0]
    best_score = float(best["metrics"].get(score_key, 0.0))
    feature_importance, feature_importance_source = _extract_feature_importance(best["_pipe"], detection)
    for entry in trained_entries:
        entry.pop("_pipe", None)

    if problem == "regression":
        if best_score < 0:
            warnings.append(
                f"Best model ({best['model']}) has a negative R² ({best_score:.3f}), meaning it performs worse than predicting the mean target. Results are unreliable."
            )
        elif best_score < 0.3:
            warnings.append(
                f"Best model ({best['model']}) has a low R² ({best_score:.3f} < 0.30). Predictive performance may be weak."
            )
    else:
        n_classes = int(y.nunique())
        if best_score < 0.5:
            warnings.append(
                f"Best model ({best['model']}) achieved low accuracy ({best_score * 100:.1f}%) across {n_classes} classes."
            )

    top_models: list[dict[str, Any]] = []
    for idx, entry in enumerate(trained_entries[:2]):
        other = (
            trained_entries[1]
            if idx == 0 and len(trained_entries) > 1
            else (trained_entries[0] if idx == 1 else None)
        )
        rank = idx + 1
        top_models.append(
            {
                "rank": rank,
                "model_id": entry["model_id"],
                "model": entry["model"],
                "score_key": score_key,
                "primary_score": float(entry["metrics"][score_key]),
                "metrics": entry["metrics"],
                "cv_score": entry["cv_score"],
                "tuned": entry["tuned"],
                "hyperparameters": entry["hyperparameters"],
                "reason": _build_rank_reason(
                    rank=rank,
                    entry=entry,
                    other=other,
                    score_key=score_key,
                    problem=problem,
                ),
            }
        )

    return _json_safe(
        {
            "run_id": run_id,
            "problem_type": problem,
            "problem_type_source": problem_source,
            "target_column": target_column,
            "primary_metric": score_key,
            "averaging_method": "weighted" if problem == "classification" else None,
            "feature_names": usable_feature_names,
            "numeric_features": sorted(num_set),
            "categorical_features": sorted(cat_set),
            "feature_examples": feature_examples,
            "feature_importance": feature_importance,
            "feature_importance_source": feature_importance_source,
            "column_detection": detection.to_dict(),
            "text_processing": {
                "has_text_columns": has_text_cols,
                "selected_mode": resolved_text_mode if has_text_cols else None,
                "embedding_model": embedding_model if (has_text_cols and resolved_text_mode == "embeddings") else None,
                "embedding_batch_size": embedding_batch_size if (has_text_cols and resolved_text_mode == "embeddings") else None,
                "comparison": text_comparison,
            },
            "metrics": trained_entries,
            "top_models": top_models,
            "best_model": {
                "model_id": best["model_id"],
                "name": best["model"],
                "metrics": best["metrics"],
                "score_key": score_key,
                "tuned": best["tuned"],
            },
            "optuna": optuna_info,
            "dataset_validation": {
                "original_rows": int(original_rows),
                "usable_rows": int(len(df2)),
                "train_rows": int(len(X_train)),
                "test_rows": int(len(X_test)),
                "feature_count": int(len(usable_feature_names)),
                "dropped_missing_target_rows": dropped_missing_target,
                "duplicate_rows_removed": dup_removed,
                "dropped_all_null_columns": [str(c) for c in all_null_cols],
                "actions": validation_actions,
            },
            "failed_models": failed_models,
            "warnings": warnings,
        }
    )
