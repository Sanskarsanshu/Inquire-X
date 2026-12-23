from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    service_name: str = "inquire-x-embedding-service"
    service_version: str = "1.0.0"
    environment: str = "development"  # Set "production" on Render to enforce fail-closed auth
    host: str = "0.0.0.0"
    port: int = 8001

    # BGE-M3 Dense Multilingual Embedding Model
    embedding_model: str = "BAAI/bge-m3"
    embedding_model_revision: str = ""
    embedding_dimension: int = 1024
    embedding_device: str = "cpu"  # "cpu", "cuda", or "auto"
    embedding_batch_size: int = 16
    embedding_max_length: int = 8192
    embedding_normalize: bool = True

    # Optional BGE Reranker v2 M3
    reranker_enabled: bool = True
    reranker_model: str = "BAAI/bge-reranker-v2-m3"
    reranker_lazy_load: bool = True
    reranker_max_candidates: int = 30

    # Security & limits
    embedding_service_api_key: str = ""
    require_auth: bool = False  # Automatically enforced when environment == "production"
    max_concurrent_inferences: int = 2
    max_batch_texts: int = 64
    max_text_chars: int = 16000
    max_extract_bytes: int = 20 * 1024 * 1024  # 20 MB
    rate_limit_per_minute: int = 240
    rate_limit_max_clients: int = 2000
    request_timeout_seconds: float = 120.0
    model_cache_dir: str = ""
    load_model_on_startup: bool = True


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
