from __future__ import annotations

import warnings as py_warnings
from typing import Any, Literal

import numpy as np
import pandas as pd
from scipy import sparse
from sklearn.base import BaseEstimator, TransformerMixin
from sklearn.compose import ColumnTransformer
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

from app.modules.column_detector import ColumnDetectionResult
from app.modules.embeddings import DEFAULT_EMBEDDING_MODEL, encode_texts

TextMode = Literal["embeddings", "tfidf", "compare"]


class SafeNumericCoercer(BaseEstimator, TransformerMixin):
    """Coerce numeric-like strings and replace inf/-inf with NaN."""

    def fit(self, X: Any, y: Any = None):
        return self

    def transform(self, X: Any) -> np.ndarray:
        df = pd.DataFrame(X) if not isinstance(X, pd.DataFrame) else X.copy()
        out = np.empty((len(df), df.shape[1]), dtype=np.float64)
        for j, col in enumerate(df.columns):
            s = pd.to_numeric(df[col], errors="coerce").to_numpy(dtype=np.float64)
            s[~np.isfinite(s)] = np.nan
            out[:, j] = s
        return out


class SafeCategoricalCoercer(BaseEstimator, TransformerMixin):
    """Normalize categorical values to clean strings, preserving missingness as '__MISSING__'."""

    def fit(self, X: Any, y: Any = None):
        return self

    def transform(self, X: Any) -> np.ndarray:
        df = pd.DataFrame(X) if not isinstance(X, pd.DataFrame) else X
        out = np.empty((len(df), df.shape[1]), dtype=object)
        for j, col in enumerate(df.columns):
            s = df[col]
            arr = []
            for v in s:
                if v is None or (isinstance(v, float) and np.isnan(v)):
                    arr.append("__MISSING__")
                else:
                    txt = str(v).strip()
                    arr.append(txt if txt and txt.lower() not in ("nan", "none", "null") else "__MISSING__")
            out[:, j] = arr
        return out


class BooleanNormalizer(BaseEstimator, TransformerMixin):
    """Normalize True/False, Yes/No, Y/N, 1/0 into float 1.0/0.0/NaN."""

    _TRUE = {"true", "yes", "y", "1", "1.0"}
    _FALSE = {"false", "no", "n", "0", "0.0"}

    def fit(self, X: Any, y: Any = None):
        return self

    def transform(self, X: Any) -> np.ndarray:
        df = pd.DataFrame(X) if not isinstance(X, pd.DataFrame) else X
        out = np.full((len(df), df.shape[1]), np.nan, dtype=np.float64)
        for j, col in enumerate(df.columns):
            for i, v in enumerate(df[col]):
                if v is None or (isinstance(v, float) and np.isnan(v)):
                    continue
                if isinstance(v, (bool, np.bool_)):
                    out[i, j] = 1.0 if bool(v) else 0.0
                    continue
                tok = str(v).strip().lower()
                if tok in self._TRUE:
                    out[i, j] = 1.0
                elif tok in self._FALSE:
                    out[i, j] = 0.0
        return out


class DatetimeFeatureExtractor(BaseEstimator, TransformerMixin):
    """Extract year, month, day, dayofweek, and hour from each datetime column."""

    def fit(self, X: Any, y: Any = None):
        return self

    def transform(self, X: Any) -> np.ndarray:
        df = pd.DataFrame(X) if not isinstance(X, pd.DataFrame) else X
        n_rows = len(df)
        blocks: list[np.ndarray] = []
        for col in df.columns:
            with py_warnings.catch_warnings():
                py_warnings.simplefilter("ignore", UserWarning)
                dt = pd.to_datetime(df[col], errors="coerce")
            block = np.column_stack(
                [
                    dt.dt.year.to_numpy(dtype=np.float64),
                    dt.dt.month.to_numpy(dtype=np.float64),
                    dt.dt.day.to_numpy(dtype=np.float64),
                    dt.dt.dayofweek.to_numpy(dtype=np.float64),
                    dt.dt.hour.to_numpy(dtype=np.float64),
                ]
            )
            blocks.append(block)
        if not blocks:
            return np.zeros((n_rows, 0), dtype=np.float64)
        return np.hstack(blocks)


class SentenceEmbeddingTransformer(BaseEstimator, TransformerMixin):
    """Encode one or more free-form text columns into concatenated SentenceTransformer embeddings."""

    def __init__(
        self,
        model_name: str = DEFAULT_EMBEDDING_MODEL,
        batch_size: int = 32,
        max_text_length: int = 512,
    ):
        self.model_name = model_name
        self.batch_size = batch_size
        self.max_text_length = max_text_length

    def fit(self, X: Any, y: Any = None):
        return self

    def transform(self, X: Any) -> np.ndarray:
        df = pd.DataFrame(X) if not isinstance(X, pd.DataFrame) else X
        if df.shape[1] == 0:
            return np.zeros((len(df), 0), dtype=np.float32)
        blocks = [
            encode_texts(
                df[col].tolist(),
                model_name=self.model_name,
                batch_size=self.batch_size,
                max_text_length=self.max_text_length,
            )
            for col in df.columns
        ]
        return np.hstack(blocks)


