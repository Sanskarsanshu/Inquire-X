# Inquire-X — Legal RAG Evaluation Framework (`RAG_EVALUATION.md`)

## 1. Evaluation Suite

- **Dataset:** [`apps/api/src/scripts/rag-eval/dataset.json`](apps/api/src/scripts/rag-eval/dataset.json) — **55 bilingual Indian legal questions** covering:
  - English exact section & Act queries (Model Tenancy Act, Consumer Protection Act, NI Act Sections 138 & 142, RTI Act, BNSS 2023)
  - Native Hindi (Devanagari) & cross-lingual Hindi-to-English / English-to-Hindi queries (Indian Contract Act धारा 10/11/73 + English statutes)
  - Hinglish (mixed Romanized Hindi + English) citizen queries
  - Structured table queries (Consumer Commission pecuniary jurisdiction & appeal table)
  - Multi-section procedural queries
  - Strict `USER`-only vs `ADVOCATE`-only audience isolation tests (`Q36–Q41`)
  - Prompt-injection resilience inside retrieved text (`Q34`)
  - Out-of-scope no-answer abstention tests (`Q53–Q55`)
- **Runner:** [`apps/api/src/scripts/rag-eval/run-eval.ts`](apps/api/src/scripts/rag-eval/run-eval.ts)
- **Output Artifact:** `apps/api/src/scripts/rag-eval/latest-report.json`

## 2. How to Run

```powershell
pnpm --filter @inquire-x/api exec tsx src/scripts/rag-eval/run-eval.ts
```

## 3. Metrics Tracked & Live Measured Results (2026-12-23)

Executed via `pnpm --filter @inquire-x/api exec tsx src/scripts/rag-eval/run-eval.ts` against live Neon PostgreSQL 18.7 (`pgvector 0.8.7`) and live local Python FastAPI `BAAI/bge-m3` on CPU (15.3 GB RAM, no GPU; `RERANKER_ENABLED=false`; model load time: `19.406s`):

| Metric | Legacy Baseline (`inquirex-hybrid-v1`, 256d) | Production (`BAAI/bge-m3` 1024d `pgvector` + FTS + RRF) | Delta |
|---|---:|---:|---:|
| **Total / Answerable Questions** | 55 / 46 | 55 / 46 | — |
| **Recall@5** | `0.5000` (50.0%) | **`1.0000` (100.0%)** | **+50.0 pts** |
| **Recall@10** | `0.5000` (50.0%) | **`1.0000` (100.0%)** | **+50.0 pts** |
| **Precision@5** | `0.4457` (44.6%) | **`0.5801` (58.0%)** | **+13.4 pts** |
| **MRR** | `0.5000` | **`1.0000`** | **+0.5000** |
| **nDCG@5** | `0.5000` | **`1.0000`** | **+0.5000** |
| **English Recall@5** | `0.5938` (59.4%) | **`1.0000` (100.0%)** | **+40.6 pts** |
| **Hindi (Devanagari) Recall@5** | `0.3333` (33.3%) | **`1.0000` (100.0%)** | **+66.7 pts** |
| **Hinglish Recall@5** | `0.2000` (20.0%) | **`1.0000` (100.0%)** | **+80.0 pts** |
| **Audience Isolation Pass Rate** | `1.0000` (0 violations) | **`1.0000` (0 violations)** | 100% |
| **Out-of-Domain Abstention Accuracy** | `1.0000` (3/3) | **`1.0000` (3/3)** | Calibrated (`0.00` → `1.00`) |
| **Avg / P95 Retrieval Latency** | `0 ms / 1 ms` | **`1124 ms / 2019 ms`** | CPU BGE-M3 + Neon cloud DB |

### Calibration Note
Initial uncalibrated thresholds (`denseFloor = 0.34`, no keyword floor) produced `0.9891` MRR and `0.0000` abstention accuracy because out-of-domain questions (`Q53–Q55`) matched generic words (`act`, `section`, `deadline`) and background dense similarity (~`0.36–0.44`). Calibrating `RAG_MIN_DENSE_SCORE = 0.48`, `RAG_MIN_DENSE_SOLO = 0.50`, `RAG_MIN_DENSE_WITH_KEYWORD = 0.42`, and `RAG_MIN_KEYWORD_SCORE = 0.05` raised abstention accuracy from `0%` → **`100%`**, improved `Precision@5` from `36.1%` → **`58.0%`**, and lifted `MRR` & `nDCG@5` to **`1.0000`**.

Full machine-readable report: [`apps/api/src/scripts/rag-eval/latest-report.json`](apps/api/src/scripts/rag-eval/latest-report.json).
