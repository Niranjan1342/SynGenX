from __future__ import annotations

from typing import Any

import numpy as np
import pandas as pd
from sklearn.feature_selection import mutual_info_classif, mutual_info_regression


def _numeric_cols(df: pd.DataFrame) -> list[str]:
    return [
        c
        for c in df.columns
        if pd.api.types.is_numeric_dtype(df[c]) and not pd.api.types.is_bool_dtype(df[c])
    ]


def generate_insights(df: pd.DataFrame, target_column: str | None = None) -> dict[str, Any]:
    """
    Heuristic, explainable insights:
    - strongest correlations (numeric)
    - mutual information with target when possible
    """
    insights: list[str] = []

    num = _numeric_cols(df)
    if len(num) >= 2:
        corr = df[num].corr(numeric_only=True).fillna(0.0)
        # Top correlations excluding diagonal
        pairs = []
        for i in range(len(num)):
            for j in range(i + 1, len(num)):
                a, b = num[i], num[j]
                pairs.append((abs(float(corr.loc[a, b])), a, b, float(corr.loc[a, b])))
        pairs.sort(reverse=True, key=lambda x: x[0])
        for _, a, b, v in pairs[:4]:
            if abs(v) < 0.45:
                continue
            direction = "positive" if v > 0 else "negative"
            insights.append(f"{a} has a {direction} correlation with {b} (corr={v:.2f}).")

    if target_column and target_column in df.columns:
        y = df[target_column]
        X = df.drop(columns=[target_column])

        # Only attempt MI for manageable shapes
        if X.shape[1] <= 60 and len(df) >= 40:
            # Simple preprocessing: numeric columns only for MI (robust and fast)
            numeric_features = [c for c in X.columns if pd.api.types.is_numeric_dtype(X[c])]
            if numeric_features:
                try:
                    Xn = X[numeric_features].copy()
                    Xn = Xn.replace([np.inf, -np.inf], np.nan)
                    Xn = Xn.fillna(Xn.median(numeric_only=True)).fillna(0.0)

                    if pd.api.types.is_numeric_dtype(y) and not pd.api.types.is_bool_dtype(y) and y.nunique(dropna=True) > 20:
                        yn = y.replace([np.inf, -np.inf], np.nan)
                        yn = yn.fillna(yn.median()).fillna(0.0)
                        mi = mutual_info_regression(Xn, yn, random_state=42)
                        ranked = sorted(zip(mi, numeric_features), reverse=True)[:3]
                        for score, feat in ranked:
                            if float(score) <= 0.0:
                                continue
                            insights.append(f"{feat} strongly influences {target_column} (mutual info={float(score):.2f}).")
                    else:
                        yc = y.astype(str)
                        if yc.nunique() >= 2:
                            mi = mutual_info_classif(Xn, yc, random_state=42)
                            ranked = sorted(zip(mi, numeric_features), reverse=True)[:3]
                            for score, feat in ranked:
                                if float(score) <= 0.0:
                                    continue
                                insights.append(f"{feat} is informative for predicting {target_column} (mutual info={float(score):.2f}).")
                except Exception:
                    pass

    if not insights:
        insights = [
            "No strong univariate signals detected yet. Try selecting a target column and running AutoML.",
        ]

    return {"insights": insights}

