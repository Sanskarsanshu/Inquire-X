import os
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status

from app.config import get_settings
from app.extraction_service import extract_document
from app.schemas import ExtractionResponse
from app.security import verify_internal_auth

router = APIRouter(prefix="/v1", tags=["extraction"], dependencies=[Depends(verify_internal_auth)])


def _infer_kind(data: bytes, filename: str) -> Literal["PDF", "DOCX", "TXT"]:
    ext = os.path.splitext(filename or "")[1].lower()
    if data[:5] == b"%PDF-" or ext == ".pdf":
        if data[:5] != b"%PDF-":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "INVALID_FILE_SIGNATURE", "message": "Invalid PDF signature."},
            )
        return "PDF"
    if ext == ".docx":
        if data[:4] != b"PK\x03\x04":
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "INVALID_FILE_SIGNATURE", "message": "Invalid DOCX archive."},
            )
        return "DOCX"
    if ext == ".txt":
        if b"\x00" in data[:4096]:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "INVALID_FILE_SIGNATURE", "message": "Binary bytes in TXT file."},
            )
        return "TXT"
    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail={"code": "UNSUPPORTED_FILE_TYPE", "message": "Only PDF, DOCX, and TXT are supported."},
    )


@router.post("/extract", response_model=ExtractionResponse)
async def extract_uploaded_file(
    file: UploadFile = File(...),
    ocr_enabled: bool = Form(default=True),
) -> ExtractionResponse:
    settings = get_settings()
    data = await file.read()
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "EMPTY_FILE", "message": "Uploaded file is empty."},
        )
    if len(data) > settings.max_extract_bytes:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail={"code": "FILE_TOO_LARGE", "message": "File exceeds extraction size limit."},
        )

    safe_name = os.path.basename(file.filename or "document")[:180]
    kind = _infer_kind(data, safe_name)
    try:
        return extract_document(data, safe_name, kind, ocr_enabled=ocr_enabled)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={
                "code": "EXTRACTION_FAILED",
                "message": f"Unable to extract structured text ({type(exc).__name__}).",
            },
        )
