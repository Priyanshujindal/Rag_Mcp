/**
 * apps/api/src/modules/mcp/mcp.agent-loop.js
 * ==========================================
 * Multi-Turn Dynamic Agent Tool Execution Engine:
 * - Dynamically evaluates user prompt & conversation against all enabled MCP tools
 * - Uses provider function calling (Gemini & OpenAI) or schema-matching fallback
 * - Dispatches execution through McpOrchestrator to the owning MCP connection
 * - Supports multi-tool execution in a single agent turn (e.g. Calculator + Notion)
 * - Emits real-time SSE events (tool_call, tool_result, tool_approval)
 * - Enforces per-tool permissions and human-in-the-loop approval pauses
 */

import crypto from "crypto";
import { McpOrchestrator } from "./mcp.orchestrator.js";
import { Message } from "../../db/models/index.js";
import logger from "../../utils/logger.js";

/**
 * Runs the dynamic MCP tool calling loop before or during chat response generation.
 * @param {object} params
 * @returns {Promise<{ toolResults: Array, pausedForApproval: boolean, promptContext: string }>}
 */
export async function runAgentToolLoop({
  workspaceId,
  userId,
  conversationId,
  message,
  history = [],
  enabledTools = [],
  res,
  model = "gemini-3.8-flash",
}) {
  if (!enabledTools || enabledTools.length === 0) {
    return { toolResults: [], pausedForApproval: false, promptContext: "" };
  }

  const toolResults = [];
  const MAX_ITERATIONS = 4;
  let currentPromptContext = "";

  // 1. Try LLM-driven tool calling if an API key is available
  const geminiKey = process.env.GEMINI_API_KEY;
  const groqKey = process.env.GROQ_API_KEY;
  const openRouterKey = process.env.OPENROUTER_API_KEY;

  for (let iteration = 0; iteration < MAX_ITERATIONS; iteration++) {
    let plannedToolCalls = [];
    let llmPlannedOk = false;

    if (geminiKey && (model?.includes("gemini") || !groqKey)) {
      try {
        plannedToolCalls = await planWithGemini({
          apiKey: geminiKey,
          model: model.includes("gemini") ? model : "gemini-2.5-flash",
          message,
          history,
          tools: enabledTools,
          previousResults: toolResults,
        });
        llmPlannedOk = true;
      } catch (err) {
        logger.warn({ err: err.message }, "Gemini function-call planning failed, trying fallback");
      }
    }

    if (!llmPlannedOk && (groqKey || openRouterKey)) {
      try {
        plannedToolCalls = await planWithOpenAICompatible({
          apiKey: groqKey || openRouterKey,
          baseUrl: groqKey ? "https://api.groq.com/openai/v1" : "https://openrouter.ai/api/v1",
          model: groqKey ? "llama-3.3-70b-versatile" : "openai/gpt-4o-mini",
          message,
          history,
          tools: enabledTools,
          previousResults: toolResults,
        });
        llmPlannedOk = true;
      } catch (err) {
        logger.warn({ err: err.message }, "OpenAI-compatible function-call planning failed");
      }
    }

    // Fallback to heuristic tool matching if LLM planners errored OR returned empty for a clear tool request
    if (iteration === 0 && (!llmPlannedOk || !plannedToolCalls || plannedToolCalls.length === 0)) {
      plannedToolCalls = heuristicToolMatch(message, enabledTools);
    }

    // If no tool calls planned, we are done with tool execution
    if (!plannedToolCalls || plannedToolCalls.length === 0) {
      break;
    }

    let executedInThisIteration = 0;

    for (const toolCall of plannedToolCalls) {
      const toolName = toolCall.name;
      const toolArgs = toolCall.args || {};

      const matched = enabledTools.find(
        (t) =>
          t.name === toolName ||
          t.originalName === toolName ||
          t.id === toolName ||
          (typeof toolName === "string" && t.id?.endsWith(`:${toolName}`))
      );

      if (!matched || matched.enabled === false || matched.permission === "deny") {
        logger.warn({ toolName }, "Planned tool call skipped: tool is not enabled or does not exist");
        continue;
      }

      const callId = `call_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

      // Check Human-in-the-loop approval requirement
      if (matched.requiresApproval || matched.permission === "always_ask") {
        logger.info({ toolName: matched.name, serverName: matched.serverName }, "Tool requires human approval");

        const approval = await McpOrchestrator.executeTool({
          workspaceId,
          userId,
          conversationId,
          toolCallId: callId,
          toolName: matched.name,
          args: toolArgs,
          isApproved: false,
        });

        if (res && !res.writableEnded) {
          res.write(
            `event: tool_approval\ndata: ${JSON.stringify({
              toolCallId: approval.approvalId || callId,
              toolName: matched.name,
              serverName: matched.serverName,
              args: toolArgs,
              status: "pending",
              requiresApproval: true,
            })}\n\n`
          );

          await Message.create({
            workspaceId,
            conversationId,
            role: "ASSISTANT",
            content: `I've prepared a tool execution: **${matched.name}** from **${matched.serverName}**. Please confirm approval to proceed.`,
            toolCalls: [
              {
                id: approval.approvalId || callId,
                toolName: matched.name,
                serverName: matched.serverName,
                args: toolArgs,
                status: "pending",
                requiresApproval: true,
              },
            ],
          });

          res.write(`event: done\ndata: {}\n\n`);
          res.end();
        }

        return {
          toolResults,
          pausedForApproval: true,
          promptContext: currentPromptContext,
        };
      }

      // Auto execution
      if (res && !res.writableEnded) {
        res.write(
          `event: tool_call\ndata: ${JSON.stringify({
            toolCallId: callId,
            toolName: matched.name,
            serverName: matched.serverName,
            args: toolArgs,
            status: "executing",
          })}\n\n`
        );
      }

      logger.info({ toolName: matched.name, serverName: matched.serverName }, "Executing auto MCP tool");
      const execResult = await McpOrchestrator.executeTool({
        workspaceId,
        userId,
        conversationId,
        toolCallId: callId,
        toolName: matched.name,
        args: toolArgs,
        isApproved: true,
      });

      if (res && !res.writableEnded) {
        res.write(
          `event: tool_result\ndata: ${JSON.stringify({
            toolCallId: callId,
            toolName: matched.name,
            serverName: matched.serverName,
            status: execResult.status === "error" ? "error" : "completed",
            result: execResult.result,
          })}\n\n`
        );
      }

      toolResults.push({
        toolName: matched.name,
        serverName: matched.serverName,
        args: toolArgs,
        result: execResult.result,
        status: execResult.status,
      });

      currentPromptContext += `\n[VERIFIED DATA from ${matched.serverName} / ${matched.name}]:\nInput Arguments: ${JSON.stringify(toolArgs)}\nExecution Output: ${typeof execResult.result === "string" ? execResult.result : JSON.stringify(execResult.result, null, 2)}\n`;

      executedInThisIteration++;
    }

    // If nothing was executed in this turn, stop looping
    if (executedInThisIteration === 0) {
      break;
    }
  }

  let promptContext = "";
  if (toolResults.length > 0) {
    promptContext = `\n\n[VERIFIED REAL-TIME MCP TOOL RESULTS]:
The AI Agent executed the following ${toolResults.length} tool(s) via connected MCP servers:
${currentPromptContext}

INSTRUCTIONS FOR FINAL ANSWER:
1. Directly answer the user's prompt incorporating the verified tool output above.
2. Confirm which actions were completed and state the key values or outcomes clearly.
3. Never claim you lack access to tools or external systems, as the tools were executed successfully.`;
  }

  return {
    toolResults,
    pausedForApproval: false,
    promptContext,
  };
}

