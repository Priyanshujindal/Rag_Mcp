"""
app/api/files.py
================
File generation API endpoint.
Produces valid PDF, DOCX, PPTX, XLSX, CSV, and code/text files deterministically.
"""

from __future__ import annotations

import asyncio
import base64
import re
from typing import Dict, Any, List, Optional
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request, status

from app.core.logging import logger
from app.core.tenant import require_workspace_id, verify_internal_key
from app.llm.router import get_llm_provider
from app.rag.prompt_builder import ChatMessage
from app.schemas.deck import DeckRequest
from app.schemas.files import GenerateFileRequest, GenerateFileResponse
from app.services.deck_planner import DeckPlanningError, plan_deck
from app.services.deck_themes import theme_to_dict
from app.services.file_generator import FileGenerator
from app.services.image_generator import ImageGenerator
from app.services.pptx_builder import build_pptx, expand_deck, legacy_slides, resolve_theme

router = APIRouter(prefix="/files", tags=["File Generation"])

MIME_TYPES: Dict[str, str] = {
    "pdf": "application/pdf",
    "docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    "pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
    "xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    "csv": "text/csv",
    "txt": "text/plain",
    "md": "text/markdown",
    "png": "image/png",
    "webp": "image/webp",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "image": "image/webp",
    "py": "text/x-python",
    "js": "text/javascript",
    "jsx": "text/javascript",
    "ts": "text/typescript",
    "tsx": "text/typescript",
    "html": "text/html",
    "css": "text/css",
    "json": "application/json",
    "yaml": "text/yaml",
    "yml": "text/yaml",
    "sql": "application/sql",
    "java": "text/x-java-source",
    "cpp": "text/x-c",
    "c": "text/x-c",
    "go": "text/x-go",
    "rs": "text/x-rust",
    "sh": "application/x-sh",
}


def sanitize_filename(name: str, ext: str) -> str:
    """Sanitizes filename and ensures extension matches."""
    if not name:
        name = f"generated_file.{ext}"
    clean = re.sub(r'[\\/*?:"<>|]', "", name).strip()
    if not clean:
        clean = f"document.{ext}"
    if not clean.lower().endswith(f".{ext.lower()}"):
        clean = f"{clean}.{ext}"
    return clean