class SingleColumnTfidf(BaseEstimator, TransformerMixin):
    """Apply TfidfVectorizer safely on a single text column (handles NaN/None/empty)."""

    def __init__(self, max_features: int = 300):
        self.max_features = max_features
        self.vectorizer_: TfidfVectorizer | None = None

    def _to_list(self, X: Any) -> list[str]:
        if isinstance(X, pd.DataFrame):
            series = X.iloc[:, 0]
        elif isinstance(X, pd.Series):
            series = X
        else:
            arr = np.asarray(X)
            series = pd.Series(arr[:, 0] if arr.ndim > 1 else arr)
        out: list[str] = []
        for v in series:
            if v is None or (isinstance(v, float) and np.isnan(v)):
                out.append("")
            else:
                s = str(v).strip()
                out.append("" if s.lower() in ("nan", "none", "null") else s)
        return out

    def fit(self, X: Any, y: Any = None):
        texts = self._to_list(X)
        non_empty = [t for t in texts if t]
        self.vectorizer_ = TfidfVectorizer(
            max_features=self.max_features,
            ngram_range=(1, 2),
            token_pattern=r"(?u)\b\w+\b",
        )
        if non_empty:
            try:
                self.vectorizer_.fit(texts)
            except ValueError:
                # Empty vocabulary (e.g. only punctuation/empty strings)
                self.vectorizer_ = None
        else:
            self.vectorizer_ = None
        return self

    def transform(self, X: Any):
        texts = self._to_list(X)
        if self.vectorizer_ is None:
            return sparse.csr_matrix((len(texts), 0), dtype=np.float32)
        return self.vectorizer_.transform(texts)


class DenseTransformer(BaseEstimator, TransformerMixin):
    """Convert sparse matrices to dense arrays only for estimators that require dense input."""

    def fit(self, X: Any, y: Any = None):
        return self

    def transform(self, X: Any) -> np.ndarray:
        if sparse.issparse(X):
            return X.toarray()
        return np.asarray(X)


def build_mixed_preprocessor(
    detection: ColumnDetectionResult,
    *,
    text_mode: Literal["embeddings", "tfidf"] = "embeddings",
    embedding_model: str = DEFAULT_EMBEDDING_MODEL,
    embedding_batch_size: int = 32,
    max_text_length: int = 512,
    max_tfidf_features: int = 300,
) -> ColumnTransformer:
    """
    Build a ColumnTransformer from ColumnDetectionResult.
    Identifier columns are excluded via remainder='drop'.
    """
    num_cols = [c for c, t in detection.column_types.items() if t == "numerical"]
    cat_cols = [c for c, t in detection.column_types.items() if t == "categorical"]
    bool_cols = [c for c, t in detection.column_types.items() if t == "boolean"]
    dt_cols = [c for c, t in detection.column_types.items() if t == "datetime"]
    text_cols = [c for c, t in detection.column_types.items() if t == "text"]

    transformers: list[tuple[str, Any, list[str]]] = []

    if num_cols:
        num_pipe = Pipeline(
            steps=[
                ("coerce", SafeNumericCoercer()),
                ("imputer", SimpleImputer(strategy="median")),
                ("scaler", StandardScaler()),
            ]
        )
        transformers.append(("num", num_pipe, num_cols))

    if cat_cols:
        cat_pipe = Pipeline(
            steps=[
                ("coerce", SafeCategoricalCoercer()),
                (
                    "onehot",
                    OneHotEncoder(
                        handle_unknown="infrequent_if_exist",
                        max_categories=50,
                        sparse_output=True,
                    ),
                ),
            ]
        )
        transformers.append(("cat", cat_pipe, cat_cols))

    if bool_cols:
        bool_pipe = Pipeline(
            steps=[
                ("normalize", BooleanNormalizer()),
                ("imputer", SimpleImputer(strategy="most_frequent")),
            ]
        )
        transformers.append(("bool", bool_pipe, bool_cols))

    if dt_cols:
        dt_pipe = Pipeline(
            steps=[
                ("extract", DatetimeFeatureExtractor()),
                ("imputer", SimpleImputer(strategy="median")),
                ("scaler", StandardScaler()),
            ]
        )
        transformers.append(("dt", dt_pipe, dt_cols))

    if text_cols:
        if text_mode == "tfidf":
            for idx, col in enumerate(text_cols):
                transformers.append(
                    (f"tfidf_{idx}", SingleColumnTfidf(max_features=max_tfidf_features), [col])
                )
        else:
            transformers.append(
                (
                    "text_embed",
                    SentenceEmbeddingTransformer(
                        model_name=embedding_model,
                        batch_size=embedding_batch_size,
                        max_text_length=max_text_length,
                    ),
                    text_cols,
                )
            )

    return ColumnTransformer(
        transformers=transformers,
        remainder="drop",
        sparse_threshold=0.3,
    )


def make_model_pipeline(
    preprocessor: ColumnTransformer,
    model: Any,
    *,
    requires_dense: bool = False,
) -> Pipeline:
    steps: list[tuple[str, Any]] = [("pre", preprocessor)]
    if requires_dense:
        steps.append(("to_dense", DenseTransformer()))
    steps.append(("model", model))
    return Pipeline(steps=steps)
