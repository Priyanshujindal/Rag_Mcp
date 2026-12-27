/**
 * Utilities for normalizing imperfect LLM LaTeX/Markdown output and tokenizing
 * inline math, bare spacing commands, links, bold/italic, and citations cleanly.
 */

const DISPLAY_ENV_NAMES = new Set([
  "array",
  "aligned",
  "alignedat",
  "align",
  "align*",
  "gather",
  "gather*",
  "cases",
  "dcases",
  "rcases",
  "matrix",
  "pmatrix",
  "bmatrix",
  "vmatrix",
  "Vmatrix",
  "equation",
  "equation*",
  "split",
]);

const BARE_SPACING_WIDTHS = {
  "\\qquad": "2em",
  "\\quad": "1em",
  "\\enspace": "0.5em",
  "\\thinspace": "0.25em",
  "\\;": "0.3em",
  "\\:": "0.25em",
  "\\,": "0.18em",
};

const BARE_LATEX_SYMBOLS = new Set([
  "searrow",
  "swarrow",
  "nearrow",
  "nwarrow",
  "rightarrow",
  "leftarrow",
  "leftrightarrow",
  "longrightarrow",
  "longleftarrow",
  "Rightarrow",
  "Leftarrow",
  "Leftrightarrow",
  "Longrightarrow",
  "implies",
  "impliedby",
  "iff",
  "to",
  "mapsto",
  "times",
  "div",
  "pm",
  "mp",
  "cdot",
  "approx",
  "neq",
  "ne",
  "leq",
  "le",
  "geq",
  "ge",
  "equiv",
  "propto",
  "infty",
  "therefore",
  "because",
  "angle",
  "triangle",
  "perp",
  "parallel",
  "degree",
  "circ",
  "cup",
  "cap",
  "subset",
  "subseteq",
  "forall",
  "exists",
  "partial",
  "nabla",
  "alpha",
  "beta",
  "gamma",
  "theta",
  "delta",
  "Delta",
  "pi",
  "sigma",
  "Sigma",
  "omega",
  "Omega",
  "mu",
  "lambda",
  "phi",
  "Phi",
  "psi",
  "varepsilon",
]);

const TWO_ARG_COMMANDS = new Set(["frac", "dfrac", "tfrac", "binom", "dbinom", "tbinom"]);
const ONE_ARG_COMMANDS = new Set([
  "text",
  "textbf",
  "textit",
  "mathrm",
  "mathbf",
  "mathit",
  "mathsf",
  "overline",
  "underline",
  "hat",
  "vec",
  "bar",
  "tilde",
  "dot",
  "ddot",
  "boxed",
]);

function isEscaped(str, idx) {
  let backslashes = 0;
  for (let p = idx - 1; p >= 0 && str[p] === "\\"; p--) {
    backslashes++;
  }
  return backslashes % 2 === 1;
}

