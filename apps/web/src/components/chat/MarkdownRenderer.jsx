import React from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { CodeBlock } from "./CodeBlock";
import { parseMarkdownTable } from "../../lib/utils/markdown-table.js";
import { bundleWebCodeBlocks } from "../../lib/utils/code-runner.js";
import {
  normalizeBulletOrItalicLine,
  prepareKatexInput,
  splitContentBlocks,
  stripIncompleteTrailingMacro,
  tokenizeInline,
} from "../../lib/utils/math-markdown.js";

function renderKatexHtml(tex, displayMode = false) {
  const prepared = prepareKatexInput(tex);
  if (!prepared) return "";

  try {
    return katex.renderToString(prepared, {
      displayMode,
      throwOnError: true,
      strict: false,
    });
  } catch {
    const cleaned = stripIncompleteTrailingMacro(prepared);
    if (!cleaned) return "";
    try {
      return katex.renderToString(cleaned, {
        displayMode,
        throwOnError: true,
        strict: false,
      });
    } catch {
      try {
        return katex.renderToString(cleaned, {
          displayMode,
          throwOnError: false,
          strict: false,
          errorColor: "inherit",
        });
      } catch {
        return null;
      }
    }
  }
}

function renderTokens(tokens, citationCtx = {}, keyPrefix = "t") {
  if (!tokens || tokens.length === 0) return null;

  return tokens.map((tok, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (tok.type) {
      case "text":
        return tok.value;

      case "br":
        return <br key={key} />;

      case "code":
        return (
          <code key={key} className="chat-inline-code">
            {tok.value}
          </code>
        );

      case "mspace":
        return (
          <span
            key={key}
            className="chat-md-mspace"
            style={{ width: tok.width || "1em" }}
          >
            {"\u00A0"}
          </span>
        );

      case "mathBlock": {
        const html = renderKatexHtml(tok.tex, true);
        if (html === "") return null;
        return html ? (
          <span
            key={key}
            className="chat-md-math-block"
            style={{ display: "block", overflowX: "auto", padding: "6px 0", textAlign: "center" }}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          tok.tex
        );
      }

      case "mathInline": {
        const html = renderKatexHtml(tok.tex, false);
        if (html === "") return null;
        return html ? (
          <span
            key={key}
            className="chat-md-math-inline"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        ) : (
          tok.tex
        );
      }

      case "link":
        return (
          <a
            key={key}
            href={tok.url}
            target="_blank"
            rel="noopener noreferrer"
            className="chat-md-link"
          >
            {tok.label}
          </a>
        );

      case "bold":
        return (
          <strong key={key} className="chat-md-strong">
            {renderTokens(tok.children, citationCtx, `${key}-b`)}
          </strong>
        );

      case "italic":
        return (
          <em key={key} className="chat-md-em">
            {renderTokens(tok.children, citationCtx, `${key}-i`)}
          </em>
        );

      case "citation": {
        const num = parseInt(tok.num, 10);
        const sources = citationCtx?.sources;
        const source = Array.isArray(sources) && num >= 1 ? sources[num - 1] : null;
        const hasUrl = source?.url && /^https?:\/\//i.test(source.url);

        if (hasUrl) {
          return (
            <a
              key={key}
              href={source.url}
              target="_blank"
              rel="noopener noreferrer"
              className="chat-inline-citation"
              title={source.title || source.url}
              style={{ textDecoration: "none", cursor: "pointer" }}
            >
              [{tok.num}]
            </a>
          );
        }
        if (source && citationCtx?.onInspectSource) {
          return (
            <button
              key={key}
              type="button"
              onClick={() => citationCtx.onInspectSource(source)}
              className="chat-inline-citation"
              title={`Inspect ${source.title || `Source ${num}`}`}
              style={{ border: "none", cursor: "pointer" }}
            >
              [{tok.num}]
            </button>
          );
        }
        return (
          <span key={key} className="chat-inline-citation">
            [{tok.num}]
          </span>
        );
      }

      default:
        return null;
    }
  });
}

