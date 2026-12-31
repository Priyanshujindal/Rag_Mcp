/**
 * Shared utilities for detecting runnable/previewable code blocks, bundling multi-block
 * HTML/CSS/JS websites, locating previewable targets across chat history, and generating
 * sandboxed iframe srcDoc runners for HTML, SVG, React/JSX, JavaScript/TS, and Python.
 */

const RUNNABLE_LANG_MAP = {
  html: "html",
  htm: "html",
  svg: "svg",
  xml: "svg",
  jsx: "react",
  tsx: "react",
  react: "react",
  js: "javascript",
  javascript: "javascript",
  ts: "javascript",
  typescript: "javascript",
  py: "python",
  python: "python",
};

const FENCED_CODE_RE = /```([a-zA-Z0-9_-]*)[ \t]*\r?\n([\s\S]*?)```/g;

/**
 * Determine whether a code block can be previewed or executed live in the browser.
 * @param {string} language
 * @param {string} code
 * @returns {"html" | "svg" | "react" | "javascript" | "python" | null}
 */
export function getRunnableKind(language, code = "") {
  const cleanLang = (language || "").toLowerCase().trim();
  if (RUNNABLE_LANG_MAP[cleanLang]) {
    if (cleanLang === "xml" && !code.includes("<svg")) return null;
    return RUNNABLE_LANG_MAP[cleanLang];
  }

  if (
    code &&
    (code.includes("<svg") ||
      /<!doctype\s+html>/i.test(code) ||
      /<html[\s>]/i.test(code) ||
      code.includes("<canvas") ||
      code.includes("new Chart("))
  ) {
    return code.trim().startsWith("<svg") ? "svg" : "html";
  }

  return null;
}

function escapeJsonForScript(value) {
  return JSON.stringify(value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e");
}

function extractImportedIdentifiers(rawCode, pkgPattern) {
  const names = new Set();
  const re = new RegExp(
    `^\\s*import\\s+(?:type\\s+)?\\{([^}]+)\\}\\s*from\\s*['"]${pkgPattern}['"];?\\s*$`,
    "gm"
  );
  let m;
  while ((m = re.exec(rawCode)) !== null) {
    m[1].split(",").forEach((part) => {
      const aliasParts = part.trim().split(/\s+as\s+/i);
      const localName = (aliasParts[1] || aliasParts[0] || "").trim();
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(localName)) {
        names.add(localName);
      }
    });
  }
  return Array.from(names);
}

function buildReactStubs(rawCode) {
  const iconNames = [
    ...extractImportedIdentifiers(rawCode, "lucide-react"),
    ...extractImportedIdentifiers(rawCode, "@heroicons\\/react[^'\"]*"),
    ...extractImportedIdentifiers(rawCode, "react-icons[^'\"]*"),
  ];
  const uniqueIcons = Array.from(new Set(iconNames)).filter(
    (n) => !["React", "Fragment", "Component", "createElement"].includes(n)
  );

  const iconDefs = uniqueIcons
    .map(
      (name) =>
        `const ${name} = typeof globalThis.${name} !== "undefined" ? globalThis.${name} : ({ size = 16, className = "", color = "currentColor", ...props }) => React.createElement("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: color, strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round", className: "inline-block shrink-0 " + className, "aria-hidden": true, ...props }, React.createElement("circle", { cx: 12, cy: 12, r: 9 }), React.createElement("circle", { cx: 12, cy: 12, r: 2 }));`
    )
    .join("\n");

  const usesMotion = /\bframer-motion\b/.test(rawCode) || /<motion\.[a-z]+/i.test(rawCode);
  const motionStub = usesMotion
    ? `const motion = new Proxy({}, { get: (_, tag) => ({ initial, animate, exit, transition, whileHover, whileTap, whileInView, viewport, variants, layout, ...rest }) => React.createElement(String(tag), rest) });
       const AnimatePresence = ({ children }) => React.createElement(React.Fragment, null, children);`
    : "";

  return [iconDefs, motionStub].filter(Boolean).join("\n");
}

function detectReactEntryName(rawCode, cleanedCode) {
  const defaultFnMatch = rawCode.match(/export\s+default\s+function\s+([A-Za-z0-9_]+)/);
  if (defaultFnMatch?.[1]) return defaultFnMatch[1];

  const defaultIdMatch = rawCode.match(/export\s+default\s+([A-Z][A-Za-z0-9_]*)\s*;?/);
  if (defaultIdMatch?.[1]) return defaultIdMatch[1];

  if (/\bfunction\s+App\b|\b(?:const|let|var)\s+App\s*=/.test(cleanedCode)) {
    return "App";
  }

  const preferredNames = [
    "Website",
    "Site",
    "LandingPage",
    "HomePage",
    "Home",
    "Page",
    "Dashboard",
    "Main",
  ];
  for (const cand of preferredNames) {
    const re = new RegExp(`\\bfunction\\s+${cand}\\b|\\b(?:const|let|var)\\s+${cand}\\s*=`);
    if (re.test(cleanedCode)) return cand;
  }

  const pascalMatches = [...cleanedCode.matchAll(/(?:^|\n)\s*(?:function|const|let|var)\s+([A-Z][A-Za-z0-9_]*)\b/g)];
  if (pascalMatches.length > 0) {
    return pascalMatches[pascalMatches.length - 1][1];
  }
  return null;
}

