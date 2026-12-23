import logging
import os
import threading
import time
from typing import Optional

import torch

from app.config import Settings, get_settings

logger = logging.getLogger("inquirex.model_manager")


def resolve_device(requested: str) -> str:
    req = (requested or "cpu").strip().lower()
    if req == "auto":
        return "cuda" if torch.cuda.is_available() else "cpu"
    if req == "cuda" and not torch.cuda.is_available():
        logger.warning("CUDA requested but no GPU detected; falling back honestly to CPU.")
        return "cpu"
    return req


class ModelManager:
    """
    Singleton lifecycle manager for BGE-M3 and optional BGE-Reranker-v2-M3.
    Models are loaded once and reused across all requests — never reloaded per request.
    """

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.device = resolve_device(settings.embedding_device)
        self._lock = threading.Lock()
        self._rerank_lock = threading.Lock()

        self.embed_model = None
        self.embed_loaded = False
        self.embed_load_error: Optional[str] = None
        self.embed_load_seconds: Optional[float] = None
        self.resolved_revision: str = settings.embedding_model_revision or "main"

        self.rerank_model = None
        self.rerank_loaded = False
        self.rerank_load_error: Optional[str] = None
        self.rerank_load_seconds: Optional[float] = None

    def load_embedding_model(self) -> None:
        with self._lock:
            if self.embed_loaded and self.embed_model is not None:
                return
            t0 = time.perf_counter()
            try:
                from sentence_transformers import SentenceTransformer

                if self.settings.model_cache_dir:
                    os.environ.setdefault("HF_HOME", self.settings.model_cache_dir)

                kwargs: dict = {
                    "device": self.device,
                    "trust_remote_code": False,
                }
                if self.settings.embedding_model_revision:
                    kwargs["revision"] = self.settings.embedding_model_revision
                if self.settings.model_cache_dir:
                    kwargs["cache_folder"] = self.settings.model_cache_dir

                logger.info(
                    "Loading embedding model %s on device=%s ...",
                    self.settings.embedding_model,
                    self.device,
                )
                model = SentenceTransformer(self.settings.embedding_model, **kwargs)
                model.max_seq_length = min(
                    self.settings.embedding_max_length,
                    getattr(model, "max_seq_length", 8192) or 8192,
                )

                dim = model.get_sentence_embedding_dimension()
                if dim != self.settings.embedding_dimension:
                    raise RuntimeError(
                        f"Loaded model dimension {dim} != expected {self.settings.embedding_dimension}"
                    )

                self.embed_model = model
                self.embed_loaded = True
                self.embed_load_error = None
                self.embed_load_seconds = round(time.perf_counter() - t0, 3)
                logger.info(
                    "Loaded %s (dim=%d, device=%s) in %.2fs",
                    self.settings.embedding_model,
                    dim,
                    self.device,
                    self.embed_load_seconds,
                )
            except Exception as exc:
                self.embed_loaded = False
                self.embed_load_error = str(exc)
                logger.exception("Failed to load embedding model %s", self.settings.embedding_model)
                raise

    def ensure_reranker_loaded(self) -> bool:
        if not self.settings.reranker_enabled:
            return False
        if self.rerank_loaded and self.rerank_model is not None:
            return True

        with self._rerank_lock:
            if self.rerank_loaded and self.rerank_model is not None:
                return True
            t0 = time.perf_counter()
            try:
                from sentence_transformers import CrossEncoder

                logger.info(
                    "Loading reranker model %s on device=%s ...",
                    self.settings.reranker_model,
                    self.device,
                )
                self.rerank_model = CrossEncoder(
                    self.settings.reranker_model,
                    device=self.device,
                    max_length=1024,
                )
                self.rerank_loaded = True
                self.rerank_load_error = None
                self.rerank_load_seconds = round(time.perf_counter() - t0, 3)
                logger.info(
                    "Loaded reranker %s in %.2fs",
                    self.settings.reranker_model,
                    self.rerank_load_seconds,
                )
                return True
            except Exception as exc:
                self.rerank_loaded = False
                self.rerank_load_error = str(exc)
                logger.warning("Reranker unavailable (%s); callers may fall back to RRF.", exc)
                return False


_MANAGER: Optional[ModelManager] = None


def get_model_manager() -> ModelManager:
    global _MANAGER
    if _MANAGER is None:
        _MANAGER = ModelManager(get_settings())
    return _MANAGER
