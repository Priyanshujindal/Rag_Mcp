"""
app/api/evaluate.py
===================
POST /evaluate endpoint for end-to-end RAG retrieval & generation benchmarking.
Computes:
  - Hit Rate @ K
  - Mean Reciprocal Rank (MRR)
  - LLM-as-a-Judge (with heuristic fallback) Faithfulness score
  - LLM-as-a-Judge (with heuristic fallback) Answer Relevance score
Supports:
  - Auto-generating KB-specific Q&A pairs from indexed chunks
  - Custom inline query pairs or JSON datasets
  - Concurrent evaluation execution
Persists comprehensive JSON run reports to evals/reports/.
"""

from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import json
import re
from pathlib import Path
from typing import Any, Dict, List, Optional
from bson import ObjectId
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.core.config import get_settings
from app.core.logging import logger
from app.core.tenant import require_workspace_id, verify_internal_key
from app.llm.router import get_llm_provider
from app.rag.prompt_builder import ChatMessage
from app.rag.retriever import Retriever
from app.rag.vector_store import get_vector_store
from app.schemas.retrieval import RankedChunk

router = APIRouter(tags=["Evaluation"])

EVALS_DIR = Path(__file__).resolve().parents[2] / "evals"
DATASETS_DIR = EVALS_DIR / "datasets"
REPORTS_DIR = EVALS_DIR / "reports"


class EvalQueryItem(BaseModel):
    id: str
    question: str
    ground_truth_answer: str = ""
    expected_keywords: List[str] = Field(default_factory=list)
    expected_title: Optional[str] = None


class EvaluateRequest(BaseModel):
    knowledgeBaseId: str = Field(..., description="Knowledge base 24-hex ObjectId")
    dataset_name: Optional[str] = Field(default="qa-pairs.json", description="Filename in evals/datasets/")
    queries: Optional[List[EvalQueryItem]] = Field(default=None, description="Inline query pairs if not reading from file")
    top_k: int = Field(default=5, ge=1, le=20)
    strategy: str = Field(default="auto")
    model: Optional[str] = Field(default=None, description="Target LLM model for answer generation & judging")
    provider: Optional[str] = Field(default=None, description="Optional explicit LLM provider")
    auto_generate_queries: bool = Field(
        default=False,
        description="When true and no inline queries are supplied, generate Q&A pairs from KB chunks",
    )


class EvalQueryResult(BaseModel):
    id: str
    question: str
    ground_truth_answer: str = ""
    generated_answer: str = ""
    judge_reason: str = ""
    hit: bool
    first_hit_rank: Optional[int] = None
    reciprocal_rank: float = 0.0
    faithfulness_score: float = 0.0
    relevance_score: float = 0.0
    retrieved_chunk_ids: List[str] = Field(default_factory=list)


class EvaluateResponse(BaseModel):
    timestamp: str
    dataset: str
    knowledgeBaseId: str
    total_queries: int
    hit_rate_at_k: float
    mrr: float
    avg_faithfulness: float
    avg_relevance: float
    report_file: str
    results: List[EvalQueryResult]


class GenerateQuestionsRequest(BaseModel):
    knowledgeBaseId: str = Field(..., description="Knowledge base 24-hex ObjectId")
    model: Optional[str] = Field(default=None, description="Target LLM model for generating questions")
    provider: Optional[str] = Field(default=None, description="Optional explicit LLM provider")
    max_queries: int = Field(default=5, ge=1, le=10)


class GenerateQuestionsResponse(BaseModel):
    knowledgeBaseId: str
    questions: List[EvalQueryItem]


