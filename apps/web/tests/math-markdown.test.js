import test from "node:test";
import assert from "node:assert/strict";
import {
  extractBareLatexAt,
  normalizeBulletOrItalicLine,
  normalizeMathDelimiters,
  prepareKatexInput,
  splitContentBlocks,
  stripIncompleteTrailingMacro,
  tokenizeInline,
} from "../src/lib/utils/math-markdown.js";

test("tokenizeInline converts bare \\quad and \\qquad outside math into mspace tokens", () => {
  const line =
    "Bus Speed ($30$) \\quad \\quad \\quad Train Speed ($50$)";
  const tokens = tokenizeInline(line);
  const mspaces = tokens.filter((t) => t.type === "mspace");
  const maths = tokens.filter((t) => t.type === "mathInline");
  assert.strictEqual(mspaces.length, 3);
  assert.strictEqual(mspaces[0].width, "1em");
  assert.deepStrictEqual(
    maths.map((m) => m.tex),
    ["30", "50"]
  );
  assert.strictEqual(
    tokens.some((t) => t.type === "text" && t.value.includes("\\quad")),
    false
  );
});

test("tokenizeInline extracts bare LaTeX arrows, fractions, and \\left|\\right| outside $ delimiters", () => {
  const line =
    "\\quad \\searrow \\quad \\frac{245}{6} \\quad \\left| 50 - \\frac{245}{6} \\right|";
  const tokens = tokenizeInline(line);
  const maths = tokens.filter((t) => t.type === "mathInline").map((t) => t.tex);
  assert.deepStrictEqual(maths, [
    "\\searrow",
    "\\frac{245}{6}",
    "\\left| 50 - \\frac{245}{6} \\right|",
  ]);
});

test("extractBareLatexAt ignores Windows file paths and URLs", () => {
  assert.strictEqual(extractBareLatexAt("C:\\Users\\DELL\\test\\frac", 2), null);
  assert.strictEqual(extractBareLatexAt("https://example.com/\\times", 20), null);
  const res = extractBareLatexAt("Result is \\frac{1}{2}", 10);
  assert.strictEqual(res.tex, "\\frac{1}{2}");
});

test("normalizeBulletOrItalicLine heals '* Bus Speed ($30$) ... Train Speed ($50$)*' into proper italic", () => {
  const broken =
    "* Bus Speed ($30$) \\quad \\quad \\quad Train Speed ($50$)*";
  const healed = normalizeBulletOrItalicLine(broken);
  assert.strictEqual(
    healed,
    "*Bus Speed ($30$) \\quad \\quad \\quad Train Speed ($50$)*"
  );

  const tokens = tokenizeInline(healed);
  assert.strictEqual(tokens.length, 1);
  assert.strictEqual(tokens[0].type, "italic");

  // Legitimate bullet items with inner bold/italic must stay untouched
  const realBullet = "* **Speed:** $30$ km/h";
  assert.strictEqual(normalizeBulletOrItalicLine(realBullet), realBullet);
});

test("tokenizeInline supports spaced $ ... $ math while protecting currency strings", () => {
  const spacedMath = tokenizeInline("Average speed is $ \\frac{245}{6} $ km/h");
  assert.strictEqual(spacedMath[1].type, "mathInline");
  assert.strictEqual(spacedMath[1].tex, "\\frac{245}{6}");

  const currency1 = tokenizeInline("It costs $5 and $10 today");
  assert.strictEqual(
    currency1.some((t) => t.type === "mathInline"),
    false
  );

  const currency2 = tokenizeInline("Range $5-$10 or $5/$10");
  assert.strictEqual(
    currency2.some((t) => t.type === "mathInline"),
    false
  );
});

test("tokenizeInline allows * multiplication inside math inside italic without breaking italic", () => {
  const tokens = tokenizeInline("*Note: $6 * 5 = 30$ is total*");
  assert.strictEqual(tokens.length, 1);
  assert.strictEqual(tokens[0].type, "italic");
  assert.strictEqual(tokens[0].children[1].type, "mathInline");
  assert.strictEqual(tokens[0].children[1].tex, "6 * 5 = 30");

  // Prose multiplication `2 * 3 + 4 * 5` must not become italic
  const mul = tokenizeInline("Compute 2 * 3 + 4 * 5");
  assert.strictEqual(
    mul.some((t) => t.type === "italic"),
    false
  );
});

test("normalizeMathDelimiters fixes mismatched $$ ... $ and unclosed $$\\text blocks", () => {
  const mismatched = "$$\\text{Speed} = \\frac{100}{2}\n$";
  assert.strictEqual(
    normalizeMathDelimiters(mismatched),
    "$$\\text{Speed} = \\frac{100}{2}\n$$"
  );

  const unclosed = "$$\\text{Bus Speed} = 30";
  assert.strictEqual(normalizeMathDelimiters(unclosed), "$$\\text{Bus Speed} = 30$$");

  // Inline code backticks stay completely untouched
  const code = "Use `$$\\text` in markdown";
  assert.strictEqual(normalizeMathDelimiters(code), code);
});

test("splitContentBlocks keeps single-line $$...$$ inside tables intact while extracting block math", () => {
  const tableMd = [
    "| Item | Formula |",
    "| :--- | :--- |",
    "| Average | $$\\frac{245}{6}$$ |",
    "",
    "$$",
    "a + b = c",
    "$$",
  ].join("\n");

  const blocks = splitContentBlocks(tableMd);
  assert.strictEqual(blocks[0].type, "text");
  assert.ok(blocks[0].value.includes("| Average | $$\\frac{245}{6}$$ |"));
  assert.strictEqual(blocks[1].type, "math");
  assert.strictEqual(blocks[1].tex.trim(), "a + b = c");
});

test("prepareKatexInput strips repeated @{...} array specifiers, converts tabular, and closes braces", () => {
  const arr = prepareKatexInput("\\begin{array}{r@{\\quad}l@{\\quad}c} a & b & c \\end{array}");
  assert.strictEqual(arr, "\\begin{array}{rlc} a & b & c \\end{array}");

  const tab = prepareKatexInput("\\begin{tabular}{cc} 1 & 2 \\end{tabular}");
  assert.strictEqual(tab, "\\begin{array}{cc} 1 & 2 \\end{array}");

  const partial = prepareKatexInput("\\text{Bus Speed");
  assert.strictEqual(partial, "\\text{Bus Speed}");
  assert.strictEqual(stripIncompleteTrailingMacro("\\text"), "");
});

test("splitContentBlocks handles bare \\begin{array} and consecutive $$ blocks accurately", () => {
  const md = [
    "Intro",
    "$$\\text{Price: } \\$50$$",
    "\\begin{array}{cc} A & B \\\\ 30 & 50 \\end{array}",
  ].join("\n");
  const blocks = splitContentBlocks(md);
  assert.strictEqual(blocks[0].type, "text");
  assert.strictEqual(blocks[1].type, "math");
  assert.strictEqual(blocks[1].tex, "\\text{Price: } \\$50");
  assert.strictEqual(blocks[2].type, "text");
  assert.strictEqual(blocks[3].type, "math");
  assert.ok(blocks[3].tex.startsWith("\\begin{array}"));
});
