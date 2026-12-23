from fastapi import APIRouter, Depends

from app.config import get_settings
from app.embedding_service import EmbeddingEngine
from app.model_manager import get_model_manager
from app.schemas import (
    EmbeddingRequest,
    EmbeddingResponse,
    RerankRequest,
    RerankResponse,
)
from app.security import verify_internal_auth

router = APIRouter(prefix="/v1", tags=["embeddings"], dependencies=[Depends(verify_internal_auth)])


@router.post("/embeddings", response_model=EmbeddingResponse)
def create_embeddings(payload: EmbeddingRequest) -> EmbeddingResponse:
    settings = get_settings()
    manager = get_model_manager()
    engine = EmbeddingEngine(manager)

    vectors, latency_ms = engine.encode_texts(payload.texts, task=payload.task)
    return EmbeddingResponse(
        model=settings.embedding_model,
        model_revision=manager.resolved_revision,
        dimension=settings.embedding_dimension,
        task=payload.task,
        count=len(vectors),
        latency_ms=latency_ms,
        embeddings=vectors,
    )


@router.post("/rerank", response_model=RerankResponse)
def rerank_candidates(payload: RerankRequest) -> RerankResponse:
    settings = get_settings()
    manager = get_model_manager()
    engine = EmbeddingEngine(manager)

    results, reranked, latency_ms = engine.rerank(
        query=payload.query,
        candidates=payload.candidates,
        top_k=payload.top_k,
    )
    return RerankResponse(
        model=settings.reranker_model,
        reranked=reranked,
        latency_ms=latency_ms,
        results=results,
    )