def _is_chunk_relevant(
    chunk: RankedChunk,
    expected_keywords: List[str],
    expected_title: Optional[str],
    ground_truth: str = "",
) -> bool:
    """Evaluates if a chunk is relevant to the query criteria."""
    text_lower = chunk.text.lower()
    title_lower = ((chunk.metadata or {}).get("title") or "").lower()

    if expected_title and expected_title.lower() in title_lower:
        return True

    if expected_keywords:
        matched = sum(1 for kw in expected_keywords if kw.lower() in text_lower or kw.lower() in title_lower)
        threshold = max(1, len(expected_keywords) // 2)
        if matched >= threshold:
            return True

    if not expected_keywords and not expected_title and ground_truth:
        gt_words = _extract_clean_words(ground_truth)
        if gt_words:
            overlap = sum(1 for w in gt_words if w in text_lower)
            if overlap >= max(1, len(gt_words) // 4):
                return True

    return False


def _extract_clean_words(text: str) -> set[str]:
    """Extract clean lowercase words > 2 chars, stripping punctuation."""
    words = re.findall(r"\b[a-zA-Z]{3,}\b", text.lower())
    stopwords = {
        "does", "what", "from", "with", "this", "that", "have", "were",
        "they", "will", "about", "which", "where", "when", "your", "into",
    }
    return set(w for w in words if w not in stopwords)


def _compute_relevance_score(question: str, retrieved_chunks: List[RankedChunk]) -> float:
    """Heuristic word-overlap relevance metric between query terms and top chunks."""
    if not retrieved_chunks:
        return 0.0
    q_words = _extract_clean_words(question)
    if not q_words:
        return 1.0
    combined_text = " ".join(c.text.lower() for c in retrieved_chunks)
    found = sum(1 for w in q_words if w in combined_text)
    return round(min(1.0, found / len(q_words)), 3)


def _compute_faithfulness_score(ground_truth: str, retrieved_chunks: List[RankedChunk]) -> float:
    """Grounded overlap metric between ground-truth reference text and retrieved context."""
    if not retrieved_chunks:
        return 0.0
    if not ground_truth:
        return 0.5
    gt_words = _extract_clean_words(ground_truth)
    if not gt_words:
        return 1.0
    combined_text = " ".join(c.text.lower() for c in retrieved_chunks)
    found = sum(1 for w in gt_words if w in combined_text)
    return round(min(1.0, found / len(gt_words)), 3)


async def _collect_llm_text(
    llm: Any,
    messages: List[ChatMessage],
    system_prompt: str,
    model: Optional[str],
    temperature: float = 0.2,
    max_tokens: int = 700,
) -> str:
    """Collect full non-thinking text output from a streaming LLM provider."""
    parts: List[str] = []
    async for chunk in llm.stream_chat(
        messages=messages,
        system_prompt=system_prompt,
        model=model,
        temperature=temperature,
        max_tokens=max_tokens,
    ):
        if chunk.delta:
            parts.append(chunk.delta)
    raw = "".join(parts)
    # Strip <think>...</think> blocks if reasoning model emitted them
    cleaned = re.sub(r"<think>[\s\S]*?</think>", "", raw).strip()
    return cleaned


def _extract_json_block(text: str) -> Any:
    """Extract a JSON object or array from LLM output, tolerating markdown fences."""
    stripped = text.strip()
    fence_match = re.search(r"```(?:json)?\s*([\s\S]*?)```", stripped)
    if fence_match:
        stripped = fence_match.group(1).strip()
    try:
        return json.loads(stripped)
    except Exception:
        # Try locating first {..} or [..]
        obj_match = re.search(r"(\{[\s\S]*\}|\[[\s\S]*\])", stripped)
        if obj_match:
            return json.loads(obj_match.group(1))
        raise


async def _auto_generate_kb_queries(
    request: Request,
    workspace_id: ObjectId,
    kb_id: ObjectId,
    model: Optional[str],
    provider: Optional[str],
    max_queries: int = 5,
) -> List[EvalQueryItem]:
    """Sample chunks from the target KB and generate domain-specific Q&A pairs."""
    settings = get_settings()
    client = getattr(request.app.state, "mongo_client", None)
    if client is None:
        return []

    db = client[settings.MONGODB_DB_NAME]
    cursor = (
        db["chunks"]
        .find(
            {"workspaceId": workspace_id, "knowledgeBaseId": kb_id},
            {"text": 1, "metadata": 1},
        )
        .limit(40)
    )
    docs = await cursor.to_list(length=40)
    if not docs:
        docs = await (
            db["chunks"]
            .find(
                {"workspaceId": str(workspace_id), "knowledgeBaseId": str(kb_id)},
                {"text": 1, "metadata": 1},
            )
            .limit(40)
            .to_list(length=40)
        )
    if not docs:
        return []

    # Pick up to 6 diverse non-empty chunks across the fetched slice
    non_empty = [d for d in docs if (d.get("text") or "").strip()]
    if not non_empty:
        return []
    step = max(1, len(non_empty) // 6)
    sampled = non_empty[::step][:6]

    context_blocks = []
    for i, d in enumerate(sampled[:5], start=1):
        title = ((d.get("metadata") or {}).get("title") or f"Chunk {i}").strip()
        snippet = (d.get("text") or "").strip()[:450]
        context_blocks.append(f"[{i}] Title: {title}\n{snippet}")

    sys_prompt = (
        "You are a RAG evaluation benchmark generator. "
        "Given document excerpts from a Knowledge Base, generate factual test questions "
        "that can be answered directly from those excerpts. "
        "Return ONLY a valid JSON array of objects, each with keys: "
        '"question", "ground_truth_answer", "expected_keywords" (array of 3-5 lowercase keywords from the text).'
    )
    user_msg = (
        f"Generate {min(max_queries, len(context_blocks))} diverse, specific Q&A pairs from these excerpts:\n\n"
        + "\n\n---\n\n".join(context_blocks)
    )

    candidate_models: List[tuple[Optional[str], Optional[str]]] = []
    # Prefer fast, reliable providers first for KB question generation when default/slow Gemini is passed
    if settings.GROQ_API_KEY and (not model or model == "gemini-3.8-flash"):
        candidate_models.append(("qwen/qwen3.8-27b", "groq"))
    if settings.CLOUDFLARE_API_TOKEN and settings.CLOUDFLARE_ACCOUNT_ID and (not model or model == "gemini-3.8-flash"):
        candidate_models.append(("@cf/meta/llama-3.3-70b-instruct-fp8-fast", "cloudflare"))

    candidate_models.append((model, provider))
    if settings.GROQ_API_KEY and ("qwen/qwen3.8-27b", "groq") not in candidate_models:
        candidate_models.append(("qwen/qwen3.8-27b", "groq"))
    if settings.CLOUDFLARE_API_TOKEN and settings.CLOUDFLARE_ACCOUNT_ID and ("@cf/meta/llama-3.3-70b-instruct-fp8-fast", "cloudflare") not in candidate_models:
        candidate_models.append(("@cf/meta/llama-3.3-70b-instruct-fp8-fast", "cloudflare"))

    for cand_model, cand_provider in candidate_models:
        try:
            llm = get_llm_provider(model=cand_model, provider=cand_provider)
            raw = await asyncio.wait_for(
                _collect_llm_text(
                    llm,
                    [ChatMessage(role="user", content=user_msg)],
                    sys_prompt,
                    model=cand_model,
                    temperature=0.2,
                    max_tokens=1000,
                ),
                timeout=12.0,
            )
            parsed = _extract_json_block(raw)
            if isinstance(parsed, list) and parsed:
                items: List[EvalQueryItem] = []
                for idx, entry in enumerate(parsed[:max_queries], start=1):
                    if not isinstance(entry, dict) or not entry.get("question"):
                        continue
                    kws = entry.get("expected_keywords") or []
                    if isinstance(kws, str):
                        kws = [k.strip() for k in kws.split(",") if k.strip()]
                    items.append(
                        EvalQueryItem(
                            id=f"kb_q{idx}",
                            question=str(entry["question"]).strip(),
                            ground_truth_answer=str(entry.get("ground_truth_answer") or "").strip(),
                            expected_keywords=[str(k).strip().lower() for k in kws[:6] if str(k).strip()],
                        )
                    )
                if items:
                    return items
        except Exception as exc:
            logger.warning(f"LLM KB query generation failed on {cand_model or 'default'}: {exc}")

    # Extractive fallback if LLM is unavailable — build distinct per-chunk questions
    fallback_items: List[EvalQueryItem] = []
    seen_questions: set[str] = set()
    for idx, d in enumerate(sampled[:max_queries], start=1):
        text = (d.get("text") or "").strip()
        title = ((d.get("metadata") or {}).get("title") or "").strip()
        words = sorted(_extract_clean_words(text), key=len, reverse=True)[:5]
        first_sentence = re.split(r"(?<=[.!?])\s+", text)[0][:180]
        topic_phrase = ", ".join(words[:3]) if words else f"section {idx}"
        q_text = (
            f"Regarding {title}, what does the documentation explain about {topic_phrase}?"
            if title
            else f"What does the knowledge base explain about {topic_phrase}?"
        )
        if q_text in seen_questions:
            q_text = f"In part {idx} of {title or 'the knowledge base'}, what is explained about {topic_phrase}?"
        seen_questions.add(q_text)
        fallback_items.append(
            EvalQueryItem(
                id=f"kb_q{idx}",
                question=q_text,
                ground_truth_answer=first_sentence,
                expected_keywords=words,
                expected_title=title or None,
            )
        )
    return fallback_items


async def _generate_and_judge_rag_answer(
    llm: Any,
    model: Optional[str],
    question: str,
    chunks: List[RankedChunk],
    ground_truth: str,
) -> tuple[str, Optional[float], Optional[float], str]:
    """
    Generate an answer from retrieved chunks and score Faithfulness + Relevance via LLM-as-a-Judge.
    Returns (generated_answer, faithfulness, relevance, judge_reason).
    """
    if not chunks:
        return (
            "No relevant context was retrieved from the knowledge base.",
            0.0,
            0.0,
            "No chunks retrieved for this query.",
        )

    context_text = "\n\n".join(
        f"[{i}] {c.text[:900]}" for i, c in enumerate(chunks[:5], start=1)
    )

    gen_sys = (
        "You are a factual RAG assistant. Answer the user's question using ONLY the provided context. "
        "Be concise (2-4 sentences). If the context does not contain the answer, state that clearly."
    )
    gen_user = f"Context:\n{context_text}\n\nQuestion: {question}"
    generated_answer = await asyncio.wait_for(
        _collect_llm_text(
            llm,
            [ChatMessage(role="user", content=gen_user)],
            gen_sys,
            model=model,
            temperature=0.1,
            max_tokens=450,
        ),
        timeout=20.0,
    )

    judge_sys = (
        "You are a strict RAG evaluator. Score the Generated Answer from 0.0 to 1.0 on two criteria:\n"
        "1. faithfulness: Are ALL factual claims in the Generated Answer directly supported by the Retrieved Context (no hallucinations)?\n"
        "2. relevance: Does the Generated Answer directly and completely address the Question?\n"
        'Return ONLY valid JSON: {"faithfulness": 0.0, "relevance": 0.0, "reason": "brief 1-sentence justification"}'
    )
    judge_user = (
        f"Question: {question}\n"
        + (f"Reference Answer: {ground_truth}\n" if ground_truth else "")
        + f"Retrieved Context:\n{context_text}\n\n"
        + f"Generated Answer:\n{generated_answer}"
    )
    judge_raw = await asyncio.wait_for(
        _collect_llm_text(
            llm,
            [ChatMessage(role="user", content=judge_user)],
            judge_sys,
            model=model,
            temperature=0.0,
            max_tokens=220,
        ),
        timeout=15.0,
    )
    parsed = _extract_json_block(judge_raw)
    faith = max(0.0, min(1.0, float(parsed.get("faithfulness", 0.5))))
    rel = max(0.0, min(1.0, float(parsed.get("relevance", 0.5))))
    reason = str(parsed.get("reason") or "").strip()
    return generated_answer, round(faith, 3), round(rel, 3), reason


def _get_retriever(
    request: Request,
    _key: str = Depends(verify_internal_key),
    _ws: ObjectId = Depends(require_workspace_id),
) -> Retriever:
    settings = get_settings()
    client = getattr(request.app.state, "mongo_client", None)
    if client is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "SERVICE_UNAVAILABLE", "message": "Database client not ready"},
        )
    store = get_vector_store(client=client, db_name=settings.MONGODB_DB_NAME)
    return Retriever(vector_store=store)


@router.post(
    "/evaluate/generate-questions",
    response_model=GenerateQuestionsResponse,
    summary="Generate KB-specific evaluation questions for human-in-the-loop answering",
)
async def generate_eval_questions(
    body: GenerateQuestionsRequest,
    request: Request,
    _key: str = Depends(verify_internal_key),
    ws_id: ObjectId = Depends(require_workspace_id),
) -> GenerateQuestionsResponse:
    if not ObjectId.is_valid(body.knowledgeBaseId):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "INVALID_KB_ID", "message": "knowledgeBaseId must be a 24-hex ObjectId"},
        )
    kb_id = ObjectId(body.knowledgeBaseId)
    questions = await _auto_generate_kb_queries(
        request=request,
        workspace_id=ws_id,
        kb_id=kb_id,
        model=body.model,
        provider=body.provider,
        max_queries=body.max_queries,
    )
    if not questions:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={
                "code": "NO_KB_CHUNKS",
                "message": "No indexed chunks found for this Knowledge Base. Please upload or crawl a document first.",
            },
        )
    return GenerateQuestionsResponse(
        knowledgeBaseId=str(kb_id),
        questions=questions,
    )