@router.post(
    "/generate",
    response_model=GenerateFileResponse,
    summary="Generate a downloadable document or code file",
)
async def generate_file(
    payload: GenerateFileRequest,
    _key: str = Depends(verify_internal_key),
) -> GenerateFileResponse:
    file_type = payload.file_type.lower().lstrip(".")
    title = payload.title or "Generated Document"
    filename = sanitize_filename(payload.filename or title.lower().replace(" ", "_"), file_type)
    mime_type = MIME_TYPES.get(file_type, "application/octet-stream")

    preview_data: Dict[str, Any] = {
        "fileType": file_type,
        "title": title,
    }

    try:
        if file_type == "pdf":
            content_text = payload.content or f"# {title}\n\nNo content provided."
            wants_pdf_images = payload.include_images or bool(
                re.search(r"\b(images?|pictures?|photos?|visuals?|illustrations?)\b", payload.request or "", re.I)
            )
            pdf_images = []
            if wants_pdf_images:
                headings = [
                    re.sub(r"^#{1,3}\s+", "", ln.strip())
                    for ln in content_text.split("\n")
                    if re.match(r"^#{1,3}\s+\S", ln.strip())
                ]
                prompts_and_captions = []
                for h in headings[:3]:
                    clean_h = re.sub(r"[*_`]", "", h).strip()
                    if clean_h and clean_h.lower() != title.lower():
                        prompts_and_captions.append(
                            (clean_h, f"Clean editorial illustration for '{clean_h}' in document '{title}', modern vector style, no text")
                        )
                if not prompts_and_captions:
                    prompts_and_captions.append(
                        (title, f"Clean editorial illustration representing '{title}', modern vector style, no text")
                    )

                async def _gen_pdf_img(cap: str, img_prompt: str):
                    try:
                        img_bytes, img_mime, _ = await asyncio.wait_for(
                            ImageGenerator.generate_image(img_prompt, aspect_ratio="16:9", output_format="png"),
                            timeout=20.0,
                        )
                        if img_bytes and "svg" not in img_mime.lower():
                            return (cap, img_bytes)
                    except Exception as img_exc:
                        logger.warning(f"PDF image generation skipped for '{cap}': {img_exc}")
                    return None

                results = await asyncio.gather(*(_gen_pdf_img(c, p) for c, p in prompts_and_captions[:3]))
                pdf_images = [r for r in results if r is not None]

            raw_bytes = FileGenerator.generate_pdf(title=title, content=content_text, images=pdf_images)
            preview_data["text"] = content_text[:2000]
            if pdf_images:
                preview_data["embeddedImages"] = len(pdf_images)

        elif file_type == "docx":
            content_text = payload.content or f"# {title}\n\nNo content provided."
            raw_bytes = FileGenerator.generate_docx(title=title, content=content_text)
            preview_data["text"] = content_text[:2000]

        elif file_type == "pptx":
            slides_data = []
            if payload.slides:
                slides_data = [s.model_dump() for s in payload.slides]
            elif payload.content:
                # Parse markdown headings into slides if slides not explicitly provided
                current_slide = None
                for line in payload.content.split("\n"):
                    sline = line.strip()
                    if sline.startswith("# ") or sline.startswith("## "):
                        if current_slide:
                            slides_data.append(current_slide)
                        current_slide = {"title": sline.lstrip("# ").strip(), "points": []}
                    elif current_slide and (sline.startswith("- ") or sline.startswith("* ")):
                        current_slide["points"].append(sline[2:].strip())
                    elif current_slide and sline:
                        current_slide["points"].append(sline)
                if current_slide:
                    slides_data.append(current_slide)

            if not slides_data:
                slides_data = [{"title": title, "points": ["Overview", "Key Findings", "Summary"]}]

            raw_bytes = FileGenerator.generate_pptx(title=title, slides_data=slides_data)
            preview_data["slides"] = slides_data

        elif file_type == "xlsx":
            headers = payload.headers or ["Column 1", "Column 2"]
            rows = payload.rows or []
            sheet_name = payload.sheet_name or "Data"
            raw_bytes = FileGenerator.generate_xlsx(sheet_name=sheet_name, headers=headers, rows=rows, title=title)
            preview_data["headers"] = headers
            preview_data["rows"] = rows[:50]  # preview first 50 rows

        elif file_type == "csv":
            headers = payload.headers or []
            rows = payload.rows or []
            # Fallback if content was raw CSV text
            if not headers and not rows and payload.content:
                raw_bytes = FileGenerator.generate_code_or_text(payload.content)
                lines = [l.split(",") for l in payload.content.strip().split("\n")]
                if lines:
                    preview_data["headers"] = lines[0]
                    preview_data["rows"] = lines[1:50]
            else:
                raw_bytes = FileGenerator.generate_csv(headers=headers, rows=rows)
                preview_data["headers"] = headers
                preview_data["rows"] = rows[:50]

        elif file_type == "md":
            content_text = payload.content or f"# {title}\n\nNo content provided."
            raw_bytes = FileGenerator.generate_markdown(title=title, content=content_text)
            clean_md = raw_bytes.decode("utf-8", errors="replace")
            preview_data["text"] = clean_md[:2000]
            preview_data["code"] = clean_md
            preview_data["language"] = "markdown"

        elif file_type in ("image", "png", "webp", "jpg", "jpeg"):
            prompt = payload.content or title
            raw_bytes, img_mime, img_meta = await ImageGenerator.generate_image(
                prompt=prompt,
                output_format="webp" if file_type in ("image", "webp") else "png",
            )
            mime_type = img_mime
            ext = "webp" if "webp" in img_mime else "png" if "png" in img_mime else "jpg" if "jpeg" in img_mime else "svg"
            filename = sanitize_filename(filename.rsplit(".", 1)[0], ext)
            preview_data["imageUrl"] = f"data:{img_mime};base64,{base64.b64encode(raw_bytes).decode('ascii')}"
            preview_data["prompt"] = prompt
            preview_data.update(img_meta)

        else:
            # Code / Text / Config files
            content_text = payload.content or ""
            raw_bytes = FileGenerator.generate_code_or_text(content_text)
            preview_data["code"] = content_text
            preview_data["language"] = payload.language or file_type

    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"code": "FILE_GENERATION_FAILED", "message": f"Failed to generate {file_type} file: {str(e)}"},
        )

    b64_content = base64.b64encode(raw_bytes).decode("utf-8")

    return GenerateFileResponse(
        filename=filename,
        file_type=file_type,
        mime_type=mime_type,
        size_bytes=len(raw_bytes),
        content_base64=b64_content,
        preview_data=preview_data,
    )



