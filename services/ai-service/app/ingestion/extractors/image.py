import base64
import io
import httpx
from PIL import Image
from app.core.config import get_settings
from app.core.logging import logger
from app.ingestion.extractors.base import ExtractedDocument, ExtractedSection


def _describe_image_with_gemini(content: bytes, mime_type: str, filename: str) -> str:
    """Uses Gemini Vision REST API (if GEMINI_API_KEY is configured) to transcribe and describe an image."""
    settings = get_settings()
    api_key = (settings.GEMINI_API_KEY or "").strip()
    if not api_key:
        return ""

    b64 = base64.b64encode(content).decode("ascii")
    payload = {
        "contents": [
            {
                "parts": [
                    {
                        "text": (
                            f"Analyze this image ({filename or 'uploaded image'}). "
                            "1) Transcribe all visible text, code, error messages, UI labels, numbers, and tables verbatim. "
                            "2) Briefly describe the visual layout, diagrams, charts, or key elements shown so an AI assistant can answer any question about it."
                        )
                    },
                    {
                        "inline_data": {
                            "mime_type": mime_type,
                            "data": b64,
                        }
                    },
                ]
            }
        ],
        "generationConfig": {"temperature": 0.1, "maxOutputTokens": 2048},
    }

    for model in ("gemini-2.5-flash", "gemini-2.0-flash"):
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        try:
            with httpx.Client(timeout=20.0) as client:
                resp = client.post(url, headers={"x-goog-api-key": api_key}, json=payload)
            if resp.status_code == 200:
                data = resp.json()
                candidates = data.get("candidates") or []
                if candidates:
                    parts = candidates[0].get("content", {}).get("parts") or []
                    text = "\n".join(p.get("text", "") for p in parts if p.get("text")).strip()
                    if text:
                        return text
        except Exception as exc:
            logger.warning(f"Gemini vision failed on {model}: {exc}")

    return ""


def extract_image(content: bytes, filename: str = "", mime_type: str = "") -> ExtractedDocument:
    """Extracts metadata and (when configured) Gemini Vision transcription from an image."""
    fmt = "IMAGE"
    width = height = 0
    mode = ""
    try:
        with Image.open(io.BytesIO(content)) as img:
            fmt = (img.format or "PNG").upper()
            width, height = img.size
            mode = img.mode
    except Exception:
        pass

    resolved_mime = mime_type if mime_type.startswith("image/") else f"image/{fmt.lower() if fmt != 'JPG' else 'jpeg'}"
    if resolved_mime == "image/image":
        resolved_mime = "image/png"

    vision_text = _describe_image_with_gemini(content, resolved_mime, filename)
    meta_line = f"[Image File: {filename or 'screenshot'} | Format: {fmt} | Dimensions: {width}x{height} | Mode: {mode}]"

    if vision_text:
        full_text = f"{meta_line}\n\n{vision_text}"
    else:
        full_text = (
            f"{meta_line}\n\n"
            "Image uploaded successfully. Visual text extraction requires GEMINI_API_KEY on the AI service."
        )

    return ExtractedDocument(
        title=filename or "Uploaded Image",
        source_type="IMAGE",
        sections=[ExtractedSection(text=full_text, heading="Image Analysis", page=1)],
    )
