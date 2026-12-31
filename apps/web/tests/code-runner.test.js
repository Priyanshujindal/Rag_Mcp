import test from "node:test";
import assert from "node:assert/strict";
import {
  getRunnableKind,
  buildCodePreviewSrcDoc,
  bundleWebCodeBlocks,
  isCodePreviewRequest,
  isFollowUpPreviewCommand,
  extractPrimaryRunnableBlock,
  findLatestPreviewableTarget,
} from "../src/lib/utils/code-runner.js";

test("getRunnableKind detects html, svg, react, javascript, and python", () => {
  assert.equal(getRunnableKind("html", "<h1>Hi</h1>"), "html");
  assert.equal(getRunnableKind("svg", "<svg></svg>"), "svg");
  assert.equal(getRunnableKind("jsx", "export default function App() { return <div />; }"), "react");
  assert.equal(getRunnableKind("javascript", "console.log(1 + 2)"), "javascript");
  assert.equal(getRunnableKind("python", "print(42)"), "python");
  assert.equal(getRunnableKind("json", '{"a":1}'), null);
});

test("buildCodePreviewSrcDoc generates sandboxed runners for HTML fragments, React (w/ icons & CSS imports), JS, and Python", () => {
  const fragHtml = buildCodePreviewSrcDoc("<main><h1>Site</h1></main>", "html");
  assert.match(fragHtml, /<\/head><body/);
  assert.match(fragHtml, /<main><h1>Site<\/h1><\/main>/);

  const reactCode = [
    "import React, { useState } from 'react';",
    "import { Menu, ArrowRight } from 'lucide-react';",
    "import './App.css';",
    "export default function CoffeeLanding() { return <div><Menu /><ArrowRight /></div>; }",
  ].join("\n");
  const reactHtml = buildCodePreviewSrcDoc(reactCode, "jsx");
  assert.match(reactHtml, /babel/i);
  assert.match(reactHtml, /CoffeeLanding/);
  assert.match(reactHtml, /const Menu =/);
  assert.doesNotMatch(reactHtml, /import '\.\/App\.css'/);

  const jsHtml = buildCodePreviewSrcDoc("console.log('hi')", "js");
  assert.match(jsHtml, /Live JavaScript Output/);

  const pyHtml = buildCodePreviewSrcDoc("print('hi')", "python");
  assert.match(pyHtml, /pyodide/i);
});

test("bundleWebCodeBlocks combines split html, css, and js code blocks cleanly", () => {
  const bundled = bundleWebCodeBlocks([
    {
      language: "html",
      code: '<!DOCTYPE html><html><head><link rel="stylesheet" href="styles.css"></head><body><h1>Hero</h1><script src="app.js"></script></body></html>',
    },
    { language: "css", code: "h1 { color: cyan; }" },
    { language: "javascript", code: "console.log('ready');" },
  ]);

  assert.doesNotMatch(bundled, /href="styles\.css"/);
  assert.doesNotMatch(bundled, /src="app\.js"/);
  assert.match(bundled, /<style>\s*h1 \{ color: cyan; \}\s*<\/style>/);
  assert.match(bundled, /<script>\s*console\.log\('ready'\);\s*<\/script>/);
});

test("isCodePreviewRequest and isFollowUpPreviewCommand distinguish follow-up preview vs new build", () => {
  assert.equal(isCodePreviewRequest("please preview the code"), true);
  assert.equal(isCodePreviewRequest("run this code and show output"), true);
  assert.equal(isCodePreviewRequest("what is an array?"), false);

  assert.equal(isFollowUpPreviewCommand("preview it"), true);
  assert.equal(isFollowUpPreviewCommand("preview the site"), true);
  assert.equal(isFollowUpPreviewCommand("show live preview"), true);
  assert.equal(isFollowUpPreviewCommand("render it"), true);

  // Prompts asking to create or modify must NOT be intercepted locally
  assert.equal(isFollowUpPreviewCommand("make a site and preview it"), false);
  assert.equal(isFollowUpPreviewCommand("change the navbar color and preview it"), false);
  assert.equal(isFollowUpPreviewCommand("create a calculator app"), false);
});

test("extractPrimaryRunnableBlock and findLatestPreviewableTarget resolve across earlier turns & artifacts", () => {
  const md = "Here you go:\n```javascript\nconsole.log(2 + 2);\n```";
  const block = extractPrimaryRunnableBlock(md);
  assert.equal(block?.kind, "javascript");
  assert.equal(block?.title, "Live JavaScript Runner");
  assert.match(block?.code || "", /console\.log/);

  // Turn 1 had split HTML + CSS website; Turn 2 was a text-only LLM reply without code
  const conversation = [
    { id: "u1", role: "user", content: "make a site" },
    {
      id: "a1",
      role: "assistant",
      content: "```html\n<!DOCTYPE html><html><head></head><body><div>Coffee</div></body></html>\n```\n```css\nbody { background: #111; }\n```",
    },
    { id: "u2", role: "user", content: "preview it" },
    { id: "a2", role: "assistant", content: "You can save this as index.html to preview." },
  ];

  const found = findLatestPreviewableTarget(conversation);
  assert.equal(found?.kind, "html");
  assert.match(found?.code || "", /<style>\s*body \{ background: #111; \}/);

  // Persisted HTML Artifact without inline markdown code blocks
  const artifactOnlyConv = [
    { id: "u1", role: "user", content: "make a site" },
    {
      id: "a1",
      role: "assistant",
      content: "Created your website file below.",
      artifacts: [
        {
          id: "art_1",
          filename: "generated_website.html",
          fileType: "html",
          previewData: { code: "<!DOCTYPE html><html><body><h1>Saved Site</h1></body></html>", language: "html" },
        },
      ],
    },
  ];

  const foundArt = findLatestPreviewableTarget(artifactOnlyConv);
  assert.equal(foundArt?.id, "art_1");
  assert.equal(foundArt?.kind, "html");
  assert.equal(foundArt?.isLiveCodePreview, true);
});
