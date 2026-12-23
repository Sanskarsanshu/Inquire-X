# Inquire-X BGE-M3 Embedding, Reranking & Extraction Service

Internal FastAPI service powering multilingual dense embeddings (`BAAI/bge-m3`, 1024 dimensions), optional cross-encoder reranking (`BAAI/bge-reranker-v2-m3`), and structured PDF/DOCX/TXT extraction (PyMuPDF, python-docx, optional Docling & Tesseract OCR).

## Endpoints

- `GET /health` — Liveness probe (never loads/reloads models)
- `GET /ready` — Readiness probe (`200` only when `BAAI/bge-m3` is loaded)
- `GET /v1/model-info` — Model metadata, dimensions, load times, and extractor availability
- `POST /v1/embeddings` — Batch 1024-dim dense embeddings (`task: "document" | "query"`), protected by `Authorization: Bearer <EMBEDDING_SERVICE_API_KEY>`
- `POST /v1/rerank` — Cross-encoder reranking (`BAAI/bge-reranker-v2-m3`), protected by internal auth
- `POST /v1/extract` — Structured page/heading/table/OCR extraction for PDF/DOCX/TXT, protected by internal auth

## Local Development

```powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
$env:EMBEDDING_SERVICE_API_KEY="dev-internal-key"
.\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8001
```
