import React, { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import gsap from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowRight,
  ArrowDown,
  FileText,
  Globe,
  Database,
  Layers,
  Cpu,
  Search,
  Plug,
  Bot,
  Shield,
  MessageSquare,
  Code2,
  Copy,
  Check,
  Mail,
  HardDrive,
  Calendar,
  Github,
  CheckSquare,
  Cloud,
  Sparkles,
  ExternalLink,
  Pause,
  Play,
  Compass,
  Zap,
  Volume2,
  VolumeX,
  Eye,
} from "lucide-react";
import { useAuth } from "@/lib/auth";
import { LandingNav } from "@/components/landing/LandingNav";
import { WorkspacePreview } from "@/components/landing/WorkspacePreview";
import { QuerySimulator } from "@/components/landing/QuerySimulator";
import { SceneFallback } from "@/components/landing/SceneFallback";
import { WebGLErrorBoundary, isWebGLAvailable } from "@/components/landing/WebGLErrorBoundary";
import { SCENE_PALETTES } from "@/components/landing/scenePalettes";
import { useLandingAudio } from "@/components/landing/useLandingAudio";
import "./landing.css";

gsap.registerPlugin(ScrollTrigger);

const LandingScene3D = React.lazy(() => import("@/components/landing/LandingScene3D"));

const CHAPTER_LABELS = [
  { id: "home", code: "00", label: "CORE" },
  { id: "story-knowledge", code: "01", label: "INGEST" },
  { id: "story-processing", code: "02", label: "PROCESS" },
  { id: "story-retrieval", code: "03", label: "RETRIEVE" },
  { id: "integrations", code: "04", label: "MCP" },
  { id: "workspace", code: "05", label: "WORKSPACE" },
];

const INTEGRATIONS = [
  { id: "gmail", name: "Gmail", category: "Email", color: "#38bdf8", detail: "Read, search, draft & send emails with approval policies", icon: Mail },
  { id: "google_drive", name: "Google Drive", category: "Storage & Docs", color: "#2dd4bf", detail: "Search, inspect & manage Google Drive documents", icon: HardDrive },
  { id: "google_calendar", name: "Google Calendar", category: "Calendar", color: "#60a5fa", detail: "List availability & schedule workspace events", icon: Calendar },
  { id: "notion", name: "Notion", category: "Knowledge & Docs", color: "#a78bfa", detail: "Query pages, databases & append structured notes", icon: FileText },
  { id: "github", name: "GitHub", category: "Development", color: "#818cf8", detail: "Inspect repos, issues, pull requests & code diffs", icon: Github },
  { id: "slack", name: "Slack", category: "Communication", color: "#38bdf8", detail: "Search threads & post approved channel updates", icon: MessageSquare },
  { id: "linear", name: "Linear", category: "Project Management", color: "#94a3b8", detail: "Triage tickets, sprints & update engineering status", icon: CheckSquare },
  { id: "outlook", name: "Microsoft Outlook", category: "Email", color: "#3b82f6", detail: "Microsoft Graph inbox search & drafted replies", icon: Mail },
  { id: "onedrive", name: "Microsoft OneDrive", category: "Storage & Docs", color: "#2dd4bf", detail: "Browse & ingest Microsoft OneDrive files", icon: Cloud },
  { id: "jira", name: "Jira & Confluence", category: "Project Management", color: "#6366f1", detail: "Query Jira issues, Confluence specs & track tasks", icon: Layers },
];

const MODEL_PROVIDERS = [
  { name: "Google Gemini", models: "Gemini 3.8 / 3.6 / 3.5 Flash Lite" },
  { name: "Groq LPU", models: "Qwen 3.8 27B · GPT OSS 120B" },
  { name: "Cloudflare Workers AI", models: "Llama 3.3 70B · Qwen 2.5 Coder 32B" },
  { name: "OpenRouter", models: "NVIDIA Nemotron 3 Ultra · Gemma 4" },
];

