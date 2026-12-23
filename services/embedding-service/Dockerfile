FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HOME=/var/cache/huggingface \
    EMBEDDING_MODEL=BAAI/bge-m3 \
    EMBEDDING_DIMENSION=1024 \
    EMBEDDING_DEVICE=cpu \
    PORT=8001

RUN apt-get update && apt-get install -y --no-install-recommends \
    tesseract-ocr \
    tesseract-ocr-eng \
    tesseract-ocr-hin \
    libgl1 \
    libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY requirements.txt .
# Install lean CPU-only PyTorch wheel first (~2.2 GB smaller than CUDA wheels on Render CPU)
RUN pip install --no-cache-dir --index-url https://download.pytorch.org/whl/cpu "torch>=2.5.0" && \
    pip install --no-cache-dir -r requirements.txt && \
    pip install --no-cache-dir pytesseract pillow

COPY app ./app

RUN mkdir -p /var/cache/huggingface && useradd -m appuser && chown -R appuser:appuser /app /var/cache/huggingface
USER appuser

EXPOSE 8001

HEALTHCHECK --interval=30s --timeout=5s --start-period=120s --retries=3 \
  CMD python -c "import os, urllib.request; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"PORT\", \"8001\")}/health', timeout=3)"

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8001} --workers 1"]