/**
 * Parses inline Markdown, KaTeX math, bare LaTeX spacing/symbols, links, citations, and formatting.
 */
function parseInline(text, citationCtx = {}) {
  if (!text) return text;
  const tokens = tokenizeInline(text);
  if (tokens.length === 1 && tokens[0].type === "text") {
    return tokens[0].value;
  }
  return renderTokens(tokens, citationCtx, "in");
}

/**
 * Splits raw content into block elements (Code blocks, Display Math, Headers, Lists, Paragraphs, HRs, Tables).
 */
export function MarkdownRenderer({ content, sources, onInspectSource }) {
  if (!content) return null;
  const renderInline = (t) => parseInline(t, { sources, onInspectSource });
  const expandedBlocks = splitContentBlocks(content);
  const codeBlocks = expandedBlocks.filter((b) => b.type === "code");
  const htmlBlockCount = codeBlocks.filter((b) => {
    const lang = (b.language || "").toLowerCase().trim();
    return lang === "html" || lang === "htm";
  }).length;
  const bundledHtml = htmlBlockCount === 1 ? bundleWebCodeBlocks(codeBlocks) : "";

  return (
    <div className="chat-markdown-container">
      {expandedBlocks.map((block, bIdx) => {
        if (block.type === "code") {
          const lang = (block.language || "").toLowerCase().trim();
          const useBundled = Boolean(bundledHtml && (lang === "html" || lang === "htm"));
          return (
            <CodeBlock
              key={bIdx}
              code={block.code}
              language={block.language}
              previewCode={useBundled ? bundledHtml : null}
            />
          );
        }
        if (block.type === "math") {
          const html = renderKatexHtml(block.tex, true);
          if (html === "") return null;
          return html ? (
            <div
              key={bIdx}
              className="chat-md-math-block"
              style={{ overflowX: "auto", padding: "8px 0", textAlign: "center" }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          ) : (
            <p key={bIdx} className="chat-md-p">{block.tex}</p>
          );
        }

        const rawLines = block.value.split("\n");
        const renderedElements = [];
        let currentList = null; // { type: 'ul' | 'ol', start: 1, items: [{ num: number, lines: [] }] }

        const flushList = () => {
          if (currentList) {
            if (currentList.type === "ul") {
              renderedElements.push(
                <ul key={`ul-${renderedElements.length}`} className="chat-md-ul">
                  {currentList.items.map((it, idx) => (
                    <li key={idx} className="chat-md-li">
                      {it.lines.map((ln, lIdx) => (
                        <div key={lIdx} className="chat-md-li-line">
                          {renderInline(ln)}
                        </div>
                      ))}
                    </li>
                  ))}
                </ul>
              );
            } else {
              renderedElements.push(
                <ol key={`ol-${renderedElements.length}`} start={currentList.start || 1} className="chat-md-ol">
                  {currentList.items.map((it, idx) => (
                    <li key={idx} value={it.num} className="chat-md-li">
                      {it.lines.map((ln, lIdx) => (
                        <div key={lIdx} className="chat-md-li-line">
                          {renderInline(ln)}
                        </div>
                      ))}
                    </li>
                  ))}
                </ol>
              );
            }
            currentList = null;
          }
        };

        for (let i = 0; i < rawLines.length; i++) {
          const line = normalizeBulletOrItalicLine(rawLines[i].trim());
          if (!line) {
            // Check if this is a loose list where the next non-empty line is another item
            if (currentList) {
              let nextNonEmptyIdx = -1;
              for (let j = i + 1; j < rawLines.length; j++) {
                if (rawLines[j].trim()) {
                  nextNonEmptyIdx = j;
                  break;
                }
              }
              if (nextNonEmptyIdx !== -1) {
                const nextLine = normalizeBulletOrItalicLine(rawLines[nextNonEmptyIdx].trim());
                const isNextItem =
                  (currentList.type === "ol" && /^\d+\.\s+/.test(nextLine)) ||
                  (currentList.type === "ul" && /^(\*|-|•)\s+/.test(nextLine));
                if (isNextItem) {
                  continue;
                }
              }
            }
            flushList();
            continue;
          }

          // Horizontal rule
          if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) {
            flushList();
            renderedElements.push(
              <hr key={`hr-${i}`} className="chat-md-hr" />
            );
            continue;
          }

          // Headers
          if (line.startsWith("#### ")) {
            flushList();
            renderedElements.push(
              <h4 key={`h4-${i}`} className="chat-md-h4">
                {renderInline(line.slice(5))}
              </h4>
            );
            continue;
          }
          if (line.startsWith("### ")) {
            flushList();
            renderedElements.push(
              <h3 key={`h3-${i}`} className="chat-md-h3">
                {renderInline(line.slice(4))}
              </h3>
            );
            continue;
          }
          if (line.startsWith("## ")) {
            flushList();
            renderedElements.push(
              <h2 key={`h2-${i}`} className="chat-md-h2">
                {renderInline(line.slice(3))}
              </h2>
            );
            continue;
          }
          if (line.startsWith("# ")) {
            flushList();
            renderedElements.push(
              <h1 key={`h1-${i}`} className="chat-md-h1">
                {renderInline(line.slice(2))}
              </h1>
            );
            continue;
          }

          // Blockquote
          if (line.startsWith("> ")) {
            flushList();
            renderedElements.push(
              <blockquote key={`bq-${i}`} className="chat-md-blockquote">
                {renderInline(line.slice(2))}
              </blockquote>
            );
            continue;
          }

          // Unordered list (* item or - item or • item)
          const ulMatch = line.match(/^(\*|-|•)\s+(.*)/);
          if (ulMatch) {
            if (!currentList || currentList.type !== "ul") {
              flushList();
              currentList = { type: "ul", items: [] };
            }
            currentList.items.push({ lines: [ulMatch[2]] });
            continue;
          }

          // Ordered list (1. item, 2. item)
          const olMatch = line.match(/^(\d+)\.\s+(.*)/);
          if (olMatch) {
            const num = parseInt(olMatch[1], 10);
            if (!currentList || currentList.type !== "ol") {
              flushList();
              currentList = { type: "ol", start: num, items: [] };
            }
            currentList.items.push({ num, lines: [olMatch[2]] });
            continue;
          }

          // Markdown Table
          if (line.includes("|")) {
            const tableData = parseMarkdownTable(rawLines, i);
            if (tableData) {
              flushList();
              const { headers, alignments, rows, endIndex } = tableData;

              renderedElements.push(
                <div
                  key={`table-wrapper-${renderedElements.length}`}
                  className="chat-md-table-wrapper"
                >
                  <table className="chat-md-table">
                    <thead>
                      <tr className="chat-md-tr">
                        {headers.map((h, hIdx) => (
                          <th
                            key={hIdx}
                            style={{ textAlign: alignments[hIdx] || "left" }}
                            className="chat-md-th"
                          >
                            {renderInline(h)}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row, rIdx) => (
                        <tr key={rIdx} className="chat-md-tr">
                          {headers.map((_, cIdx) => (
                            <td
                              key={cIdx}
                              style={{ textAlign: alignments[cIdx] || "left" }}
                              className="chat-md-td"
                            >
                              {renderInline(row[cIdx] || "")}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              );

              i = endIndex;
              continue;
            }
          }

          // If inside an active list item, treat non-block lines as continuation of current item
          if (currentList && currentList.items.length > 0) {
            currentList.items[currentList.items.length - 1].lines.push(line);
            continue;
          }

          // Regular paragraph line
          flushList();
          renderedElements.push(
            <p key={`p-${i}`} className="chat-md-p">
              {renderInline(line)}
            </p>
          );
        }

        flushList();

        return <React.Fragment key={bIdx}>{renderedElements}</React.Fragment>;
      })}
    </div>
  );
}

export default MarkdownRenderer;
