import io
import openpyxl
from app.ingestion.extractors.base import ExtractedDocument, ExtractedSection


def extract_xlsx(content: bytes, filename: str = "") -> ExtractedDocument:
    """Extracts worksheets and cell values from an Excel (.xlsx/.xlsm) workbook."""
    try:
        wb = openpyxl.load_workbook(io.BytesIO(content), read_only=True, data_only=True)
    except Exception as exc:
        raise ValueError(f"Failed to parse Excel workbook: {exc}") from exc

    sections = []
    for idx, sheet_name in enumerate(wb.sheetnames, start=1):
        ws = wb[sheet_name]
        rows_text = []
        for row in ws.iter_rows(values_only=True):
            if not any(cell is not None and str(cell).strip() != "" for cell in row):
                continue
            formatted = " | ".join("" if cell is None else str(cell).strip() for cell in row)
            rows_text.append(formatted)

        if rows_text:
            sections.append(
                ExtractedSection(
                    text="\n".join(rows_text),
                    heading=f"Sheet: {sheet_name}",
                    page=idx,
                )
            )

    wb.close()

    if not sections:
        raise ValueError("Excel workbook contains no extractable data.")

    return ExtractedDocument(
        title=filename or "Excel Workbook",
        source_type="XLSX",
        sections=sections,
    )
