import re
from app.ingestion.extractors.base import (
    ExtractedDocument,
    ExtractedSection,
    detect_file_type_by_content,
)
from app.ingestion.extractors.csv import extract_csv
from app.ingestion.extractors.docx import extract_docx
from app.ingestion.extractors.html import extract_html
from app.ingestion.extractors.image import extract_image
from app.ingestion.extractors.pdf import extract_pdf
from app.ingestion.extractors.pptx import extract_pptx
from app.ingestion.extractors.txt import extract_txt
from app.ingestion.extractors.xlsx import extract_xlsx


def _extract_binary_fallback(content: bytes, filename: str = "") -> ExtractedDocument:
    """Extracts printable ASCII/UTF-8 strings or file metadata from arbitrary binary files."""
    strings = re.findall(rb"[ -~]{4,}", content[:2_000_000])
    decoded = "\n".join(s.decode("ascii", errors="ignore") for s in strings[:500]).strip()
    summary = f"[Binary File: {filename or 'file'} | Size: {len(content)} bytes]"
    text = f"{summary}\n\n{decoded}" if decoded else summary
    return ExtractedDocument(
        title=filename or "Binary File",
        source_type="TXT",
        sections=[ExtractedSection(text=text[:50000], heading="Extracted Content", page=1)],
    )


def extract_document(
    content: bytes,
    filename: str = "",
    max_file_mb: int = 20,
    url: str = "",
    mime_type: str = "",
) -> ExtractedDocument:
    """
    Validates file size limit, detects content type using magic bytes,
    and extracts text with structural metadata.
    """
    if len(content) > max_file_mb * 1024 * 1024:
        raise ValueError(
            f"File size ({len(content) / (1024 * 1024):.2f} MB) exceeds maximum permitted limit of {max_file_mb} MB"
        )

    file_type = detect_file_type_by_content(content, filename=filename)

    if file_type == "PDF":
        return extract_pdf(content, filename=filename)
    elif file_type == "DOCX":
        return extract_docx(content, filename=filename)
    elif file_type == "PPTX":
        return extract_pptx(content, filename=filename)
    elif file_type == "XLSX":
        return extract_xlsx(content, filename=filename)
    elif file_type == "IMAGE":
        return extract_image(content, filename=filename, mime_type=mime_type)
    elif file_type == "HTML":
        return extract_html(content, filename=filename, base_url=url)
    elif file_type == "CSV":
        return extract_csv(content, filename=filename)
    elif file_type == "TXT":
        return extract_txt(content, filename=filename)
    elif file_type == "BINARY":
        return _extract_binary_fallback(content, filename=filename)
    else:
        raise ValueError(f"Unsupported file format: {file_type}")


__all__ = [
    "ExtractedDocument",
    "ExtractedSection",
    "detect_file_type_by_content",
    "extract_document",
    "extract_csv",
    "extract_docx",
    "extract_html",
    "extract_image",
    "extract_pdf",
    "extract_pptx",
    "extract_txt",
    "extract_xlsx",
]

