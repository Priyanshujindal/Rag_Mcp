import React, { useEffect, useRef } from "react";

/**
 * High-craft Canvas2D neural-core constellation fallback rendered when WebGL
 * is unavailable, disabled, or encounters a context loss event.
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

    const nodes = Array.from({ length: 28 }, (_, i) => {
      const angle = (i / 28) * Math.PI * 2;
      const ring = i % 3;
      return {
        angle,
        radiusFactor: ring === 0 ? 0.16 : ring === 1 ? 0.28 : 0.4,
        speed: (ring === 0 ? 0.18 : ring === 1 ? -0.11 : 0.06) * (i % 2 === 0 ? 1 : 0.85),
        size: ring === 0 ? 3.2 : ring === 1 ? 2.4 : 1.9,
        color: ring === 0 ? "#22d3ee" : ring === 1 ? "#3b82f6" : "#8b5cf6",
      };
    });

    const startTime = performance.now();

    const draw = (now) => {
      const t = reducedMotion ? 0 : (now - startTime) * 0.001;
      const scroll = progressRef?.current?.scroll || 0;
      const mx = progressRef?.current?.mouseX || 0;
      const my = progressRef?.current?.mouseY || 0;

      ctx.clearRect(0, 0, width, height);

      // Deep atmospheric backdrop glow
      const cx = width * 0.5 + mx * 24;
      const cy = height * (0.48 - scroll * 0.05) + my * 18;
      const maxR = Math.min(width, height) * 0.85;

      const glow = ctx.createRadialGradient(cx, cy, 8, cx, cy, maxR * 0.65);
      glow.addColorStop(0, "rgba(34, 211, 238, 0.22)");
      glow.addColorStop(0.28, "rgba(59, 130, 246, 0.14)");
      glow.addColorStop(0.55, "rgba(124, 58, 237, 0.08)");
      glow.addColorStop(1, "rgba(3, 5, 10, 0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, width, height);

      // Concentric orbital rings
      [0.16, 0.28, 0.4].forEach((rf, idx) => {
        const r = Math.min(width, height) * rf * (1 + scroll * 0.15);
        ctx.beginPath();
        ctx.ellipse(cx, cy, r, r * (0.44 + idx * 0.12), t * (0.04 - idx * 0.02), 0, Math.PI * 2);
        ctx.strokeStyle =
          idx === 0
            ? "rgba(34, 211, 238, 0.24)"
            : idx === 1
            ? "rgba(59, 130, 246, 0.18)"
            : "rgba(139, 92, 246, 0.14)";
        ctx.lineWidth = 1;
        ctx.stroke();
      });

      // Nodes & connections
      const points = nodes.map((n, idx) => {
        const a = n.angle + t * n.speed + scroll * Math.PI * 0.8;
        const r = Math.min(width, height) * n.radiusFactor * (1 + scroll * 0.14);
        const yTilt = 0.45 + (idx % 3) * 0.12;
        return {
          x: cx + Math.cos(a) * r,
          y: cy + Math.sin(a) * r * yTilt,
          size: n.size,
          color: n.color,
        };
      });

      points.forEach((p, idx) => {
        if (idx % 2 === 0) {
          ctx.beginPath();
          ctx.moveTo(cx, cy);
          ctx.lineTo(p.x, p.y);
          ctx.strokeStyle = "rgba(56, 189, 248, 0.11)";
          ctx.lineWidth = 0.8;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.shadowBlur = 0;
      });

      // Core orb
      const coreGrad = ctx.createRadialGradient(cx, cy, 2, cx, cy, 52);
      coreGrad.addColorStop(0, "rgba(224, 242, 254, 0.95)");
      coreGrad.addColorStop(0.32, "rgba(34, 211, 238, 0.65)");
      coreGrad.addColorStop(0.7, "rgba(124, 58, 237, 0.2)");
      coreGrad.addColorStop(1, "rgba(3, 5, 10, 0)");
      ctx.beginPath();
      ctx.arc(cx, cy, 52, 0, Math.PI * 2);
      ctx.fillStyle = coreGrad;
      ctx.fill();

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
    </div>
  );
}