@router.post(
    "/evaluate",
    response_model=EvaluateResponse,
    summary="Benchmark RAG retrieval and generation performance",
    description=(
        "Executes an evaluation dataset (or auto-generated KB queries) against the knowledge base, "
        "calculating Hit Rate@k, MRR, Faithfulness, and Answer Relevance metrics. "
        "Saves the report to evals/reports/."
    ),
)
async def evaluate_knowledge_base(
    body: EvaluateRequest,
    request: Request,
    _key: str = Depends(verify_internal_key),
    ws_id: ObjectId = Depends(require_workspace_id),
    retriever: Retriever = Depends(_get_retriever),
) -> EvaluateResponse:
    workspace_id = ws_id
    if not ObjectId.is_valid(body.knowledgeBaseId):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "INVALID_KB_ID", "message": "knowledgeBaseId must be a 24-hex ObjectId"},
        )
    kb_id = ObjectId(body.knowledgeBaseId)

    # 1. Load dataset (inline > auto-generated from KB > dataset file)
    query_items: List[EvalQueryItem] = []
    dataset_name = body.dataset_name or "inline"
    if body.queries:
        query_items = body.queries
    elif body.auto_generate_queries:
        dataset_name = "kb-auto-generated"
        query_items = await _auto_generate_kb_queries(
            request=request,
            workspace_id=workspace_id,
            kb_id=kb_id,
            model=body.model,
            provider=body.provider,
        )

    if not query_items and not body.queries:
        dataset_path = DATASETS_DIR / (body.dataset_name or "qa-pairs.json")
        if not dataset_path.exists():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail={"code": "DATASET_NOT_FOUND", "message": f"Dataset file {dataset_name} not found in evals/datasets/"},
            )
        try:
            with open(dataset_path, "r", encoding="utf-8") as f:
                raw_data = json.load(f)
                query_items = [EvalQueryItem(**item) for item in raw_data]
        except Exception as exc:
            logger.error(f"Failed to read evaluation dataset: {exc}")
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"code": "DATASET_PARSE_ERROR", "message": f"Could not parse dataset: {exc}"},
            )

    if not query_items:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "EMPTY_DATASET", "message": "No query items to evaluate"},
        )

    # Optional LLM provider for end-to-end RAG generation + LLM-as-a-judge
    llm_provider = None
    try:
        llm_provider = get_llm_provider(model=body.model, provider=body.provider)
    except Exception as exc:
        logger.info(f"LLM judge unavailable, using heuristic scoring fallback: {exc}")

    # 2. Evaluate queries concurrently (bounded concurrency)
    sem = asyncio.Semaphore(4)

    async def _eval_single(item: EvalQueryItem) -> tuple[EvalQueryResult, bool, float]:
        async with sem:
            try:
                res = await retriever.retrieve(
                    workspace_id=workspace_id,
                    kb_id=kb_id,
                    query=item.question,
                    top_n=body.top_k * 2,
                    top_k=body.top_k,
                    strategy=body.strategy,
                )
                chunks = res.results
            except Exception as exc:
                logger.warning(f"Evaluation query {item.id} failed: {exc}")
                chunks = []

            first_hit_rank: Optional[int] = None
            hit = False
            for rank, chunk in enumerate(chunks, start=1):
                if _is_chunk_relevant(
                    chunk,
                    item.expected_keywords,
                    item.expected_title,
                    ground_truth=item.ground_truth_answer,
                ):
                    first_hit_rank = rank
                    hit = True
                    break

            # If no explicit keywords/title/ground_truth were provided, treat non-empty retrieval as a hit
            if not hit and chunks and not item.expected_keywords and not item.expected_title and not item.ground_truth_answer:
                hit = True
                first_hit_rank = 1

            rr = (1.0 / first_hit_rank) if first_hit_rank else 0.0

            generated_answer = ""
            judge_reason = ""
            faithfulness: Optional[float] = None
            relevance: Optional[float] = None

            if llm_provider is not None:
                try:
                    generated_answer, faithfulness, relevance, judge_reason = await _generate_and_judge_rag_answer(
                        llm=llm_provider,
                        model=body.model,
                        question=item.question,
                        chunks=chunks,
                        ground_truth=item.ground_truth_answer,
                    )
                except Exception as judge_exc:
                    logger.warning(f"LLM judge failed for {item.id}, falling back to heuristic: {judge_exc}")

            if faithfulness is None:
                faithfulness = _compute_faithfulness_score(item.ground_truth_answer, chunks)
            if relevance is None:
                relevance = _compute_relevance_score(item.question, chunks)

            result = EvalQueryResult(
                id=item.id,
                question=item.question,
                ground_truth_answer=item.ground_truth_answer,
                generated_answer=generated_answer,
                judge_reason=judge_reason,
                hit=hit,
                first_hit_rank=first_hit_rank,
                reciprocal_rank=round(rr, 3),
                faithfulness_score=faithfulness,
                relevance_score=relevance,
                retrieved_chunk_ids=[c.chunkId for c in chunks],
            )
            return result, hit, rr

    outcomes = await asyncio.gather(*(_eval_single(item) for item in query_items))
    eval_results: List[EvalQueryResult] = [o[0] for o in outcomes]
    total_hits = sum(1 for o in outcomes if o[1])
    sum_rr = sum(o[2] for o in outcomes)
    sum_faithfulness = sum(r.faithfulness_score for r in eval_results)
    sum_relevance = sum(r.relevance_score for r in eval_results)

    num_q = len(query_items)
    hit_rate = round(total_hits / num_q, 3)
    mrr = round(sum_rr / num_q, 3)
    avg_faithfulness = round(sum_faithfulness / num_q, 3)
    avg_relevance = round(sum_relevance / num_q, 3)

    # 3. Persist evaluation report
    REPORTS_DIR.mkdir(parents=True, exist_ok=True)
    now_iso = datetime.now(timezone.utc).isoformat()
    report_filename = f"eval_{int(datetime.now(timezone.utc).timestamp())}.json"
    report_path = REPORTS_DIR / report_filename

    response_data = EvaluateResponse(
        timestamp=now_iso,
        dataset=dataset_name,
        knowledgeBaseId=str(kb_id),
        total_queries=num_q,
        hit_rate_at_k=hit_rate,
        mrr=mrr,
        avg_faithfulness=avg_faithfulness,
        avg_relevance=avg_relevance,
        report_file=str(report_path),
        results=eval_results,
    )

    try:
        with open(report_path, "w", encoding="utf-8") as f:
            json.dump(response_data.model_dump(), f, indent=2)
        logger.info(f"Evaluation report written to {report_path}")
    except Exception as exc:
        logger.error(f"Failed to write evaluation report file: {exc}")

    return response_data
