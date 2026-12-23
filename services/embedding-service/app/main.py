import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.model_manager import get_model_manager
from app.routes import embeddings, extract, health

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger("inquirex.embedding_service")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    settings = get_settings()
    if settings.environment.strip().lower() == "production" and not settings.embedding_service_api_key.strip():
        logger.error(
            "ENVIRONMENT=production without EMBEDDING_SERVICE_API_KEY — internal endpoints will fail closed (HTTP 503)."
        )
    manager = get_model_manager()
    if settings.load_model_on_startup:
        manager.load_embedding_model()
        if settings.reranker_enabled and not settings.reranker_lazy_load:
            manager.ensure_reranker_loaded()
    yield


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="Inquire-X BGE-M3 Embedding, Reranking & Extraction Service",
        version=settings.service_version,
        docs_url="/docs" if settings.environment.lower() != "production" else None,
        redoc_url=None,
        lifespan=lifespan,
    )

    @app.middleware("http")
    async def request_timeout_middleware(request: Request, call_next):
        try:
            return await asyncio.wait_for(
                call_next(request),
                timeout=settings.request_timeout_seconds,
            )
        except asyncio.TimeoutError:
            return JSONResponse(
                status_code=504,
                content={
                    "error": {
                        "code": "REQUEST_TIMEOUT",
                        "message": "Embedding service request timed out.",
                    }
                },
            )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, exc: Exception):
        logger.error("Unhandled error in embedding service: %s", type(exc).__name__)
        return JSONResponse(
            status_code=500,
            content={
                "error": {
                    "code": "INTERNAL_SERVICE_ERROR",
                    "message": "Embedding service encountered an unexpected error.",
                }
            },
        )

    app.include_router(health.router)
    app.include_router(embeddings.router)
    app.include_router(extract.router)
    return app


app = create_app()
