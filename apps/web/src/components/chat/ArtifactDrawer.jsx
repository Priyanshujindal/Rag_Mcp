import React, { useState, useEffect, useMemo } from "react";
import SlideDeckPreview from "./deck-preview/SlideDeckPreview.jsx";
import { MarkdownRenderer } from "./MarkdownRenderer";
import {
  X,
  Code2,
  Eye,
  Copy,
  Check,
  Download,
  ExternalLink,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RotateCw,
} from "lucide-react";
import { getAccessToken, getActiveWorkspaceId } from "@/lib/api/client";
import { buildCodePreviewSrcDoc, getRunnableKind } from "@/lib/utils/code-runner";
import "./artifact-card.css";

export function ArtifactDrawer({ artifact, onClose }) {
  const [activeTab, setActiveTab] = useState("preview");
  const [copied, setCopied] = useState(false);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [tableFilter, setTableFilter] = useState("");
  const [pdfBlobUrl, setPdfBlobUrl] = useState(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [runCount, setRunCount] = useState(0);

  const fileType = (artifact?.fileType || artifact?.language || "").toLowerCase();
  const previewData = useMemo(() => artifact?.previewData || {}, [artifact?.previewData]);

  useEffect(() => {
    setActiveTab("preview");
    setCurrentSlideIndex(0);
    setTableFilter("");
    let objectUrl = null;

    // If PDF, fetch blob for native browser iframe preview
    if (fileType === "pdf" && (artifact?.id || artifact?._id)) {
      const artifactId = artifact.id || artifact._id;
      const token = getAccessToken();
      const workspaceId = getActiveWorkspaceId();
      const BASE_URL = import.meta.env.VITE_API_URL || "/api/v1";

      setLoadingPdf(true);
      fetch(`${BASE_URL}/artifacts/${artifactId}/download`, {
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(workspaceId && { "X-Workspace-Id": workspaceId }),
        },
      })
        .then((res) => {
          if (!res.ok) throw new Error("Failed to load PDF");
          return res.blob();
        })
        .then((blob) => {
          objectUrl = URL.createObjectURL(blob);
          setPdfBlobUrl(objectUrl);
        })
        .catch((err) => console.warn("PDF preview fetch error:", err))
        .finally(() => setLoadingPdf(false));
    }

    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [artifact, fileType]);

  const rawCode = useMemo(() => {
    if (artifact?.code) return artifact.code;
    if (previewData.code) return previewData.code;
    if (previewData.text) return previewData.text;
    return "";
  }, [artifact, previewData]);

  const runnableCode = useMemo(() => {
    if (artifact?.code) return artifact.code;
    if (previewData.code) return previewData.code;
    return "";
  }, [artifact, previewData]);

  const runnableKind = useMemo(() => {
    if (!runnableCode) return null;
    if (["pdf", "docx", "pptx", "xlsx", "csv", "md", "markdown", "image", "png", "webp", "jpg", "jpeg"].includes(fileType)) {
      return null;
    }
    return getRunnableKind(fileType || artifact?.language || artifact?.type, runnableCode);
  }, [fileType, artifact?.language, artifact?.type, runnableCode]);

  // Render HTML / SVG / React / JS / Python live runner
  const srcDocContent = useMemo(() => {
    if (!runnableKind || !runnableCode) return "";
    return buildCodePreviewSrcDoc(runnableCode, fileType || artifact?.language || artifact?.type || runnableKind);
  }, [runnableKind, runnableCode, fileType, artifact?.language, artifact?.type]);

  const handleCopy = () => {
    if (!rawCode) return;
    navigator.clipboard.writeText(rawCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };

  const handleDownload = async () => {
    const artifactId = artifact?.id || artifact?._id;
    if (artifactId) {
      const token = getAccessToken();
      const workspaceId = getActiveWorkspaceId();
      const BASE_URL = import.meta.env.VITE_API_URL || "/api/v1";

      const res = await fetch(`${BASE_URL}/artifacts/${artifactId}/download`, {
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(workspaceId && { "X-Workspace-Id": workspaceId }),
        },
      });
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = artifact.filename || `file.${fileType || "txt"}`;
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
    }

    // Fallback download from code string
    if (rawCode) {
      const blob = new Blob([rawCode], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = artifact.filename || `artifact.${fileType || "txt"}`;
      a.click();
      URL.revokeObjectURL(url);
    }
  };

  const handleOpenNewTab = () => {
    if (pdfBlobUrl) {
      window.open(pdfBlobUrl, "_blank");
      return;
    }
    if (runnableKind && srcDocContent) {
      const blob = new Blob([srcDocContent], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank");
      return;
    }
    if (rawCode) {
      const blob = new Blob([rawCode], { type: "text/plain" });
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank");
    }
  };

  // Table Data Preview (XLSX, CSV)
  const headers = previewData.headers || [];
  const filteredRows = useMemo(() => {
    const tableRows = previewData.rows || [];
    if (!tableFilter.trim()) return tableRows;
    const q = tableFilter.toLowerCase();
    return tableRows.filter((r) =>
      r.some((c) => String(c).toLowerCase().includes(q))
    );
  }, [previewData.rows, tableFilter]);

  if (!artifact) return null;

  // PPTX Presentation Slides Preview
  const slides = previewData.slides || [];
  const activeSlide = slides[currentSlideIndex] || slides[0];

  return (
    <aside className="chatgpt-artifact-drawer" aria-label="Artifact preview drawer">
      <div className="chatgpt-artifact-header">
        <div className="artifact-header-left">
          <span className="artifact-title-badge">Artifact</span>
          <h3 className="artifact-title" title={artifact.filename || artifact.title || "Preview"}>
            {artifact.filename || artifact.title || "Interactive Artifact"}
          </h3>
          <span className="artifact-lang-tag">{(fileType || "file").toUpperCase()}</span>
        </div>

        <div className="artifact-header-tabs">
          <button
            type="button"
            className={`artifact-tab-btn ${activeTab === "preview" ? "active" : ""}`}
            onClick={() => setActiveTab("preview")}
          >
            <Eye size={13} />
            <span>Preview</span>
          </button>
          <button
            type="button"
            className={`artifact-tab-btn ${activeTab === "code" ? "active" : ""}`}
            onClick={() => setActiveTab("code")}
          >
            <Code2 size={13} />
            <span>Content</span>
          </button>
        </div>

        <div className="artifact-header-actions">
          {Boolean(runnableKind && runnableCode) && (
            <button
              type="button"
              className="artifact-action-btn"
              onClick={() => setRunCount((c) => c + 1)}
              title="Re-run code preview"
            >
              <RotateCw size={14} />
            </button>
          )}
          {rawCode && (
            <button
              type="button"
              className="artifact-action-btn"
              onClick={handleCopy}
              title={copied ? "Copied" : "Copy content"}
            >
              {copied ? <Check size={14} color="#10a37f" /> : <Copy size={14} />}
            </button>
          )}

          <button
            type="button"
            className="artifact-action-btn"
            onClick={handleDownload}
            title="Download file"
          >
            <Download size={14} />
          </button>

          <button
            type="button"
            className="artifact-action-btn"
            onClick={handleOpenNewTab}
            title="Open in new window"
          >
            <ExternalLink size={14} />
          </button>

          <button
            type="button"
            className="artifact-action-btn close-btn"
            onClick={onClose}
            title="Close drawer"
          >
            <X size={16} />
          </button>
        </div>
      </div>

      <div className="chatgpt-artifact-content" style={{ height: "calc(100% - 53px)", overflow: "hidden" }}>
        {activeTab === "preview" ? (
          // 1. PPTX Slide Presentation View
          fileType === "pptx" && slides.length > 0 ? (
            <div className="artifact-slide-container">
              {previewData.deck?.slides?.length > 0 && previewData.theme ? (
                // Designed deck: draw the slides with the same layouts and colors as the .pptx file
                <SlideDeckPreview
                  deck={previewData.deck}
                  theme={previewData.theme}
                  index={currentSlideIndex}
                  onSelect={setCurrentSlideIndex}
                />
              ) : (
                <div className="artifact-slide-card">
                  <h2 className="artifact-slide-title">
                    {activeSlide?.title || `Slide ${currentSlideIndex + 1}`}
                  </h2>
                  <ul className="artifact-slide-points">
                    {(activeSlide?.points || []).map((pt, pIdx) => (
                      <li key={pIdx} className="artifact-slide-point">
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="artifact-slide-footer">
                <button
                  type="button"
                  className="artifact-slide-nav-btn"
                  disabled={currentSlideIndex === 0}
                  onClick={() => setCurrentSlideIndex((prev) => Math.max(0, prev - 1))}
                >
                  <ChevronLeft size={16} />
                  <span>Previous</span>
                </button>

                <span className="artifact-slide-counter">
                  Slide {currentSlideIndex + 1} of {slides.length}
                </span>

                <button
                  type="button"
                  className="artifact-slide-nav-btn"
                  disabled={currentSlideIndex >= slides.length - 1}
                  onClick={() => setCurrentSlideIndex((prev) => Math.min(slides.length - 1, prev + 1))}
                >
                  <span>Next</span>
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          ) : // 2. XLSX / CSV Data Table View
          (fileType === "xlsx" || fileType === "csv") && headers.length > 0 ? (
            <div className="artifact-table-container">
              <div className="artifact-table-toolbar">
                <input
                  type="text"
                  placeholder="Filter table rows..."
                  value={tableFilter}
                  onChange={(e) => setTableFilter(e.target.value)}
                  className="artifact-table-search"
                />
                <span className="artifact-slide-counter">
                  Showing {filteredRows.length} rows ({headers.length} columns)
                </span>
              </div>

              <div className="artifact-table-wrapper">
                <table className="artifact-data-table">
                  <thead>
                    <tr>
                      {headers.map((h, hIdx) => (
                        <th key={hIdx}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {filteredRows.map((r, rIdx) => (
                      <tr key={rIdx}>
                        {r.map((c, cIdx) => (
                          <td key={cIdx}>{String(c)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : // 3. PDF Native Preview
          fileType === "pdf" ? (
            loadingPdf ? (
              <div style={{ display: "flex", alignItems: "center", justifyContent: "center", height: "100%", color: "#94a3b8" }}>
                <Loader2 size={24} className="animate-spin" />
                <span style={{ marginLeft: 8 }}>Loading PDF preview...</span>
              </div>
            ) : pdfBlobUrl ? (
              <iframe
                src={pdfBlobUrl}
                title="PDF Preview"
                style={{ width: "100%", height: "100%", border: "none" }}
              />
            ) : (
              <div className="artifact-doc-container">
                <div className="artifact-doc-paper">
                  <h1 className="artifact-doc-title">{artifact.filename || "PDF Document"}</h1>
                  <div className="artifact-doc-content">{previewData.text || rawCode || "Document generated successfully."}</div>
                </div>
              </div>
            )
          ) : // 4. DOCX Document View
          fileType === "docx" ? (
            <div className="artifact-doc-container">
              <div className="artifact-doc-paper">
                <h1 className="artifact-doc-title">{previewData.title || artifact.filename || "Document Report"}</h1>
                <div className="artifact-doc-content">{previewData.text || rawCode || "Document generated successfully."}</div>
              </div>
            </div>
          ) : // 4.5. Markdown Document View
          fileType === "md" || fileType === "markdown" ? (
            <div className="artifact-doc-container">
              <div className="artifact-doc-paper artifact-markdown-paper">
                <MarkdownRenderer content={rawCode || previewData.code || previewData.text || "# Document"} />
              </div>
            </div>
          ) : // 4.6. Image View (PNG, WEBP, JPG)
          fileType === "image" || fileType === "png" || fileType === "webp" || fileType === "jpg" || fileType === "jpeg" ? (
            <div className="artifact-image-container" style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", padding: 32, overflow: "auto", background: "#090d16" }}>
              <img
                src={previewData.imageUrl || `/api/v1/artifacts/${artifact.id || artifact._id}/download`}
                alt={artifact.filename || "Generated Image"}
                style={{ maxWidth: "100%", maxHeight: "calc(100% - 60px)", objectFit: "contain", borderRadius: 12, boxShadow: "0 10px 40px rgba(0,0,0,0.5)", border: "1px solid rgba(255,255,255,0.1)" }}
              />
              {previewData.prompt && (
                <p style={{ marginTop: 16, color: "#94a3b8", fontSize: "0.875rem", textAlign: "center", maxWidth: 600, fontStyle: "italic" }}>
                  "{previewData.prompt}"
                </p>
              )}
            </div>
          ) : // 5. HTML / SVG / React / JS / Python live preview (from CodeBlock OR persisted Artifact)
          runnableKind && srcDocContent ? (
            <iframe
              key={`${artifact.id || artifact._id || ""}-${artifact.runNonce || ""}-${runCount}`}
              className="artifact-preview-iframe"
              title="Interactive Preview"
              srcDoc={srcDocContent}
              sandbox="allow-scripts allow-modals allow-same-origin allow-forms allow-popups"
              style={{ width: "100%", height: "100%", border: "none" }}
            />
          ) : (
            // 6. Generic Code / Text View
            <div className="artifact-code-view" style={{ padding: 20, height: "100%", overflow: "auto" }}>
              <pre className="artifact-code-pre">
                <code>{rawCode || "No preview available"}</code>
              </pre>
            </div>
          )
        ) : (
          <div className="artifact-code-view" style={{ padding: 20, height: "100%", overflow: "auto" }}>
            <pre className="artifact-code-pre">
              <code>{rawCode || JSON.stringify(previewData, null, 2)}</code>
            </pre>
          </div>
        )}
      </div>
    </aside>
  );
}

export default ArtifactDrawer;