const FEATURES = [
  {
    num: "01",
    title: "Retrieval-Augmented Generation",
    desc: "Answers grounded strictly in retrieved passages with inline citations, untrusted-data delimiter hardening, and hallucination checks.",
    icon: Sparkles,
  },
  {
    num: "02",
    title: "Document & Website Ingestion",
    desc: "High-fidelity parsing for PDF, DOCX, TXT, and CSV files plus an SSRF-safe recursive crawler with robots.txt and sitemap discovery.",
    icon: FileText,
  },
  {
    num: "03",
    title: "Intelligent Semantic Search",
    desc: "Hybrid search blending BM25 lexical matching with dense cosine similarity, refined by post-retrieval cross-encoder reranking.",
    icon: Search,
  },
  {
    num: "04",
    title: "Vector Storage & Safe Reindexing",
    desc: "384-dimensional ONNX embeddings via FastEmbed stored in MongoDB Atlas with deduplication hashing and two-phase atomic swaps.",
    icon: Database,
  },
  {
    num: "05",
    title: "MCP Server & Tool Integrations",
    desc: "Connect 10 built-in workspace apps or any custom HTTP, SSE, or STDIO Model Context Protocol server with human-in-the-loop approvals.",
    icon: Plug,
  },
  {
    num: "06",
    title: "AI-Powered Conversations",
    desc: "Streaming SSE chat with Thinking mode, live web search, file attachments, interactive code preview, and downloadable PPTX/PDF artifacts.",
    icon: MessageSquare,
  },
  {
    num: "07",
    title: "Customizable Knowledge Bases",
    desc: "Organize multi-tenant knowledge bases with workspace chunk quotas, indexing status polling, chunk inspection, and CAG caching.",
    icon: Layers,
  },
  {
    num: "08",
    title: "Multi-Provider AI Models",
    desc: "Switch seamlessly between Google Gemini, Groq LPU, Cloudflare Workers AI, and OpenRouter without changing your data pipeline.",
    icon: Cpu,
  },
  {
    num: "09",
    title: "Secure Auth, RBAC & Tenancy",
    desc: "JWT access & rotating refresh tokens, Google OAuth, workspace-scoped isolation, role permissions, API keys, and rate limiting.",
    icon: Shield,
  },
  {
    num: "10",
    title: "Embeddable Website Chatbots",
    desc: "Customize theme, prompt, and knowledge base for shareable chatbot pages or drop-in external website embedding via @rag-mcp/widget.",
    icon: Bot,
  },
];

const QUICKSTART_STEPS = [
  {
    id: "install",
    label: "1. Install Node & Python dependencies",
    cmd: "pnpm install\ncd services/ai-service && python -m venv .venv && pip install -r requirements.txt",
  },
  {
    id: "api-web",
    label: "2. Run Web Dashboard (:3000) & Node API (:8000)",
    cmd: "pnpm dev:all",
  },
  {
    id: "ai",
    label: "3. Run Python AI Service (:8001)",
    cmd: "cd services/ai-service && uvicorn app.main:app --port 8001 --reload",
  },
];

const revealVariants = {
  hidden: { opacity: 0, y: 28 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.72, ease: [0.22, 1, 0.36, 1] },
  },
};

