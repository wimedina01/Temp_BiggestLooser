import { useEffect, useRef, useState } from "react";

export const reduceMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const DEFAULT_COLORS = ["#FF2E97", "#8B5CF6", "#22D3EE", "#A3E635", "#FFD23F", "#34E4B0"];

// Lightweight, dependency-free confetti burst from the lower-center of the screen.
export function fireConfetti({ colors = DEFAULT_COLORS, count = 150, power = 1 } = {}) {
  if (reduceMotion() || typeof document === "undefined") return;

  const canvas = document.createElement("canvas");
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  Object.assign(canvas.style, {
    position: "fixed", inset: "0", width: "100%", height: "100%",
    pointerEvents: "none", zIndex: "9999",
  });
  document.body.appendChild(canvas);
  const ctx = canvas.getContext("2d");

  const resize = () => {
    canvas.width = window.innerWidth * dpr;
    canvas.height = window.innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();

  const W = window.innerWidth;
  const H = window.innerHeight;
  const originX = W / 2;
  const originY = H * 0.72;

  const parts = Array.from({ length: count }).map(() => {
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * (Math.PI * 0.9);
    const speed = (7 + Math.random() * 9) * power;
    return {
      x: originX + (Math.random() - 0.5) * 60,
      y: originY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 5 + Math.random() * 7,
      color: colors[(Math.random() * colors.length) | 0],
      rot: Math.random() * Math.PI,
      vrot: (Math.random() - 0.5) * 0.3,
      life: 0,
      ttl: 90 + Math.random() * 40,
      shape: Math.random() < 0.5 ? "rect" : "circle",
    };
  });

  const gravity = 0.28;
  const drag = 0.992;
  let raf;

  function frame() {
    ctx.clearRect(0, 0, W, H);
    let alive = false;
    for (const p of parts) {
      p.life += 1;
      if (p.life > p.ttl) continue;
      alive = true;
      p.vx *= drag;
      p.vy = p.vy * drag + gravity;
      p.x += p.vx;
      p.y += p.vy;
      p.rot += p.vrot;
      const fade = Math.max(0, 1 - p.life / p.ttl);
      ctx.globalAlpha = fade;
      ctx.fillStyle = p.color;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      if (p.shape === "rect") {
        ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6);
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    if (alive) {
      raf = requestAnimationFrame(frame);
    } else {
      cancelAnimationFrame(raf);
      canvas.remove();
    }
  }
  raf = requestAnimationFrame(frame);

  // Safety cleanup.
  setTimeout(() => {
    cancelAnimationFrame(raf);
    if (canvas.parentNode) canvas.remove();
  }, 4000);
}

// Animate a number toward `target`. Returns a formatted string.
export function useCountUp(target, { duration = 750, decimals = 0 } = {}) {
  const safeTarget = Number.isFinite(target) ? target : 0;
  const [val, setVal] = useState(safeTarget);
  const prev = useRef(safeTarget);

  useEffect(() => {
    if (reduceMotion()) {
      setVal(safeTarget);
      prev.current = safeTarget;
      return;
    }
    const from = prev.current;
    const to = safeTarget;
    if (from === to) return;
    const start = performance.now();
    let raf;
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setVal(from + (to - from) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else prev.current = to;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [safeTarget, duration]);

  return decimals ? val.toFixed(decimals) : String(Math.round(val));
}
