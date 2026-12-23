from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator


class EmbeddingRequest(BaseModel):
    texts: list[str] = Field(..., min_length=1, max_length=64)
    task: Literal["document", "query"] = "document"

    @field_validator("texts")
    @classmethod
    def validate_texts(cls, values: list[str]) -> list[str]:
        cleaned: list[str] = []
        for idx, item in enumerate(values):
            if not isinstance(item, str):
                raise ValueError(f"Item at index {idx} must be a string.")
            stripped = item.strip()
            if not stripped:
                raise ValueError(f"Text at index {idx} cannot be empty.")
            cleaned.append(stripped)
        return cleaned


class EmbeddingResponse(BaseModel):
    model: str
    model_revision: str
    dimension: int
    task: Literal["document", "query"]
    count: int
    latency_ms: float
    embeddings: list[list[float]]


class RerankCandidate(BaseModel):
    id: str = Field(..., min_length=1, max_length=128)
    text: str = Field(..., min_length=1, max_length=16000)


class RerankRequest(BaseModel):
    query: str = Field(..., min_length=1, max_length=4000)
    candidates: list[RerankCandidate] = Field(..., min_length=1, max_length=50)
    top_k: int = Field(default=8, ge=1, le=50)


class RerankItemResult(BaseModel):
    id: str
    score: float
    rank: int


class RerankResponse(BaseModel):
    model: str
    reranked: bool
    latency_ms: float
    results: list[RerankItemResult]


class ExtractedTable(BaseModel):
    page_number: int
    headers: list[str]
    rows: list[list[str]]
    markdown: str


class ExtractedPage(BaseModel):
    page_number: int
    text: str
    headings: list[str]
    tables: list[ExtractedTable]
    used_ocr: bool = False
    ocr_confidence: Optional[float] = None
    low_quality_warning: Optional[str] = None


class ExtractionResponse(BaseModel):
    file_name: str
    detected_kind: Literal["PDF", "DOCX", "TXT"]
    extraction_method: str
    page_count: int
    extracted_char_count: int
    used_ocr: bool
    ocr_pages: list[int]
    low_quality_pages: list[int]
    latency_ms: float
    pages: list[ExtractedPage]


class ModelInfoResponse(BaseModel):
    service: str
    version: str
    embedding_model: str
    embedding_revision: str
    embedding_dimension: int
    device: str
    embedding_loaded: bool
    embedding_load_time_seconds: Optional[float]
    reranker_enabled: bool
    reranker_model: str
    reranker_loaded: bool
    reranker_load_time_seconds: Optional[float]
    docling_available: bool
    pymupdf_available: bool
    python_docx_available: bool
    tesseract_available: bool
