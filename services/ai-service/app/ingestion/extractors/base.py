import io
import zipfile
from typing import List, Optional
from pydantic import BaseModel, Field


class ExtractedSection(BaseModel):
    """A semantic section or page extracted from a document."""
    text: str = Field(..., min_length=1)
    heading: Optional[str] = None
    page: Optional[int] = None


class ExtractedDocument(BaseModel):
    """Standardized representation of parsed document content."""
    title: Optional[str] = None
    source_type: str  # PDF, DOCX, TXT, CSV, HTML
    sections: List[ExtractedSection] = Field(default_factory=list)


def detect_file_type_by_content(content: bytes, filename: str = "") -> str:
    """
    Determines file type by verifying content / magic bytes, not only extension.
    Returns: 'PDF', 'DOCX', 'HTML', 'CSV', or 'TXT'.
    Raises ValueError if content does not match allowed types or is corrupt.
    """
    if not content:
        raise ValueError("File is empty (0 bytes).")

    # 1. PDF: Must begin with %PDF-
    if content.startswith(b"%PDF-"):
        return "PDF"

    # 2. Office OpenXML formats (DOCX, PPTX, XLSX) or generic ZIP archive
    if content.startswith(b"PK\x03\x04"):
        try:
            with zipfile.ZipFile(io.BytesIO(content)) as zf:
                namelist = zf.namelist()
                if any("word/document.xml" in name for name in namelist):
                    return "DOCX"
                if any("ppt/presentation.xml" in name for name in namelist):
                    return "PPTX"
                if any("xl/workbook.xml" in name for name in namelist):
                    return "XLSX"
                return "ZIP"
        except zipfile.BadZipFile:
            pass

    # 3. Common image magic bytes (PNG, JPEG, GIF, WEBP, BMP, TIFF)
    ext = filename.lower().rsplit(".", 1)[-1] if "." in filename else ""
    if (
        content.startswith(b"\x89PNG\r\n\x1a\n")
        or content.startswith(b"\xff\xd8\xff")
        or content.startswith((b"GIF87a", b"GIF89a"))
        or (content.startswith(b"RIFF") and content[8:12] == b"WEBP")
        or content.startswith(b"BM")
        or content.startswith((b"II*\x00", b"MM\x00*"))
        or ext in {"png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "tif", "ico"}
    ):
        return "IMAGE"

    # 4. HTML: Contains HTML opening/closing tags or doctype
    lower_sample = content[:4096].lower()
    if (
        b"<!doctype html" in lower_sample
        or b"<html" in lower_sample
        or b"<head" in lower_sample
        or b"<body" in lower_sample
        or b"<div" in lower_sample
    ):
        return "HTML"

    # 5. Try decoding as UTF-8 text (CSV vs TXT); fall back to BINARY if mostly non-text bytes
    sample = content[:8192]
    null_ratio = sample.count(b"\x00") / max(1, len(sample))
    if null_ratio > 0.05:
        return "BINARY"

    text_sample = sample.decode("utf-8", errors="replace")

    # 6. Check if CSV
    if ext == "csv" or ("," in text_sample and "\n" in text_sample):
        lines = [line.strip() for line in text_sample.splitlines() if line.strip()]
        if len(lines) >= 2:
            first_commas = lines[0].count(",")
            second_commas = lines[1].count(",")
            if first_commas > 0 and first_commas == second_commas:
                return "CSV"

    return "TXT"

