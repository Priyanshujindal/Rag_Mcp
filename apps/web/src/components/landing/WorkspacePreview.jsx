import React, { useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  MessageSquare,
  Database,
  ShieldCheck,
  BarChart3,
  FileText,
  Globe,
  Check,
  X,
  Sparkles,
  Bot,
  Plug,
  Terminal,
} from "lucide-react";

const TABS = [
  { id: "chat", label: "AI Chat & Citations", icon: MessageSquare },
  { id: "kb", label: "Knowledge Bases", icon: Database },
  { id: "mcp", label: "MCP Approvals", icon: ShieldCheck },
  { id: "evals", label: "RAG Evals", icon: BarChart3 },
];

const KB_SOURCES = [
  { name: "architecture-spec.pdf", type: "PDF", chunks: 142, status: "INDEXED", icon: FileText },
  { name: "docs.rag-mcp.ai", type: "URL", chunks: 386, status: "INDEXED", icon: Globe },
  { name: "api-reference.docx", type: "DOCX", chunks: 94, status: "INDEXED", icon: FileText },
  { name: "pricing-tiers.csv", type: "CSV", chunks: 28, status: "INDEXED", icon: FileText },
];

const EVAL_METRICS = [
  { label: "Faithfulness", value: 94, note: "Grounded strictly in retrieved passages" },
  { label: "Answer Relevance", value: 91, note: "Direct alignment with user query intent" },
  { label: "Context Recall / MRR", value: 88, note: "Dense vector + BM25 + cross-encoder rerank" },
  { label: "Low Hallucination Risk", value: 96, note: "Delimiter-hardened untrusted data boundary" },
];

/**
 * Interactive miniature preview of the real Rag_Mcp dashboard modules.
 * Visitors can switch tabs and simulate MCP human-in-the-loop approval.
 */
