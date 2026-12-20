/**
 * Preset real Rag_Mcp queries for the interactive 3D Live Query Simulator.
 * Pure JS (no Three.js import) so eager landing bundles stay lean.
 */
export const QUERY_PRESETS = [
  {
    id: "hybrid",
    prompt: "How does hybrid BM25 + vector search work?",
    nodeIds: ["documents", "vectors", "models"],
    answer:
      "Incoming queries are scored concurrently via lexical BM25 matching and 384-dim FastEmbed cosine similarity inside MongoDB Atlas. Top candidates merge through cross-encoder reranking before reaching the selected LLM with inline citations.",
    citations: ["Vector Store · FastEmbed 384d", "AI Models · Rerank Pipeline"],
    keywords: ["bm25", "vector", "search", "hybrid", "embed", "semantic", "rerank", "rank"],
  },
  {
    id: "reindex",
    prompt: "What happens during two-phase atomic reindexing?",
    nodeIds: ["documents", "vectors", "evals"],
    answer:
      "New chunks are parsed, deduplicated by content hash, and embedded in staging while live traffic keeps querying the existing index. Only after all vectors succeed does Rag_Mcp swap atomically and clear the workspace CAG cache.",
    citations: ["Documents · Content Hashing", "RAG Evals · Freshness Check"],
    keywords: ["reindex", "swap", "atomic", "update", "cache", "cag", "stale", "upload", "pdf", "doc"],
  },
  {
    id: "mcp",
    prompt: "Which MCP actions require human approval?",
    nodeIds: ["mcp", "models", "evals"],
    answer:
      "Connected workspace apps (Gmail, Drive, Calendar, Notion, GitHub, Slack, Linear, Outlook, OneDrive, Jira) and custom MCP servers run behind configurable approval policies. Mutating calls pause for confirmation and log to the audit trail.",
    citations: ["MCP Tools · 10 Built-in Apps", "Models · Policy Guard"],
    keywords: ["mcp", "tool", "approval", "gmail", "github", "slack", "notion", "oauth", "security", "auth"],
  },
];

export function resolveQueryMatch(rawText) {
  const clean = String(rawText || "").trim();
  const lower = clean.toLowerCase();
  if (!clean) return QUERY_PRESETS[0];

  const exact = QUERY_PRESETS.find((p) => p.prompt.toLowerCase() === lower);
  if (exact) return exact;

  let best = null;
  let bestScore = 0;
  for (const preset of QUERY_PRESETS) {
    const score = preset.keywords.reduce((acc, kw) => acc + (lower.includes(kw) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = preset;
    }
  }

  if (best && bestScore > 0) {
    return { ...best, prompt: clean };
  }

  return {
    id: "custom",
    prompt: clean,
    nodeIds: ["documents", "vectors", "models", "mcp"],
    answer:
      "In the live Rag_Mcp workspace, this query traverses your tenant-scoped knowledge base (FastEmbed 384d + BM25), checks the CAG cache, applies delimiter hardening, and invokes connected MCP tools only when approved.",
    citations: ["Documents · Tenant KB", "Vector Store · Hybrid RAG"],
  };
}
