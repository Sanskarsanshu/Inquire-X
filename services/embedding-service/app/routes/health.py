from fastapi import APIRouter, HTTPException, status

from app.config import get_settings
from app.extraction_service import (
    is_docling_available,
    is_pymupdf_available,
    is_python_docx_available,
    is_tesseract_available,
)
from app.model_manager import get_model_manager
from app.schemas import ModelInfoResponse

router = APIRouter(tags=["health"])


@router.get("/health")
def health() -> dict:
    """Liveness check — never loads or reloads the model."""
    settings = get_settings()
    return {
        "status": "ok",
        "service": settings.service_name,
        "version": settings.service_version,
    }


@router.get("/ready")
def ready() -> dict:
    """Readiness check — returns 200 only once BGE-M3 is loaded in memory."""
    manager = get_model_manager()
    if not manager.embed_loaded:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "status": "initializing",
                "embedding_loaded": False,
                "error": manager.embed_load_error,
            },
        )
    return {
        "status": "ready",
        "embedding_loaded": True,
        "model": manager.settings.embedding_model,
        "dimension": manager.settings.embedding_dimension,
        "device": manager.device,
        "reranker_loaded": manager.rerank_loaded,
    }


@router.get("/v1/model-info", response_model=ModelInfoResponse)
def model_info() -> ModelInfoResponse:
    settings = get_settings()
    manager = get_model_manager()
    return ModelInfoResponse(
        service=settings.service_name,
        version=settings.service_version,
        embedding_model=settings.embedding_model,
        embedding_revision=manager.resolved_revision,
        embedding_dimension=settings.embedding_dimension,
        device=manager.device,
        embedding_loaded=manager.embed_loaded,
        embedding_load_time_seconds=manager.embed_load_seconds,
        reranker_enabled=settings.reranker_enabled,
        reranker_model=settings.reranker_model,
        reranker_loaded=manager.rerank_loaded,
        reranker_load_time_seconds=manager.rerank_load_seconds,
        docling_available=is_docling_available(),
        pymupdf_available=is_pymupdf_available(),
        python_docx_available=is_python_docx_available(),
        tesseract_available=is_tesseract_available(),
    )
