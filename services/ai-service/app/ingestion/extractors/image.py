import base64
import io
import time
import httpx
from PIL import Image
from app.core.config import get_settings
from app.core.logging import logger
from app.ingestion.extractors.base import ExtractedDocument, ExtractedSection

_VISION_PROMPT = (
    "Analyze this image thoroughly. "
    "1) Transcribe all visible text, code, error messages, UI labels, numbers, and tables verbatim. "
    "2) Describe the visual layout, diagrams, charts, or key elements shown so an AI assistant can answer any question about it. "
    "3) For any math formulas or diagrams, enclose all LaTeX expressions cleanly inside matching $...$ or $$...$$ delimiters (never leave bare \\quad or unmatched delimiters outside math mode)."
)


def _describe_image_with_gemini(api_key: str, content: bytes, mime_type: str, errors: list[str]) -> str:
    """Uses Gemini Vision REST API to transcribe and describe an image."""
    if not api_key:
        errors.append("Gemini:no_key")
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
        "gemini-3.5-flash-lite",
        "gemini-flash-lite-latest",
        "gemini-3.5-flash",
        "gemini-flash-latest",
        "gemini-3.8-flash",
    )
    for model in models:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
        for attempt in range(2):
            try:
                with httpx.Client(timeout=12.0) as client:
                    resp = client.post(url, headers={"x-goog-api-key": api_key}, json=payload)
                if resp.status_code == 200:
                    data = resp.json()
                    candidates = data.get("candidates") or []
                    if candidates:
                        parts = candidates[0].get("content", {}).get("parts") or []
                        text = "\n".join(p.get("text", "") for p in parts if p.get("text")).strip()
                        if text:
                            return text
                    errors.append(f"Gemini({model}):empty")
                    break
                elif resp.status_code in (429, 503) and attempt == 0:
                    time.sleep(1.0)
                    continue
                else:
                    errors.append(f"Gemini({model}):HTTP{resp.status_code}")
                    logger.warning(f"Gemini vision {model} returned HTTP {resp.status_code}")
                    break
            except Exception as exc:
                errors.append(f"Gemini({model}):{type(exc).__name__}")
                logger.warning(f"Gemini vision failed on {model}: {exc}")
                break

    return ""


def _describe_image_with_openai_vision(
    url: str,
    api_key: str,
    models: tuple[str, ...],
    content: bytes,
    mime_type: str,
    provider_name: str,
    errors: list[str],
) -> str:
    """Uses an OpenAI-compatible vision endpoint (Groq / OpenRouter) as fallback."""
    if not api_key:
        errors.append(f"{provider_name}:no_key")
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
            with httpx.Client(timeout=12.0) as client:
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
                errors.append(f"{provider_name}({model}):empty")
            else:
                errors.append(f"{provider_name}({model}):HTTP{resp.status_code}")
                logger.warning(f"{provider_name} vision {model} returned HTTP {resp.status_code}")
        except Exception as exc:
            errors.append(f"{provider_name}({model}):{type(exc).__name__}")
            logger.warning(f"{provider_name} vision failed on {model}: {exc}")

    return ""


def _describe_image_with_cloudflare(
    account_id: str,
    api_token: str,
    content: bytes,
    errors: list[str],
) -> str:
    """Uses Cloudflare Workers AI Llama 3.2 Vision as fallback."""
    if not account_id or not api_token:
        errors.append("Cloudflare:no_key")
        return ""

    url = f"https://api.cloudflare.com/client/v4/accounts/{account_id}/ai/run/@cf/meta/llama-3.2-11b-vision-instruct"
    payload = {
        "prompt": _VISION_PROMPT,
        "image": list(content),
        "max_tokens": 1024,
    }
    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(
                url,
                headers={"Authorization": f"Bearer {api_token}", "Content-Type": "application/json"},
                json=payload,
            )
        if resp.status_code == 200:
            data = resp.json()
            text = (data.get("result") or {}).get("response", "").strip()
            if text:
                return text
            errors.append("Cloudflare:empty")
        else:
            errors.append(f"Cloudflare:HTTP{resp.status_code}")
            logger.warning(f"Cloudflare vision returned HTTP {resp.status_code}")
    except Exception as exc:
        errors.append(f"Cloudflare:{type(exc).__name__}")
        logger.warning(f"Cloudflare vision failed: {exc}")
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
    errors: list[str] = []

    vision_text = _describe_image_with_gemini((settings.GEMINI_API_KEY or "").strip(), content, resolved_mime, errors)

    if not vision_text:
        vision_text = _describe_image_with_openai_vision(
            "https://api.groq.com/openai/v1/chat/completions",
            (settings.GROQ_API_KEY or "").strip(),
            ("meta-llama/llama-4-scout-17b-16e-instruct",),
            content,
            resolved_mime,
            "Groq",
            errors,
        )

    if not vision_text:
        vision_text = _describe_image_with_openai_vision(
            "https://openrouter.ai/api/v1/chat/completions",
            (settings.OPENROUTER_API_KEY or "").strip(),
            ("openrouter/free", "nvidia/nemotron-nano-12b-v2-vl:free"),
            content,
            resolved_mime,
            "OpenRouter",
            errors,
        )

    if not vision_text:
        vision_text = _describe_image_with_cloudflare(
            (settings.CLOUDFLARE_ACCOUNT_ID or "").strip(),
            (settings.CLOUDFLARE_API_TOKEN or "").strip(),
            content,
            errors,
        )

    meta_line = f"[Image File: {filename or 'screenshot'} | Format: {fmt} | Dimensions: {width}x{height} | Mode: {mode}]"

    if vision_text:
        full_text = f"{meta_line}\n\n{vision_text}"
    else:
        diag = ", ".join(errors) if errors else "no providers attempted"
        full_text = (
            f"{meta_line}\n\n"
            f"Image uploaded, but vision extraction failed ({diag})."
        )

    return ExtractedDocument(
        title=filename or "Uploaded Image",
        source_type="IMAGE",
        sections=[ExtractedSection(text=full_text, heading="Image Analysis", page=1)],
    )
