import base64
import io
import httpx
from PIL import Image
from app.core.config import get_settings
from app.core.logging import logger
from app.ingestion.extractors.base import ExtractedDocument, ExtractedSection

_VISION_PROMPT = (
    "Analyze this image thoroughly. "
    "1) Transcribe all visible text, code, error messages, UI labels, numbers, and tables verbatim. "
    "2) Describe the visual layout, diagrams, charts, or key elements shown so an AI assistant can answer any question about it."
)


def _describe_image_with_gemini(api_key: str, content: bytes, mime_type: str) -> str:
    """Uses Gemini Vision REST API to transcribe and describe an image."""
    if not api_key:
        return ""

    b64 = base64.b64encode(content).decode("ascii")
    payload = {
        "contents": [
            {
                "parts": [
                    {"text": _VISION_PROMPT},
                    {"inline_data": {"mime_type": mime_type, "data": b64}},
                ]
            }
        ],
        "generationConfig": {"temperature": 0.1, "maxOutputTokens": 2048},
    }

    models = (
        "gemini-flash-latest",
        "gemini-3.5-flash",
        "gemini-3.5-flash-lite",
        "gemini-2.5-flash",
        "gemini-2.0-flash",
    )
    for model in models:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        try:
            with httpx.Client(timeout=18.0) as client:
                resp = client.post(url, headers={"x-goog-api-key": api_key}, json=payload)
            if resp.status_code == 200:
                data = resp.json()
                candidates = data.get("candidates") or []
                if candidates:
                    parts = candidates[0].get("content", {}).get("parts") or []
                    text = "\n".join(p.get("text", "") for p in parts if p.get("text")).strip()
                    if text:
                        return text
            else:
                logger.warning(f"Gemini vision {model} returned HTTP {resp.status_code}")
        except Exception as exc:
            logger.warning(f"Gemini vision failed on {model}: {exc}")

    return ""


def _describe_image_with_openai_vision(
    url: str,
    api_key: str,
    models: tuple[str, ...],
    content: bytes,
    mime_type: str,
    provider_name: str,
) -> str:
    """Uses an OpenAI-compatible vision endpoint (Groq / OpenRouter) as fallback."""
    if not api_key:
        return ""

    data_url = f"data:{mime_type};base64,{base64.b64encode(content).decode('ascii')}"
    for model in models:
        payload = {
            "model": model,
            "temperature": 0.1,
            "max_tokens": 2048,
            "messages": [
                {
                    "role": "user",
                    "content": [
                        {"type": "text", "text": _VISION_PROMPT},
                        {"type": "image_url", "image_url": {"url": data_url}},
                    ],
                }
            ],
        }
        try:
            with httpx.Client(timeout=20.0) as client:
                resp = client.post(
                    url,
                    headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                    json=payload,
                )
            if resp.status_code == 200:
                data = resp.json()
                text = (data.get("choices") or [{}])[0].get("message", {}).get("content", "").strip()
                if text:
                    return text
            else:
                logger.warning(f"{provider_name} vision {model} returned HTTP {resp.status_code}")
        except Exception as exc:
            logger.warning(f"{provider_name} vision failed on {model}: {exc}")

    return ""


def extract_image(content: bytes, filename: str = "", mime_type: str = "") -> ExtractedDocument:
    """Extracts metadata and multimodal vision transcription from an image."""
    fmt = "PNG"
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

    settings = get_settings()
    vision_text = _describe_image_with_gemini((settings.GEMINI_API_KEY or "").strip(), content, resolved_mime)

    if not vision_text:
        vision_text = _describe_image_with_openai_vision(
            "https://api.groq.com/openai/v1/chat/completions",
            (settings.GROQ_API_KEY or "").strip(),
            ("meta-llama/llama-4-scout-17b-16e-instruct",),
            content,
            resolved_mime,
            "Groq",
        )

    if not vision_text:
        vision_text = _describe_image_with_openai_vision(
            "https://openrouter.ai/api/v1/chat/completions",
            (settings.OPENROUTER_API_KEY or "").strip(),
            ("google/gemini-2.0-flash-exp:free", "meta-llama/llama-4-scout:free"),
            content,
            resolved_mime,
            "OpenRouter",
        )

    meta_line = f"[Image File: {filename or 'screenshot'} | Format: {fmt} | Dimensions: {width}x{height} | Mode: {mode}]"

    if vision_text:
        full_text = f"{meta_line}\n\n{vision_text}"
    else:
        full_text = (
            f"{meta_line}\n\n"
            "Image uploaded, but no vision API key (GEMINI_API_KEY, GROQ_API_KEY, or OPENROUTER_API_KEY) succeeded on the AI service."
        )

    return ExtractedDocument(
        title=filename or "Uploaded Image",
        source_type="IMAGE",
        sections=[ExtractedSection(text=full_text, heading="Image Analysis", page=1)],
    )