/**
 * Plans tool calls using Google Gemini function calling.
 */
async function planWithGemini({ apiKey, model, message, history, tools, previousResults }) {
  const geminiTools = McpOrchestrator.formatToolsForGemini(tools);
  if (!geminiTools) return [];

  // Build simple conversation contents
  const contents = [];

  // Add previous turns
  for (const h of (history || []).slice(-4)) {
    contents.push({
      role: h.role?.toLowerCase() === "user" ? "user" : "model",
      parts: [{ text: h.content || "" }],
    });
  }

  // Add current message
  let currentMsg = message;
  if (previousResults && previousResults.length > 0) {
    currentMsg += `\n\n[Completed Tool Results so far]:\n${JSON.stringify(previousResults, null, 2)}`;
  }
  contents.push({
    role: "user",
    parts: [{ text: currentMsg }],
  });

  const geminiModel =
    model === "gemini-2.5-flash" || model === "gemini-2.5-pro" || model === "gemini-2.0-flash"
      ? model
      : "gemini-2.5-flash";

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${geminiModel}:generateContent`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "x-goog-api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      systemInstruction: {
        parts: [
          {
            text: "You are an AI assistant with access to MCP tools. Choose the tool whose name, server, and description best match the user's request. Only call SQL tools for actual database/SQL queries.",
          },
        ],
      },
      contents,
      tools: geminiTools,
      toolConfig: {
        functionCallingConfig: {
          mode: "AUTO",
        },
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    logger.warn({ status: res.status, errText: errText.slice(0, 200) }, "Gemini function call planning API error");
    throw new Error(`Gemini planning HTTP ${res.status}`);
  }

  const data = await res.json();
  const candidate = data.candidates?.[0];
  const parts = candidate?.content?.parts || [];

  const toolCalls = [];
  for (const p of parts) {
    if (p.functionCall) {
      toolCalls.push({
        name: p.functionCall.name,
        args: p.functionCall.args || {},
      });
    }
  }

  return toolCalls;
}

/**
 * Plans tool calls using OpenAI-compatible function calling (Groq / OpenRouter).
 */
async function planWithOpenAICompatible({ apiKey, baseUrl, model, message, history, tools, previousResults }) {
  const formattedTools = McpOrchestrator.formatToolsForOpenAI(tools);
  if (!formattedTools || formattedTools.length === 0) return [];

  const messages = [
    { role: "system", content: "You are an intelligent assistant with access to tools. Call the appropriate tools when needed." },
  ];

  for (const h of (history || []).slice(-4)) {
    messages.push({
      role: h.role?.toLowerCase() === "user" ? "user" : "assistant",
      content: h.content || "",
    });
  }

  let userContent = message;
  if (previousResults && previousResults.length > 0) {
    userContent += `\n\n[Completed Tool Results]:\n${JSON.stringify(previousResults, null, 2)}`;
  }
  messages.push({ role: "user", content: userContent });

  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      messages,
      tools: formattedTools,
      tool_choice: "auto",
    }),
  });

  if (!res.ok) {
    throw new Error(`OpenAI-compatible planning HTTP ${res.status}`);
  }

  const data = await res.json();
  const choice = data.choices?.[0];
  const calls = choice?.message?.tool_calls || [];

  return calls.map((c) => ({
    name: c.function?.name,
    args: safeParseJson(c.function?.arguments),
  }));
}

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "for", "from", "with", "that", "this", "into",
  "your", "our", "current", "returns", "return", "get", "use", "using", "via",
  "please", "can", "you", "me", "my", "to", "of", "in", "on", "at", "is", "it",
]);

function tokenizeKeywords(text) {
  return (text || "")
    .toLowerCase()
    .replace(/[_:/-]+/g, " ")
    .split(/[^a-z0-9]+/)
    .map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w))
    .filter((w) => w.length >= 3 && !STOPWORDS.has(w));
}

function buildDefaultArgsForTool(tool, message) {
  const props = tool.inputSchema?.properties || {};
  const required = tool.inputSchema?.required || [];
  const args = {};
  const firstStringKey =
    required.find((k) => props[k]?.type === "string") ||
    Object.keys(props).find((k) => props[k]?.type === "string");
  if (firstStringKey) {
    args[firstStringKey] = message;
  }
  return args;
}

function isActualSqlRequest(message) {
  const trimmed = (message || "").trim();
  const q = trimmed.toLowerCase();
  if (/^(explain|what is|how does|teach|define|difference between)\b/i.test(trimmed)) {
    return false;
  }
  const selectFromMatch = trimmed.match(/^\s*select\s+([\s\S]+?)\s+from\s+([a-z_][a-z0-9_]*)/i);
  const hasSqlProjection = Boolean(
    selectFromMatch && /(\*|,|\bcount\s*\(|\bsum\s*\(|\bavg\s*\(|\bdistinct\b|^[a-z_][a-z0-9_]*$)/i.test(selectFromMatch[1].trim())
  );
  const hasSqlClauses =
    /\bselect\b[\s\S]+\bfrom\b/i.test(trimmed) &&
    /(;\s*$|\b(where|limit|order\s+by|group\s+by|join|orders|customers)\b)/i.test(q);
  const explicitSqlDb = /\b(run|execute|query)\s+(a\s+)?sql\b|\b(orders|customers)\s+table\b/i.test(q);
  return hasSqlProjection || hasSqlClauses || explicitSqlDb;
}

/**
 * Heuristic fallback (used only when LLM planners are unavailable/errored).
 * Scores all tools uniformly instead of letting SQL hijack English "select ... from ...".
 */
export function heuristicToolMatch(message, tools) {
  const q = (message || "").toLowerCase();
  const trimmed = (message || "").trim();
  const isConceptualQuestion = /^(what is|explain|how does|how do|why does|define)\b/i.test(trimmed);
  const queryTokens = new Set(tokenizeKeywords(message));

  let bestTool = null;
  let bestArgs = {};
  let bestScore = 0;

  for (const t of tools) {
    const tName = (t.name || "").toLowerCase();
    const tOrig = (t.originalName || "").toLowerCase();
    const serverName = (t.serverName || "").toLowerCase();
    let score = 0;
    let candidateArgs = null;

    // 1. SQL tool: strict check so English "select X from Y" does not trigger SQL
    if (tOrig === "execute_readonly_sql" || tName === "execute_readonly_sql") {
      if (!isActualSqlRequest(message)) {
        continue;
      }
      const sqlMatch = message.match(/select[\s\S]*?(?:;|$)/i);
      score = 12;
      candidateArgs = { query: sqlMatch ? sqlMatch[0].trim() : "SELECT * FROM orders LIMIT 5;" };
    } else if (
      (tOrig === "calculate_metrics" || tName.includes("calc") || tName === "add" || tOrig === "add") &&
      (q.includes("calculate") || /\b\d+\s*[\+\-\*\/]\s*\d+\b/.test(q))
    ) {
      const mathMatch = message.match(/\d[\d\.\(\)\+\-\*\/\s\%\,]*\d|\d+/);
      const nums = message.match(/\d+/g);
      score = 8;
      candidateArgs = t.inputSchema?.properties?.a
        ? { a: nums?.[0] ? Number(nums[0]) : 0, b: nums?.[1] ? Number(nums[1]) : 0 }
        : { expression: mathMatch ? mathMatch[0].replace(/,/g, "").trim() : "100 + 200" };
    } else {
      // 2. Unified scoring across all Custom MCP, Connected App, and Builtin tools
      const explicitToolMention =
        (tName && (q.includes(tName) || q.includes(tName.replace(/_/g, " ")))) ||
        (tOrig && (q.includes(tOrig) || q.includes(tOrig.replace(/_/g, " "))));
      const explicitServerMention =
        Boolean(serverName && serverName !== "builtin system tools" && q.includes(serverName));

      if (explicitToolMention) score += 10;
      if (explicitServerMention) score += 6;

      // Do not trigger generic tools on conceptual questions unless tool/server was explicitly named
      if (isConceptualQuestion && !explicitToolMention && !explicitServerMention) {
        continue;
      }

      // Prevent external write/create/send tools (e.g. google_drive_create_file) from hijacking
      // local file/PDF requests unless the user explicitly mentioned that app or tool.
      const isExternalMutatingTool =
        /^(google_drive|gmail|slack|notion|github|linear|google_calendar)_/.test(tName) &&
        /(create|send|post|delete|update|upload|append)/.test(tName);
      if (isExternalMutatingTool && !explicitToolMention && !explicitServerMention) {
        const appAliases = {
          google_drive: /\b(google drive|gdrive|drive)\b/i,
          gmail: /\b(gmail|email|mail|inbox)\b/i,
          slack: /\bslack\b/i,
          notion: /\bnotion\b/i,
          github: /\bgithub\b/i,
          linear: /\blinear\b/i,
          google_calendar: /\b(calendar|meeting|schedule|event)\b/i,
        };
        const prefix = Object.keys(appAliases).find((p) => tName.startsWith(p));
        if (prefix && !appAliases[prefix].test(q)) {
          continue;
        }
      }

      const toolTokens = new Set([
        ...tokenizeKeywords(t.name),
        ...tokenizeKeywords(t.originalName),
        ...tokenizeKeywords(t.description),
        ...(serverName !== "builtin system tools" ? tokenizeKeywords(t.serverName) : []),
      ]);
      for (const tok of queryTokens) {
        if (toolTokens.has(tok)) score += 2;
      }

      // Boost Gmail / email action phrases like "list the latest email" or "check my inbox"
      if (
        (tName.includes("gmail") || serverName === "gmail") &&
        (tName.includes("search") || tName.includes("list")) &&
        /\b(email|emails|inbox|mail|gmail)\b/i.test(q) &&
        /\b(list|latest|recent|last|find|search|check|show|get|unread)\b/i.test(q)
      ) {
        score += 4;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestTool = t;
      bestArgs = candidateArgs || buildDefaultArgsForTool(t, message);
    }
  }

  if (bestTool && bestScore >= 4) {
    return [{ name: bestTool.name, args: bestArgs }];
  }

  return [];
}

function safeParseJson(str) {
  if (!str) return {};
  if (typeof str === "object") return str;
  try {
    return JSON.parse(str);
  } catch {
    return {};
  }
}
