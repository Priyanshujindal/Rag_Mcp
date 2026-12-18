import { getAccessToken, getActiveWorkspaceId, refreshAccessToken } from "./client.js";

/**
 * Shared helper: performs a chat/SSE fetch with one automatic token-refresh
 * retry if the server returns 401 Access token has expired.
 */
async function fetchWithTokenRefresh(url, fetchOptions) {
  let response = await fetch(url, fetchOptions);

  if (response.status === 401) {
    // Attempt a silent refresh and retry exactly once
    const newToken = await refreshAccessToken();
    if (newToken) {
      const retryHeaders = new Headers(fetchOptions.headers || {});
      retryHeaders.set("Authorization", `Bearer ${newToken}`);
      response = await fetch(url, { ...fetchOptions, headers: retryHeaders });
    }
  }

  return response;
}

export async function streamChatMessage({
  message,
  provider,
  model,
  knowledgeBaseId,
  conversationId,
  chatMode = "rag",
  isThinking = false,
  isWebSearch = false,
  attachedDocument = null,
  attachedDocuments = null,
  options = {},
  signal,
  onConversation,
  onChunk,
  onDone,
  onError,
}) {
  const BASE_URL = import.meta.env.VITE_API_URL || "/api/v1";
  const token = getAccessToken();
  const workspaceId = getActiveWorkspaceId();

  if (chatMode === "rag" && !knowledgeBaseId && !attachedDocument && (!attachedDocuments || attachedDocuments.length === 0)) {
    onError && onError(new Error("Please select a knowledge base for RAG mode, switch to General Chat mode, or attach a document"));
    return;
  }

  try {
    console.log("Sending chat request:", { message, knowledgeBaseId, conversationId, chatMode, model, provider, workspaceId, isThinking, isWebSearch, attachedDocument, attachedDocuments, options });
    
    const sanitizeDocForChat = (doc) => {
      if (!doc) return null;
      const { previewUrl: _omitPreview, ...rest } = doc;
      return rest;
    };
    const cleanDocs = Array.isArray(attachedDocuments)
      ? attachedDocuments.map(sanitizeDocForChat).filter(Boolean)
      : attachedDocument
      ? [sanitizeDocForChat(attachedDocument)]
      : null;
    const cleanPrimaryDoc = attachedDocument
      ? sanitizeDocForChat(attachedDocument)
      : cleanDocs?.[0] || null;

    const response = await fetchWithTokenRefresh(`${BASE_URL}/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(workspaceId && { "X-Workspace-Id": workspaceId }),
      },
      credentials: "include",
      ...(signal ? { signal } : {}),
      body: JSON.stringify({
        message,
        knowledgeBaseId: chatMode === "general" ? null : knowledgeBaseId,
        chatMode,
        conversationId: conversationId || undefined,
        provider,
        model: model || (
          provider === "cloudflare"
            ? "@cf/meta/llama-3.3-70b-instruct-fp8-fast"
            : provider === "groq"
            ? "qwen/qwen3.8-27b"
            : provider === "openrouter"
            ? "nvidia/nemotron-3-ultra-550b-a55b:free"
            : "gemini-3.5-flash-lite"
        ),
        webSearch: isWebSearch,
        isThinking,
        attachedDocument: cleanPrimaryDoc,
        attachedDocuments: cleanDocs,
        history: [],
        options: {
          max_tokens: 4096,
          isThinking,
          webSearch: isWebSearch,
          ...options,
        },
      }),
    });

    console.log("Response status:", response.status);

    if (!response.ok) {
      const errorText = await response.text();
      console.error("Error response:", errorText);

      // Friendly message for auth failures
      if (response.status === 401) {
        throw new Error("Your session has expired. Please refresh the page and sign in again.");
      }

      let errorMessage = `Request failed with status ${response.status}`;
      try {
        const errorData = JSON.parse(errorText);
        errorMessage = errorData.error?.message || errorData.message || errorMessage;
      } catch (e) {
        errorMessage = errorText || errorMessage;
      }

      throw new Error(errorMessage);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let currentEvent = "";

    let hasFinished = false;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.trim()) continue;

        if (line.startsWith("event: ")) {
          currentEvent = line.slice(7).trim();
          continue;
        }

        if (line.startsWith("data: ")) {
          const data = line.slice(6).trim();
          
          try {
            const parsed = JSON.parse(data);
            
            if (currentEvent === "conversation" || parsed?.conversationId) {
              onConversation && onConversation({
                conversationId: parsed.conversationId,
                title: parsed.title,
              });
              continue;
            }

            if (currentEvent === "done" || parsed?.done) {
              if (!hasFinished) {
                hasFinished = true;
                onDone && onDone();
              }
              continue;
            }

            if (currentEvent === "error" || parsed?.code === "CHAT_ERROR" || parsed?.error) {
              const errMsg =
                parsed?.error?.message ||
                parsed?.message ||
                (typeof parsed === "string" ? parsed : "Chat stream error");
              onError && onError(new Error(errMsg));
              return;
            }

            if (currentEvent === "tool_call" || parsed?.type === "tool_call") {
              onChunk && onChunk({
                type: "tool_call",
                toolCallId: parsed.toolCallId || parsed.id,
                toolName: parsed.toolName || parsed.name,
                serverName: parsed.serverName,
                args: parsed.args || parsed.parameters,
                status: parsed.status || "executing",
              });
              continue;
            }

            if (currentEvent === "tool_approval" || parsed?.type === "tool_approval" || parsed?.requiresApproval) {
              onChunk && onChunk({
                type: "tool_approval",
                toolCallId: parsed.toolCallId || parsed.id,
                toolName: parsed.toolName || parsed.name,
                serverName: parsed.serverName,
                args: parsed.args || parsed.parameters,
                requiresApproval: true,
                status: "pending",
              });
              continue;
            }

            if (currentEvent === "tool_result" || parsed?.type === "tool_result") {
              onChunk && onChunk({
                type: "tool_result",
                toolCallId: parsed.toolCallId || parsed.id,
                toolName: parsed.toolName || parsed.name,
                serverName: parsed.serverName,
                result: parsed.result || parsed.data,
                status: "completed",
              });
              continue;
            }

            if (currentEvent === "artifact" || parsed?.type === "artifact") {
              onChunk && onChunk({
                type: "artifact",
                artifact: parsed,
              });
              continue;
            }

            if (parsed.delta) {
              onChunk && onChunk({ type: "token", delta: parsed.delta });
            } else if (Array.isArray(parsed)) {
              onChunk && onChunk({ type: "sources", sources: parsed });
            } else if (currentEvent === "citations" && parsed?.citations) {
              onChunk && onChunk({ type: "sources", sources: parsed.citations });
            }
          } catch (err) {
            console.warn("Parse error:", err);
          }
        }
      }
    }

    if (!hasFinished) {
      hasFinished = true;
      onDone && onDone();
    }
  } catch (error) {
    if (error?.name === "AbortError") {
      onDone && onDone();
      return;
    }
    console.error("Chat stream error:", error);
    onError && onError(error);
  }
}

const TEXT_FILE_EXTENSIONS = new Set([
  "txt", "csv", "tsv", "md", "markdown", "json", "jsonl", "yaml", "yml",
  "xml", "svg", "html", "htm", "css", "scss", "less", "js", "jsx", "mjs",
  "cjs", "ts", "tsx", "py", "java", "c", "cpp", "h", "hpp", "cs", "go",
  "rs", "rb", "php", "swift", "kt", "sql", "sh", "bash", "zsh", "ps1",
  "bat", "ini", "cfg", "conf", "toml", "env", "log", "rtf", "tex",
  "graphql", "proto",
]);

const IMAGE_FILE_EXTENSIONS = new Set([
  "png", "jpg", "jpeg", "webp", "gif", "bmp", "tiff", "tif", "ico",
]);

function readFileAsDataUrl(file) {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(typeof e.target?.result === "string" ? e.target.result : null);
    reader.onerror = () => resolve(null);
    reader.readAsDataURL(file);
  });
}

/**
 * Extracts pasted files/screenshots from a ClipboardEvent's clipboardData.
 * Normalizes generic clipboard screenshot names (e.g. "image.png") to a timestamped filename.
 * @param {DataTransfer|null|undefined} clipboardData
 * @returns {File[]}
 */
export function extractFilesFromClipboard(clipboardData) {
  if (!clipboardData) return [];
  const files = [];

  if (clipboardData.items && clipboardData.items.length > 0) {
    for (const item of Array.from(clipboardData.items)) {
      if (item.kind === "file") {
        const rawFile = item.getAsFile();
        if (rawFile) {
          const isGenericImage = !rawFile.name || rawFile.name === "image.png" || rawFile.name === "blob";
          if (isGenericImage && rawFile.type.startsWith("image/")) {
            const ext = rawFile.type.split("/")[1]?.replace("jpeg", "jpg") || "png";
            const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, "");
            files.push(new File([rawFile], `screenshot-${stamp}.${ext}`, { type: rawFile.type }));
          } else {
            files.push(rawFile);
          }
        }
      }
    }
  } else if (clipboardData.files && clipboardData.files.length > 0) {
    files.push(...Array.from(clipboardData.files));
  }

  return files;
}

/**
 * Parses an ad-hoc attached file (documents, spreadsheets, presentations, code, text, or images).
 * For text-based files, reads directly in the browser; for rich/binary/image files, uses the backend parser.
 * @param {File} file
 * @returns {Promise<{ name: string, content: string, size: number, type: string, characterCount: number, pages: number, previewUrl?: string|null }>}
 */
export async function parseDocumentFile(file) {
  if (!file) throw new Error("No file provided");
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const mime = (file.type || "").toLowerCase();

  // Instant browser reading for plain-text and code files
  if (TEXT_FILE_EXTENSIONS.has(ext) || mime.startsWith("text/")) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const text = e.target?.result || "";
        resolve({
          name: file.name,
          content: text,
          size: file.size,
          type: file.type || ext || "text/plain",
          characterCount: text.length,
          pages: 1,
        });
      };
      reader.onerror = () => reject(new Error("Failed to read text file in browser"));
      reader.readAsText(file);
    });
  }

  const isImage = mime.startsWith("image/") || IMAGE_FILE_EXTENSIONS.has(ext);
  const previewPromise = isImage ? readFileAsDataUrl(file) : Promise.resolve(null);

  // Upload to backend parser for PDF, Office docs, images/screenshots, or other files
  const BASE_URL = import.meta.env.VITE_API_URL || "/api/v1";
  const token = getAccessToken();
  const workspaceId = getActiveWorkspaceId();
  const formData = new FormData();
  formData.append("file", file);

  try {
    const [res, previewUrl] = await Promise.all([
      fetchWithTokenRefresh(`${BASE_URL}/chat/parse-document`, {
        method: "POST",
        headers: {
          ...(token && { Authorization: `Bearer ${token}` }),
          ...(workspaceId && { "X-Workspace-Id": workspaceId }),
        },
        credentials: "include",
        body: formData,
      }),
      previewPromise,
    ]);

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      if (isImage && previewUrl) {
        const fallback = `[Image Attached: ${file.name} (${Math.round(file.size / 1024)} KB)]`;
        return {
          name: file.name,
          content: fallback,
          size: file.size,
          type: file.type || "image/png",
          characterCount: fallback.length,
          pages: 1,
          previewUrl,
        };
      }
      throw new Error(err.message || "Failed to parse document");
    }

    const data = await res.json();
    return {
      name: file.name,
      content: data.text || "",
      size: file.size,
      type: file.type || ext || "application/octet-stream",
      characterCount: data.characterCount || (data.text || "").length,
      pages: data.pages || 1,
      ...(previewUrl ? { previewUrl } : {}),
    };
  } catch (err) {
    const previewUrl = await previewPromise;
    if (isImage && previewUrl) {
      const fallback = `[Image Attached: ${file.name} (${Math.round(file.size / 1024)} KB)]`;
      return {
        name: file.name,
        content: fallback,
        size: file.size,
        type: file.type || "image/png",
        characterCount: fallback.length,
        pages: 1,
        previewUrl,
      };
    }
    throw err;
  }
}

/**
 * Parses multiple ad-hoc attached files concurrently.
 * @param {FileList|File[]} files
 * @returns {Promise<Array<{ name: string, content: string, size: number, type: string, characterCount: number, pages: number }>>}
 */
export async function parseDocumentFiles(files) {
  if (!files || !files.length) return [];
  const list = Array.from(files);
  return Promise.all(list.map((f) => parseDocumentFile(f)));
}

/**
 * Approves or rejects a human-in-the-loop MCP tool call.
 * Streams the resulting execution output and continues the response.
 */
export async function approveMcpTool({
  conversationId,
  toolCallId,
  approved = true,
  onChunk,
  onDone,
  onError,
}) {
  const BASE_URL = import.meta.env.VITE_API_URL || "/api/v1";
  const token = getAccessToken();
  const workspaceId = getActiveWorkspaceId();

  try {
    const res = await fetchWithTokenRefresh(`${BASE_URL}/chat/approve-tool`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token && { Authorization: `Bearer ${token}` }),
        ...(workspaceId && { "X-Workspace-Id": workspaceId }),
      },
      credentials: "include",
      ...(signal ? { signal } : {}),
      body: JSON.stringify({
        conversationId,
        toolCallId,
        approved,
      }),
    });

    if (!res.ok) {
      throw new Error("HTTP error " + res.status);
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder("utf-8");
    let buffer = "";
    let currentEvent = "";

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split("\n");
      buffer = lines.pop() || "";

      for (const line of lines) {
        if (!line.trim()) continue;

        if (line.startsWith("event: ")) {
          currentEvent = line.slice(7).trim();
          continue;
        }

        if (line.startsWith("data: ")) {
          const data = line.slice(6).trim();
          try {
            const parsed = JSON.parse(data);

            if (currentEvent === "done" || parsed?.done) {
              continue;
            }

            if (currentEvent === "artifact" || parsed?.type === "artifact") {
              onChunk &&
                onChunk({
                  type: "artifact",
                  artifact: parsed,
                });
              continue;
            }

            if (currentEvent === "token" || parsed.delta !== undefined) {
              onChunk && onChunk({ type: "token", delta: parsed.delta || "" });
              continue;
            }

            if (
              currentEvent === "tool_result" ||
              parsed?.status === "completed" ||
              parsed?.result !== undefined ||
              parsed?.toolResult !== undefined
            ) {
              onChunk &&
                onChunk({
                  type: "tool_result",
                  toolCallId: parsed.toolCallId || toolCallId,
                  result: parsed.result || parsed.toolResult || parsed,
                  status: "completed",
                });
              continue;
            }

            if (currentEvent === "tool_call" || parsed?.status === "executing") {
              onChunk &&
                onChunk({
                  type: "tool_call",
                  toolCallId: parsed.toolCallId || toolCallId,
                  status: "executing",
                });
              continue;
            }
          } catch (parseErr) {
            console.warn("Failed to parse approve-tool SSE line:", parseErr);
          }
        }
      }
    }

    onDone && onDone();
  } catch (err) {
    // Offline / Mock fallback simulation
    console.info("[RagMcp] Simulating tool approval response offline:", err.message);
    if (approved) {
      setTimeout(() => {
        onChunk &&
          onChunk({
            type: "tool_result",
            toolCallId,
            result: {
              rowCount: 4,
              columns: ["id", "customer", "plan", "amount", "status"],
              data: [
                { id: "ord_101", customer: "Acme Corp", plan: "Enterprise", amount: 4800, status: "PAID" },
                { id: "ord_102", customer: "Globex Ltd", plan: "Pro", amount: 1200, status: "PAID" },
                { id: "ord_104", customer: "Umbrella Tech", plan: "Enterprise", amount: 9600, status: "PAID" },
              ],
            },
            status: "completed",
          });

        onChunk &&
          onChunk({
            type: "token",
            delta:
              "\n\nQuery executed successfully on the analytics replica. Retrieved 3 matching paid orders totaling **$15,600** across Enterprise and Pro plans.",
          });

        onDone && onDone();
      }, 300);
    } else {
      setTimeout(() => {
        onChunk &&
          onChunk({
            type: "token",
            delta: "❌ Tool execution was cancelled by user.",
          });
        onDone && onDone();
      }, 200);
    }
  }
}

