import test from "node:test";
import assert from "node:assert/strict";
import {
  getRunnableKind,
  buildCodePreviewSrcDoc,
  isCodePreviewRequest,
  extractPrimaryRunnableBlock,
} from "../src/lib/utils/code-runner.js";

test("getRunnableKind detects html, svg, react, javascript, and python", () => {
  assert.equal(getRunnableKind("html", "<h1>Hi</h1>"), "html");
  assert.equal(getRunnableKind("svg", "<svg></svg>"), "svg");
  assert.equal(getRunnableKind("jsx", "export default function App() { return <div />; }"), "react");
  assert.equal(getRunnableKind("javascript", "console.log(1 + 2)"), "javascript");
  assert.equal(getRunnableKind("python", "print(42)"), "python");
  assert.equal(getRunnableKind("json", '{"a":1}'), null);
});

test("buildCodePreviewSrcDoc generates sandboxed runners for React, JS, and Python", () => {
  const reactHtml = buildCodePreviewSrcDoc("export default function App() { return <h1>Hello</h1>; }", "jsx");
  assert.match(reactHtml, /babel/i);
  assert.match(reactHtml, /ReactDOM\.createRoot/);

  const jsHtml = buildCodePreviewSrcDoc("console.log('hi')", "js");
  assert.match(jsHtml, /Live JavaScript Output/);

  const pyHtml = buildCodePreviewSrcDoc("print('hi')", "python");
  assert.match(pyHtml, /pyodide/i);
});

test("isCodePreviewRequest and extractPrimaryRunnableBlock detect preview requests", () => {
  assert.equal(isCodePreviewRequest("please preview the code"), true);
  assert.equal(isCodePreviewRequest("run this code and show output"), true);
  assert.equal(isCodePreviewRequest("what is an array?"), false);

  const md = "Here you go:\n```javascript\nconsole.log(2 + 2);\n```";
  const block = extractPrimaryRunnableBlock(md);
  assert.equal(block?.kind, "javascript");
  assert.equal(block?.title, "Live JavaScript Runner");
  assert.match(block?.code || "", /console\.log/);
});
