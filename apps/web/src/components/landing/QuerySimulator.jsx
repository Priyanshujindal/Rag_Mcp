import React, { useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Send, Sparkles, RotateCcw, CheckCircle2, Radio } from "lucide-react";
import { QUERY_PRESETS, resolveQueryMatch } from "./queryPresets";

const STAGES = [
  "EMBEDDING 384D",
  "BM25 + VECTOR",
  "RERANKING",
  "GROUNDED ANSWER",
];

/**
 * Interactive 3D Live RAG Query Simulator.
 * Fires real node illumination and laser retrieval beams inside LandingScene3D.
 */
export function QuerySimulator({ onQueryStateChange, onTriggerPulse }) {
  const [input, setInput] = useState("");
  const [activeMatch, setActiveMatch] = useState(null);
  const [stageIdx, setStageIdx] = useState(-1);
  const [streamedText, setStreamedText] = useState("");
  const timersRef = useRef([]);

  const clearTimers = () => {
    timersRef.current.forEach((id) => {
      clearTimeout(id);
      clearInterval(id);
    });
    timersRef.current = [];
  };

  useEffect(() => () => clearTimers(), []);

  const runSimulation = (rawPrompt) => {
    clearTimers();
    const match = resolveQueryMatch(rawPrompt);
    setInput(match.prompt);
    setActiveMatch(match);
    setStreamedText("");
    setStageIdx(0);
    onTriggerPulse?.();
    onQueryStateChange?.(match.nodeIds);

    // Step through retrieval pipeline stages while 3D nodes & comets fire
    timersRef.current.push(
      setTimeout(() => setStageIdx(1), 420),
      setTimeout(() => setStageIdx(2), 920),
      setTimeout(() => {
        setStageIdx(3);
        const words = match.answer.split(" ");
        let cursor = 0;
        const id = setInterval(() => {
          cursor += 2;
          setStreamedText(words.slice(0, cursor).join(" "));
          if (cursor >= words.length) {
            clearInterval(id);
          }
        }, 42);
        timersRef.current.push(id);
      }, 1450)
    );
  };

  const resetSimulation = () => {
    clearTimers();
    setActiveMatch(null);
    setStageIdx(-1);
    setStreamedText("");
    setInput("");
    onQueryStateChange?.([]);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    runSimulation(input || QUERY_PRESETS[0].prompt);
  };

  return (
    <div className="lp-qsim">
      <div className="lp-qsim-head">
        <span className="lp-qsim-badge">
          <Radio size={11} />
          3D QUERY SIMULATOR
        </span>
        <span className="lp-qsim-note">Lights up matching nodes in the 3D scene</span>
      </div>

      <form className="lp-qsim-form" onSubmit={handleSubmit}>
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask about hybrid search, reindexing, or MCP..."
          aria-label="Simulate a RAG query in the 3D scene"
          className="lp-qsim-input"
        />
        <button
          type="submit"
          className="lp-qsim-send"
          aria-label="Run 3D query simulation"
        >
          <Send size={14} />
          <span>Trace</span>
        </button>
      </form>

      <div className="lp-qsim-presets">
        {QUERY_PRESETS.map((p) => (
          <button
            key={p.id}
            type="button"
            className={`lp-qsim-chip ${activeMatch?.id === p.id ? "is-active" : ""}`}
            onClick={() => runSimulation(p.prompt)}
          >
            {p.id === "hybrid" && "Hybrid Search"}
            {p.id === "reindex" && "Atomic Reindex"}
            {p.id === "mcp" && "MCP Approvals"}
          </button>
        ))}
        {activeMatch && (
          <button
            type="button"
            className="lp-qsim-reset"
            onClick={resetSimulation}
            aria-label="Clear simulation"
          >
            <RotateCcw size={11} />
            <span>Reset</span>
          </button>
        )}
      </div>

      <AnimatePresence>
        {activeMatch && (
          <motion.div
            key={activeMatch.id + activeMatch.prompt}
            className="lp-qsim-output"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.25 }}
          >
            <div className="lp-qsim-stages">
              {STAGES.map((label, idx) => (
                <span
                  key={label}
                  className={`lp-qsim-stage ${
                    idx < stageIdx ? "is-done" : idx === stageIdx ? "is-active" : ""
                  }`}
                >
                  {idx < stageIdx && <CheckCircle2 size={10} />}
                  {label}
                </span>
              ))}
            </div>

            {streamedText && (
              <p className="lp-qsim-answer">{streamedText}</p>
            )}

            {stageIdx === 3 && (
              <div className="lp-qsim-citations">
                <Sparkles size={11} />
                {activeMatch.citations.map((c) => (
                  <span key={c} className="lp-qsim-cite">{c}</span>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
