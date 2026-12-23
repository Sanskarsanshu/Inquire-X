import io
import logging
import os
import re
import shutil
import tempfile
import time
import unicodedata
from typing import Literal

from app.schemas import ExtractedPage, ExtractedTable, ExtractionResponse

logger = logging.getLogger("inquirex.extraction")

HEADING_RE = re.compile(
    r"^(?:#{1,4}\s+.+|(?:PART|CHAPTER|TITLE|SECTION|SEC\.|ARTICLE|ART\.|SCHEDULE|RULE|REGULATION|CLAUSE|ORDER|APPENDIX)\s+[0-9IVXLCDM]+[\w.:\-\s]{0,120})$",
    re.IGNORECASE,
)


def is_docling_available() -> bool:
    try:
        import docling  # noqa: F401
        return True
    except Exception:
        return False


def is_pymupdf_available() -> bool:
    try:
        import fitz  # noqa: F401
        return True
    except Exception:
        return False


def is_python_docx_available() -> bool:
    try:
        import docx  # noqa: F401
        return True
    except Exception:
        return False


def is_tesseract_available() -> bool:
    if not shutil.which("tesseract"):
        return False
    try:
        import pytesseract  # noqa: F401
        return True
    except Exception:
        return False


def _normalize_text(text: str) -> str:
    norm = unicodedata.normalize("NFC", text or "")
    norm = norm.replace("\r\n", "\n").replace("\r", "\n").replace("\x00", "")
    lines = [re.sub(r"[ \t]+", " ", line).strip() for line in norm.split("\n")]
    out = "\n".join(lines)
    out = re.sub(r"\n{3,}", "\n\n", out)
    return out.strip()


def _detect_headings(text: str) -> list[str]:
    headings: list[str] = []
    for line in text.split("\n"):
        s = line.strip()
        if not s or len(s) > 150:
            continue
        if HEADING_RE.match(s):
            headings.append(s.lstrip("# ").strip())
        elif (
            6 <= len(s) <= 90
            and s == s.upper()
            and sum(1 for c in s if c.isalpha()) >= 4
            and not s.endswith(".")
        ):
            headings.append(s)
    return headings[:40]


def _table_to_markdown(headers: list[str], rows: list[list[str]]) -> str:
    if not headers and not rows:
        return ""
    cols = headers if headers else [f"Col {i+1}" for i in range(len(rows[0]))]
    clean_cols = [c.replace("|", "/").replace("\n", " ").strip() for c in cols]
    lines = [
        "| " + " | ".join(clean_cols) + " |",
        "| " + " | ".join(["---"] * len(clean_cols)) + " |",
    ]
    for row in rows:
        padded = [
            (row[i] if i < len(row) else "").replace("|", "/").replace("\n", " ").strip()
            for i in range(len(clean_cols))
        ]
        lines.append("| " + " | ".join(padded) + " |")
    return "\n".join(lines)


def _strip_repeated_headers_footers(pages: list[ExtractedPage]) -> None:
    """Safely removes identical 1-line running headers/footers repeated on >=60% of pages (when >=4 pages)."""
    if len(pages) < 4:
        return
    first_lines: dict[str, int] = {}
    last_lines: dict[str, int] = {}
    for p in pages:
        ls = [l.strip() for l in p.text.split("\n") if l.strip()]
        if not ls:
            continue
        if len(ls[0]) <= 100:
            first_lines[ls[0]] = first_lines.get(ls[0], 0) + 1
        if len(ls[-1]) <= 100:
            last_lines[ls[-1]] = last_lines.get(ls[-1], 0) + 1

    threshold = max(3, int(len(pages) * 0.6))
    repeated_top = {k for k, v in first_lines.items() if v >= threshold and not HEADING_RE.match(k)}
    repeated_bot = {k for k, v in last_lines.items() if v >= threshold and not HEADING_RE.match(k)}
    if not repeated_top and not repeated_bot:
        return

    for p in pages:
        ls = p.text.split("\n")
        if ls and ls[0].strip() in repeated_top:
            ls = ls[1:]
        if ls and ls[-1].strip() in repeated_bot:
            ls = ls[:-1]
        p.text = "\n".join(ls).strip()