/**
 * Combines separate HTML, CSS, and JS fenced code blocks into a single runnable HTML document.
 * @param {Array<{ language: string, code: string }>} codeBlocks
 * @returns {string}
 */
export function bundleWebCodeBlocks(codeBlocks = []) {
  const htmlBlocks = [];
  const cssBlocks = [];
  const jsBlocks = [];

  for (const blk of codeBlocks) {
    const lang = (blk?.language || "").toLowerCase().trim();
    const code = (blk?.code || "").trim();
    if (!code) continue;
    if (lang === "html" || lang === "htm") {
      htmlBlocks.push(code);
    } else if (lang === "css" || lang === "scss") {
      cssBlocks.push(code);
    } else if (lang === "js" || lang === "javascript") {
      jsBlocks.push(code);
    }
  }

  if (htmlBlocks.length === 0) return "";
  let html = htmlBlocks.join("\n\n");
  const combinedCss = cssBlocks.join("\n\n").trim();
  const combinedJs = jsBlocks.join("\n\n").trim();

  // Only strip dead local relative stylesheet/script tags when companion CSS/JS blocks are actually merged
  if (combinedCss) {
    html = html.replace(/<link\b[^>]*rel=["']stylesheet["'][^>]*href=["'](?!https?:|\/\/|data:)[^"']+["'][^>]*\/?>/gi, "");
    const styleTag = `<style>\n${combinedCss}\n</style>`;
    if (/<\/head>/i.test(html)) {
      html = html.replace(/<\/head>/i, `${styleTag}\n</head>`);
    } else {
      html = `${styleTag}\n${html}`;
    }
  }

  if (combinedJs) {
    html = html.replace(/<script\b[^>]*\bsrc=["'](?!https?:|\/\/|data:)[^"']+["'][^>]*>\s*<\/script>/gi, "");
    const scriptTag = `<script>\n${combinedJs}\n</script>`;
    if (/<\/body>/i.test(html)) {
      html = html.replace(/<\/body>/i, `${scriptTag}\n</body>`);
    } else {
      html = `${html}\n${scriptTag}`;
    }
  }

  return html;
}

/**
 * Build a sandboxed HTML srcDoc document that executes or renders the given code.
 * @param {string} code
 * @param {string} language
 * @returns {string}
 */
export function buildCodePreviewSrcDoc(code, language = "html") {
  const raw = (code || "").trim();
  const kind = getRunnableKind(language, raw) || "html";

  if (kind === "svg") {
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"></head><body style="margin:0;padding:24px;display:flex;align-items:center;justify-content:center;background:#0f172a;min-height:100vh;">${raw}</body></html>`;
  }

  if (kind === "html") {
    if (raw.toLowerCase().includes("<html") || raw.toLowerCase().includes("<!doctype")) {
      return raw;
    }
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><script src="https://cdn.tailwindcss.com"></script><script src="https://cdn.jsdelivr.net/npm/chart.js"></script></head><body style="margin:0;padding:20px;font-family:system-ui,sans-serif;background:#090d16;color:#f1f5f9;">${raw}</body></html>`;
  }

  if (kind === "react") {
    const stubs = buildReactStubs(raw);
    // Strip ES module and side-effect CSS imports, normalize `export default`
    const cleaned = raw
      .replace(/^\s*import\s+(?:type\s+)?[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, "")
      .replace(/^\s*import\s+['"][^'"]+['"];?\s*$/gm, "")
      .replace(/^\s*export\s+default\s+function\s+([A-Za-z0-9_]+)/m, "function $1")
      .replace(/^\s*export\s+default\s+/m, "const __DefaultExport__ = ")
      .replace(/^\s*export\s+(?=(?:function|const|let|var|class)\s)/gm, "");

    const exportName = detectReactEntryName(raw, cleaned);
    const sourceWithStubs = [stubs, cleaned].filter(Boolean).join("\n\n");
    const encoded = escapeJsonForScript(sourceWithStubs);

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <script src="https://cdn.tailwindcss.com"></script>
  <script crossorigin src="https://unpkg.com/react@18/umd/react.development.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.development.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
</head>
<body style="margin:0;padding:16px;font-family:system-ui,sans-serif;background:#090d16;color:#f1f5f9;">
  <div id="root"></div>
  <pre id="err" style="display:none;color:#f87171;background:#1f1215;padding:12px;border-radius:8px;white-space:pre-wrap;"></pre>
  <script>
    try {
      const { useState, useEffect, useMemo, useRef, useCallback, Fragment } = React;
      const source = ${encoded};
      const targetName = ${escapeJsonForScript(exportName)};
      const suffix = targetName
        ? '\\nReactDOM.createRoot(document.getElementById("root")).render(React.createElement(' + targetName + '));'
        : '\\nif (typeof __DefaultExport__ !== "undefined") { ReactDOM.createRoot(document.getElementById("root")).render(typeof __DefaultExport__ === "function" ? React.createElement(__DefaultExport__) : __DefaultExport__); } else if (typeof App !== "undefined") { ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(App)); }';
      const compiled = Babel.transform(source + suffix, { presets: ["react", "typescript"], filename: "preview.tsx" }).code;
      eval(compiled);
    } catch (e) {
      const el = document.getElementById("err");
      el.style.display = "block";
      el.textContent = e && e.stack ? e.stack : String(e);
    }
  </script>
</body>
</html>`;
  }

  if (kind === "javascript") {
    const encoded = escapeJsonForScript(raw);
    return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /></head>
<body style="margin:0;padding:16px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#0b101b;color:#e2e8f0;">
  <div style="font-size:12px;color:#94a3b8;margin-bottom:8px;">Live JavaScript Output</div>
  <div id="app" style="margin-bottom:12px;"></div>
  <pre id="console-out" style="margin:0;padding:12px;background:#111827;border:1px solid #1f2937;border-radius:8px;white-space:pre-wrap;font-size:13px;line-height:1.5;min-height:80px;"></pre>
  <script>
    const out = document.getElementById("console-out");
    const append = (level, args) => {
      const line = args.map(a => typeof a === "object" ? JSON.stringify(a, null, 2) : String(a)).join(" ");
      out.textContent += (level === "log" ? "" : "[" + level.toUpperCase() + "] ") + line + "\\n";
    };
    console.log = (...a) => append("log", a);
    console.info = (...a) => append("info", a);
    console.warn = (...a) => append("warn", a);
    console.error = (...a) => append("error", a);
    window.onerror = (msg, _s, line) => append("error", [msg + " (line " + line + ")"]);
    try {
      const result = (0, eval)(${encoded});
      if (result !== undefined) {
        append("return", [result]);
      }
      if (!out.textContent.trim()) {
        out.textContent = "(Executed with no console output)";
      }
    } catch (e) {
      append("error", [e && e.stack ? e.stack : String(e)]);
    }
  </script>
</body>
</html>`;
  }

  if (kind === "python") {
    const encoded = escapeJsonForScript(raw);
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <script src="https://cdn.jsdelivr.net/pyodide/v0.26.4/full/pyodide.js"></script>
</head>
<body style="margin:0;padding:16px;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;background:#0b101b;color:#e2e8f0;">
  <div id="status" style="font-size:12px;color:#38bdf8;margin-bottom:8px;">Initializing Python runtime (Pyodide)...</div>
  <pre id="py-out" style="margin:0;padding:12px;background:#111827;border:1px solid #1f2937;border-radius:8px;white-space:pre-wrap;font-size:13px;line-height:1.5;min-height:100px;"></pre>
  <script>
    async function runPy() {
      const status = document.getElementById("status");
      const out = document.getElementById("py-out");
      try {
        const pyodide = await loadPyodide();
        status.textContent = "Python 3 Output";
        status.style.color = "#34d399";
        pyodide.setStdout({ batched: (s) => { out.textContent += s + "\\n"; } });
        pyodide.setStderr({ batched: (s) => { out.textContent += "[ERR] " + s + "\\n"; } });
        const res = await pyodide.runPythonAsync(${encoded});
        if (res !== undefined && res !== null && !out.textContent.trim()) {
          out.textContent = String(res);
        } else if (!out.textContent.trim()) {
          out.textContent = "(Executed with no output)";
        }
      } catch (e) {
        status.textContent = "Python Execution Error";
        status.style.color = "#f87171";
        out.textContent += "\\n" + String(e);
      }
    }
    runPy();
  </script>
</body>
</html>`;
  }

  return raw;
}

/**
 * Check if a user prompt asks to preview, render, or run code/websites.
 */
export function isCodePreviewRequest(userMessage = "") {
  return /\b(preview|live\s+preview|run\s+(this|the|it)?\s*(code|site|website|app)?|execute\s+(this|the)?\s*code|show\s+(me\s+)?(the\s+)?(running|live|rendered|preview|site|website|page|output)|open\s+(the\s+)?(live\s+)?(preview|site|website|page)|render\s+(this|the|it)?\s*(ui|component|html|app|code|site|website|page)?|view\s+(the\s+)?(preview|site|website|page)|launch\s+(the\s+)?(preview|site|website|app))\b/i.test(
    userMessage
  );
}

/**
 * Detect whether a user message is purely a follow-up request to preview existing output
 * (e.g. "preview it", "show preview", "preview the site") rather than asking to build/edit content.
 */
export function isFollowUpPreviewCommand(userMessage = "") {
  const clean = (userMessage || "").trim();
  if (!clean || clean.length > 90) return false;
  // Never intercept prompts that ask to create, modify, add features, or explain something
  if (
    /\b(make|create|build|generate|write|add|update|change|modify|edit|fix|redesign|improve|explain|how|why|what|with|using|containing|about|download|pdf|docx|pptx|xlsx|csv)\b/i.test(
      clean
    )
  ) {
    return false;
  }
  return (
    isCodePreviewRequest(clean) ||
    /^(preview|render|run|open|show|view|display|test)\s*(this|that|it|now|please|pls|plz)?$/i.test(clean)
  );
}

const PREVIEW_TITLES = {
  svg: "SVG Graphic Preview",
  html: "Live Website Preview",
  react: "Live React Preview",
  javascript: "Live JavaScript Runner",
  python: "Live Python Runner",
};

/**
 * Extracts the primary runnable block (merging HTML + sibling CSS/JS blocks if present) from markdown.
 */
export function extractPrimaryRunnableBlock(markdown = "") {
  if (!markdown) return null;

  const codeBlocks = [];
  FENCED_CODE_RE.lastIndex = 0;
  let match;
  while ((match = FENCED_CODE_RE.exec(markdown)) !== null) {
    const language = (match[1] || "text").trim();
    const code = match[2] || "";
    if (code.trim()) {
      codeBlocks.push({ language, code });
    }
  }

  // Prefer bundled HTML + sibling CSS/JS website if HTML block is present
  const bundledHtml = bundleWebCodeBlocks(codeBlocks);
  if (bundledHtml) {
    return {
      language: "html",
      code: bundledHtml,
      kind: "html",
      type: "html",
      isLiveCodePreview: true,
      title: PREVIEW_TITLES.html,
    };
  }

  for (const blk of codeBlocks) {
    const kind = getRunnableKind(blk.language, blk.code);
    if (kind) {
      return {
        language: blk.language || kind,
        code: blk.code,
        kind,
        type: kind,
        isLiveCodePreview: true,
        title: PREVIEW_TITLES[kind] || "Interactive Preview",
      };
    }
  }

  // Fallback: un-fenced full HTML document in prose
  const rawHtmlMatch = markdown.match(/((?:<!DOCTYPE\s+html>|<html\b[^>]*>)[\s\S]*?<\/html>)/i);
  if (rawHtmlMatch?.[1]) {
    return {
      language: "html",
      code: rawHtmlMatch[1].trim(),
      kind: "html",
      type: "html",
      isLiveCodePreview: true,
      title: PREVIEW_TITLES.html,
    };
  }

  return null;
}

/**
 * Finds the most recent previewable target (runnable code block or previewable artifact)
 * across an array of chat messages, searching newest-first.
 */
export function findLatestPreviewableTarget(messages = []) {
  if (!Array.isArray(messages)) return null;

  for (let i = messages.length - 1; i >= 0; i--) {
    const msg = messages[i];
    if (!msg || msg.role !== "assistant") continue;

    // 1. Check runnable code blocks in the assistant response first (merged HTML+CSS+JS, React, SVG, JS, Python)
    const runnable = extractPrimaryRunnableBlock(msg.content || "");
    if (runnable) {
      const firstArtifact = Array.isArray(msg.artifacts) && msg.artifacts.length > 0 ? msg.artifacts[0] : null;
      return {
        ...runnable,
        ...(firstArtifact?.filename ? { filename: firstArtifact.filename } : {}),
        ...(firstArtifact?.id || firstArtifact?._id
          ? { id: firstArtifact.id || firstArtifact._id, _id: firstArtifact._id || firstArtifact.id }
          : {}),
      };
    }

    // 2. Check generated artifacts attached to this message (HTML, PDF, PPTX, DOCX, XLSX, MD, images, etc.)
    if (Array.isArray(msg.artifacts) && msg.artifacts.length > 0) {
      const art = msg.artifacts[msg.artifacts.length - 1];
      if (art) {
        const code = art.code || art.previewData?.code || "";
        const kind = getRunnableKind(art.fileType || art.language || art.type, code);
        return {
          ...art,
          ...(kind && code ? { isLiveCodePreview: true, kind, language: art.fileType || kind } : {}),
        };
      }
    }
  }

  return null;
}
