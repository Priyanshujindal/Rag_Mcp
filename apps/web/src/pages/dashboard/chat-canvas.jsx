import React, { useState, useEffect, useCallback, useRef } from "react";
import { useAuth } from "@/lib/auth";
import { useChat } from "@/hooks/use-chat";
import { useSpeechRecognition } from "@/hooks/use-speech-recognition";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { MessageList } from "@/components/chat/MessageList";
import { Composer } from "@/components/chat/Composer";
import { ArtifactDrawer } from "@/components/chat/ArtifactDrawer";
import { DocumentInspectorModal } from "@/components/chat/DocumentInspectorModal";
import {
  extractPrimaryRunnableBlock,
  findLatestPreviewableTarget,
  isCodePreviewRequest,
  isFollowUpPreviewCommand,
} from "@/lib/utils/code-runner";
import "./chat-canvas.css";

export default function ChatCanvas() {
  const [selectedProvider, setSelectedProvider] = useState(() => {
    try {
      return localStorage.getItem("ragmcp_provider") || "gemini";
    } catch {
      return "gemini";
    }
  });

  const [selectedModel, setSelectedModel] = useState(() => {
    try {
      const storedProvider = localStorage.getItem("ragmcp_provider");
      const storedModel = localStorage.getItem("ragmcp_model");
      if (storedModel) return storedModel;
      if (storedProvider === "cloudflare") return "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
      if (storedProvider === "groq") return "qwen/qwen3.8-27b";
      return storedProvider === "openrouter"
        ? "nvidia/nemotron-3-ultra-550b-a55b:free"
        : "gemini-3.5-flash-lite";
    } catch {
      return "gemini-3.5-flash-lite";
    }
  });

  const handleProviderChange = (newProvider) => {
    setSelectedProvider(newProvider);
    try {
      localStorage.setItem("ragmcp_provider", newProvider);
    } catch {}

    if (newProvider === "cloudflare") {
      const defaultModel = "@cf/meta/llama-3.3-70b-instruct-fp8-fast";
      setSelectedModel(defaultModel);
      try {
        localStorage.setItem("ragmcp_model", defaultModel);
      } catch {}
    } else if (newProvider === "groq") {
      const defaultModel = "qwen/qwen3.8-27b";
      setSelectedModel(defaultModel);
      try {
        localStorage.setItem("ragmcp_model", defaultModel);
      } catch {}
    } else if (newProvider === "openrouter") {
      const defaultModel = "nvidia/nemotron-3-ultra-550b-a55b:free";
      setSelectedModel(defaultModel);
      try {
        localStorage.setItem("ragmcp_model", defaultModel);
      } catch {}
    } else {
      const defaultModel = "gemini-3.5-flash-lite";
      setSelectedModel(defaultModel);
      try {
        localStorage.setItem("ragmcp_model", defaultModel);
      } catch {}
    }
  };

  const handleModelChange = (newModel) => {
    setSelectedModel(newModel);
    try {
      localStorage.setItem("ragmcp_model", newModel);
    } catch {}

    const isCloudflareModel = newModel.startsWith("@cf/");

    const isGroqModel =
      newModel.includes("qwen/") ||
      newModel.includes("gpt-oss") ||
      newModel.includes("allam");

    const isOpenRouterModel =
      newModel.includes("nvidia/") ||
      newModel.includes("openrouter/") ||
      newModel.includes("google/gemma");

    const inferredProvider = isCloudflareModel
      ? "cloudflare"
      : isGroqModel
      ? "groq"
      : isOpenRouterModel
      ? "openrouter"
      : "gemini";
    if (inferredProvider !== selectedProvider) {
      setSelectedProvider(inferredProvider);
      try {
        localStorage.setItem("ragmcp_provider", inferredProvider);
      } catch {}
    }
  };

  const {
    messages,
    setMessages,
    input,
    setInput,
    attachedFile,
    setAttachedFile,
    attachedFiles,
    setAttachedFiles,
    addAttachedFiles,
    removeAttachedFile,
    isTyping,
    stopGeneration,
    isThinking,
    setIsThinking,
    isWebSearch,
    setIsWebSearch,
    copiedId,
    messagesEndRef,
    handleSend,
    handleEditMessage,
    handleRegenerate,
    handleCopy,
    handleVoiceNotice,
    handleApproveTool,
    handleRejectTool,
    knowledgeBaseId,
    setKnowledgeBaseId,
    chatMode,
    setChatMode,
    conversationId,
    conversations,
    totalConversations,
    selectConversation,
    newConversation,
    deleteConversation,
    renameConversation,
    togglePinConversation,
    isLoadingConversations,
    isLoadingConversation,
  } = useChat({
    provider: selectedProvider,
    model: selectedModel,
  });

  const { user } = useAuth();
  const [activeArtifact, setActiveArtifact] = useState(null);
  const [inspectingDoc, setInspectingDoc] = useState(null);
  const wasTypingRef = useRef(false);
  const livePreviewOpenRef = useRef(false);
  livePreviewOpenRef.current = Boolean(activeArtifact?.isLiveCodePreview);

  // Listen for artifact preview requests from any CodeBlock or chat stream
  useEffect(() => {
    const handleOpenArtifact = (e) => {
      if (e.detail && (e.detail.code || e.detail.previewData || e.detail.id || e.detail._id)) {
        setActiveArtifact(e.detail);
      }
    };
    window.addEventListener("rag:open-artifact", handleOpenArtifact);
    return () => window.removeEventListener("rag:open-artifact", handleOpenArtifact);
  }, []);

  // Intercept pure follow-up preview prompts ("preview it", "show preview", "preview the site")
  // and immediately open the latest generated website / code / artifact in the drawer.
  const handleSendWithPreview = useCallback(
    async (forcedText) => {
      const textToSend = (forcedText ?? input ?? "").trim();
      if (!textToSend || isTyping) return;

      if (isFollowUpPreviewCommand(textToSend)) {
        const target = findLatestPreviewableTarget(messages);
        if (target) {
          setActiveArtifact({
            ...target,
            runNonce: Date.now(),
          });
          if (!forcedText) setInput("");
          const now = Date.now();
          setMessages((prev) => [
            ...prev,
            { id: `usr_preview_${now}`, role: "user", content: textToSend },
            {
              id: `asst_preview_${now + 1}`,
              role: "assistant",
              content: `Opened **${target.title || target.filename || "Interactive Preview"}** in the live preview panel.`,
            },
          ]);
          return;
        }
      }

      await handleSend(forcedText);
    },
    [input, isTyping, messages, handleSend, setInput, setMessages]
  );

  // Auto-open live preview when the user requested a preview (checking the latest response,
  // its artifacts, or falling back to earlier turns if the AI replied without repeating code)
  useEffect(() => {
    if (wasTypingRef.current && !isTyping && Array.isArray(messages) && messages.length >= 2) {
      const lastMsg = messages[messages.length - 1];
      const prevUserMsg = [...messages].reverse().find((m) => m.role === "user");
      if (lastMsg?.role === "assistant") {
        const askedForPreview = Boolean(
          prevUserMsg?.content && isCodePreviewRequest(prevUserMsg.content)
        );
        const latestTarget = findLatestPreviewableTarget([lastMsg]);

        if (askedForPreview) {
          const fallbackTarget = latestTarget || findLatestPreviewableTarget(messages);
          if (fallbackTarget) {
            setActiveArtifact({
              ...fallbackTarget,
              runNonce: Date.now(),
            });
          }
        } else if (livePreviewOpenRef.current) {
          // If live code/website preview is already open and the new turn updated the code, refresh it
          const updatedCode = extractPrimaryRunnableBlock(lastMsg.content || "");
          if (updatedCode) {
            setActiveArtifact({
              ...updatedCode,
              runNonce: Date.now(),
            });
          }
        }
      }
    }
    wasTypingRef.current = isTyping;
  }, [isTyping, messages]);

  const {
    isListening,
    isSupported: isVoiceSupported,
    toggleListening,
    voiceLangBadge,
    voiceLangLabel,
    toggleVoiceLang,
  } = useSpeechRecognition({
    currentInput: input,
    onTranscript: (spokenText) => {
      setInput(spokenText);
    },
    onError: (errorType, msg) => {
      handleVoiceNotice(errorType, msg);
    },
    user,
  });

  return (
    <div className="chatgpt-canvas-container">
      <ChatHeader
        selectedProvider={selectedProvider}
        setSelectedProvider={handleProviderChange}
        selectedModel={selectedModel}
        setSelectedModel={handleModelChange}
        knowledgeBaseId={knowledgeBaseId}
        setKnowledgeBaseId={setKnowledgeBaseId}
        chatMode={chatMode}
        setChatMode={setChatMode}
        conversationId={conversationId}
        conversations={conversations}
        totalConversations={totalConversations}
        selectConversation={selectConversation}
        newConversation={newConversation}
        deleteConversation={deleteConversation}
        renameConversation={renameConversation}
        togglePinConversation={togglePinConversation}
        isLoadingConversations={isLoadingConversations}
        messages={messages}
      />
      
      <div className={`chat-canvas-body ${activeArtifact ? "has-artifact-open" : ""}`}>
        <div className="chat-canvas-messages-area">
          <MessageList
            messages={messages}
            isTyping={isTyping}
            copiedId={copiedId}
            onCopy={handleCopy}
            messagesEndRef={messagesEndRef}
            input={input}
            setInput={setInput}
            onSend={handleSendWithPreview}
            onEditMessage={handleEditMessage}
            onRegenerate={handleRegenerate}
            isThinking={isThinking}
            onToggleThinking={() => setIsThinking((v) => !v)}
            isWebSearch={isWebSearch}
            onToggleWebSearch={() => setIsWebSearch((v) => !v)}
            attachedFile={attachedFile}
            setAttachedFile={setAttachedFile}
            attachedFiles={attachedFiles}
            onAddFiles={addAttachedFiles}
            onRemoveFile={removeAttachedFile}
            onInspectDoc={setInspectingDoc}
            chatMode={chatMode}
            isLoadingConversation={isLoadingConversation}
            isListening={isListening}
            isSupported={isVoiceSupported}
            voiceLangBadge={voiceLangBadge}
            voiceLangLabel={voiceLangLabel}
            onToggleVoiceLang={toggleVoiceLang}
            onToggleListening={() => toggleListening(input)}
            onApproveTool={handleApproveTool}
            onRejectTool={handleRejectTool}
            onPreviewArtifact={setActiveArtifact}
            onAction={(action) => {
              if (action === "request_mic") {
                toggleListening(input);
              }
            }}
          />
          
          {messages.length > 0 && (
            <Composer
              input={input}
              setInput={setInput}
              onSend={handleSendWithPreview}
              isThinking={isThinking}
              onToggleThinking={() => setIsThinking((v) => !v)}
              isWebSearch={isWebSearch}
              onToggleWebSearch={() => setIsWebSearch((v) => !v)}
              attachedFile={attachedFile}
              setAttachedFile={setAttachedFile}
              attachedFiles={attachedFiles}
              onAddFiles={addAttachedFiles}
              onRemoveFile={removeAttachedFile}
              onInspectDoc={setInspectingDoc}
              chatMode={chatMode}
              isListening={isListening}
              isSupported={isVoiceSupported}
              voiceLangBadge={voiceLangBadge}
              voiceLangLabel={voiceLangLabel}
              onToggleVoiceLang={toggleVoiceLang}
              onToggleListening={() => toggleListening(input)}
              isTyping={isTyping}
              onStop={stopGeneration}
            />
          )}
        </div>

        {activeArtifact && (
          <ArtifactDrawer
            artifact={activeArtifact}
            onClose={() => setActiveArtifact(null)}
          />
        )}

        {inspectingDoc && (
          <DocumentInspectorModal
            doc={inspectingDoc}
            onClose={() => setInspectingDoc(null)}
          />
        )}
      </div>
    </div>
  );
}
