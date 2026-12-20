import * as THREE from "three";
export { SCENE_PALETTES } from "./scenePalettes";

/**
 * Real Rag_Mcp ecosystem clusters represented as interactive 3D core nodes.
 */
export const CORE_NODES = [
  {
    id: "documents",
    label: "Documents",
    detail: "PDF, DOCX, TXT, CSV & SSRF-Safe Web Crawl",
    color: "#22d3ee",
    position: [-3.2, 1.3, 0.9],
    category: "INGESTION",
  },
  {
    id: "vectors",
    label: "Vector Store",
    detail: "MongoDB Atlas + FastEmbed 384d + BM25",
    color: "#3b82f6",
    position: [3.15, 1.55, -0.45],
    category: "STORAGE",
  },
  {
    id: "models",
    label: "AI Models",
    detail: "Gemini, Groq, Cloudflare & OpenRouter",
    color: "#a78bfa",
    position: [3.3, -1.15, 0.95],
    category: "INFERENCE",
  },
  {
    id: "mcp",
    label: "MCP Tools",
    detail: "10 Built-in Apps + Custom MCP Servers",
    color: "#38bdf8",
    position: [-3.05, -1.25, 0.5],
    category: "ECOSYSTEM",
  },
  {
    id: "evals",
    label: "RAG Evals",
    detail: "Faithfulness, Relevance & Recall / MRR",
    color: "#8b5cf6",
    position: [0.1, 2.75, -1.1],
    category: "QUALITY",
  },
];

/**
 * Real MCP / Connected App integrations mapped to the outer orbital ring (Section 4).
 */
export const MCP_ORBIT_NODES = [
  { id: "gmail", label: "Gmail", category: "EMAIL", detail: "Read, search, draft & send emails with approval policies", color: "#38bdf8" },
  { id: "google_drive", label: "Drive", category: "STORAGE", detail: "Search, inspect & manage Google Drive documents", color: "#2dd4bf" },
  { id: "google_calendar", label: "Calendar", category: "CALENDAR", detail: "List availability & schedule workspace events", color: "#60a5fa" },
  { id: "notion", label: "Notion", category: "KNOWLEDGE", detail: "Query pages, databases & append structured notes", color: "#a78bfa" },
  { id: "github", label: "GitHub", category: "DEV", detail: "Inspect repos, issues, pull requests & code diffs", color: "#818cf8" },
  { id: "slack", label: "Slack", category: "CHAT", detail: "Search threads & post approved channel updates", color: "#38bdf8" },
  { id: "linear", label: "Linear", category: "PM", detail: "Triage tickets, sprints & update engineering status", color: "#94a3b8" },
  { id: "outlook", label: "Outlook", category: "EMAIL", detail: "Microsoft Graph inbox search & drafted replies", color: "#3b82f6" },
  { id: "onedrive", label: "OneDrive", category: "STORAGE", detail: "Browse & ingest Microsoft OneDrive files", color: "#2dd4bf" },
  { id: "jira", label: "Jira", category: "PM", detail: "Query Jira issues, Confluence specs & track tasks", color: "#6366f1" },
];

/**
 * Cinematic scroll-driven camera choreography (0.0 -> 1.0).
 * Keeps the hero calm and spacious, offsetting the sculpture opposite each story column.
 */
export const CAMERA_KEYFRAMES = [
  { t: 0.0,  pos: [0.0, 0.3, 9.4],    target: [0.0, 0.32, 0.0] },    // 00 Hero — calm, core crowns below headline
  { t: 0.14, pos: [-3.1, 1.25, 7.6],  target: [1.65, 0.12, 0.0] },   // 01 Knowledge — text left, core right
  { t: 0.30, pos: [3.1, 0.85, 6.4],   target: [-1.5, -0.05, 0.0] },  // 02 Processing — text right, core left
  { t: 0.46, pos: [-2.4, 2.05, 6.7],  target: [1.35, 0.05, 0.0] },   // 03 Retrieval — live 3D query simulator
  { t: 0.62, pos: [0.0, 5.2, 9.2],    target: [0.0, -0.55, 0.0] },   // 04 MCP Ecosystem — dramatic orbital overview
  { t: 0.78, pos: [0.0, 1.25, 10.6],  target: [0.0, -0.45, -0.8] },  // 05 Workspace — quiet receding backdrop
  { t: 1.0,  pos: [0.0, -0.15, 11.8], target: [0.0, -0.95, -1.6] },  // Features / Docs / Closing CTA
];

export function sampleCameraKeyframe(t, outPos, outTarget) {
  const clamped = Math.max(0, Math.min(1, t));
  let a = CAMERA_KEYFRAMES[0];
  let b = CAMERA_KEYFRAMES[CAMERA_KEYFRAMES.length - 1];

  for (let i = 0; i < CAMERA_KEYFRAMES.length - 1; i++) {
    if (clamped >= CAMERA_KEYFRAMES[i].t && clamped <= CAMERA_KEYFRAMES[i + 1].t) {
      a = CAMERA_KEYFRAMES[i];
      b = CAMERA_KEYFRAMES[i + 1];
      break;
    }
  }

  const span = Math.max(0.0001, b.t - a.t);
  const local = (clamped - a.t) / span;
  const ease = local * local * local * (local * (local * 6 - 15) + 10); // Smootherstep

  outPos.set(
    THREE.MathUtils.lerp(a.pos[0], b.pos[0], ease),
    THREE.MathUtils.lerp(a.pos[1], b.pos[1], ease),
    THREE.MathUtils.lerp(a.pos[2], b.pos[2], ease)
  );
  outTarget.set(
    THREE.MathUtils.lerp(a.target[0], b.target[0], ease),
    THREE.MathUtils.lerp(a.target[1], b.target[1], ease),
    THREE.MathUtils.lerp(a.target[2], b.target[2], ease)
  );
}

