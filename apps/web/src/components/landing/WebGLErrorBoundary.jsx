import React from "react";

/**
 * Error boundary isolating the WebGL Canvas so devices without WebGL
 * or with GPU driver issues degrade gracefully to the animated Canvas2D/CSS fallback.
 */
export class WebGLErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(err) {
    if (typeof console !== "undefined" && console.warn) {
      console.warn("[Rag_Mcp Landing] Falling back from WebGL scene:", err?.message || err);
    }
  }

  render() {
    if (this.state.hasError) {
      return this.props.fallback || null;
    }
    return this.props.children;
  }
}

/**
 * Detects whether WebGL rendering is available and likely functional.
 */
export function isWebGLAvailable() {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(
      window.WebGLRenderingContext &&
        (canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false }) ||
          canvas.getContext("webgl", { failIfMajorPerformanceCaveat: false }) ||
          canvas.getContext("experimental-webgl"))
    );
  } catch {
    return false;
  }
}