export function WorkspacePreview() {
  const [activeTab, setActiveTab] = useState("chat");
  const [approvalState, setApprovalState] = useState("pending"); // pending | approved | rejected
  const [selectedModel, setSelectedModel] = useState("Gemini 3.5 Flash Lite");
  const frameRef = useRef(null);

  // Subtle interactive 3D perspective tilt & specular glare following the cursor
  const handleMouseMove = (e) => {
    const el = frameRef.current;
    if (!el || window.innerWidth <= 900) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rotY = (px - 0.5) * 6;
    const rotX = (0.5 - py) * 5;
    el.style.transform = `perspective(1400px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg)`;
    el.style.setProperty("--mx", `${(px * 100).toFixed(1)}%`);
    el.style.setProperty("--my", `${(py * 100).toFixed(1)}%`);
  };

  const handleMouseLeave = () => {
    const el = frameRef.current;
    if (!el) return;
    el.style.transform = "perspective(1400px) rotateX(0deg) rotateY(0deg)";
  };

  return (
    <div
      ref={frameRef}
      className="lp-workspace-frame"
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
    >
      <div className="lp-workspace-glare" aria-hidden="true" />
      {/* Top chrome bar */}
      <div className="lp-ws-chrome">
        <div className="lp-ws-dots" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <div className="lp-ws-url">rag-mcp-seven.vercel.app/chat</div>
        <div className="lp-ws-status">
          <span className="lp-ws-status-dot" />
          Live Preview
        </div>
      </div>

      {/* Main layout */}
      <div className="lp-ws-body">
        {/* Mini Sidebar */}
        <aside className="lp-ws-sidebar" aria-label="Workspace preview modules">
          <div className="lp-ws-brand">
            <img src="/favicon.svg" alt="" width="16" height="16" />
            <span>Rag_Mcp Studio</span>
          </div>
          <div className="lp-ws-tabs" role="tablist">
            {TABS.map((tab) => {
              const Icon = tab.icon;
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`lp-ws-tab ${isActive ? "is-active" : ""}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon size={15} />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>
          <div className="lp-ws-meta">
            <div className="lp-ws-meta-label">ACTIVE PIPELINE</div>
            <div className="lp-ws-meta-val">FastEmbed 384d · BM25</div>
            <div className="lp-ws-meta-val">MongoDB Atlas Vector</div>
          </div>
        </aside>

        {/* Active View */}
        <div className="lp-ws-main">
          <AnimatePresence mode="wait">
            {activeTab === "chat" && (
              <motion.div
                key="chat"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="lp-ws-panel"
              >
                <div className="lp-ws-panel-head">
                  <div className="lp-ws-mode-pill">Knowledge Base · RAG</div>
                  <div className="lp-ws-model-switcher" role="group" aria-label="Preview model">
                    {["Gemini 3.5 Flash Lite", "Qwen 3.8 27B", "Llama 3.3 70B"].map((m) => (
                      <button
                        key={m}
                        type="button"
                        className={`lp-ws-model-btn ${selectedModel === m ? "is-active" : ""}`}
                        onClick={() => setSelectedModel(m)}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="lp-ws-chat-feed">
                  <div className="lp-ws-msg lp-ws-msg-user">
                    How does Rag_Mcp prevent stale answers when we update a Knowledge Base?
                  </div>
                  <div className="lp-ws-msg lp-ws-msg-ai">
                    <div className="lp-ws-ai-avatar">
                      <Bot size={14} />
                    </div>
                    <div className="lp-ws-ai-body">
                      <p>
                        When a document is reindexed, Rag_Mcp uses <strong>two-phase atomic swapping</strong> so existing vectors remain searchable until new chunks finish embedding{" "}
                        <span className="lp-cite">[1]</span>. It immediately invalidates the workspace <strong>CAG retrieval cache</strong> so updated sources are never shadowed by prior answers{" "}
                        <span className="lp-cite">[2]</span>.
                      </p>
                      <div className="lp-ws-citations">
                        <span className="lp-ws-chip">
                          <FileText size={11} />
                          architecture-spec.pdf
                        </span>
                        <span className="lp-ws-chip">
                          <Globe size={11} />
                          docs.rag-mcp.ai
                        </span>
                        <span className="lp-ws-model-tag">
                          <Sparkles size={11} />
                          {selectedModel}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              </motion.div>
            )}

            {activeTab === "kb" && (
              <motion.div
                key="kb"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="lp-ws-panel"
              >
                <div className="lp-ws-panel-head">
                  <div>
                    <div className="lp-ws-panel-title">Product Engineering KB</div>
                    <div className="lp-ws-panel-sub">4 sources · 650 indexed chunks · Deduplication active</div>
                  </div>
                  <div className="lp-ws-badge-ok">ACTIVE</div>
                </div>

                <div className="lp-ws-source-list">
                  {KB_SOURCES.map((src) => {
                    const Icon = src.icon;
                    return (
                      <div key={src.name} className="lp-ws-source-row">
                        <div className="lp-ws-source-name">
                          <Icon size={14} />
                          <span>{src.name}</span>
                        </div>
                        <span className="lp-ws-source-type">{src.type}</span>
                        <span className="lp-ws-source-chunks">{src.chunks} chunks</span>
                        <span className="lp-ws-badge-ok">{src.status}</span>
                      </div>
                    );
                  })}
                </div>
              </motion.div>
            )}

            {activeTab === "mcp" && (
              <motion.div
                key="mcp"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="lp-ws-panel"
              >
                <div className="lp-ws-panel-head">
                  <div className="lp-ws-panel-title">
                    <Plug size={15} />
                    Human-in-the-Loop Tool Approval
                  </div>
                  <span className="lp-ws-source-type">POLICY: ALWAYS_ASK</span>
                </div>

                <div className="lp-ws-tool-card">
                  <div className="lp-ws-tool-head">
                    <Terminal size={14} />
                    <code>gmail.send_email</code>
                    <span
                      className={`lp-ws-tool-state is-${approvalState}`}
                    >
                      {approvalState.toUpperCase()}
                    </span>
                  </div>
                  <pre className="lp-ws-tool-args">
{`{
  "to": "engineering@company.com",
  "subject": "Q4 Architecture Review Summary",
  "body": "Attached is the grounded RAG summary..."
}`}
                  </pre>

                  <div className="lp-ws-tool-actions">
                    {approvalState === "pending" ? (
                      <>
                        <button
                          type="button"
                          className="landing-btn landing-btn-primary landing-btn-sm"
                          onClick={() => setApprovalState("approved")}
                        >
                          <Check size={13} />
                          Approve &amp; Execute
                        </button>
                        <button
                          type="button"
                          className="landing-btn landing-btn-ghost landing-btn-sm"
                          onClick={() => setApprovalState("rejected")}
                        >
                          <X size={13} />
                          Reject
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="landing-btn landing-btn-ghost landing-btn-sm"
                        onClick={() => setApprovalState("pending")}
                      >
                        Reset Simulation
                      </button>
                    )}
                  </div>
                  {approvalState === "approved" && (
                    <div className="lp-ws-tool-feedback is-ok">
                      Tool execution logged to audit trail · Status: success
                    </div>
                  )}
                  {approvalState === "rejected" && (
                    <div className="lp-ws-tool-feedback is-err">
                      Execution blocked before external mutation · Logged to audit trail
                    </div>
                  )}
                </div>
              </motion.div>
            )}

            {activeTab === "evals" && (
              <motion.div
                key="evals"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.22 }}
                className="lp-ws-panel"
              >
                <div className="lp-ws-panel-head">
                  <div>
                    <div className="lp-ws-panel-title">Automated Benchmark Evaluation</div>
                    <div className="lp-ws-panel-sub">Sample run illustration · Supports human-in-the-loop Q&amp;A</div>
                  </div>
                  <div className="lp-ws-badge-ok">COMPLETED</div>
                </div>

                <div className="lp-ws-eval-grid">
                  {EVAL_METRICS.map((m) => (
                    <div key={m.label} className="lp-ws-eval-row">
                      <div className="lp-ws-eval-top">
                        <span>{m.label}</span>
                        <strong>{m.value}%</strong>
                      </div>
                      <div className="lp-ws-eval-track">
                        <motion.div
                          className="lp-ws-eval-fill"
                          initial={{ width: 0 }}
                          animate={{ width: `${m.value}%` }}
                          transition={{ duration: 0.55, ease: "easeOut" }}
                        />
                      </div>
                      <div className="lp-ws-eval-note">{m.note}</div>
                    </div>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
