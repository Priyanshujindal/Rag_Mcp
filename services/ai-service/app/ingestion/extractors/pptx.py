import io
from pptx import Presentation
from app.ingestion.extractors.base import ExtractedDocument, ExtractedSection


def extract_pptx(content: bytes, filename: str = "") -> ExtractedDocument:
    """Extracts slide text, tables, and speaker notes from a PPTX presentation."""
    try:
        prs = Presentation(io.BytesIO(content))
    except Exception as exc:
        raise ValueError(f"Failed to parse PPTX file: {exc}") from exc

    sections = []
    title = None

    for idx, slide in enumerate(prs.slides, start=1):
        parts = []
        slide_title = None

        if slide.shapes.title and slide.shapes.title.text:
            slide_title = slide.shapes.title.text.strip()
            if not title and slide_title:
                title = slide_title

        for shape in slide.shapes:
            if getattr(shape, "has_text_frame", False) and shape.text_frame:
                txt = "\n".join(p.text.strip() for p in shape.text_frame.paragraphs if p.text.strip())
                if txt:
                    parts.append(txt)
            if getattr(shape, "has_table", False) and shape.table:
                rows = []
                for row in shape.table.rows:
                    cells = [c.text.strip().replace("\n", " ") for c in row.cells]
                    rows.append(" | ".join(cells))
                if rows:
                    parts.append("\n".join(rows))

        if slide.has_notes_slide and slide.notes_slide.notes_text_frame:
            notes = slide.notes_slide.notes_text_frame.text.strip()
            if notes:
                parts.append(f"[Speaker Notes]\n{notes}")

        slide_text = "\n\n".join(parts).strip()
        if slide_text:
            sections.append(
                ExtractedSection(
                    text=slide_text,
                    heading=slide_title or f"Slide {idx}",
                    page=idx,
                )
            )

    if not sections:
        raise ValueError("PPTX presentation contains no extractable text.")

    return ExtractedDocument(
        title=title or filename or "PowerPoint Presentation",
        source_type="PPTX",
        sections=sections,
    )