/**
 * Generates a high-DPI holographic document slab texture (256x344).
 */
export function createDocumentTexture(accentHex = "#22d3ee", badge = "PDF") {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 344;
  const ctx = canvas.getContext("2d");

  const bg = ctx.createLinearGradient(0, 0, 256, 344);
  bg.addColorStop(0, "rgba(15, 25, 48, 0.96)");
  bg.addColorStop(0.5, "rgba(8, 14, 30, 0.92)");
  bg.addColorStop(1, "rgba(5, 9, 22, 0.96)");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 256, 344);

  // Subtle inner scan grid
  ctx.strokeStyle = "rgba(148, 163, 184, 0.06)";
  ctx.lineWidth = 1;
  for (let y = 32; y < 344; y += 28) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }

  // Subtle dark obsidian frame
  ctx.strokeStyle = "rgba(148, 163, 184, 0.28)";
  ctx.lineWidth = 2;
  ctx.strokeRect(3, 3, 250, 338);

  // Subtle corner ticks
  ctx.strokeStyle = accentHex;
  ctx.lineWidth = 2.5;
  const c = 14;
  [
    [12, 12, 1, 1],
    [244, 12, -1, 1],
    [12, 332, 1, -1],
    [244, 332, -1, -1],
  ].forEach(([x, y, dx, dy]) => {
    ctx.beginPath();
    ctx.moveTo(x + dx * c, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + dy * c);
    ctx.stroke();
  });

  // Top badge bar
  ctx.fillStyle = accentHex;
  ctx.globalAlpha = 0.12;
  ctx.fillRect(22, 24, 212, 42);
  ctx.globalAlpha = 0.85;
  ctx.fillRect(22, 24, 4, 42);

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "600 20px 'JetBrains Mono', monospace";
  ctx.fillText(badge, 38, 52);

  ctx.fillStyle = "rgba(148, 163, 184, 0.55)";
  ctx.font = "500 12px 'JetBrains Mono', monospace";
  ctx.fillText("384D", 184, 50);

  // Simulated title & semantic chunk bars
  ctx.fillStyle = "rgba(241, 245, 249, 0.9)";
  ctx.fillRect(26, 90, 152, 11);

  const widths = [198, 174, 204, 130, 190, 166, 148, 192, 118, 176];
  widths.forEach((w, idx) => {
    const isHighlight = idx === 3 || idx === 7;
    ctx.fillStyle = isHighlight ? accentHex : "rgba(148, 163, 184, 0.42)";
    ctx.globalAlpha = isHighlight ? 0.85 : 1;
    ctx.fillRect(26, 122 + idx * 18, w, isHighlight ? 8 : 6);
  });
  ctx.globalAlpha = 1;

  // Footer vector embedding preview strip
  ctx.fillStyle = "rgba(30, 41, 59, 0.9)";
  ctx.fillRect(26, 306, 204, 14);
  for (let i = 0; i < 16; i++) {
    ctx.fillStyle = accentHex;
    ctx.globalAlpha = 0.25 + ((i * 7) % 10) * 0.075;
    ctx.fillRect(30 + i * 12, 309, 8, 8);
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a crisp floating 3D sprite label pill (sharp at Retina resolutions).
 */
export function createLabelTexture(text, accentHex = "#22d3ee", category = "") {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // Pill background
  const x = 18;
  const y = 20;
  const w = 476;
  const h = 88;
  const r = 44;

  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();

  ctx.fillStyle = "rgba(5, 8, 15, 0.88)";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgba(148, 163, 184, 0.34)";
  ctx.stroke();

  // Status dot (subtle, non-blooming)
  ctx.beginPath();
  ctx.arc(58, 64, 7, 0, Math.PI * 2);
  ctx.fillStyle = accentHex;
  ctx.fill();

  if (category) {
    ctx.fillStyle = "rgba(148, 163, 184, 0.8)";
    ctx.font = "500 17px 'JetBrains Mono', monospace";
    ctx.fillText(category, 86, 51);
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "600 30px 'Space Grotesk', 'Inter', sans-serif";
    ctx.fillText(text, 86, 86);
  } else {
    ctx.fillStyle = "#e2e8f0";
    ctx.font = "600 32px 'Space Grotesk', 'Inter', sans-serif";
    ctx.fillText(text, 86, 75);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates a soft radial glow texture for particles and flares.
 */
export function createGlowTexture() {
  const size = 64;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  g.addColorStop(0, "rgba(255, 255, 255, 1)");
  g.addColorStop(0.22, "rgba(186, 230, 253, 0.9)");
  g.addColorStop(0.5, "rgba(99, 102, 241, 0.35)");
  g.addColorStop(1, "rgba(0, 0, 0, 0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates deterministic atmospheric starfield/dust positions and colors.
 */
export function createStarfieldData(count = 1400, paletteColors = ["#22d3ee", "#3b82f6", "#8b5cf6", "#e0f2fe"]) {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const palette = paletteColors.map((hex) => new THREE.Color(hex));

  let seed = 42026;
  const rand = () => {
    seed += 0x6d2b79f5;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  for (let i = 0; i < count; i++) {
    const r = 5.5 + rand() * 22;
    const theta = rand() * Math.PI * 2;
    const phi = Math.acos(2 * rand() - 1);
    positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
    positions[i * 3 + 1] = r * Math.cos(phi) * 0.8 + 0.5;
    positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta) - 2.5;

    const c = palette[i % palette.length];
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }

  return { positions, colors };
}
