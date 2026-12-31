import React, { useState } from "react";
import { Check, Copy, Eye, Play } from "lucide-react";
import { getRunnableKind } from "@/lib/utils/code-runner";

/**
 * Component for displaying syntax-highlighted or formatted code with copy, run & live preview.
 * @param {object} props
 * @param {string} props.code - The code string to display
 * @param {string} [props.language] - Programming language identifier
 */
export function CodeBlock({ code, language = "javascript", previewCode = null }) {
  const [copied, setCopied] = useState(false);

  const effectivePreviewCode = previewCode || code;
  const runnableKind = getRunnableKind(language, effectivePreviewCode);
  const isRunnable = runnableKind === "javascript" || runnableKind === "react" || runnableKind === "python";

  const handleCopy = () => {
    navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handlePreview = () => {
    const titles = {
      svg: "SVG Graphic Preview",
      html: "Live Website Preview",
      react: "Live React Preview",
      javascript: "Live JavaScript Runner",
      python: "Live Python Runner",
    };

    window.dispatchEvent(
      new CustomEvent("rag:open-artifact", {
        detail: {
          title: titles[runnableKind] || "Interactive Preview",
          code: effectivePreviewCode,
          language: language || runnableKind || "html",
          type: runnableKind || "html",
          isLiveCodePreview: true,
          runNonce: Date.now(),
        },
      })
    );
  };

  return (
    <div className="code-snippet-box">
      <div className="bot-detail-card-header">
        <span className="api-key-code">{language}</span>
        <div style={{ display: "flex", alignItems: "center", gap: "6px" }}>
          {runnableKind && (
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-with-icon chat-artifact-btn"
              onClick={handlePreview}
              title={isRunnable ? "Run and preview code" : "Preview interactive output"}
              aria-label={isRunnable ? "Run and preview code" : "Preview interactive output"}
              style={{
                color: "var(--accent, #10a37f)",
                fontWeight: 500,
                fontSize: "12px",
              }}
            >
              {isRunnable ? <Play size={12} /> : <Eye size={12} />}
              <span>{isRunnable ? "Run & Preview" : "Preview"}</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-with-icon"
            onClick={handleCopy}
            aria-label="Copy code"
          >
            {copied ? <Check size={12} color="var(--success)" /> : <Copy size={12} />}
            <span>{copied ? "Copied" : "Copy"}</span>
          </button>
        </div>
      </div>
      <pre className="bot-detail-code-pre">
        <code>{code}</code>
      </pre>
    </div>
  );
}
