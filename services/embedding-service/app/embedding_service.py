import math
import threading
import time
from typing import Literal

import numpy as np
from fastapi import HTTPException, status

from app.config import get_settings
from app.model_manager import ModelManager
from app.schemas import RerankCandidate, RerankItemResult

_INFERENCE_SEMAPHORE: threading.Semaphore | None = None
_SEMAPHORE_LOCK = threading.Lock()


def _get_inference_semaphore(limit: int) -> threading.Semaphore:
    global _INFERENCE_SEMAPHORE
    with _SEMAPHORE_LOCK:
        if _INFERENCE_SEMAPHORE is None:
            _INFERENCE_SEMAPHORE = threading.Semaphore(max(1, limit))
        return _INFERENCE_SEMAPHORE


class EmbeddingEngine:
    def __init__(self, manager: ModelManager) -> None:
        self.manager = manager
        self.settings = get_settings()

    def encode_texts(
        self,
        texts: list[str],
        task: Literal["document", "query"] = "document",
    ) -> tuple[list[list[float]], float]:
        if not self.manager.embed_loaded or self.manager.embed_model is None:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "code": "EMBEDDING_MODEL_NOT_READY",
                    "message": self.manager.embed_load_error
                    or "BGE-M3 embedding model is still initializing.",
                },
            )

        if len(texts) > self.settings.max_batch_texts:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={
                    "code": "BATCH_TOO_LARGE",
                    "message": f"Batch exceeds maximum allowed size of {self.settings.max_batch_texts} texts.",
                },
            )

        for idx, t in enumerate(texts):
            if len(t) > self.settings.max_text_chars:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail={
                        "code": "TEXT_TOO_LONG",
                        "message": f"Text at index {idx} exceeds {self.settings.max_text_chars} characters.",
                    },
                )

        # BGE-M3 official SentenceTransformers usage does NOT require query/passage prefixes;
        # `task` is preserved for observability and caller contract clarity.
        _ = task
        sem = _get_inference_semaphore(self.settings.max_concurrent_inferences)
        acquired = sem.acquire(timeout=min(30.0, self.settings.request_timeout_seconds))
        if not acquired:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail={
                    "code": "INFERENCE_CAPACITY_EXCEEDED",
                    "message": "Embedding service is busy; retry shortly.",
                },
            )
        try:
            t0 = time.perf_counter()
            raw = self.manager.embed_model.encode(
                texts,
                batch_size=self.settings.embedding_batch_size,
                normalize_embeddings=self.settings.embedding_normalize,
                show_progress_bar=False,
                convert_to_numpy=True,
            )
        finally:
            sem.release()
        arr = np.asarray(raw, dtype=np.float32)
        if arr.ndim == 1:
            arr = arr.reshape(1, -1)

        if arr.shape[0] != len(texts) or arr.shape[1] != self.settings.embedding_dimension:
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={
                    "code": "INVALID_EMBEDDING_SHAPE",
                    "message": f"Expected shape ({len(texts)}, {self.settings.embedding_dimension}), got {arr.shape}.",
                },
            )

        if not np.all(np.isfinite(arr)):
            raise HTTPException(
                status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                detail={
                    "code": "NON_FINITE_EMBEDDING",
                    "message": "Embedding inference produced non-finite values.",
                },
            )

        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        vectors: list[list[float]] = [row.tolist() for row in arr]
        return vectors, latency_ms

    def rerank(
        self,
        query: str,
        candidates: list[RerankCandidate],
        top_k: int,
    ) -> tuple[list[RerankItemResult], bool, float]:
        if len(candidates) > self.settings.reranker_max_candidates:
            candidates = candidates[: self.settings.reranker_max_candidates]

        if not self.settings.reranker_enabled:
            return [], False, 0.0

        ready = self.manager.ensure_reranker_loaded()
        if not ready or self.manager.rerank_model is None:
            return [], False, 0.0

        sem = _get_inference_semaphore(self.settings.max_concurrent_inferences)
        acquired = sem.acquire(timeout=min(20.0, self.settings.request_timeout_seconds))
        if not acquired:
            return [], False, 0.0
        try:
            t0 = time.perf_counter()
            pairs = [(query, c.text) for c in candidates]
            raw_scores = self.manager.rerank_model.predict(pairs, show_progress_bar=False)
        finally:
            sem.release()
        scores = [float(s) for s in np.asarray(raw_scores, dtype=np.float32).reshape(-1)]

        scored = []
        for cand, sc in zip(candidates, scores):
            safe_sc = sc if math.isfinite(sc) else -1e9
            scored.append((cand.id, safe_sc))
        scored.sort(key=lambda item: item[1], reverse=True)

        results = [
            RerankItemResult(id=cid, score=round(score, 6), rank=idx + 1)
            for idx, (cid, score) in enumerate(scored[:top_k])
        ]
        latency_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return results, True, latency_ms
