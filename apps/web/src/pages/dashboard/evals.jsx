import React, { useState, useEffect } from "react";
import {
  TestTube2,
  Play,
  AlertCircle,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  X,
  ExternalLink,
  Trash2,
  ChevronRight,
  ShieldCheck,
  Target,
  Database,
  Layers,
  Sparkles,
  HelpCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Skeleton, TableSkeleton } from "@/components/ui/skeleton";
import {
  getMockEvalRuns,
  getEvalRunDetails,
  runEvaluation,
  generateEvalQuestions,
  deleteEvalRun,
  getMockKnowledgeBases,
} from "@/lib/api";
import "./evals.css";

function ScoreBar({ value, color }) {
  const pct = Math.round((Number(value) || 0) * 100);
  return (
    <div className="score-bar-wrapper">
      <div className="score-bar-track">
        <div
          className="score-bar-fill"
          style={{ "--pct": `${pct}%`, "--score-color": color || "var(--accent)" }}
        />
      </div>
      <span className="score-value">{pct}%</span>
    </div>
  );
}

function statusBadge(status) {
  if (status === "completed") return <Badge variant="success" dot>Completed</Badge>;
  if (status === "running")   return <Badge variant="info" dot>Running</Badge>;
  if (status === "failed")    return <Badge variant="danger" dot>Failed</Badge>;
  return <Badge variant="neutral" dot>{status || "Pending"}</Badge>;
}