# ---------------------------------------------------------------------------
# Presentations: plan (LLM) -> validate -> render a designed .pptx
# ---------------------------------------------------------------------------
_PLANNER_MAX_TOKENS = 8192


async def _knowledge_base_material(request: Request, key: str, ws_id: ObjectId, payload: DeckRequest) -> str:
    """Passages from the knowledge base that relate to the request. Never raises: no grounding is acceptable."""
    if not payload.knowledge_base_id:
        return ""
    try:
        from app.api.query import _get_retriever  # local import avoids a circular import at startup

        retriever = _get_retriever(request, key, ws_id)
        result = await retriever.retrieve(
            workspace_id=ws_id,
            kb_id=ObjectId(payload.knowledge_base_id),
            query=payload.request,
            top_n=30,
            top_k=10,
            source_ids=[ObjectId(s) for s in payload.source_ids] if payload.source_ids else None,
        )
        parts = []
        used = 0
        for index, chunk in enumerate(result.results, start=1):
            title = chunk.metadata.get("title") or chunk.metadata.get("url") or f"Source {index}"
            text = " ".join(chunk.text.split())
            piece = f"[{index}] {title}\n{text}"
            if used + len(piece) > 9000:
                break
            parts.append(piece)
            used += len(piece)
        return "\n\n".join(parts)
    except Exception as exc:
        logger.warning("Knowledge base lookup for the deck failed; continuing without it", extra={"detail": str(exc)[:200]})
        return ""


