# Inquire-X — BGE-M3 Embedding, Reranking & Extraction Service (`EMBEDDING_SERVICE.md`)

## 1. Overview

Location: `services/embedding-service/`

A standalone Python FastAPI microservice that loads **`BAAI/bge-m3`** once on startup and reuses the model instance across all embedding requests. It also provides optional cross-encoder reranking via **`BAAI/bge-reranker-v2-m3`** and structured PDF/DOCX/TXT document extraction.

## 2. Model Specifications

- **Embedding Model:** `BAAI/bge-m3`
- **Dense Vector Dimension:** `1024` (L2-normalized float32, validated for exact length and finiteness)
- **Languages:** Multilingual (English, Hindi/Devanagari, Hinglish, and 100+ languages — no query prefix required per official SentenceTransformers BGE-M3 usage)
- **Reranker Model:** `BAAI/bge-reranker-v2-m3` (configurable via `RERANKER_ENABLED` and `RERANKER_LAZY_LOAD`)
- **Device Configuration:** Configurable via `EMBEDDING_DEVICE` (`cpu`, `cuda`, or `auto`). If `cuda` is requested without an NVIDIA GPU, the service honestly falls back to `cpu` and reports `device: "cpu"` in `/v1/model-info`.

## 3. Internal HTTP API

All `/v1/embeddings`, `/v1/rerank`, and `/v1/extract` endpoints require `Authorization: Bearer <EMBEDDING_SERVICE_API_KEY>` (or `X-API-Key`) when `EMBEDDING_SERVICE_API_KEY` is configured, and enforce per-client sliding-window rate limiting.

### `GET /health`
Liveness check. Never loads or reloads models.
```json
{"status": "ok", "service": "inquire-x-embedding-service", "version": "1.0.0"}
```

### `GET /ready`
Readiness check. Returns `200` only after `BAAI/bge-m3` is loaded in memory (`503` while initializing).

### `GET /v1/model-info`
Returns loaded model name, revision, dimension (`1024`), device, load time seconds, reranker availability, and available extractors (`docling_available`, `pymupdf_available`, `python_docx_available`, `tesseract_available`).

### `POST /v1/embeddings`
Generates 1024-dimensional dense embeddings in batches (max 64 texts/request, max 16,000 chars/text).

Request:
```json
{
  "texts": [
    "What is the procedure for filing a civil suit?",
    "भारतीय अनुबंध अधिनियम के अंतर्गत अनुबंध क्या है?"
  ],
  "task": "document"
}
```
Response:
```json
{
  "model": "BAAI/bge-m3",
  "model_revision": "main",
  "dimension": 1024,
  "task": "document",
  "count": 2,
  "latency_ms": 142.5,
  "embeddings": [[...1024 floats...], [...1024 floats...]]
}
```

### `POST /v1/rerank`
Scores `(query, candidate)` pairs with `BAAI/bge-reranker-v2-m3` (up to 30 candidates). If disabled or unavailable, returns `{"reranked": false, "results": []}` so the NestJS backend falls back transparently to RRF rankings.

### `POST /v1/extract`
Multipart file upload (`file`, `ocr_enabled`) returning page-by-page structured text, detected legal headings, Markdown tables, OCR page list, OCR confidence, and low-quality page warnings.

## 4. Running & Testing Locally

```powershell
py -3.13 -m venv services\embedding-service\.venv
services\embedding-service\.venv\Scripts\python.exe -m pip install -r services\embedding-service\requirements.txt
$env:EMBEDDING_SERVICE_API_KEY="dev-secret"
services\embedding-service\.venv\Scripts\uvicorn.exe app.main:app --app-dir services\embedding-service --host 127.0.0.1 --port 8001
```

Pytest suite:
```powershell
services\embedding-service\.venv\Scripts\pytest.exe services\embedding-service\tests\test_service.py -v
```
