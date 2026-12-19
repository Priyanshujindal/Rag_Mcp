import React from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { CodeBlock } from "./CodeBlock";
import { parseMarkdownTable } from "../../lib/utils/markdown-table.js";

function renderKatexHtml(tex, displayMode = false) {
  try {
    // Strip unsupported @{...} column specifiers in \begin{array}{...} for KaTeX compatibility
    const normalized = String(tex || "")
      .trim()
      .replace(/(\\begin\{array\}\{[^}]*?)@\{[^}]*\}/g, "$1");
    return katex.renderToString(normalized, {
      displayMode,
      throwOnError: false,
      strict: false,
    });
  } catch {
    return null;
  }
}

/**
 * Parses inline Markdown: bold (**text**), italic (*text*), inline code (`code`), 
 * links ([text](url)), citation tags ([1], [2]), line breaks (<br>), and HTML entities.
 */
function parseInline(text, citationCtx = {}) {
  if (!text) return text;

  // Pattern matches:
  // 1. Line breaks: <br> or <br/>
  // 2. Inline code: `code` (matched before math so `$` inside code isn't treated as LaTeX)
  // 3. Display math on a single line: $$...$$ or \[...\]
  // 4. Inline math: $...$ or \(...\)
  // 5. Links: [text](url)
  // 6. Bold: **text**
  // 7. Citation brackets: [1], [2], etc.
  // 8. Italic: *text* (when not bold)
  const regex =
    /(<br\s*\/?>|`([^`]+)`|\$\$([^$\n]+?)\$\$|\\\[([^\n]+?)\\\]|\$\$([^$\n]+?)\$|\\\(([^\n]+?)\\\)|\$(?!\s)([^$\n]+?)(?<!\s)\$|\[(.*?)\]\((.*?)\)|\*\*(.*?)\*\*|\[(\d+)\]|\*([^*]+)\*)/gi;

  const parts = [];
  let lastIdx = 0;
  let match;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) {
      parts.push(text.slice(lastIdx, match.index));
    }

    if (match[1].toLowerCase().startsWith("<br")) {
      parts.push(<br key={`br-${match.index}`} />);
    } else if (match[2] !== undefined) {
      // Inline code `code`
      parts.push(
        <code key={match.index} className="chat-inline-code">
          {match[2]}
        </code>
      );
    } else if (match[3] !== undefined || match[4] !== undefined || match[5] !== undefined) {
      // Display math $$...$$, \[...\], or mismatched $$...$
      const tex = match[3] ?? match[4] ?? match[5];
      const html = renderKatexHtml(tex, true);
      if (html) {
        parts.push(
          <span
            key={match.index}
            className="chat-md-math-block"
            style={{ display: "block", overflowX: "auto", padding: "6px 0", textAlign: "center" }}
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      } else {
        parts.push(match[1]);
      }
    } else if (match[6] !== undefined || match[7] !== undefined) {
      // Inline math \(...\) or $...$
      const tex = match[6] ?? match[7];
      const html = renderKatexHtml(tex, false);
      if (html) {
        parts.push(
          <span
            key={match.index}
            className="chat-md-math-inline"
            dangerouslySetInnerHTML={{ __html: html }}
          />
        );
      } else {
        parts.push(match[1]);
      }
    } else if (match[1].startsWith("[") && match[9] !== undefined) {
      // Link [text](url)
      parts.push(
        <a
          key={match.index}
          href={match[9]}
          target="_blank"
          rel="noopener noreferrer"
          className="chat-md-link"
        >
          {match[8]}
        </a>
      );
    } else if (match[10] !== undefined) {
      // Bold **text**
      parts.push(
        <strong key={match.index} className="chat-md-strong">
          {parseInline(match[10], citationCtx)}
        </strong>
      );
    } else if (match[11] !== undefined) {
      // Citation marker [1] -> open URL in new tab or inspect source excerpt
      const num = parseInt(match[11], 10);
      const sources = citationCtx?.sources;
      const source = Array.isArray(sources) && num >= 1 ? sources[num - 1] : null;
      const hasUrl = source?.url && /^https?:\/\//i.test(source.url);

      if (hasUrl) {
        parts.push(
          <a
            key={match.index}
            href={source.url}
            target="_blank"
            rel="noopener noreferrer"
            className="chat-inline-citation"
            title={source.title || source.url}
            style={{ textDecoration: "none", cursor: "pointer" }}
          >
            [{match[11]}]
          </a>
        );
      } else if (source && citationCtx?.onInspectSource) {
        parts.push(
          <button
            key={match.index}
            type="button"
            onClick={() => citationCtx.onInspectSource(source)}
            className="chat-inline-citation"
            title={`Inspect ${source.title || `Source ${num}`}`}
            style={{ border: "none", cursor: "pointer" }}
          >
            [{match[11]}]
          </button>
        );
      } else {
        parts.push(
          <span key={match.index} className="chat-inline-citation">
            [{match[11]}]
          </span>
        );
      }
    } else if (match[12] !== undefined) {
      // Italic *text*
      parts.push(
        <em key={match.index} className="chat-md-em">
          {parseInline(match[12], citationCtx)}
        </em>
      );
    }

    lastIdx = regex.lastIndex;
  }

  if (lastIdx < text.length) {
    parts.push(text.slice(lastIdx));
  }

  return parts.length === 1 && typeof parts[0] === "string" ? parts[0] : parts;
}

/**
 * Splits raw content into block elements (Code blocks, Headers, Lists, Paragraphs, HRs, Tables).
 */
export function MarkdownRenderer({ content, sources, onInspectSource }) {
  if (!content) return null;
  const renderInline = (t) => parseInline(t, { sources, onInspectSource });

  // 1. Separate code fences ```lang\ncode\n```
  const codeBlockRegex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  const blocks = [];
  let lastIndex = 0;
  let match;

  while ((match = codeBlockRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      blocks.push({
        type: "text",
        value: content.slice(lastIndex, match.index),
      });
    }
    blocks.push({
      type: "code",
      language: match[1] || "plaintext",
      code: match[2].trim(),
    });
    lastIndex = codeBlockRegex.lastIndex;
  }

  if (lastIndex < content.length) {
    blocks.push({
      type: "text",
      value: content.slice(lastIndex),
    });
  }

  // 1b. Split display math blocks ($$...$$, \[...\], or bare \begin{...}...\end{...}) out of text blocks
  const expandedBlocks = [];
  const displayMathRegex =
    /(?:\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|(\\begin\{(array|aligned|align\*?|gather\*?|cases|matrix|pmatrix|bmatrix|vmatrix|Vmatrix|equation\*?)\}[\s\S]+?\\end\{\4\}))/g;
  for (const blk of blocks) {
    if (blk.type !== "text") {
      expandedBlocks.push(blk);
      continue;
    }
    let mLast = 0;
    let mMatch;
    displayMathRegex.lastIndex = 0;
    while ((mMatch = displayMathRegex.exec(blk.value)) !== null) {
      if (mMatch.index > mLast) {
        expandedBlocks.push({ type: "text", value: blk.value.slice(mLast, mMatch.index) });
      }
      expandedBlocks.push({ type: "math", tex: mMatch[1] ?? mMatch[2] ?? mMatch[3] });
      mLast = displayMathRegex.lastIndex;
    }
    if (mLast < blk.value.length) {
      expandedBlocks.push({ type: "text", value: blk.value.slice(mLast) });
    }
  }

  return (
    <div className="chat-markdown-container">
      {expandedBlocks.map((block, bIdx) => {
        if (block.type === "code") {
          return (
            <CodeBlock
              key={bIdx}
              code={block.code}
              language={block.language}
            />
          );
        }
        if (block.type === "math") {
          const html = renderKatexHtml(block.tex, true);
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
          const line = rawLines[i].trim();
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
                const nextLine = rawLines[nextNonEmptyIdx].trim();
                const isNextItem =
                  (currentList.type === "ol" && /^\d+\.\s+/.test(nextLine)) ||
                  (currentList.type === "ul" && /^(\*|-|•)\s+/.test(nextLine));
                if (isNextItem) {
                  // Keep the list active across blank lines between items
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