export default function EvalsPage() {
  const [runs, setRuns] = useState([]);
  const [knowledgeBases, setKnowledgeBases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Run modal state
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState(null);
  const [selectedKbId, setSelectedKbId] = useState("");
  const [selectedSuite, setSelectedSuite] = useState("Auto-Generated from KB (Recommended)");
  const [customQueriesText, setCustomQueriesText] = useState("");
  const [humanQaItems, setHumanQaItems] = useState([]);
  const [generatingQuestions, setGeneratingQuestions] = useState(false);
  const [selectedModel, setSelectedModel] = useState("gemini-3.5-flash-lite");
  const [topK, setTopK] = useState(5);

  // Inspector drawer state
  const [activeRun, setActiveRun] = useState(null);
  const [inspectLoading, setInspectLoading] = useState(false);
  const [sampleFilter, setSampleFilter] = useState("all"); // 'all' | 'hallucinated' | 'grounded'

  const loadData = async () => {
    setLoading(true);
    setError(null);
    try {
      const [runsData, kbData] = await Promise.allSettled([
        getMockEvalRuns(),
        getMockKnowledgeBases(),
      ]);

      if (runsData.status === "fulfilled" && Array.isArray(runsData.value)) {
        setRuns(runsData.value);
      }
      if (kbData.status === "fulfilled" && Array.isArray(kbData.value)) {
        setKnowledgeBases(kbData.value);
        if (kbData.value.length > 0 && !selectedKbId) {
          setSelectedKbId(kbData.value[0].id);
        }
      }
    } catch (err) {
      setError(err.message || "Failed to load evaluations");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleOpenRunModal = () => {
    setRunError(null);
    setIsModalOpen(true);
  };

  const handleGenerateQuestions = async () => {
    if (!selectedKbId) {
      setRunError("Please select a target Knowledge Base first.");
      return;
    }
    setGeneratingQuestions(true);
    setRunError(null);
    try {
      const res = await generateEvalQuestions({
        knowledgeBaseId: selectedKbId,
        model: selectedModel,
        max_queries: 5,
      });
      const qs = Array.isArray(res?.questions) ? res.questions : [];
      if (qs.length === 0) {
        setRunError("No questions could be generated from this Knowledge Base.");
      } else {
        setHumanQaItems(
          qs.map((q, idx) => ({
            id: q.id || `kb_q${idx + 1}`,
            question: q.question || "",
            expected_keywords: q.expected_keywords || [],
            humanAnswer: "",
          }))
        );
      }
    } catch (err) {
      setRunError(err.message || "Failed to generate questions from Knowledge Base.");
    } finally {
      setGeneratingQuestions(false);
    }
  };

  const handleStartEval = async (e) => {
    e.preventDefault();
    setRunning(true);
    setRunError(null);

    const activeKb = knowledgeBases.find((k) => k.id === selectedKbId);
    const kbName = activeKb ? activeKb.name : "Active Knowledge Base";

    const isHumanLoop = selectedSuite === "AI Questions + Human Answers (Human-in-the-Loop)";
    let parsedQueries;
    if (selectedSuite === "Custom Q&A Pairs") {
      const lines = customQueriesText
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      if (lines.length === 0) {
        setRunError("Please enter at least one custom question (one per line).");
        setRunning(false);
        return;
      }
      parsedQueries = lines.map((line, idx) => {
        const [qPart, truthPart] = line.split("|").map((s) => s.trim());
        return {
          id: `custom_q${idx + 1}`,
          question: qPart,
          ground_truth_answer: truthPart || "",
        };
      });
    } else if (isHumanLoop) {
      const answered = humanQaItems.filter(
        (item) => item.question.trim() && item.humanAnswer.trim()
      );
      if (answered.length === 0) {
        setRunError("Please generate AI questions and provide at least one human answer.");
        setRunning(false);
        return;
      }
      parsedQueries = answered.map((item, idx) => ({
        id: item.id || `human_q${idx + 1}`,
        question: item.question.trim(),
        ground_truth_answer: item.humanAnswer.trim(),
        expected_keywords: item.expected_keywords || [],
      }));
    }

    try {
      const result = await runEvaluation({
        knowledgeBaseId: selectedKbId,
        knowledgeBaseName: kbName,
        testSuite: selectedSuite,
        model: selectedModel,
        topK: Number(topK) || 5,
        autoGenerateQueries: selectedSuite !== "Custom Q&A Pairs" && !isHumanLoop,
        ...(parsedQueries ? { queries: parsedQueries } : {}),
      });

      // Update local runs state
      setRuns((prev) => [result, ...prev.filter((r) => r.id !== result.id)]);
      setIsModalOpen(false);
      // Auto open inspector for the newly completed run
      if (result && result.samples) {
        setActiveRun(result);
      }
    } catch (err) {
      setRunError(err.message || "Evaluation failed to execute.");
    } finally {
      setRunning(false);
    }
  };

  const handleInspectRun = async (run) => {
    setInspectLoading(true);
    setActiveRun(run);
    try {
      if (!run.samples || run.samples.length === 0) {
        const details = await getEvalRunDetails(run.id);
        if (details) {
          setActiveRun(details);
        }
      }
    } catch (err) {
      console.warn("Could not fetch detailed run samples", err);
    } finally {
      setInspectLoading(false);
    }
  };

  const handleDeleteRun = async (e, id) => {
    e.stopPropagation();
    try {
      await deleteEvalRun(id);
      setRuns((prev) => prev.filter((r) => r.id !== id));
      if (activeRun && activeRun.id === id) {
        setActiveRun(null);
      }
    } catch (err) {
      alert("Failed to delete eval run: " + err.message);
    }
  };

  // Compute aggregate stats across runs
  const completedRuns = runs.filter(
    (r) => r.status?.toLowerCase() === "completed"
  );
  const avgFaithfulness = completedRuns.length
    ? Math.round(
        (completedRuns.reduce((acc, r) => acc + (Number(r.faithfulnessScore) || 0), 0) /
          completedRuns.length) *
          100
      )
    : 0;

  const avgRelevance = completedRuns.length
    ? Math.round(
        (completedRuns.reduce((acc, r) => acc + (Number(r.relevanceScore) || 0), 0) /
          completedRuns.length) *
          100
      )
    : 0;

  const avgRecall = completedRuns.length
    ? Math.round(
        (completedRuns.reduce((acc, r) => acc + (Number(r.contextRecallScore) || 0), 0) /
          completedRuns.length) *
          100
      )
    : 0;

  const avgHallucination = completedRuns.length
    ? Math.round(
        (completedRuns.reduce((acc, r) => {
          if (r.hallucinationRate !== undefined) return acc + Number(r.hallucinationRate);
          return acc + (1 - (Number(r.faithfulnessScore) || 0));
        }, 0) /
          completedRuns.length) *
          100
      )
    : 0;

  // Filter samples for active run inspection
  const samplesList = activeRun?.samples || [];
  const filteredSamples = samplesList.filter((s) => {
    if (sampleFilter === "hallucinated") {
      return s.isHallucinated || (s.faithfulnessScore !== undefined && s.faithfulnessScore < 0.7);
    }
    if (sampleFilter === "grounded") {
      return !s.isHallucinated && (s.faithfulnessScore === undefined || s.faithfulnessScore >= 0.7);
    }
    return true;
  });

  return (
    <div className="evals-page-container">
      {/* Header */}
      <div className="page-header">
        <div>
          <h1 className="page-title">RAG Evals & Hallucination Guard</h1>
          <p className="page-desc">
            Automated benchmarks measuring groundedness (faithfulness), answer relevance, and context precision against your knowledge bases.
          </p>
        </div>
        <div style={{ display: "flex", gap: "10px" }}>
          <button
            type="button"
            className="btn btn-secondary btn-with-icon"
            onClick={loadData}
            title="Refresh runs"
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? "spin" : ""} /> Refresh
          </button>
          <button
            type="button"
            className="btn btn-primary btn-with-icon"
            onClick={handleOpenRunModal}
            aria-label="Run evaluation"
          >
            <Play size={14} /> Run Evaluation
          </button>
        </div>
      </div>

      {error && (
        <div className="eval-alert eval-alert-error" role="alert">
          <AlertCircle size={16} />
          <span>{error}</span>
        </div>
      )}

      {/* Aggregate Score KPI Cards */}
      <div className="eval-score-grid">
        <div className="eval-score-card">
          <div className="eval-score-icon-wrap" style={{ color: "var(--success)" }}>
            <ShieldCheck size={20} />
          </div>
          <div className="eval-score-val" style={{ "--score-color": "var(--success)" }}>
            {avgFaithfulness}<span className="eval-score-pct">%</span>
          </div>
          <div className="eval-score-label">Faithfulness (Grounded)</div>
          <div className="eval-score-hint">Adheres strictly to retrieved chunks</div>
        </div>

        <div className="eval-score-card">
          <div className="eval-score-icon-wrap" style={{ color: "var(--accent)" }}>
            <Target size={20} />
          </div>
          <div className="eval-score-val" style={{ "--score-color": "var(--accent)" }}>
            {avgRelevance}<span className="eval-score-pct">%</span>
          </div>
          <div className="eval-score-label">Answer Relevance</div>
          <div className="eval-score-hint">Directly answers user query</div>
        </div>

        <div className="eval-score-card">
          <div className="eval-score-icon-wrap" style={{ color: "#38bdf8" }}>
            <Layers size={20} />
          </div>
          <div className="eval-score-val" style={{ "--score-color": "#38bdf8" }}>
            {avgRecall}<span className="eval-score-pct">%</span>
          </div>
          <div className="eval-score-label">Context Recall / Hit Rate</div>
          <div className="eval-score-hint">Contains true ground context</div>
        </div>

        <div className="eval-score-card">
          <div className="eval-score-icon-wrap" style={{ color: avgHallucination > 10 ? "var(--danger)" : "var(--success)" }}>
            <AlertTriangle size={20} />
          </div>
          <div
            className="eval-score-val"
            style={{
              "--score-color": avgHallucination > 10 ? "var(--danger)" : "var(--success)",
            }}
          >
            {avgHallucination}<span className="eval-score-pct">%</span>
          </div>
          <div className="eval-score-label">Hallucination Risk</div>
          <div className="eval-score-hint">Unverified claims rate</div>
        </div>
      </div>

      {/* Runs Table Section */}
      <div className="eval-card">
        <div className="eval-card-header">
          <h2 className="eval-card-title">Evaluation Runs</h2>
          <span className="eval-runs-count">{runs.length} benchmark(s) recorded</span>
        </div>

        {loading ? (
          <TableSkeleton rows={4} columns={7} />
        ) : runs.length === 0 ? (
          <div className="eval-empty-state">
            <TestTube2 size={38} className="eval-empty-icon" />
            <h3 className="eval-empty-title">No evaluations run yet</h3>
            <p className="eval-empty-desc">
              Run your first benchmark to assess knowledge base retrieval accuracy and hallucination risks across models.
            </p>
            <button
              type="button"
              className="btn btn-primary btn-with-icon"
              onClick={handleOpenRunModal}
            >
              <Play size={14} /> Start Evaluation
            </button>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table">
              <thead>
                <tr>
                  <th>Status</th>
                  <th>Test Suite & Knowledge Base</th>
                  <th>Model</th>
                  <th>Samples</th>
                  <th className="eval-score-col">Faithfulness</th>
                  <th className="eval-score-col">Relevance</th>
                  <th className="eval-score-col">Context Recall</th>
                  <th>Run Date</th>
                  <th style={{ textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {runs.map((run) => (
                  <tr
                    key={run.id}
                    className={`eval-table-row clickable ${activeRun?.id === run.id ? "selected" : ""}`}
                    onClick={() => handleInspectRun(run)}
                  >
                    <td>{statusBadge(run.status)}</td>
                    <td className="eval-suite-cell">
                      <div className="eval-suite-text">{run.testSuite}</div>
                      {run.knowledgeBaseName && (
                        <div className="eval-kb-subtext">
                          <Database size={11} /> {run.knowledgeBaseName}
                        </div>
                      )}
                    </td>
                    <td>
                      <code className="eval-model-code">{run.model}</code>
                    </td>
                    <td className="eval-samples-cell">
                      {run.samplesCount || run.samples?.length || 0} samples
                    </td>
                    <td className="eval-score-col">
                      <ScoreBar value={run.faithfulnessScore} color="var(--success)" />
                    </td>
                    <td className="eval-score-col">
                      <ScoreBar value={run.relevanceScore} color="var(--accent)" />
                    </td>
                    <td className="eval-score-col">
                      <ScoreBar value={run.contextRecallScore} color="#38bdf8" />
                    </td>
                    <td className="eval-date-cell">
                      {run.runAt ? new Date(run.runAt).toLocaleDateString() : "Recent"}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <div className="eval-row-actions" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="btn-icon-subtle"
                          title="Inspect detailed sample metrics"
                          onClick={() => handleInspectRun(run)}
                        >
                          <ChevronRight size={16} />
                        </button>
                        <button
                          type="button"
                          className="btn-icon-subtle btn-icon-danger"
                          title="Delete run"
                          onClick={(e) => handleDeleteRun(e, run.id)}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Run Evaluation Modal */}
      {isModalOpen && (
        <div className="eval-modal-backdrop" onClick={() => !running && setIsModalOpen(false)}>
          <div
            className="eval-modal-dialog"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="eval-modal-header">
              <div className="eval-modal-title-row">
                <TestTube2 size={20} className="eval-modal-icon" />
                <h3 className="eval-modal-title">Trigger Automated RAG Benchmark</h3>
              </div>
              <button
                type="button"
                className="btn-icon-subtle"
                onClick={() => !running && setIsModalOpen(false)}
                disabled={running}
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleStartEval} className="eval-modal-form">
              {runError && (
                <div className="eval-alert eval-alert-error">
                  <AlertCircle size={15} />
                  <span>{runError}</span>
                </div>
              )}

              <div className="eval-field-group">
                <label className="eval-label">Target Knowledge Base</label>
                <select
                  className="eval-select"
                  value={selectedKbId}
                  onChange={(e) => setSelectedKbId(e.target.value)}
                  disabled={running}
                >
                  {knowledgeBases.length === 0 ? (
                    <option value="">No Knowledge Bases found (Default)</option>
                  ) : (
                    knowledgeBases.map((kb) => (
                      <option key={kb.id} value={kb.id}>
                        {kb.name} ({kb.totalChunks || kb.sourcesCount || 0} chunks)
                      </option>
                    ))
                  )}
                </select>
                <span className="eval-hint">Evaluates vector retrieval and grounding against this KB.</span>
              </div>

              <div className="eval-field-group">
                <label className="eval-label">Benchmark Test Suite</label>
                <select
                  className="eval-select"
                  value={selectedSuite}
                  onChange={(e) => setSelectedSuite(e.target.value)}
                  disabled={running}
                >
                  <option value="Auto-Generated from KB (Recommended)">Auto-Generated from KB (Recommended)</option>
                  <option value="AI Questions + Human Answers (Human-in-the-Loop)">AI Questions + Human Answers (Human-in-the-Loop)</option>
                  <option value="Custom Q&A Pairs">Custom Q&A Pairs (Enter Your Own)</option>
                  <option value="Golden Q&A Benchmark (Curated)">Golden Q&A Benchmark (Curated)</option>
                  <option value="Fact Extraction & Grounding Suite">Fact Extraction & Grounding Suite</option>
                  <option value="Adversarial / Hallucination Stress-Test">Adversarial & Distractor Stress-Test</option>
                </select>
              </div>

              {selectedSuite === "AI Questions + Human Answers (Human-in-the-Loop)" && (
                <div className="eval-field-group" style={{ gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <label className="eval-label" style={{ margin: 0 }}>
                      AI-Generated Questions & Your Expected Answers
                    </label>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: "6px 12px", fontSize: 12 }}
                      onClick={handleGenerateQuestions}
                      disabled={generatingQuestions || running || !selectedKbId}
                    >
                      {generatingQuestions ? "Generating…" : humanQaItems.length > 0 ? "Regenerate Questions" : "Generate Questions from KB"}
                    </button>
                  </div>

                  {humanQaItems.length === 0 ? (
                    <span className="eval-hint">
                      Click <strong>Generate Questions from KB</strong> to let AI propose questions from your documents, then type your expected ground-truth answer for each.
                    </span>
                  ) : (
                    <div style={{ display: "flex", flexDirection: "column", gap: 10, maxHeight: 260, overflowY: "auto", paddingRight: 4 }}>
                      {humanQaItems.map((item, idx) => (
                        <div
                          key={item.id || idx}
                          style={{
                            border: "1px solid var(--border)",
                            borderRadius: 8,
                            padding: 10,
                            background: "rgba(255,255,255,0.02)",
                            display: "flex",
                            flexDirection: "column",
                            gap: 6,
                          }}
                        >
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                            <span style={{ fontSize: 12, fontWeight: 600, color: "var(--accent)" }}>
                              Q{idx + 1}
                            </span>
                            <button
                              type="button"
                              className="btn-icon-subtle"
                              title="Remove question"
                              onClick={() => setHumanQaItems((prev) => prev.filter((_, i) => i !== idx))}
                              disabled={running}
                            >
                              <X size={14} />
                            </button>
                          </div>
                          <input
                            type="text"
                            className="eval-select"
                            value={item.question}
                            onChange={(e) => {
                              const val = e.target.value;
                              setHumanQaItems((prev) =>
                                prev.map((entry, i) => (i === idx ? { ...entry, question: val } : entry))
                              );
                            }}
                            disabled={running}
                          />
                          <textarea
                            className="eval-select"
                            rows={2}
                            style={{ resize: "vertical", fontFamily: "inherit" }}
                            placeholder="Type your expected ground-truth answer here..."
                            value={item.humanAnswer}
                            onChange={(e) => {
                              const val = e.target.value;
                              setHumanQaItems((prev) =>
                                prev.map((entry, i) => (i === idx ? { ...entry, humanAnswer: val } : entry))
                              );
                            }}
                            disabled={running}
                          />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {selectedSuite === "Custom Q&A Pairs" && (
                <div className="eval-field-group">
                  <label className="eval-label">Custom Questions (one per line)</label>
                  <textarea
                    className="eval-select"
                    rows={4}
                    style={{ resize: "vertical", fontFamily: "inherit" }}
                    placeholder={"What is the refund window? | 30 days\nWho is the author of the document?"}
                    value={customQueriesText}
                    onChange={(e) => setCustomQueriesText(e.target.value)}
                    disabled={running}
                  />
                  <span className="eval-hint">
                    Optional: add expected answer after <code>|</code> (e.g. <code>Question | Expected Answer</code>).
                  </span>
                </div>
              )}

              <div className="eval-form-row">
                <div className="eval-field-group" style={{ flex: 1 }}>
                  <label className="eval-label">Evaluation Target Model</label>
                  <select
                    className="eval-select"
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value)}
                    disabled={running}
                  >
                    <optgroup label="Google Gemini">
                      <option value="gemini-3.8-flash">Gemini 3.8 Flash (Default)</option>
                      <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
                    </optgroup>
                    <optgroup label="Cloudflare AI">
                      <option value="@cf/meta/llama-3.3-70b-instruct-fp8-fast">Llama 3.3 70B (Fast)</option>
                      <option value="@cf/meta/llama-3.1-8b-instruct">Llama 3.1 8B</option>
                    </optgroup>
                    <optgroup label="Groq">
                      <option value="qwen/qwen3.8-27b">Qwen 3.8 27B</option>
                    </optgroup>
                  </select>
                </div>

                <div className="eval-field-group" style={{ width: "110px" }}>
                  <label className="eval-label">Top-K Chunks</label>
                  <input
                    type="number"
                    className="eval-input"
                    min="1"
                    max="20"
                    value={topK}
                    onChange={(e) => setTopK(e.target.value)}
                    disabled={running}
                  />
                </div>
              </div>

              <div className="eval-modal-footer">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setIsModalOpen(false)}
                  disabled={running}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn btn-primary btn-with-icon"
                  disabled={running}
                >
                  {running ? (
                    <>
                      <RefreshCw size={14} className="spin" /> Running Benchmark...
                    </>
                  ) : (
                    <>
                      <Play size={14} /> Start Benchmark
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Sample-by-Sample Inspection Slide-over Drawer */}
      {activeRun && (
        <div className="eval-inspector-backdrop" onClick={() => setActiveRun(null)}>
          <div
            className="eval-inspector-drawer"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            {/* Inspector Header */}
            <div className="eval-inspector-header">
              <div className="eval-inspector-title-area">
                <div className="eval-inspector-badge-row">
                  {statusBadge(activeRun.status)}
                  <code className="eval-model-code">{activeRun.model}</code>
                  <span className="eval-inspector-date">
                    {activeRun.runAt ? new Date(activeRun.runAt).toLocaleString() : ""}
                  </span>
                </div>
                <h3 className="eval-inspector-title">{activeRun.testSuite}</h3>
                {activeRun.knowledgeBaseName && (
                  <div className="eval-kb-subtext">
                    <Database size={12} /> {activeRun.knowledgeBaseName}
                  </div>
                )}
              </div>
              <button
                type="button"
                className="btn-icon-subtle"
                onClick={() => setActiveRun(null)}
              >
                <X size={20} />
              </button>
            </div>

            {/* Run Score Summary in Drawer */}
            <div className="eval-inspector-scores">
              <div className="eval-inspector-score-pill">
                <span className="eval-mini-label">Faithfulness</span>
                <span className="eval-mini-val" style={{ color: "var(--success)" }}>
                  {Math.round((activeRun.faithfulnessScore || 0) * 100)}%
                </span>
              </div>
              <div className="eval-inspector-score-pill">
                <span className="eval-mini-label">Relevance</span>
                <span className="eval-mini-val" style={{ color: "var(--accent)" }}>
                  {Math.round((activeRun.relevanceScore || 0) * 100)}%
                </span>
              </div>
              <div className="eval-inspector-score-pill">
                <span className="eval-mini-label">Recall / Hit Rate</span>
                <span className="eval-mini-val" style={{ color: "#38bdf8" }}>
                  {Math.round((activeRun.contextRecallScore || 0) * 100)}%
                </span>
              </div>
              <div className="eval-inspector-score-pill">
                <span className="eval-mini-label">Hallucination</span>
                <span
                  className="eval-mini-val"
                  style={{
                    color:
                      (activeRun.hallucinationRate || 0) > 0.1
                        ? "var(--danger)"
                        : "var(--success)",
                  }}
                >
                  {Math.round(
                    (activeRun.hallucinationRate !== undefined
                      ? activeRun.hallucinationRate
                      : 1 - (activeRun.faithfulnessScore || 0.95)) * 100
                  )}
                  %
                </span>
              </div>
            </div>

            {/* Samples Breakdown */}
            <div className="eval-inspector-body">
              <div className="eval-samples-toolbar">
                <div className="eval-samples-heading">
                  <h4>Sample-by-Sample Analysis</h4>
                  <span className="eval-samples-count">
                    ({samplesList.length} total questions)
                  </span>
                </div>
                <div className="eval-filter-pills">
                  <button
                    type="button"
                    className={`eval-pill-btn ${sampleFilter === "all" ? "active" : ""}`}
                    onClick={() => setSampleFilter("all")}
                  >
                    All ({samplesList.length})
                  </button>
                  <button
                    type="button"
                    className={`eval-pill-btn ${sampleFilter === "grounded" ? "active" : ""}`}
                    onClick={() => setSampleFilter("grounded")}
                  >
                    Grounded
                  </button>
                  <button
                    type="button"
                    className={`eval-pill-btn ${sampleFilter === "hallucinated" ? "active" : ""}`}
                    onClick={() => setSampleFilter("hallucinated")}
                  >
                    Hallucination Risk
                  </button>
                </div>
              </div>

              {samplesList.length === 0 ? (
                <div className="eval-empty-samples">
                  <HelpCircle size={28} />
                  <p>No individual query samples recorded for this run.</p>
                </div>
              ) : filteredSamples.length === 0 ? (
                <div className="eval-empty-samples">
                  <CheckCircle2 size={28} style={{ color: "var(--success)" }} />
                  <p>No samples match the selected filter.</p>
                </div>
              ) : (
                <div className="eval-samples-list">
                  {filteredSamples.map((sample, idx) => {
                    const isHallu =
                      sample.isHallucinated ||
                      (sample.faithfulnessScore !== undefined && sample.faithfulnessScore < 0.7);

                    return (
                      <div
                        key={sample.id || idx}
                        className={`eval-sample-card ${isHallu ? "hallucinated" : "grounded"}`}
                      >
                        <div className="eval-sample-header">
                          <div className="eval-sample-qnum">Sample #{idx + 1}</div>
                          <div className="eval-sample-verdict">
                            {isHallu ? (
                              <span className="verdict-pill verdict-danger">
                                <AlertTriangle size={13} /> Hallucination Risk
                              </span>
                            ) : (
                              <span className="verdict-pill verdict-success">
                                <CheckCircle2 size={13} /> Fully Grounded
                              </span>
                            )}
                          </div>
                        </div>

                        <div className="eval-sample-question">
                          <strong>Query:</strong> {sample.question}
                        </div>

                        {sample.groundTruth && (
                          <div className="eval-sample-truth">
                            <strong>Expected Ground Truth:</strong> {sample.groundTruth}
                          </div>
                        )}

                        {sample.generatedAnswer && (
                          <div className="eval-sample-truth">
                            <strong>Generated RAG Answer:</strong> {sample.generatedAnswer}
                          </div>
                        )}

                        {sample.judgeReason && (
                          <div className="eval-sample-truth">
                            <strong>Judge Assessment:</strong> {sample.judgeReason}
                          </div>
                        )}

                        <div className="eval-sample-metrics-grid">
                          <div className="sample-metric-box">
                            <span className="metric-box-title">Faithfulness</span>
                            <ScoreBar
                              value={sample.faithfulnessScore ?? 0.95}
                              color={
                                (sample.faithfulnessScore ?? 0.95) >= 0.7
                                  ? "var(--success)"
                                  : "var(--danger)"
                              }
                            />
                          </div>
                          <div className="sample-metric-box">
                            <span className="metric-box-title">Answer Relevance</span>
                            <ScoreBar
                              value={sample.relevanceScore ?? 0.92}
                              color="var(--accent)"
                            />
                          </div>
                          <div className="sample-metric-box">
                            <span className="metric-box-title">Hit in Top-K</span>
                            <span
                              className={`metric-hit-tag ${
                                sample.hit !== false ? "hit-yes" : "hit-no"
                              }`}
                            >
                              {sample.hit !== false
                                ? `Hit (Rank #${sample.firstHitRank || 1})`
                                : "Miss"}
                            </span>
                          </div>
                        </div>

                        {sample.retrievedChunkIds && sample.retrievedChunkIds.length > 0 && (
                          <div className="eval-sample-chunks">
                            <span className="chunk-list-title">Retrieved Chunks:</span>
                            <div className="chunk-tags">
                              {sample.retrievedChunkIds.map((cid, cidx) => (
                                <span key={cidx} className="chunk-id-tag">
                                  #{cid.slice ? cid.slice(-8) : cid}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
