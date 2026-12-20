import { useEffect } from "react";

const SITE_ORIGIN = "https://rag-mcp-seven.vercel.app";

export const ROUTE_SEO = {
  "/": {
    title: "Rag_Mcp | Your Knowledge. Connected to Intelligence.",
    description: "Turn your documents, data and tools into an intelligent ecosystem powered by RAG, hybrid vector retrieval, and Model Context Protocol (MCP).",
    robots: "index, follow",
  },
  "/login": {
    title: "Sign In | Rag_Mcp AI Chatbot Studio",
    description: "Sign in to your Rag_Mcp workspace to manage RAG chatbots, Knowledge Bases, and MCP tools.",
    robots: "index, follow",
  },
  "/register": {
    title: "Create Account | Rag_Mcp AI Chatbot Studio",
    description: "Create a free Rag_Mcp account to build website RAG chatbots and connect MCP tools.",
    robots: "index, follow",
  },
  "/privacy": {
    title: "Privacy Policy | Rag_Mcp",
    description: "Read the Rag_Mcp Privacy Policy covering workspace data, Knowledge Bases, and Google Workspace OAuth integrations.",
    robots: "index, follow",
  },
  "/terms": {
    title: "Terms of Service | Rag_Mcp",
    description: "Read the Rag_Mcp Terms of Service for AI RAG chatbots, Connected Apps, and MCP servers.",
    robots: "index, follow",
  },
  default: {
    title: "Rag_Mcp | Website RAG Chatbot Studio & AI Assistant",
    description: "Build, train, and embed AI RAG chatbots with Knowledge Bases, Connected Apps, and Model Context Protocol (MCP) tools.",
    robots: "noindex, nofollow",
  },
};

function upsertMeta(attrName, attrValue, content) {
  let el = document.head.querySelector(`meta[${attrName}="${attrValue}"]`);
  if (!el) {
    el = document.createElement("meta");
    el.setAttribute(attrName, attrValue);
    document.head.appendChild(el);
  }
  el.setAttribute("content", content);
}

/**
 * Updates document title, canonical link, robots directive, and Open Graph tags per route.
 */
export function RouteSeo({ path }) {
  useEffect(() => {
    const meta = ROUTE_SEO[path] || ROUTE_SEO.default;
    const canonicalUrl = `${SITE_ORIGIN}${path && path !== "default" ? path : "/"}`;

    document.title = meta.title;
    upsertMeta("name", "description", meta.description);
    upsertMeta("name", "robots", meta.robots);
    upsertMeta("property", "og:title", meta.title);
    upsertMeta("property", "og:description", meta.description);
    upsertMeta("property", "og:url", canonicalUrl);

    let canonical = document.head.querySelector('link[rel="canonical"]');
    if (!canonical) {
      canonical = document.createElement("link");
      canonical.setAttribute("rel", "canonical");
      document.head.appendChild(canonical);
    }
    canonical.setAttribute("href", canonicalUrl);
  }, [path]);

  return null;
}
