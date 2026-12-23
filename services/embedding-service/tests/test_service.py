import math
import os
import pytest
from fastapi.testclient import TestClient

os.environ.setdefault("EMBEDDING_SERVICE_API_KEY", "test-internal-secret-key")
os.environ.setdefault("LOAD_MODEL_ON_STARTUP", "true")
os.environ.setdefault("RERANKER_ENABLED", "false")

from app.config import get_settings
from app.main import create_app


@pytest.fixture(scope="module")
def client():
    get_settings.cache_clear()
    app = create_app()
    with TestClient(app) as c:
        yield c


def auth_headers():
    return {"Authorization": f"Bearer {os.environ['EMBEDDING_SERVICE_API_KEY']}"}


def test_health_and_readiness(client: TestClient):
    h = client.get("/health")
    assert h.status_code == 200
    assert h.json()["status"] == "ok"

    r = client.get("/ready")
    assert r.status_code == 200
    body = r.json()
    assert body["embedding_loaded"] is True
    assert body["dimension"] == 1024
    assert body["model"] == "BAAI/bge-m3"

    info = client.get("/v1/model-info")
    assert info.status_code == 200
    assert info.json()["embedding_dimension"] == 1024
    assert info.json()["pymupdf_available"] is True
    assert info.json()["python_docx_available"] is True


def test_authentication_enforced(client: TestClient):
    no_auth = client.post("/v1/embeddings", json={"texts": ["hello"], "task": "query"})
    assert no_auth.status_code == 401

    wrong_auth = client.post(
        "/v1/embeddings",
        headers={"Authorization": "Bearer wrong-token"},
        json={"texts": ["hello"], "task": "query"},
    )
    assert wrong_auth.status_code == 401


def test_multilingual_bge_m3_batch_embeddings(client: TestClient):
    res = client.post(
        "/v1/embeddings",
        headers=auth_headers(),
        json={
            "texts": [
                "What is the procedure for filing a civil suit under CPC?",
                "भारतीय अनुबंध अधिनियम के अंतर्गत अनुबंध क्या है?",
                "Security deposit refund timeline under Model Tenancy Act 2021.",
            ],
            "task": "document",
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["model"] == "BAAI/bge-m3"
    assert data["dimension"] == 1024
    assert data["count"] == 3
    assert len(data["embeddings"]) == 3
    for vec in data["embeddings"]:
        assert len(vec) == 1024
        assert all(math.isfinite(v) for v in vec)
        norm = math.sqrt(sum(v * v for v in vec))
        assert 0.98 <= norm <= 1.02


def test_validation_rejects_empty_and_oversized(client: TestClient):
    empty = client.post(
        "/v1/embeddings",
        headers=auth_headers(),
        json={"texts": [], "task": "query"},
    )
    assert empty.status_code == 422

    blank = client.post(
        "/v1/embeddings",
        headers=auth_headers(),
        json={"texts": ["   "], "task": "query"},
    )
    assert blank.status_code == 422

    oversized = client.post(
        "/v1/embeddings",
        headers=auth_headers(),
        json={"texts": ["x" * 20000], "task": "document"},
    )
    assert oversized.status_code == 400


def test_extract_txt_and_reject_spoofed_pdf(client: TestClient):
    ok = client.post(
        "/v1/extract",
        headers=auth_headers(),
        files={"file": ("tenancy.txt", b"SECTION 10\nSecurity deposit limit is two months rent.", "text/plain")},
    )
    assert ok.status_code == 200
    body = ok.json()
    assert body["detected_kind"] == "TXT"
    assert body["extracted_char_count"] > 20
    assert "SECTION 10" in body["pages"][0]["headings"]

    bad = client.post(
        "/v1/extract",
        headers=auth_headers(),
        files={"file": ("spoof.pdf", b"NOT_A_PDF", "application/pdf")},
    )
    assert bad.status_code == 400


def test_production_auth_fails_closed_when_key_missing(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("EMBEDDING_SERVICE_API_KEY", "")
    monkeypatch.setenv("LOAD_MODEL_ON_STARTUP", "false")
    get_settings.cache_clear()
    try:
        prod_app = create_app()
        with TestClient(prod_app) as prod_client:
            res = prod_client.post("/v1/embeddings", json={"texts": ["test"], "task": "query"})
            assert res.status_code == 503
            assert res.json()["detail"]["code"] == "SERVICE_AUTH_MISCONFIGURED"
    finally:
        monkeypatch.setenv("ENVIRONMENT", "development")
        monkeypatch.setenv("EMBEDDING_SERVICE_API_KEY", "test-internal-secret-key")
        monkeypatch.setenv("LOAD_MODEL_ON_STARTUP", "true")
        get_settings.cache_clear()
