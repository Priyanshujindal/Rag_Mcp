import React, { useEffect, useRef } from "react";

/**
 * Quiet Igloo-inspired obsidian mountain sanctuary & faceted crystal Canvas2D fallback
 * rendered when WebGL is unavailable, disabled, or encounters a context loss event.
 */
export function SceneFallback({ progressRef, reducedMotion = false }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;

    let rafId = 0;
    let width = 0;
    let height = 0;

    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    window.addEventListener("resize", resize);

    const startTime = performance.now();

    const draw = (now) => {
      const t = reducedMotion ? 0 : (now - startTime) * 0.001;
      const scroll = progressRef?.current?.scroll || 0;
      const mx = progressRef?.current?.mouseX || 0;
      const my = progressRef?.current?.mouseY || 0;

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5 + mx * 22;
      const cy = height * (0.52 - scroll * 0.04) + my * 14;
      const horizonY = height * 0.66;

      // Subtle abyssal horizon twilight glow
      const sky = ctx.createRadialGradient(cx, horizonY, 10, cx, horizonY, Math.max(width, height) * 0.72);
      sky.addColorStop(0, "rgba(56, 189, 248, 0.08)");
      sky.addColorStop(0.35, "rgba(59, 130, 246, 0.05)");
      sky.addColorStop(1, "rgba(2, 4, 9, 0)");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, width, height);

      // Carved alpine mountain ridge silhouette
      ctx.beginPath();
      ctx.moveTo(0, horizonY);
      const ridgePts = 16;
      for (let i = 0; i <= ridgePts; i++) {
        const x = (i / ridgePts) * width;
        const valley = Math.exp(-Math.pow((x - width * 0.5) / (width * 0.24), 2));
        const h = (1 - valley * 0.85) * (Math.abs(Math.sin(i * 1.45 + 0.3)) * 90 + 18);
        ctx.lineTo(x + mx * -8, horizonY - h);
      }
      ctx.lineTo(width, height);
      ctx.lineTo(0, height);
      ctx.closePath();
      ctx.fillStyle = "#050811";
      ctx.fill();
      ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
      ctx.lineWidth = 1;
      ctx.stroke();

      // Mirror basin concentric ice rings
      [0.18, 0.3].forEach((rf, idx) => {
        const rx = Math.min(width, height) * rf * (1 + scroll * 0.1);
        ctx.beginPath();
        ctx.ellipse(cx, horizonY + 26, rx, rx * 0.24, 0, 0, Math.PI * 2);
        ctx.strokeStyle = idx === 0 ? "rgba(56, 189, 248, 0.18)" : "rgba(148, 163, 184, 0.1)";
        ctx.lineWidth = 1;
        ctx.stroke();
      });

      // Levitating faceted diamond crystal prism
      const size = Math.min(width, height) * 0.085;
      const hoverY = cy + Math.sin(t * 0.9) * 6;
      const skew = Math.sin(t * 0.35 + scroll * 1.5) * size * 0.45;
      ctx.beginPath();
      ctx.moveTo(cx, hoverY - size * 1.35);
      ctx.lineTo(cx + size * 0.85, hoverY);
      ctx.lineTo(cx, hoverY + size * 1.35);
      ctx.lineTo(cx - size * 0.85, hoverY);
      ctx.closePath();
      ctx.fillStyle = "rgba(10, 18, 34, 0.82)";
      ctx.fill();
      ctx.strokeStyle = "rgba(147, 197, 253, 0.55)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Inner crystal facet rib
      ctx.beginPath();
      ctx.moveTo(cx, hoverY - size * 1.35);
      ctx.lineTo(cx + skew, hoverY);
      ctx.lineTo(cx, hoverY + size * 1.35);
      ctx.strokeStyle = "rgba(56, 189, 248, 0.35)";
      ctx.stroke();

      if (!reducedMotion) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    rafId = window.requestAnimationFrame(draw);

    return () => {
      window.removeEventListener("resize", resize);
      window.cancelAnimationFrame(rafId);
    };
  }, [progressRef, reducedMotion]);

  return (
    <div className="landing-fallback-wrap" aria-hidden="true">
      <canvas ref={canvasRef} className="landing-fallback-canvas" />
      <div className="landing-atmosphere-vignette" />
      <div className="landing-film-grain" />
    </div>
  );
}