@router.post(
    "/deck",
    response_model=GenerateFileResponse,
    summary="Plan and generate a designed PowerPoint presentation",
    description=(
        "Plans a slide deck with the LLM (optionally grounded in the given source text and knowledge base), "
        "validates it, and renders a native, editable .pptx with themes, layouts, charts, tables and speaker notes."
    ),
)
async def generate_deck(
    payload: DeckRequest,
    request: Request,
    _key: str = Depends(verify_internal_key),
    ws_id: ObjectId = Depends(require_workspace_id),
) -> GenerateFileResponse:
    material_parts = []
    if payload.source_text and payload.source_text.strip():
        material_parts.append(payload.source_text.strip())
    kb_material = await _knowledge_base_material(request, _key, ws_id, payload)
    if kb_material:
        material_parts.append("Passages from the knowledge base:\n" + kb_material)
    material = "\n\n".join(material_parts)

    model_name = payload.model or "gemini-3.5-flash-lite"

    async def call_llm(system_prompt: str, user_prompt: str) -> str:
        from app.core.config import get_settings
        settings = get_settings()
        candidates: List[tuple[Optional[str], Optional[str]]] = [(model_name, payload.provider)]
        if settings.GEMINI_API_KEY:
            for gem_model in ("gemini-3.5-flash-lite", "gemini-flash-latest", "gemini-3.5-flash"):
                if gem_model != model_name:
                    candidates.append((gem_model, "gemini"))
        if settings.OPENROUTER_API_KEY:
            candidates.append(("nvidia/nemotron-3-ultra-550b-a55b:free", "openrouter"))
            candidates.append(("openrouter/free", "openrouter"))
        if settings.GROQ_API_KEY:
            candidates.append(("llama-3.3-70b-versatile", "groq"))
            if model_name != "qwen/qwen3.8-27b":
                candidates.append(("qwen/qwen3.8-27b", "groq"))
        if settings.CLOUDFLARE_API_TOKEN and settings.CLOUDFLARE_ACCOUNT_ID and payload.provider != "cloudflare":
            candidates.append(("@cf/meta/llama-3.3-70b-instruct-fp8-fast", "cloudflare"))

        last_exc: Optional[Exception] = None
        for cand_model, cand_provider in candidates:
            try:
                provider = get_llm_provider(model=cand_model, provider=cand_provider)
                is_groq = cand_provider == "groq" or (cand_model or "").startswith(("qwen/", "llama-3"))
                req_max_tokens = min(_PLANNER_MAX_TOKENS, 3000) if is_groq else _PLANNER_MAX_TOKENS
                text = ""
                async for chunk in provider.stream_chat(
                    messages=[ChatMessage(role="user", content=user_prompt)],
                    system_prompt=system_prompt,
                    model=cand_model,
                    temperature=0.5,
                    max_tokens=req_max_tokens,
                ):
                    if chunk.delta:
                        text += chunk.delta
                if text.strip():
                    return text
            except Exception as exc:
                last_exc = exc
                logger.warning(f"Deck planner LLM call failed on {cand_model}: {exc}")
        if last_exc:
            raise last_exc
        return ""

    try:
        plan = await plan_deck(payload, material, call_llm, grounded=bool(kb_material), model=model_name)
    except DeckPlanningError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail={"code": "DECK_PLANNING_FAILED", "message": str(exc)},
        )

    deck = plan.deck
    theme = resolve_theme(deck, text_hint=f"{payload.request} {deck.title}")

    # Generate and embed real PNG images on slides when requested or planned
    wants_images = bool(
        re.search(r"\b(images?|pictures?|photos?|visuals?|illustrations?)\b", payload.request or "", re.I)
    )
    expanded_deck = expand_deck(deck)
    slide_images: Dict[int, bytes] = {}
    image_targets: List[tuple[int, str]] = []
    for idx, s in enumerate(expanded_deck.slides, start=1):
        if len(image_targets) >= 4:
            break
        prompt = (s.image_prompt or "").strip()
        if not prompt and wants_images and s.layout in ("bullets", "agenda"):
            prompt = f"Clean editorial illustration for presentation slide '{s.title}' about {deck.title}, modern flat vector style, no text"
        if prompt and s.layout in ("bullets", "agenda"):
            image_targets.append((idx, prompt))

    if image_targets:
        async def _gen_slide_img(slide_num: int, img_prompt: str) -> tuple[int, Optional[bytes], str]:
            try:
                img_bytes, img_mime, _ = await asyncio.wait_for(
                    ImageGenerator.generate_image(img_prompt, aspect_ratio="16:9", output_format="png"),
                    timeout=20.0,
                )
                if img_bytes and "svg" not in img_mime.lower():
                    return slide_num, img_bytes, img_mime or "image/png"
            except Exception as img_exc:
                logger.warning(f"Slide {slide_num} image generation skipped: {img_exc}")
            return slide_num, None, "image/png"

        img_results = await asyncio.gather(*(_gen_slide_img(n, p) for n, p in image_targets))
        for slide_num, img_bytes, img_mime in img_results:
            if img_bytes:
                slide_images[slide_num] = img_bytes
                if 0 <= slide_num - 1 < len(expanded_deck.slides):
                    expanded_deck.slides[slide_num - 1].image_url = (
                        f"data:{img_mime};base64,{base64.b64encode(img_bytes).decode('ascii')}"
                    )

    try:
        raw_bytes = build_pptx(deck, theme=theme, slide_images=slide_images)
    except Exception as exc:
        logger.exception("PPTX rendering failed")
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"code": "FILE_GENERATION_FAILED", "message": f"Failed to render the presentation: {str(exc)[:200]}"},
        )

    base_name = payload.filename or re.sub(r"\s+", "_", deck.title.strip())[:60] or "presentation"
    filename = sanitize_filename(base_name, "pptx")
    preview_data: Dict[str, Any] = {
        "fileType": "pptx",
        "title": deck.title,
        "slides": legacy_slides(deck),
        # exactly the slides in the file (same order and count), so the web preview lines up 1:1
        "deck": expanded_deck.model_dump(exclude_none=True),
        "theme": theme_to_dict(theme),
        "slideCount": len(legacy_slides(deck)),
        "planner": plan.planner,
        "grounded": plan.grounded,
        "embeddedImages": len(slide_images),
    }
    return GenerateFileResponse(
        filename=filename,
        file_type="pptx",
        mime_type=MIME_TYPES["pptx"],
        size_bytes=len(raw_bytes),
        content_base64=base64.b64encode(raw_bytes).decode("utf-8"),
        preview_data=preview_data,
    )
