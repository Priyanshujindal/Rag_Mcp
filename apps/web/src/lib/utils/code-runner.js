/**
 * Shared utilities for detecting runnable/previewable code blocks and generating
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
      code.includes("<!DOCTYPE html>") ||
      code.includes("<html") ||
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
    return `<!DOCTYPE html><html><body style="margin:0;padding:24px;display:flex;align-items:center;justify-content:center;background:#0f172a;min-height:100vh;">${raw}</body></html>`;
  }

  if (kind === "html") {
    if (raw.toLowerCase().includes("<html") || raw.toLowerCase().includes("<!doctype")) {
      return raw;
    }
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><script src="https://cdn.tailwindcss.com"></script><script src="https://cdn.jsdelivr.net/npm/chart.js"></script><body style="margin:0;padding:20px;font-family:system-ui,sans-serif;background:#090d16;color:#f1f5f9;">${raw}</body></html>`;
  }

  if (kind === "react") {
    // Strip ES module imports and normalize `export default` so Babel standalone can mount cleanly
    const cleaned = raw
      .replace(/^\s*import\s+[\s\S]*?from\s+['"][^'"]+['"];?\s*$/gm, "")
      .replace(/^\s*export\s+default\s+function\s+([A-Za-z0-9_]+)/m, "function $1")
      .replace(/^\s*export\s+default\s+/m, "const __DefaultExport__ = ");

    const defaultFnMatch = raw.match(/export\s+default\s+function\s+([A-Za-z0-9_]+)/);
    const exportName = defaultFnMatch?.[1] || (raw.includes("function App") ? "App" : null);
    const encoded = escapeJsonForScript(cleaned);

    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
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
 * Check if a user prompt asks to preview or run code, and extract the first runnable fenced block.
 */
export function isCodePreviewRequest(userMessage = "") {
  return /\b(preview|run\s+(this|the)?\s*code|live\s+preview|execute\s+(this|the)?\s*code|show\s+(me\s+)?(the\s+)?running|render\s+(this|the)?\s*(ui|component|html|app|code))\b/i.test(
    userMessage
  );
}

export function extractPrimaryRunnableBlock(markdown = "") {
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  let match;
  while ((match = regex.exec(markdown)) !== null) {
    const language = (match[1] || "text").trim();
    const code = match[2] || "";
    const kind = getRunnableKind(language, code);
    if (kind) {
      return {
        language: language || kind,
        code,
        kind,
        title:
          kind === "svg"
            ? "SVG Graphic Preview"
            : kind === "html"
            ? "Live HTML Preview"
            : kind === "react"
            ? "Live React Preview"
            : kind === "python"
            ? "Live Python Runner"
            : "Live JavaScript Runner",
      };
    }
  }
  return null;
}
