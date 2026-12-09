import asyncio
import os
import gradio as gr  # type: ignore[import-not-found]
import spaces  # type: ignore[import-not-found]
from pymongo import AsyncMongoClient

from app.core.config import get_settings, verify_embedding_model
from app.core.logging import logger, setup_logging
from app.main import (
    generic_exception_handler,
    health_check,
    http_exception_handler,
    readiness_check,
    validation_exception_handler,
)
from app.api.ingest import router as ingest_router
from app.api.query import router as query_router
from app.api.evaluate import router as evaluate_router
from app.api.files import router as files_router
from fastapi import HTTPException
from fastapi.exceptions import RequestValidationError


@spaces.GPU
def embed_preview(text: str) -> str:
    from app.rag.embeddings import get_embedding_provider

    provider = get_embedding_provider()
    vec = asyncio.run(provider.embed_query(text or "hello"))
    return f"Generated {len(vec)}-dim embedding"


with gr.Blocks() as demo:
    gr.Markdown("# Rag_Mcp AI Service")
    gr.Markdown("FastAPI RAG & Document Service is running.")
    inp = gr.Textbox(label="Test Query", value="hello")
    out = gr.Textbox(label="Result")
    btn = gr.Button("Test Embedding")
    btn.click(embed_preview, inputs=inp, outputs=out)


if __name__ == "__main__":
    settings = get_settings()
    setup_logging()
    verify_embedding_model(settings)

    port = int(os.environ.get("PORT", "7860"))
    _, _, _ = demo.launch(
        server_name="0.0.0.0",
        server_port=port,
        ssr_mode=False,
        prevent_thread_lock=True,
    )

    gradio_fastapi = getattr(demo, "app", None) or getattr(getattr(demo, "server", None), "app", None)
    if gradio_fastapi is not None:
        gradio_fastapi.state.mongo_client = AsyncMongoClient(
            settings.MONGODB_URI,
            serverSelectionTimeoutMS=3000,
            connectTimeoutMS=3000,
        )
        gradio_fastapi.add_exception_handler(HTTPException, http_exception_handler)
        gradio_fastapi.add_exception_handler(RequestValidationError, validation_exception_handler)
        gradio_fastapi.add_exception_handler(Exception, generic_exception_handler)

        existing_count = len(gradio_fastapi.router.routes)
        gradio_fastapi.add_api_route("/health", health_check, methods=["GET"])
        gradio_fastapi.add_api_route("/ready", readiness_check, methods=["GET"])
        gradio_fastapi.include_router(ingest_router)
        gradio_fastapi.include_router(query_router)
        gradio_fastapi.include_router(evaluate_router)
        gradio_fastapi.include_router(files_router)

        # Ensure API routes take priority over Gradio's catch-all UI routes
        new_routes = gradio_fastapi.router.routes[existing_count:]
        old_routes = gradio_fastapi.router.routes[:existing_count]
        gradio_fastapi.router.routes = new_routes + old_routes

        logger.info(f"Mounted {len(new_routes)} Rag_Mcp FastAPI routes ahead of Gradio routes")

    demo.block_thread()