function isInsidePathOrUrl(str, idx) {
  let start = idx;
  while (start > 0 && !/[\s([{"'`<]/.test(str[start - 1])) {
    start--;
  }
  const token = str.slice(start, idx + 1);
  return /^(?:[A-Za-z]:\\|\\\\|[A-Za-z][A-Za-z0-9+.-]*:\/\/)/.test(token);
}

function hasMathSignal(tex) {
  return /[\\^_{}=+\-*/<>|×÷±−]/.test(tex) || /\d+\s*\/\s*\d+/.test(tex);
}

/**
 * Reads a balanced {...} or [...] group starting at `startIdx`.
 * Returns `{ content, end }` (exclusive end index) or `null`.
 */
export function readBalancedGroup(str, startIdx, openChar = "{", closeChar = "}") {
  if (!str || str[startIdx] !== openChar) return null;
  let depth = 0;
  for (let i = startIdx; i < str.length; i++) {
    const ch = str[i];
    if (ch === "\\" && i + 1 < str.length) {
      i++; // Skip escaped char
      continue;
    }
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return { content: str.slice(startIdx + 1, i), end: i + 1 };
      }
    }
  }
  return null;
}

function readTexArg(str, idx) {
  let pos = idx;
  while (pos < str.length && (str[pos] === " " || str[pos] === "\t")) pos++;
  if (pos >= str.length) return null;
  if (str[pos] === "{") {
    return readBalancedGroup(str, pos, "{", "}");
  }
  if (/[0-9a-zA-Z]/.test(str[pos])) {
    return { content: str[pos], end: pos + 1 };
  }
  return null;
}

function appendSupSub(str, idx) {
  let pos = idx;
  while (pos < str.length && (str[pos] === "^" || str[pos] === "_")) {
    const arg = readTexArg(str, pos + 1);
    if (!arg) break;
    pos = arg.end;
  }
  return pos;
}

/**
 * Attempts to extract a bare LaTeX math expression (outside `$...$`) starting at `idx`.
 * Returns `{ tex, end }` or `null`.
 */
export function extractBareLatexAt(str, idx) {
  if (!str || str[idx] !== "\\" || isInsidePathOrUrl(str, idx)) return null;

  const rest = str.slice(idx + 1);
  const cmdMatch = rest.match(/^([a-zA-Z]+)/);
  if (!cmdMatch) return null;
  const cmd = cmdMatch[1];
  const afterCmd = idx + 1 + cmd.length;

  if (TWO_ARG_COMMANDS.has(cmd)) {
    const a1 = readTexArg(str, afterCmd);
    if (!a1) return null;
    const a2 = readTexArg(str, a1.end);
    if (!a2) return null;
    const end = appendSupSub(str, a2.end);
    return { tex: str.slice(idx, end), end };
  }

  if (cmd === "sqrt") {
    let pos = afterCmd;
    while (pos < str.length && (str[pos] === " " || str[pos] === "\t")) pos++;
    if (str[pos] === "[") {
      const opt = readBalancedGroup(str, pos, "[", "]");
      if (opt) pos = opt.end;
    }
    const body = readTexArg(str, pos);
    if (!body) return null;
    const end = appendSupSub(str, body.end);
    return { tex: str.slice(idx, end), end };
  }

  if (cmd === "left") {
    const lineEnd = str.indexOf("\n", idx);
    const limit = lineEnd === -1 ? str.length : lineEnd;
    let depth = 1;
    let p = afterCmd;
    while (p < limit) {
      if (str.startsWith("\\left", p) && !/[a-zA-Z]/.test(str[p + 5] || "")) {
        depth++;
        p += 5;
        continue;
      }
      if (str.startsWith("\\right", p) && !/[a-zA-Z]/.test(str[p + 6] || "")) {
        depth--;
        p += 6;
        while (p < limit && (str[p] === " " || str[p] === "\t")) p++;
        if (str.startsWith("\\.", p) || str.startsWith("\\|", p) || str.startsWith("\\{", p) || str.startsWith("\\}", p)) {
          p += 2;
        } else if (p < limit) {
          p += 1;
        }
        if (depth === 0) {
          const end = appendSupSub(str, p);
          return { tex: str.slice(idx, end), end };
        }
        continue;
      }
      p++;
    }
    return null;
  }

  if (ONE_ARG_COMMANDS.has(cmd)) {
    const arg = readBalancedGroup(str, afterCmd, "{", "}");
    if (!arg) return null;
    const end = appendSupSub(str, arg.end);
    return { tex: str.slice(idx, end), end };
  }

  if (BARE_LATEX_SYMBOLS.has(cmd) && !/[a-zA-Z]/.test(str[afterCmd] || "")) {
    const end = appendSupSub(str, afterCmd);
    return { tex: str.slice(idx, end), end };
  }

  return null;
}

/**
 * Checks whether a single `$` at `openIdx` closes validly at `closeIdx` on the same line.
 */
function findInlineDollarClose(str, openIdx, limit) {
  for (let j = openIdx + 1; j < limit; j++) {
    const ch = str[j];
    if (ch === "\\" && j + 1 < limit) {
      j++; // skip escaped char e.g. \$
      continue;
    }
    if (ch === "$") {
      // Ignore `$$` as an inline single-dollar close
      if (str[j + 1] === "$") return -1;
      // Guard against currency patterns like `$5-$10`, `$5/$10`, `$5,$10`
      if (/^\d/.test(str[j + 1] || "")) return -1;

      const inner = str.slice(openIdx + 1, j);
      const trimmed = inner.trim();
      if (!trimmed) return -1;

      const hasEdgeSpace = /^\s/.test(inner) || /\s$/.test(inner);
      if (!hasEdgeSpace) {
        return j;
      }
      if (hasMathSignal(trimmed) && !/^\d[\d,.]*\s+(?:and|or|to)\s+\d/i.test(trimmed)) {
        return j;
      }
      return -1;
    }
  }
  return -1;
}

/**
 * Normalizes mismatched/unclosed display math delimiters outside code spans:
 * - Converts `$$ ... $` (mismatched single-dollar close) into `$$ ... $$`.
 * - Auto-closes an unclosed `$$...` block at paragraph boundary / EOF when it contains math.
 */
export function normalizeMathDelimiters(text) {
  if (!text) return "";

  // Preserve inline code spans verbatim
  const segments = text.split(/(`[^`\n]+`)/g);
  return segments
    .map((seg, idx) => {
      if (idx % 2 === 1) return seg;
      return normalizeProseMathSegment(seg);
    })
    .join("");
}

function normalizeProseMathSegment(str) {
  let out = "";
  let i = 0;
  const n = str.length;

  while (i < n) {
    // 1. Display math opening `$$`
    if (str[i] === "$" && str[i + 1] === "$" && !isEscaped(str, i)) {
      const rest = str.slice(i + 2);
      const blankMatch = rest.match(/\r?\n[ \t]*\r?\n/);
      const headingMatch = rest.match(/\r?\n[ \t]*#{1,6}\s/);
      let bound = n;
      if (blankMatch) bound = Math.min(bound, i + 2 + blankMatch.index);
      if (headingMatch) bound = Math.min(bound, i + 2 + headingMatch.index);

      // Search up to bound for matching `$$`, or mismatched single `$`
      let closeDouble = -1;
      let closeSingle = -1;
      for (let j = i + 2; j < bound; j++) {
        if (str[j] === "\\" && j + 1 < bound) {
          j++;
          continue;
        }
        if (str[j] === "$") {
          if (str[j + 1] === "$") {
            closeDouble = j;
            break;
          }
          // Potential mismatched closing `$` if followed by line break, punctuation, space, or EOF
          const nextCh = str[j + 1] || "";
          if (!/\d/.test(nextCh) && (nextCh === "" || /[\s.,;:)!?\]>]/.test(nextCh))) {
            closeSingle = j;
          }
        }
      }

      if (closeDouble !== -1) {
        out += str.slice(i, closeDouble + 2);
        i = closeDouble + 2;
        continue;
      }

      if (closeSingle !== -1) {
        const inner = str.slice(i + 2, closeSingle);
        if (hasMathSignal(inner) || inner.includes("\n")) {
          out += "$$" + inner + "$$";
          i = closeSingle + 1;
          continue;
        }
      }

      // Check if an unclosed `$$` runs up to `bound` (e.g. `\n\n` or EOF) and clearly is LaTeX
      const innerToBound = str.slice(i + 2, bound);
      if (innerToBound.trim() && (hasMathSignal(innerToBound) || /^\\/.test(innerToBound.trim()))) {
        out += "$$" + innerToBound + "$$";
        i = bound;
        continue;
      }

      // Handle bare trailing `$$` with nothing meaningful (leave as empty or normalize later)
      out += str.slice(i, i + 2);
      i += 2;
      continue;
    }

    // 2. Display math opening `\[`
    if (str.startsWith("\\[", i) && !isEscaped(str, i)) {
      const closeBracket = str.indexOf("\\]", i + 2);
      if (closeBracket !== -1) {
        out += str.slice(i, closeBracket + 2);
        i = closeBracket + 2;
        continue;
      }
      // Unclosed `\[` -> close cleanly before next blank line or EOF if it contains LaTeX
      const rest = str.slice(i + 2);
      const blankMatch = rest.match(/\r?\n[ \t]*\r?\n/);
      const bound = blankMatch ? i + 2 + blankMatch.index : n;
      const inner = str.slice(i + 2, bound);
      if (inner.trim() && hasMathSignal(inner)) {
        out += "\\[" + inner + "\\]";
        i = bound;
        continue;
      }
    }

    out += str[i];
    i++;
  }

  return out;
}

function isStandaloneSpan(str, start, end) {
  let ls = start;
  while (ls > 0 && str[ls - 1] !== "\n") {
    const ch = str[ls - 1];
    if (ch !== " " && ch !== "\t" && ch !== "\r") return false;
    ls--;
  }
  let le = end;
  while (le < str.length && str[le] !== "\n") {
    const ch = str[le];
    if (ch !== " " && ch !== "\t" && ch !== "\r") return false;
    le++;
  }
  return true;
}

function scanDisplayMathBlocks(str, out) {
  const n = str.length;
  let textStart = 0;
  let i = 0;

  while (i < n) {
    // Preserve inline backtick code spans untouched
    if (str[i] === "`") {
      const nl = str.indexOf("\n", i + 1);
      const closeCode = str.indexOf("`", i + 1);
      if (closeCode !== -1 && (nl === -1 || closeCode < nl)) {
        i = closeCode + 1;
        continue;
      }
    }

    // 1. Display math $$...$$
    if (str[i] === "$" && str[i + 1] === "$" && !isEscaped(str, i)) {
      let closeD = -1;
      for (let j = i + 2; j < n - 1; j++) {
        if (str[j] === "\\" && j + 1 < n) {
          j++;
          continue;
        }
        if (str[j] === "$" && str[j + 1] === "$") {
          closeD = j;
          break;
        }
      }
      if (closeD !== -1) {
        const inner = str.slice(i + 2, closeD);
        if (inner.includes("\n") || isStandaloneSpan(str, i, closeD + 2)) {
          if (i > textStart) {
            out.push({ type: "text", value: str.slice(textStart, i) });
          }
          out.push({ type: "math", tex: inner });
          i = closeD + 2;
          textStart = i;
        } else {
          // Single-line $$...$$ inside a table cell or sentence — keep inline
          i = closeD + 2;
        }
        continue;
      }
    }

    // 2. Display math \[...\]
    if (str.startsWith("\\[", i) && !isEscaped(str, i)) {
      const closeB = str.indexOf("\\]", i + 2);
      if (closeB !== -1) {
        const inner = str.slice(i + 2, closeB);
        if (inner.includes("\n") || isStandaloneSpan(str, i, closeB + 2)) {
          if (i > textStart) {
            out.push({ type: "text", value: str.slice(textStart, i) });
          }
          out.push({ type: "math", tex: inner });
          i = closeB + 2;
          textStart = i;
        } else {
          i = closeB + 2;
        }
        continue;
      }
    }

    // 3. Bare \begin{env}...\end{env}
    if (str.startsWith("\\begin{", i) && !isEscaped(str, i)) {
      const envGrp = readBalancedGroup(str, i + 6, "{", "}");
      if (envGrp && DISPLAY_ENV_NAMES.has(envGrp.content)) {
        const envName = envGrp.content;
        const beginTag = `\\begin{${envName}}`;
        const endTag = `\\end{${envName}}`;
        let depth = 1;
        let scan = envGrp.end;
        let matchedEnd = -1;
        while (scan < n) {
          const nextBegin = str.indexOf(beginTag, scan);
          const nextEnd = str.indexOf(endTag, scan);
          if (nextEnd === -1) break;
          if (nextBegin !== -1 && nextBegin < nextEnd) {
            depth++;
            scan = nextBegin + beginTag.length;
          } else {
            depth--;
            if (depth === 0) {
              matchedEnd = nextEnd + endTag.length;
              break;
            }
            scan = nextEnd + endTag.length;
          }
        }
        if (matchedEnd !== -1) {
          if (i > textStart) {
            out.push({ type: "text", value: str.slice(textStart, i) });
          }
          out.push({ type: "math", tex: str.slice(i, matchedEnd) });
          i = matchedEnd;
          textStart = i;
          continue;
        }
      }
    }

    i++;
  }

  if (textStart < n) {
    out.push({ type: "text", value: str.slice(textStart) });
  }
}

/**
 * Splits normalized content into code blocks, standalone/multiline display math blocks,
 * and remaining markdown text blocks without breaking single-line math inside tables/lists.
 */
export function splitContentBlocks(content) {
  if (!content) return [];

  const codeBlockRegex = /```([a-zA-Z0-9_-]*)[ \t]*\r?\n([\s\S]*?)```/g;
  const rawBlocks = [];
  let lastIndex = 0;
  let match;

  while ((match = codeBlockRegex.exec(content)) !== null) {
    if (match.index > lastIndex) {
      rawBlocks.push({ type: "text", value: content.slice(lastIndex, match.index) });
    }
    rawBlocks.push({
      type: "code",
      language: match[1] || "plaintext",
      code: match[2].trim(),
    });
    lastIndex = codeBlockRegex.lastIndex;
  }
  if (lastIndex < content.length) {
    rawBlocks.push({ type: "text", value: content.slice(lastIndex) });
  }

  const expanded = [];
  for (const blk of rawBlocks) {
    if (blk.type !== "text") {
      expanded.push(blk);
      continue;
    }
    const normalized = normalizeMathDelimiters(blk.value);
    scanDisplayMathBlocks(normalized, expanded);
  }

  return expanded;
}

/**
 * Prepares a TeX string for KaTeX by cleaning unsupported `@{...}` column specifiers,
 * converting `\begin{tabular}` -> `\begin{array}`, escaping bare `$digits` inside `\text`,
 * and balancing unclosed `{` braces.
 */
export function prepareKatexInput(rawTex) {
  let tex = String(rawTex || "").trim();
  if (!tex) return "";

  // Convert tabular environment to array for KaTeX compatibility
  tex = tex.replace(/\\begin\{tabular\}/g, "\\begin{array}").replace(/\\end\{tabular\}/g, "\\end{array}");

  // Strip all unsupported @{...} column specifiers in \begin{array}{...}
  const arrayHeaderRe = /\\begin\{array\}\{/g;
  let rebuilt = "";
  let cursor = 0;
  let arrMatch;
  while ((arrMatch = arrayHeaderRe.exec(tex)) !== null) {
    const colStart = arrMatch.index + arrMatch[0].length - 1;
    const grp = readBalancedGroup(tex, colStart, "{", "}");
    if (!grp) continue;
    rebuilt += tex.slice(cursor, colStart + 1);
    const cleanedCols = grp.content.replace(/@\{(?:[^{}]|\{[^{}]*\})*\}/g, "");
    rebuilt += cleanedCols + "}";
    cursor = grp.end;
    arrayHeaderRe.lastIndex = grp.end;
  }
  tex = rebuilt + tex.slice(cursor);

  // Escape unescaped `$50` currency inside `\text{...}` so KaTeX doesn't exit text mode mid-brace
  tex = tex.replace(/\\text\{([^{}]*)\}/g, (full, inner) => {
    const fixed = inner.replace(/(?<!\\)\$(\d)/g, "\\$$$1");
    return `\\text{${fixed}}`;
  });

  // Balance missing closing `}` braces for truncated / streaming formulas
  let depth = 0;
  for (let i = 0; i < tex.length; i++) {
    if (tex[i] === "\\" && i + 1 < tex.length) {
      i++;
      continue;
    }
    if (tex[i] === "{") depth++;
    else if (tex[i] === "}" && depth > 0) depth--;
  }
  if (depth > 0) {
    tex += "}".repeat(depth);
  }

  return tex;
}

/**
 * Strips a trailing incomplete command (e.g. `\text` or `\frac` cut off mid-stream)
 * after brace balancing, for clean KaTeX recovery without flashing raw tokens.
 */
export function stripIncompleteTrailingMacro(tex) {
  return String(tex || "")
    .replace(/\\(?:text|textbf|textit|mathrm|mathbf|frac|dfrac|tfrac|sqrt|left|right|begin|end)\s*$/g, "")
    .replace(/\\$/g, "")
    .trim();
}

/**
 * Checks whether a `* ...*` bullet line is actually an italic line accidentally separated
 * from its opening `*` by whitespace, and if so returns `*inner*`.
 */
export function normalizeBulletOrItalicLine(trimmedLine) {
  if (!trimmedLine) return trimmedLine;
  const m = trimmedLine.match(/^\*[ \t]+(.+\S)\*$/);
  if (!m) return trimmedLine;

  const inner = m[1];
  // Scan inner ignoring code & inline math for any unescaped `*`
  let hasOuterAsterisk = false;
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i];
    if (ch === "`") {
      const endCode = inner.indexOf("`", i + 1);
      if (endCode !== -1) {
        i = endCode;
        continue;
      }
    }
    if (ch === "$" && !isEscaped(inner, i)) {
      const closeM = findInlineDollarClose(inner, i, inner.length);
      if (closeM !== -1) {
        i = closeM;
        continue;
      }
    }
    if (ch === "*" && !isEscaped(inner, i)) {
      hasOuterAsterisk = true;
      break;
    }
  }

  return hasOuterAsterisk ? trimmedLine : `*${inner.trim()}*`;
}

/**
 * Finds the matching closing `*` for an italic span starting at `openIdx`,
 * skipping code spans, inline math `$...$`, and `**bold**` pairs cleanly.
 */
function findItalicClose(text, openIdx) {
  const n = text.length;
  if (openIdx + 1 >= n || /\s/.test(text[openIdx + 1])) return -1;

  for (let k = openIdx + 1; k < n; k++) {
    const ch = text[k];
    if (ch === "\\" && k + 1 < n) {
      k++;
      continue;
    }
    if (ch === "`") {
      const closeCode = text.indexOf("`", k + 1);
      if (closeCode !== -1) {
        k = closeCode;
        continue;
      }
    }
    if (ch === "$" && !isEscaped(text, k)) {
      if (text[k + 1] === "$") {
        const closeD = text.indexOf("$$", k + 2);
        if (closeD !== -1) {
          k = closeD + 1;
          continue;
        }
      } else {
        const closeS = findInlineDollarClose(text, k, n);
        if (closeS !== -1) {
          k = closeS;
          continue;
        }
      }
    }
    if (ch === "*" && text[k + 1] === "*") {
      // Skip bold span `**...**` if present inside italic
      const closeBold = text.indexOf("**", k + 2);
      if (closeBold !== -1) {
        k = closeBold + 1;
        continue;
      }
      return -1;
    }
    if (ch === "*") {
      if (!/\s/.test(text[k - 1])) {
        return k;
      }
    }
  }
  return -1;
}

/**
 * Parses a single line of text into structured inline tokens:
 * `text`, `br`, `code`, `mathBlock`, `mathInline`, `mspace`, `link`, `bold`, `citation`, `italic`.
 */
export function tokenizeInline(text) {
  if (!text) return [];

  const tokens = [];
  let textBuf = "";
  const flushText = () => {
    if (textBuf) {
      tokens.push({ type: "text", value: textBuf });
      textBuf = "";
    }
  };

  let i = 0;
  const n = text.length;

  while (i < n) {
    // 1. HTML line break <br> / <br/>
    if (text[i] === "<") {
      const brMatch = text.slice(i).match(/^<br\s*\/?>/i);
      if (brMatch) {
        flushText();
        tokens.push({ type: "br" });
        i += brMatch[0].length;
        continue;
      }
    }

    // 2. Inline code `...`
    if (text[i] === "`") {
      const closeCode = text.indexOf("`", i + 1);
      if (closeCode !== -1) {
        flushText();
        tokens.push({ type: "code", value: text.slice(i + 1, closeCode) });
        i = closeCode + 1;
        continue;
      }
    }

    // 3. Display math on same line: $$...$$ (or mismatched $$...$)
    if (text[i] === "$" && text[i + 1] === "$" && !isEscaped(text, i)) {
      let closeD = -1;
      for (let j = i + 2; j < n; j++) {
        if (text[j] === "\\" && j + 1 < n) {
          j++;
          continue;
        }
        if (text[j] === "$" && text[j + 1] === "$") {
          closeD = j;
          break;
        }
      }
      if (closeD !== -1) {
        flushText();
        tokens.push({ type: "mathBlock", tex: text.slice(i + 2, closeD) });
        i = closeD + 2;
        continue;
      }
      const closeS = findInlineDollarClose(text, i + 1, n);
      if (closeS !== -1) {
        flushText();
        tokens.push({ type: "mathBlock", tex: text.slice(i + 2, closeS) });
        i = closeS + 1;
        continue;
      }
    }

    // 4. Escaped literal `\$` in prose -> `$`
    if (text[i] === "\\" && text[i + 1] === "$" && !isInsidePathOrUrl(text, i)) {
      textBuf += "$";
      i += 2;
      continue;
    }

    // 5. Display math \[...\] or inline math \(...\)
    if (text[i] === "\\") {
      if (text[i + 1] === "[") {
        const closeB = text.indexOf("\\]", i + 2);
        if (closeB !== -1) {
          flushText();
          tokens.push({ type: "mathBlock", tex: text.slice(i + 2, closeB) });
          i = closeB + 2;
          continue;
        }
      }
      if (text[i + 1] === "(") {
        const closeP = text.indexOf("\\)", i + 2);
        if (closeP !== -1) {
          flushText();
          tokens.push({ type: "mathInline", tex: text.slice(i + 2, closeP) });
          i = closeP + 2;
          continue;
        }
      }

      // 6. Bare LaTeX spacing macros (\quad, \qquad, \enspace, \hspace{...}, etc.)
      if (!isInsidePathOrUrl(text, i)) {
        const spaceMatch = text.slice(i).match(/^(\\(?:qquad|quad|enspace|thinspace)(?![a-zA-Z])|\\[;:,]|\\hspace\{([^{}]{1,20})\})/);
        if (spaceMatch) {
          flushText();
          const cmd = spaceMatch[1];
          let width = BARE_SPACING_WIDTHS[cmd];
          if (!width && spaceMatch[2]) {
            const len = spaceMatch[2].trim();
            width = /^\d+(?:\.\d+)?(?:em|rem|px|pt|ex|ch)$/.test(len) ? len : "1.2em";
          }
          tokens.push({ type: "mspace", width: width || "1em" });
          i += cmd.length;
          continue;
        }

        // 7. Bare LaTeX math expressions & symbols outside `$...$`
        const bareMath = extractBareLatexAt(text, i);
        if (bareMath) {
          flushText();
          tokens.push({ type: "mathInline", tex: bareMath.tex });
          i = bareMath.end;
          continue;
        }
      }
    }

    // 8. Inline math $...$
    if (text[i] === "$" && text[i + 1] !== "$" && !isEscaped(text, i)) {
      const closeS = findInlineDollarClose(text, i, n);
      if (closeS !== -1) {
        flushText();
        tokens.push({ type: "mathInline", tex: text.slice(i + 1, closeS).trim() });
        i = closeS + 1;
        continue;
      }
    }

    // 9. Markdown links [label](url) & numeric citations [1]
    if (text[i] === "[") {
      const linkMatch = text.slice(i).match(/^\[([^\]]*)\]\(([^)\s]*(?:\([^)\s]*\)[^)\s]*)*)\)/);
      if (linkMatch) {
        flushText();
        tokens.push({ type: "link", label: linkMatch[1], url: linkMatch[2] });
        i += linkMatch[0].length;
        continue;
      }
      const citeMatch = text.slice(i).match(/^\[(\d+)\](?!\()/);
      if (citeMatch) {
        flushText();
        tokens.push({ type: "citation", num: citeMatch[1] });
        i += citeMatch[0].length;
        continue;
      }
    }

    // 10. Bold **...**
    if (text[i] === "*" && text[i + 1] === "*") {
      const closeBold = text.indexOf("**", i + 2);
      if (closeBold !== -1 && closeBold > i + 2) {
        flushText();
        tokens.push({
          type: "bold",
          children: tokenizeInline(text.slice(i + 2, closeBold)),
        });
        i = closeBold + 2;
        continue;
      }
    }

    // 11. Italic *...* (skipping over `$...$` and `` `...` `` safely)
    if (text[i] === "*" && text[i + 1] !== "*") {
      const closeItalic = findItalicClose(text, i);
      if (closeItalic !== -1) {
        flushText();
        tokens.push({
          type: "italic",
          children: tokenizeInline(text.slice(i + 1, closeItalic)),
        });
        i = closeItalic + 1;
        continue;
      }
    }

    textBuf += text[i];
    i++;
  }

  flushText();
  return tokens;
}
