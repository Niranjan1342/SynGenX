from __future__ import annotations

import hashlib
import importlib.metadata as importlib_meta
import threading
from collections import OrderedDict
from typing import Iterable

import numpy as np

DEFAULT_EMBEDDING_MODEL = "sentence-transformers/all-MiniLM-L6-v2"
DEFAULT_EMBEDDING_DIM = 384

_MODEL_LOCK = threading.RLock()
_LOADED_MODELS: dict[str, object] = {}

_CACHE_LOCK = threading.RLock()
_TEXT_EMBED_CACHE: OrderedDict[str, np.ndarray] = OrderedDict()
_MAX_CACHE_ENTRIES = 50_000


def get_sentence_transformers_version() -> str:
    try:
        return importlib_meta.version("sentence-transformers")
    except Exception:
        return "unknown"


def get_embedding_model(model_name: str = DEFAULT_EMBEDDING_MODEL):
    """
    Lazily load and cache a SentenceTransformer model locally.
    Raises RuntimeError with a clear message if loading fails (never returns dummy vectors).
    """
    with _MODEL_LOCK:
        if model_name in _LOADED_MODELS:
            return _LOADED_MODELS[model_name]
        try:
            from sentence_transformers import SentenceTransformer

            try:
                model = SentenceTransformer(model_name, local_files_only=True)
            except Exception:
                model = SentenceTransformer(model_name)
        except Exception as exc:
            raise RuntimeError(
                f"Failed to load SentenceTransformer model '{model_name}': {exc}"
            ) from exc
        _LOADED_MODELS[model_name] = model
        return model


def clear_embedding_cache() -> None:
    with _CACHE_LOCK:
        _TEXT_EMBED_CACHE.clear()


def get_embedding_cache_size() -> int:
    with _CACHE_LOCK:
        return len(_TEXT_EMBED_CACHE)


def _normalize_text(val: object, max_text_length: int) -> str:
    if val is None:
        return ""
    if isinstance(val, float) and np.isnan(val):
        return ""
    s = str(val).strip()
    if s.lower() in ("nan", "none", "null"):
        return ""
    if len(s) > max_text_length:
        return s[:max_text_length]
    return s


def _cache_key(model_name: str, max_text_length: int, text: str) -> str:
    digest = hashlib.sha256(text.encode("utf-8")).hexdigest()
    return f"{model_name}:{max_text_length}:{digest}"


def encode_texts(
    texts: Iterable[object],
    *,
    model_name: str = DEFAULT_EMBEDDING_MODEL,
    batch_size: int = 32,
    max_text_length: int = 512,
) -> np.ndarray:
    """
    Encode a sequence of texts into a (N, D) float32 numpy array using SentenceTransformer,
    with per-text LRU caching, batching, and deterministic zero vectors for empty/null strings.
    """
    normalized = [_normalize_text(t, max_text_length) for t in texts]
    n = len(normalized)
    if n == 0:
        return np.zeros((0, DEFAULT_EMBEDDING_DIM), dtype=np.float32)

    model = get_embedding_model(model_name)
    dim_fn = getattr(model, "get_embedding_dimension", None) or getattr(model, "get_sentence_embedding_dimension", None)
    dim = int((dim_fn() if dim_fn else None) or DEFAULT_EMBEDDING_DIM)

    out = np.zeros((n, dim), dtype=np.float32)
    missing_indices: list[int] = []
    missing_texts: list[str] = []
    missing_keys: list[str] = []

    with _CACHE_LOCK:
        for idx, txt in enumerate(normalized):
            if txt == "":
                # Empty/missing text stays deterministic zero vector
                continue
            key = _cache_key(model_name, max_text_length, txt)
            cached = _TEXT_EMBED_CACHE.get(key)
            if cached is not None and cached.shape == (dim,):
                _TEXT_EMBED_CACHE.move_to_end(key)
                out[idx] = cached
            else:
                missing_indices.append(idx)
                missing_texts.append(txt)
                missing_keys.append(key)

    if missing_texts:
        # Deduplicate within the batch to avoid encoding identical strings multiple times
        unique_map: dict[str, int] = {}
        unique_texts: list[str] = []
        for t in missing_texts:
            if t not in unique_map:
                unique_map[t] = len(unique_texts)
                unique_texts.append(t)

        encoded_unique = model.encode(
            unique_texts,
            batch_size=max(1, int(batch_size)),
            show_progress_bar=False,
            convert_to_numpy=True,
            normalize_embeddings=True,
        )
        encoded_unique = np.asarray(encoded_unique, dtype=np.float32)

        with _CACHE_LOCK:
            for idx, txt, key in zip(missing_indices, missing_texts, missing_keys):
                vec = encoded_unique[unique_map[txt]]
                out[idx] = vec
                _TEXT_EMBED_CACHE[key] = vec
                _TEXT_EMBED_CACHE.move_to_end(key)
                while len(_TEXT_EMBED_CACHE) > _MAX_CACHE_ENTRIES:
                    _TEXT_EMBED_CACHE.popitem(last=False)

    return out