export default function LandingPage() {
  const { isAuthenticated } = useAuth();
  const rootRef = useRef(null);
  const progressBarRef = useRef(null);
  const cursorRingRef = useRef(null);
  const cursorDotRef = useRef(null);
  const coordsRef = useRef(null);
  const progressRef = useRef({
    scroll: 0,
    smoothScroll: 0,
    scrollVelocity: 0,
    mouseX: 0,
    mouseY: 0,
    worldX: 0,
    worldZ: 0,
    dragYaw: 0,
    dragPitch: 0,
    isDragging: false,
  });
  const lastScrollRef = useRef(0);

  const [introDone, setIntroDone] = useState(false);
  const [activeSection, setActiveSection] = useState("home");
  const [activeChapterIdx, setActiveChapterIdx] = useState(0);
  const [activeNode, setActiveNode] = useState(null);
  const [activeQueryNodes, setActiveQueryNodes] = useState([]);
  const [paletteId, setPaletteId] = useState("quantum");
  const [cameraMode, setCameraMode] = useState("story");
  const [pulseToken, setPulseToken] = useState(0);
  const [webglOk, setWebglOk] = useState(() =>
    typeof window !== "undefined" ? isWebGLAvailable() : false
  );
  const [reducedMotion, setReducedMotion] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches || false
      : false
  );
  const [copiedId, setCopiedId] = useState(null);

  const audio = useLandingAudio();
  const { updateScroll } = audio;
  const activePalette = SCENE_PALETTES[paletteId] || SCENE_PALETTES.quantum;

  const triggerPulse = useCallback(() => {
    setPulseToken((n) => n + 1);
    audio.playPulse();
  }, [audio]);

  const handleSelectNode = useCallback(
    (node) => {
      setActiveNode(node);
      if (node) audio.playSelect();
    },
    [audio]
  );

  const handleQueryStateChange = useCallback(
    (nodeIds) => {
      setActiveQueryNodes(nodeIds);
      if (nodeIds?.length) audio.playQuery();
    },
    [audio]
  );

  const cycleCameraMode = useCallback(() => {
    setCameraMode((prev) => (prev === "story" ? "core" : prev === "core" ? "overview" : "story"));
    audio.playSelect();
  }, [audio]);

  const handleCardSpotlight = useCallback((e) => {
    const el = e.currentTarget;
    const rect = el.getBoundingClientRect();
    el.style.setProperty("--cx", `${(e.clientX - rect.left).toFixed(0)}px`);
    el.style.setProperty("--cy", `${(e.clientY - rect.top).toFixed(0)}px`);
  }, []);

  // Fast cinematic curtain intro reveal
  useEffect(() => {
    if (reducedMotion) {
      setIntroDone(true);
      return undefined;
    }
    const timer = setTimeout(() => setIntroDone(true), 680);
    return () => clearTimeout(timer);
  }, [reducedMotion]);

  // Press Spacebar anywhere outside inputs to trigger the 3D AI Core shockwave pulse
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.code !== "Space") return;
      const tag = e.target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "BUTTON" || tag === "A") return;
      e.preventDefault();
      triggerPulse();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [triggerPulse]);

  // Smooth pointer-driven 3D camera parallax + custom desktop reticle cursor
  useEffect(() => {
    const finePointer = window.matchMedia?.("(pointer: fine)")?.matches;
    let targetX = window.innerWidth * 0.5;
    let targetY = window.innerHeight * 0.5;
    let curX = targetX;
    let curY = targetY;
    let rafId = 0;

    const onPointerMove = (e) => {
      targetX = e.clientX;
      targetY = e.clientY;
      if (!reducedMotion) {
        progressRef.current.mouseX = (e.clientX / window.innerWidth) * 2 - 1;
        progressRef.current.mouseY = (e.clientY / window.innerHeight) * 2 - 1;
      }
      if (cursorRingRef.current) {
        const hovered = e.target?.closest?.("a, button, [role='tab']");
        cursorRingRef.current.classList.toggle("is-hover", Boolean(hovered));
      }
    };

    const tickCursor = () => {
      curX += (targetX - curX) * 0.16;
      curY += (targetY - curY) * 0.16;
      if (cursorRingRef.current) {
        cursorRingRef.current.style.transform = `translate3d(${curX}px, ${curY}px, 0) translate(-50%, -50%)`;
      }
      if (cursorDotRef.current) {
        cursorDotRef.current.style.transform = `translate3d(${targetX}px, ${targetY}px, 0) translate(-50%, -50%)`;
      }
      if (coordsRef.current) {
        const wx = progressRef.current.worldX || 0;
        const wz = progressRef.current.worldZ || 0;
        const sx = (wx >= 0 ? "+" : "") + wx.toFixed(1);
        const sz = (wz >= 0 ? "+" : "") + wz.toFixed(1);
        coordsRef.current.textContent = `X:${sx} Z:${sz}`;
      }
      rafId = window.requestAnimationFrame(tickCursor);
    };

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    if (finePointer && !reducedMotion) {
      rafId = window.requestAnimationFrame(tickCursor);
    }

    return () => {
      window.removeEventListener("pointermove", onPointerMove);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [reducedMotion]);

  // Respect OS reduced-motion preference
  useEffect(() => {
    const mq = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!mq) return undefined;
    const onChange = (e) => setReducedMotion(e.matches);
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, []);

  // GSAP ScrollTrigger choreography driving the persistent 3D universe
  useEffect(() => {
    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: rootRef.current,
        start: "top top",
        end: "bottom bottom",
        scrub: 0.4,
        onUpdate: (self) => {
          const delta = Math.abs(self.progress - lastScrollRef.current);
          lastScrollRef.current = self.progress;
          progressRef.current.scroll = self.progress;
          progressRef.current.scrollVelocity = Math.min(1.5, delta * 36);
          updateScroll(self.progress);
          if (progressBarRef.current) {
            progressBarRef.current.style.transform = `scaleX(${self.progress})`;
          }
          const idx = Math.min(
            CHAPTER_LABELS.length - 1,
            Math.floor(self.progress * CHAPTER_LABELS.length * 1.15)
          );
          setActiveChapterIdx(idx);
        },
      });

      const navTargets = ["home", "how-it-works", "integrations", "features", "documentation"];
      navTargets.forEach((id) => {
        const el = document.getElementById(id);
        if (!el) return;
        ScrollTrigger.create({
          trigger: el,
          start: "top 45%",
          end: "bottom 45%",
          onEnter: () => setActiveSection(id),
          onEnterBack: () => setActiveSection(id),
        });
      });
    }, rootRef);

    return () => ctx.revert();
  }, [updateScroll]);

  const scrollToSection = (id) => {
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const handleCopyCommand = async (id, cmd) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Ignore clipboard errors in restricted contexts
    }
  };

  const activeChapter = CHAPTER_LABELS[activeChapterIdx] || CHAPTER_LABELS[0];

  return (
    <div
      ref={rootRef}
      className="landing-root"
      style={{
        "--lp-cyan": activePalette.primary,
        "--lp-blue": activePalette.secondary,
        "--lp-violet": activePalette.accent,
      }}
    >
      {/* Cinematic Opening Reveal Curtain */}
      <AnimatePresence>
        {!introDone && (
          <motion.div
            className="landing-intro-curtain"
            initial={{ opacity: 1 }}
            exit={{ opacity: 0, transition: { duration: 0.55, ease: [0.22, 1, 0.36, 1] } }}
            aria-hidden="true"
          >
            <div className="landing-intro-core">
              <div className="landing-intro-ring" />
              <img src="/favicon.svg" alt="" width="28" height="28" />
            </div>
            <div className="landing-intro-label">INITIALIZING RAG × MCP CORE</div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Subtle Spatial Reticle Cursor (desktop fine pointers) */}
      {!reducedMotion && (
        <>
          <div ref={cursorRingRef} className="landing-cursor-ring" aria-hidden="true" />
          <div ref={cursorDotRef} className="landing-cursor-dot" aria-hidden="true" />
        </>
      )}

      {/* Persistent Fixed Scroll-Progress Hairline */}
      <div className="landing-progress-track" aria-hidden="true">
        <div ref={progressBarRef} className="landing-progress-fill" />
      </div>

      {/* Persistent Fixed 3D Universe */}
      {webglOk ? (
        <WebGLErrorBoundary
          fallback={<SceneFallback progressRef={progressRef} reducedMotion={reducedMotion} />}
        >
          <Suspense
            fallback={<SceneFallback progressRef={progressRef} reducedMotion={reducedMotion} />}
          >
            <LandingScene3D
              progressRef={progressRef}
              onSelectNode={handleSelectNode}
              activeNodeId={activeNode?.id || null}
              activeQueryNodes={activeQueryNodes}
              paletteId={paletteId}
              cameraMode={cameraMode}
              pulseToken={pulseToken}
              onTriggerPulse={triggerPulse}
              reducedMotion={reducedMotion}
              onContextLost={() => setWebglOk(false)}
            />
          </Suspense>
        </WebGLErrorBoundary>
      ) : (
        <SceneFallback progressRef={progressRef} reducedMotion={reducedMotion} />
      )}

      {/* Minimal Floating Navigation */}
      <LandingNav
        isAuthenticated={isAuthenticated}
        activeSection={activeSection}
        onNavigateSection={scrollToSection}
      />

      {/* Vertical Chapter Navigation Rail (right edge) */}
      <nav className="landing-chapter-rail" aria-label="Story chapters">
        {CHAPTER_LABELS.map((ch, idx) => (
          <button
            key={ch.id}
            type="button"
            className={`landing-rail-dot ${activeChapterIdx === idx ? "is-active" : ""}`}
            onClick={() => scrollToSection(ch.id)}
            aria-label={`Jump to ${ch.label}`}
            title={`${ch.code} — ${ch.label}`}
          >
            <span className="landing-rail-pip" />
            <span className="landing-rail-label">{ch.code}</span>
          </button>
        ))}
      </nav>

      {/* Minimalist Spatial Viewfinder Corner Brackets */}
      <div className="landing-corner-brackets" aria-hidden="true">
        <span className="lc-tl" />
        <span className="lc-tr" />
        <span className="lc-bl" />
        <span className="lc-br" />
      </div>

      {/* Bottom Telemetry & Interactive Scene Controls HUD */}
      <div className="landing-hud-left" aria-hidden="true">
        <span className="landing-hud-dot" />
        <span className="landing-hud-code">{activeChapter.code}</span>
        <span className="landing-hud-sep">{"//"}</span>
        <span className="landing-hud-label">{activeChapter.label}</span>
        <span className="landing-hud-sep landing-hud-hide-sm">·</span>
        <span ref={coordsRef} className="landing-hud-coords landing-hud-hide-sm">
          X:+0.0 Z:+0.0
        </span>
      </div>

      {/* Persistent Bottom Floating Inspector when any 3D Node / MCP Pylon is selected */}
      <div className="landing-node-dock-shell">
        <AnimatePresence>
          {activeNode && (
            <motion.div
              key={activeNode.id}
              className="landing-node-dock"
              initial={{ opacity: 0, y: 12, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8 }}
            >
              <span className="lp-node-swatch" style={{ background: activeNode.color }} />
              <span className="lp-node-cat">{activeNode.category}</span>
              <strong>{activeNode.label}</strong>
              <span className="lp-node-detail">{activeNode.detail}</span>
              <button
                type="button"
                className="lp-node-close"
                aria-label="Clear node selection"
                onClick={() => setActiveNode(null)}
              >
                ×
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="landing-hud-right">
        <button
          type="button"
          className="landing-hud-btn is-pulse"
          onClick={triggerPulse}
          title="Trigger 3D shockwave pulse (Spacebar)"
          aria-label="Trigger 3D shockwave pulse"
        >
          <Zap size={12} />
          <span>Pulse</span>
        </button>

        <button
          type="button"
          className={`landing-hud-btn landing-hud-hide-sm ${cameraMode !== "story" ? "is-pulse" : ""}`}
          onClick={cycleCameraMode}
          title="Cycle 3D camera viewpoint (Story / Core / Overview)"
          aria-label={`Switch camera mode, current: ${cameraMode}`}
        >
          <Eye size={12} />
          <span>{cameraMode === "story" ? "Story" : cameraMode === "core" ? "Core" : "Orbit"}</span>
        </button>

        <button
          type="button"
          className={`landing-hud-btn ${audio.enabled ? "is-pulse" : ""}`}
          onClick={audio.toggle}
          title={audio.enabled ? "Mute ambient soundscape" : "Enable ambient soundscape"}
          aria-label={audio.enabled ? "Mute ambient soundscape" : "Enable ambient soundscape"}
        >
          {audio.enabled ? <Volume2 size={12} /> : <VolumeX size={12} />}
          <span className="landing-hud-hide-sm">{audio.enabled ? "Sound" : "Muted"}</span>
        </button>

        <div className="landing-hud-palettes" role="group" aria-label="3D lighting palette">
          {Object.values(SCENE_PALETTES).map((pal) => (
            <button
              key={pal.id}
              type="button"
              className={`landing-palette-dot ${paletteId === pal.id ? "is-active" : ""}`}
              style={{ "--sw": pal.primary }}
              onClick={() => {
                setPaletteId(pal.id);
                audio.playSelect();
              }}
              title={`${pal.label} lighting`}
              aria-label={`Switch 3D theme to ${pal.label}`}
            />
          ))}
        </div>

        <button
          type="button"
          className="landing-hud-btn"
          onClick={() => setReducedMotion((v) => !v)}
          aria-label={reducedMotion ? "Resume 3D motion" : "Pause 3D motion"}
          title={reducedMotion ? "Resume 3D motion" : "Pause 3D motion"}
        >
          {reducedMotion ? <Play size={12} /> : <Pause size={12} />}
          <span className="landing-hud-hide-sm">{reducedMotion ? "Off" : "On"}</span>
        </button>
      </div>

      {/* Main Content Layer */}
      <main className="landing-main">
        {/* ---------------------------------------------------------------- */}
        {/* 00 — FULL-BLEED CINEMATIC HERO                                   */}
        {/* ---------------------------------------------------------------- */}
        <section id="home" className="lp-hero">
          <div className="lp-hero-inner">
            <motion.div
              className="lp-eyebrow"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.55, delay: 0.25 }}
            >
              <span className="lp-eyebrow-dot" />
              <span>RAG × MODEL CONTEXT PROTOCOL</span>
            </motion.div>

            <motion.h1
              className="lp-hero-title"
              initial={{ opacity: 0, y: 24 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.35, ease: [0.22, 1, 0.36, 1] }}
            >
              Your Knowledge.
              <br />
              <span className="lp-hero-accent">Connected to Intelligence.</span>
            </motion.h1>

            <motion.p
              className="lp-hero-sub"
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.78, delay: 0.45, ease: [0.22, 1, 0.36, 1] }}
            >
              Turn your documents, data and tools into an intelligent ecosystem powered by RAG and MCP.
            </motion.p>

            <motion.div
              className="lp-hero-ctas"
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65, delay: 0.55 }}
            >
              <button
                type="button"
                className="landing-btn landing-btn-primary landing-btn-lg"
                onClick={() => scrollToSection("how-it-works")}
              >
                Explore Rag_Mcp
                <ArrowDown size={16} />
              </button>
              <Link
                to={isAuthenticated ? "/chat" : "/register"}
                className="landing-btn landing-btn-ghost landing-btn-lg"
              >
                {isAuthenticated ? "Open Workspace" : "Get Started"}
                <ArrowRight size={16} />
              </Link>
            </motion.div>
          </div>

          <div className="lp-hero-hint" aria-hidden="true">
            <Compass size={13} />
            <span>Ripple the ice basin · Drag to orbit · Click crystal or Space to resonate</span>
          </div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* 01–03 — OPEN-CANVAS 3D STORYTELLING                              */}
        {/* ---------------------------------------------------------------- */}
        <div id="how-it-works" className="lp-story-wrap">
          <section id="story-knowledge" className="lp-story-band lp-align-left">
            <motion.div
              className="lp-story-editorial"
              variants={revealVariants}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.35 }}
            >
              <div className="lp-kicker">01 — KNOWLEDGE UNIVERSE</div>
              <h2 className="lp-section-title">
                Every document, site and database enters one unified space.
              </h2>
              <p className="lp-section-copy">
                Upload PDFs, Word documents, CSVs, and plain text, or point the SSRF-safe recursive crawler at public documentation sites. Sitemap discovery, robots.txt compliance, depth limits, and content hashing keep every workspace clean and duplicate-free.
              </p>
              <div className="lp-tag-strip">
                <span><FileText size={13} /> PDF · DOCX · CSV · TXT</span>
                <span><Globe size={13} /> SSRF-Safe Crawler</span>
                <span><Database size={13} /> Multi-Tenant</span>
              </div>
            </motion.div>
          </section>

          <section id="story-processing" className="lp-story-band lp-align-right">
            <motion.div
              className="lp-story-editorial"
              variants={revealVariants}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.35 }}
            >
              <div className="lp-kicker">02 — INTELLIGENCE PROCESSING</div>
              <h2 className="lp-section-title">
                Raw text transforms into high-dimensional meaning.
              </h2>
              <p className="lp-section-copy">
                Documents flow through a deterministic Python ingestion pipeline — extracted cleanly, split along semantic boundaries, embedded locally with ONNX models, and staged atomically before live search traffic ever sees them.
              </p>
              <ol className="lp-pipeline-steps">
                <li>
                  <span className="lp-step-idx">01</span>
                  <div>
                    <strong>Parse</strong>
                    <span>PyMuPDF &amp; python-docx structural extraction</span>
                  </div>
                </li>
                <li>
                  <span className="lp-step-idx">02</span>
                  <div>
                    <strong>Chunk</strong>
                    <span>Metadata-preserving semantic segments with deduplication</span>
                  </div>
                </li>
                <li>
                  <span className="lp-step-idx">03</span>
                  <div>
                    <strong>Embed</strong>
                    <span>FastEmbed ONNX (BAAI/bge-small-en-v1.5, 384 dimensions)</span>
                  </div>
                </li>
                <li>
                  <span className="lp-step-idx">04</span>
                  <div>
                    <strong>Store</strong>
                    <span>MongoDB Atlas Vector Search with two-phase reindexing</span>
                  </div>
                </li>
              </ol>
            </motion.div>
          </section>

          <section id="story-retrieval" className="lp-story-band lp-align-left">
            <motion.div
              className="lp-story-editorial"
              variants={revealVariants}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.35 }}
            >
              <div className="lp-kicker">03 — INTELLIGENT RETRIEVAL</div>
              <h2 className="lp-section-title">
                Queries travel through hybrid search to grounded truth.
              </h2>
              <p className="lp-section-copy">
                Rag_Mcp fuses BM25 keyword matching with dense vector similarity, reranks top candidates, checks its CAG cache, and constructs a delimiter-hardened prompt so models answer strictly from verified passages with clickable citations.
              </p>
              <div className="lp-flow-diagram" aria-label="Retrieval pipeline flow">
                <div className="lp-flow-node">User Query</div>
                <ArrowRight size={14} className="lp-flow-arrow" />
                <div className="lp-flow-node is-cyan">Vector + BM25</div>
                <ArrowRight size={14} className="lp-flow-arrow" />
                <div className="lp-flow-node is-violet">Reranker</div>
                <ArrowRight size={14} className="lp-flow-arrow" />
                <div className="lp-flow-node is-blue">Cited Answer</div>
              </div>

              <QuerySimulator
                onQueryStateChange={handleQueryStateChange}
                onTriggerPulse={triggerPulse}
              />
            </motion.div>
          </section>
        </div>

        {/* ---------------------------------------------------------------- */}
        {/* 04 — MCP ECOSYSTEM (#integrations)                               */}
        {/* ---------------------------------------------------------------- */}
        <section id="integrations" className="lp-section">
          <motion.div
            className="lp-section-head lp-centered"
            variants={revealVariants}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.25 }}
          >
            <div className="lp-kicker">04 — MCP ECOSYSTEM</div>
            <h2 className="lp-section-title">
              External tools, APIs and AI models wired directly into chat.
            </h2>
            <p className="lp-section-copy">
              Built on the open Model Context Protocol specification. Connect built-in workspace apps or custom MCP servers over HTTP, SSE, or STDIO — click or hover any integration below to illuminate its 3D sanctuary pylon.
            </p>
          </motion.div>

          <div className="lp-integrations-grid">
            {INTEGRATIONS.map((app) => {
              const Icon = app.icon;
              const isLinked = activeNode?.id === app.id;
              return (
                <button
                  key={app.name}
                  type="button"
                  className={`lp-integration-tile lp-spotlight ${isLinked ? "is-linked" : ""}`}
                  onPointerMove={handleCardSpotlight}
                  onMouseEnter={() =>
                    setActiveNode({
                      id: app.id,
                      label: app.name,
                      category: app.category.toUpperCase(),
                      detail: app.detail,
                      color: app.color,
                    })
                  }
                  onClick={() =>
                    handleSelectNode({
                      id: app.id,
                      label: app.name,
                      category: app.category.toUpperCase(),
                      detail: app.detail,
                      color: app.color,
                    })
                  }
                >
                  <div className="lp-integration-icon">
                    <Icon size={18} />
                  </div>
                  <div className="lp-integration-meta">
                    <div className="lp-integration-name">{app.name}</div>
                    <div className="lp-integration-cat">{app.category}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <div className="lp-providers-bar">
            <div className="lp-providers-label">MULTI-MODEL ORCHESTRATION</div>
            <div className="lp-providers-grid">
              {MODEL_PROVIDERS.map((p) => (
                <div key={p.name} className="lp-provider-item">
                  <strong>{p.name}</strong>
                  <span>{p.models}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* 05 — AI WORKSPACE PREVIEW (#workspace)                           */}
        {/* ---------------------------------------------------------------- */}
        <section id="workspace" className="lp-section">
          <motion.div
            className="lp-section-head lp-centered"
            variants={revealVariants}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.25 }}
          >
            <div className="lp-kicker">05 — AI WORKSPACE</div>
            <h2 className="lp-section-title">Inside the Rag_Mcp Studio.</h2>
            <p className="lp-section-copy">
              Explore the core workflows built into the platform — grounded multi-model chat, knowledge base indexing, human-in-the-loop MCP approvals, and automated RAG evaluation benchmarks.
            </p>
          </motion.div>

          <motion.div
            variants={revealVariants}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
          >
            <WorkspacePreview />
          </motion.div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* PLATFORM FEATURES (#features)                                    */}
        {/* ---------------------------------------------------------------- */}
        <section id="features" className="lp-section">
          <motion.div
            className="lp-section-head"
            variants={revealVariants}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.2 }}
          >
            <div className="lp-kicker">PLATFORM CAPABILITIES</div>
            <h2 className="lp-section-title">Real engineering, end to end.</h2>
            <p className="lp-section-copy">
              Every capability shown below is implemented in this repository — from FastEmbed ONNX ingestion and hybrid retrieval to OAuth-connected MCP execution and embeddable widgets.
            </p>
          </motion.div>

          <div className="lp-features-grid">
            {FEATURES.map((feat) => {
              const Icon = feat.icon;
              return (
                <article
                  key={feat.num}
                  className="lp-feature-item lp-spotlight"
                  onPointerMove={handleCardSpotlight}
                >
                  <div className="lp-feature-top">
                    <span className="lp-feature-num">{feat.num}</span>
                    <Icon size={17} className="lp-feature-icon" />
                  </div>
                  <h3 className="lp-feature-title">{feat.title}</h3>
                  <p className="lp-feature-desc">{feat.desc}</p>
                </article>
              );
            })}
          </div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* DOCUMENTATION & ARCHITECTURE (#documentation)                    */}
        {/* ---------------------------------------------------------------- */}
        <section id="documentation" className="lp-section">
          <div className="lp-docs-grid">
            <motion.div
              className="lp-docs-info"
              variants={revealVariants}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.25 }}
            >
              <div className="lp-kicker">DOCUMENTATION &amp; ARCHITECTURE</div>
              <h2 className="lp-section-title">
                Three-tier monorepo ready for local dev or cloud deploy.
              </h2>
              <p className="lp-section-copy">
                Clean separation between the React 18 + Vite client, Node.js/Express API with JWT RBAC &amp; MCP execution, and Python 3.12 FastAPI AI service running FastEmbed ONNX and hybrid search.
              </p>

              <div className="lp-arch-stack">
                <div className="lp-arch-row">
                  <code>apps/web</code>
                  <span>React 18, Vite, SSE Chat, Artifacts &amp; Evals UI</span>
                </div>
                <div className="lp-arch-row">
                  <code>apps/api</code>
                  <span>Node.js, Express, Mongoose, JWT Auth &amp; MCP Runner</span>
                </div>
                <div className="lp-arch-row">
                  <code>services/ai-service</code>
                  <span>Python 3.12, FastAPI, PyMuPDF, FastEmbed &amp; Reranker</span>
                </div>
                <div className="lp-arch-row">
                  <code>packages/widget</code>
                  <span>Embeddable JavaScript chatbot widget</span>
                </div>
              </div>

              <div className="lp-docs-links">
                <a
                  href="https://github.com/Priyanshujindal/Rag_Mcp#readme"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="landing-btn landing-btn-ghost landing-btn-sm"
                >
                  <Code2 size={14} />
                  View Full README
                  <ExternalLink size={12} />
                </a>
                <Link to="/register" className="landing-btn landing-btn-primary landing-btn-sm">
                  Launch Workspace
                  <ArrowRight size={14} />
                </Link>
              </div>
            </motion.div>

            <motion.div
              className="lp-docs-code"
              variants={revealVariants}
              initial="hidden"
              whileInView="visible"
              viewport={{ once: true, amount: 0.25 }}
            >
              <div className="lp-docs-code-title">QUICKSTART</div>
              {QUICKSTART_STEPS.map((step) => (
                <div key={step.id} className="lp-cmd-block">
                  <div className="lp-cmd-head">
                    <span>{step.label}</span>
                    <button
                      type="button"
                      className="lp-cmd-copy"
                      onClick={() => handleCopyCommand(step.id, step.cmd)}
                      aria-label={`Copy command: ${step.label}`}
                    >
                      {copiedId === step.id ? <Check size={13} /> : <Copy size={13} />}
                      <span>{copiedId === step.id ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <pre className="lp-cmd-pre">
                    <code>{step.cmd}</code>
                  </pre>
                </div>
              ))}
            </motion.div>
          </div>
        </section>

        {/* ---------------------------------------------------------------- */}
        {/* CLOSING CTA                                                      */}
        {/* ---------------------------------------------------------------- */}
        <section className="lp-closing">
          <motion.div
            className="lp-closing-inner"
            variants={revealVariants}
            initial="hidden"
            whileInView="visible"
            viewport={{ once: true, amount: 0.35 }}
          >
            <div className="lp-kicker">ENTER THE WORKSPACE</div>
            <h2 className="lp-closing-title">
              Ready to connect your knowledge to intelligence?
            </h2>
            <p className="lp-closing-sub">
              Create your workspace, ingest your first knowledge base, and connect MCP tools in minutes.
            </p>
            <div className="lp-hero-ctas">
              <Link
                to={isAuthenticated ? "/chat" : "/register"}
                className="landing-btn landing-btn-primary landing-btn-lg"
              >
                {isAuthenticated ? "Open Workspace" : "Get Started"}
                <ArrowRight size={16} />
              </Link>
              {!isAuthenticated && (
                <Link to="/login" className="landing-btn landing-btn-ghost landing-btn-lg">
                  Sign In
                </Link>
              )}
            </div>
          </motion.div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-footer-inner">
          <div className="lp-footer-brand">
            <img src="/favicon.svg" alt="" width="18" height="18" />
            <span>Rag_Mcp</span>
            <span className="lp-footer-copy">© {new Date().getFullYear()} Priyanshu Jindal</span>
          </div>
          <div className="lp-footer-links">
            <a href="#features" onClick={(e) => { e.preventDefault(); scrollToSection("features"); }}>
              Features
            </a>
            <a href="#integrations" onClick={(e) => { e.preventDefault(); scrollToSection("integrations"); }}>
              Integrations
            </a>
            <a href="#documentation" onClick={(e) => { e.preventDefault(); scrollToSection("documentation"); }}>
              Docs
            </a>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
            <a
              href="https://github.com/Priyanshujindal/Rag_Mcp"
              target="_blank"
              rel="noopener noreferrer"
            >
              GitHub
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}