def _try_docling_extract(data: bytes, ext: str) -> list[ExtractedPage] | None:
    if not is_docling_available():
        return None
    try:
        from docling.document_converter import DocumentConverter

        with tempfile.NamedTemporaryFile(suffix=ext, delete=False) as tmp:
            tmp.write(data)
            tmp_path = tmp.name
        try:
            converter = DocumentConverter()
            result = converter.convert(tmp_path)
            md = _normalize_text(result.document.export_to_markdown() or "")
            if not md:
                return None
            return [
                ExtractedPage(
                    page_number=1,
                    text=md,
                    headings=_detect_headings(md),
                    tables=[],
                    used_ocr=False,
                )
            ]
        finally:
            try:
                os.unlink(tmp_path)
            except OSError:
                pass
    except Exception as exc:
        logger.warning("Docling extraction failed, falling back cleanly: %s", exc)
        return None


def extract_document(
    data: bytes,
    file_name: str,
    kind: Literal["PDF", "DOCX", "TXT"],
    ocr_enabled: bool = True,
) -> ExtractionResponse:
    t0 = time.perf_counter()

    if kind == "TXT":
        raw = _normalize_text(data.decode("utf-8", errors="replace").lstrip("\ufeff"))
        pages = (
            [
                ExtractedPage(
                    page_number=1,
                    text=raw,
                    headings=_detect_headings(raw),
                    tables=[],
                )
            ]
            if raw
            else []
        )
        return ExtractionResponse(
            file_name=file_name,
            detected_kind="TXT",
            extraction_method="TXT_UTF8_PYTHON",
            page_count=max(1, len(pages)),
            extracted_char_count=len(raw),
            used_ocr=False,
            ocr_pages=[],
            low_quality_pages=[],
            latency_ms=round((time.perf_counter() - t0) * 1000.0, 2),
            pages=pages,
        )

    if kind == "DOCX":
        docling_pages = _try_docling_extract(data, ".docx")
        if docling_pages:
            total_chars = sum(len(p.text) for p in docling_pages)
            return ExtractionResponse(
                file_name=file_name,
                detected_kind="DOCX",
                extraction_method="DOCLING_DOCX",
                page_count=len(docling_pages),
                extracted_char_count=total_chars,
                used_ocr=False,
                ocr_pages=[],
                low_quality_pages=[],
                latency_ms=round((time.perf_counter() - t0) * 1000.0, 2),
                pages=docling_pages,
            )

        import docx

        document = docx.Document(io.BytesIO(data))
        lines: list[str] = []
        headings: list[str] = []
        tables: list[ExtractedTable] = []

        for para in document.paragraphs:
            txt = para.text.strip()
            if not txt:
                continue
            style_name = (para.style.name or "").lower() if para.style else ""
            if "heading" in style_name or "title" in style_name:
                headings.append(txt[:160])
                lines.append(f"## {txt}")
            else:
                lines.append(txt)

        for tbl in document.tables:
            raw_rows = [
                [cell.text.strip() for cell in row.cells]
                for row in tbl.rows
            ]
            if not raw_rows:
                continue
            headers = raw_rows[0]
            body = raw_rows[1:] if len(raw_rows) > 1 else []
            md_tbl = _table_to_markdown(headers, body)
            if md_tbl:
                tables.append(
                    ExtractedTable(
                        page_number=1,
                        headers=headers,
                        rows=body,
                        markdown=md_tbl,
                    )
                )
                lines.append("\n" + md_tbl + "\n")

        full_text = _normalize_text("\n\n".join(lines))
        for h in _detect_headings(full_text):
            if h not in headings:
                headings.append(h)

        pages = (
            [
                ExtractedPage(
                    page_number=1,
                    text=full_text,
                    headings=headings[:40],
                    tables=tables,
                )
            ]
            if full_text
            else []
        )
        return ExtractionResponse(
            file_name=file_name,
            detected_kind="DOCX",
            extraction_method="PYTHON_DOCX",
            page_count=1,
            extracted_char_count=len(full_text),
            used_ocr=False,
            ocr_pages=[],
            low_quality_pages=[],
            latency_ms=round((time.perf_counter() - t0) * 1000.0, 2),
            pages=pages,
        )

    # PDF: PyMuPDF page-level extraction preserving exact page numbers, tables & scanned-page OCR fallback
    import fitz

    pdf = fitz.open(stream=data, filetype="pdf")
    pages: list[ExtractedPage] = []
    ocr_pages: list[int] = []
    low_quality_pages: list[int] = []
    tesseract_ready = ocr_enabled and is_tesseract_available()

    try:
        for idx in range(len(pdf)):
            page = pdf[idx]
            page_num = idx + 1
            raw_text = _normalize_text(page.get_text("text") or "")
            used_ocr = False
            ocr_conf: float | None = None
            warning: str | None = None

            # Preserve structured tables on page via PyMuPDF find_tables when present
            page_tables: list[ExtractedTable] = []
            try:
                tf = page.find_tables()
                for t in tf.tables or []:
                    extracted_rows = [
                        [(cell or "").strip() for cell in row]
                        for row in (t.extract() or [])
                    ]
                    if len(extracted_rows) >= 2:
                        hdrs = extracted_rows[0]
                        body = extracted_rows[1:]
                        md = _table_to_markdown(hdrs, body)
                        if md:
                            page_tables.append(
                                ExtractedTable(
                                    page_number=page_num,
                                    headers=hdrs,
                                    rows=body,
                                    markdown=md,
                                )
                            )
            except Exception:
                pass

            # Detect scanned / image-only pages (< 25 readable chars)
            if len(raw_text) < 25:
                if tesseract_ready:
                    try:
                        import pytesseract
                        from PIL import Image

                        pix = page.get_pixmap(dpi=220)
                        img = Image.open(io.BytesIO(pix.tobytes("png")))
                        ocr_data = pytesseract.image_to_data(
                            img, output_type=pytesseract.Output.DICT
                        )
                        confs = [
                            float(c)
                            for c in ocr_data.get("conf", [])
                            if str(c).lstrip("-").isdigit() and float(c) >= 0
                        ]
                        ocr_text = _normalize_text(pytesseract.image_to_string(img) or "")
                        if ocr_text:
                            raw_text = ocr_text
                            used_ocr = True
                            ocr_pages.append(page_num)
                            ocr_conf = round(sum(confs) / len(confs), 1) if confs else None
                            if ocr_conf is not None and ocr_conf < 60.0:
                                warning = f"Low OCR confidence ({ocr_conf}%)"
                                low_quality_pages.append(page_num)
                    except Exception as ocr_exc:
                        warning = f"OCR failed on page {page_num}: {type(ocr_exc).__name__}"
                        low_quality_pages.append(page_num)
                else:
                    warning = (
                        "Scanned or empty PDF page detected (<25 chars) and system Tesseract OCR is unavailable in this environment."
                    )
                    low_quality_pages.append(page_num)

            # Append structured markdown tables if present so row/column headings stay intact
            if page_tables and raw_text:
                table_section = "\n\n".join(t.markdown for t in page_tables)
                if table_section not in raw_text:
                    raw_text = f"{raw_text}\n\n{table_section}".strip()

            pages.append(
                ExtractedPage(
                    page_number=page_num,
                    text=raw_text,
                    headings=_detect_headings(raw_text),
                    tables=page_tables,
                    used_ocr=used_ocr,
                    ocr_confidence=ocr_conf,
                    low_quality_warning=warning,
                )
            )
    finally:
        pdf.close()

    _strip_repeated_headers_footers(pages)
    total_chars = sum(len(p.text) for p in pages)
    method = "PYMUPDF_OCR" if ocr_pages else "PYMUPDF"

    return ExtractionResponse(
        file_name=file_name,
        detected_kind="PDF",
        extraction_method=method,
        page_count=max(1, len(pages)),
        extracted_char_count=total_chars,
        used_ocr=len(ocr_pages) > 0,
        ocr_pages=ocr_pages,
        low_quality_pages=low_quality_pages,
        latency_ms=round((time.perf_counter() - t0) * 1000.0, 2),
        pages=pages,
    )
