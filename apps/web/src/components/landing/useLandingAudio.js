import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Pure Web Audio API generative ambient soundscape & subtle spatial SFX.
 * Starts muted to respect browser autoplay policies; zero external audio assets.
 */
export function useLandingAudio() {
  const [enabled, setEnabled] = useState(false);
  const ctxRef = useRef(null);
  const masterRef = useRef(null);
  const filterRef = useRef(null);
  const oscsRef = useRef([]);

  const teardown = useCallback(() => {
    const ctx = ctxRef.current;
    if (masterRef.current && ctx) {
      try {
        masterRef.current.gain.cancelScheduledValues(ctx.currentTime);
        masterRef.current.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.12);
      } catch {
        // Ignore Web Audio teardown issues
      }
    }
    setTimeout(() => {
      oscsRef.current.forEach((o) => {
        try {
          o.stop();
          o.disconnect();
        } catch {
          // Already stopped
        }
      });
      oscsRef.current = [];
      if (ctxRef.current) {
        ctxRef.current.close?.().catch(() => {});
        ctxRef.current = null;
      }
      masterRef.current = null;
      filterRef.current = null;
    }, 280);
  }, []);

  useEffect(() => () => teardown(), [teardown]);

  const toggle = useCallback(() => {
    if (enabled) {
      setEnabled(false);
      teardown();
      return;
    }

    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const master = ctx.createGain();
      master.gain.value = 0.0001;

      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 190;
      filter.Q.value = 0.9;

      // Delicate deep obsidian ambient chord (D2, A2, F#3)
      const freqs = [73.42, 110.0, 185.0];
      const types = ["sine", "triangle", "sine"];
      const gains = [0.026, 0.011, 0.007];
      const oscs = freqs.map((f, i) => {
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = types[i];
        osc.frequency.value = f;
        osc.detune.value = (i - 1) * 4.5;
        g.gain.value = gains[i];
        osc.connect(g);
        g.connect(filter);
        osc.start();
        return osc;
      });

      filter.connect(master);
      master.connect(ctx.destination);
      ctx.resume?.().catch(() => {});
      master.gain.setTargetAtTime(0.85, ctx.currentTime, 0.9);

      ctxRef.current = ctx;
      masterRef.current = master;
      filterRef.current = filter;
      oscsRef.current = oscs;
      setEnabled(true);
    } catch {
      // Gracefully stay muted if browser blocks Web Audio
    }
  }, [enabled, teardown]);

  const updateScroll = useCallback((progress) => {
    const ctx = ctxRef.current;
    const filter = filterRef.current;
    if (!ctx || !filter) return;
    const freq = 165 + Math.max(0, Math.min(1, progress)) * 210;
    try {
      filter.frequency.setTargetAtTime(freq, ctx.currentTime, 0.2);
    } catch {
      // Ignore closed context
    }
  }, []);

  const playTone = useCallback((freq, duration = 0.28, volume = 0.032, endFreq = null) => {
    const ctx = ctxRef.current;
    if (!ctx || !enabled) return;
    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + duration);
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Ignore transient audio scheduling issues
    }
  }, [enabled]);

  const playPulse = useCallback(() => {
    playTone(146.83, 0.65, 0.045, 65.41);
    setTimeout(() => playTone(587.33, 0.35, 0.018, 440), 40);
  }, [playTone]);

  const playSelect = useCallback(() => {
    playTone(523.25, 0.22, 0.022, 659.25);
  }, [playTone]);

  const playQuery = useCallback(() => {
    playTone(293.66, 0.2, 0.022, 440);
    setTimeout(() => playTone(440, 0.28, 0.02, 587.33), 90);
  }, [playTone]);

  return { enabled, toggle, updateScroll, playPulse, playSelect, playQuery };
}
