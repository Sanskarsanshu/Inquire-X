'use client';

import { useEffect, useRef } from 'react';

const HAND_SHEET_URL =
  'https://images.higgs.ai/?default=1&output=webp&url=https%3A%2F%2Fd8j0ntlcm91z4.cloudfront.net%2Fuser_38xzZboKViGWJOttwIXH07lWA1P%2Fhf_20261030_025250_100df7b8-31fd-4614-aa4a-c1b7d5b6b273.png&w=1600&q=85';

type Rect = readonly [number, number, number, number];

const SRC: Record<'LA' | 'RA' | 'LB' | 'RB', Rect> = {
  LA: [0, 0.06, 0.47, 0.4],
  RA: [0.53, 0.06, 0.47, 0.4],
  LB: [0, 0.55, 0.47, 0.4],
  RB: [0.53, 0.55, 0.47, 0.4],
};

const LOOP = 20;
const HAND_ASPECT = (0.4 * 1520) / (0.47 * 2688);
// Non-zero quantized dot radii multipliers matching LEVELS = [0, 0.26, 0.52, 0.78, 1]
// Level 1 (0.26) uses R * 0.38; others use R * level.
const DOT_RADII_FACTORS = [0.38, 0.52, 0.78, 1.0] as const;

// Fast sine lookup table (1024 entries) for per-dot shimmer
const SIN_LUT_SIZE = 1024;
const SIN_LUT_MASK = SIN_LUT_SIZE - 1;
const SIN_LUT_SCALE = SIN_LUT_SIZE / (Math.PI * 2);
const SIN_LUT = new Float32Array(SIN_LUT_SIZE);
for (let k = 0; k < SIN_LUT_SIZE; k++) {
  SIN_LUT[k] = Math.sin((k / SIN_LUT_SIZE) * Math.PI * 2);
}

function fastSin(rad: number): number {
  return SIN_LUT[(rad * SIN_LUT_SCALE) & SIN_LUT_MASK];
}

function hash(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function smooth(a: number, b: number, x: number): number {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
}

function mixAt(t: number, on: number, off: number, dur: number): number {
  return smooth(on, on + dur, t) * (1 - smooth(off, off + dur, t));
}

function createTile(img: HTMLImageElement, rect: Rect): HTMLCanvasElement {
  const sx = rect[0] * img.naturalWidth;
  const sy = rect[1] * img.naturalHeight;
  const sw = rect[2] * img.naturalWidth;
  const sh = rect[3] * img.naturalHeight;

  const tile = document.createElement('canvas');
  tile.width = 420;
  tile.height = Math.max(1, Math.round(420 * (sh / sw)));

  const tCtx = tile.getContext('2d');
  if (tCtx) {
    tCtx.imageSmoothingEnabled = true;
    tCtx.imageSmoothingQuality = 'high';
    tCtx.drawImage(img, sx, sy, sw, sh, 0, 0, tile.width, tile.height);
  }
  return tile;
}

interface DotSprite {
  canvas: HTMLCanvasElement;
  logicalSize: number;
  half: number;
}

function createDotSprites(baseRadius: number, dpr: number): DotSprite[] {
  return DOT_RADII_FACTORS.map((factor) => {
    const r = Math.max(0.75, baseRadius * factor);
    const logicalSize = Math.ceil(r * 2 + 2);
    const half = logicalSize / 2;
    const c = document.createElement('canvas');
    c.width = Math.max(2, Math.ceil(logicalSize * dpr));
    c.height = Math.max(2, Math.ceil(logicalSize * dpr));
    const cCtx = c.getContext('2d');
    if (cCtx) {
      cCtx.scale(dpr, dpr);
      cCtx.fillStyle = '#0d0d0d';
      cCtx.beginPath();
      cCtx.arc(half, half, r, 0, Math.PI * 2);
      cCtx.fill();
    }
    return { canvas: c, logicalSize, half };
  });
}

declare global {
  interface Window {
    __render?: (sec: number) => void;
  }
}

export function DotMatrixHandsCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    let disposed = false;
    let rafId = 0;
    let isInViewport = true;
    let isPageVisible = !document.hidden;
    let animStartTime = 0;
    let pausedAtSec = 0;
    let isRunning = false;

    // Grid & precomputed per-cell arrays (rebuilt only on resize)
    let W = 0;
    let H = 0;
    let DPR = 1;
    let step = 7;
    let rowStep = 14.35;
    let cols = 1;
    let rows = 1;
    let R = 3.22;
    let isPortrait = false;
    let seeds = new Float32Array(0);
    let seedPhase = new Float32Array(0);
    let staticMask = new Float32Array(0);
    let cellX = new Float32Array(0);
    let cellY = new Float32Array(0);
    let dotSprites: DotSprite[] = [];

    const fA = document.createElement('canvas');
    const fB = document.createElement('canvas');
    const ctxA = fA.getContext('2d', { willReadFrequently: true });
    const ctxB = fB.getContext('2d', { willReadFrequently: true });

    let tiles: {
      LA: HTMLCanvasElement;
      RA: HTMLCanvasElement;
      LB: HTMLCanvasElement;
      RB: HTMLCanvasElement;
    } | null = null;

    const resize = () => {
      const parent = canvas.parentElement;
      const nextW = parent ? parent.clientWidth : window.innerWidth;
      const nextH = parent ? parent.clientHeight : window.innerHeight;
      if (nextW <= 0 || nextH <= 0) return;

      W = nextW;
      H = nextH;
      DPR = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * DPR);
      canvas.height = Math.round(H * DPR);
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

      step = Math.max(5, W / 205);
      rowStep = step * 2.05;
      cols = Math.ceil(W / step);
      rows = Math.ceil(H / rowStep);
      R = step * 0.46;
      isPortrait = H > W;

      fA.width = cols;
      fA.height = rows;
      fB.width = cols;
      fB.height = rows;

      const total = cols * rows;
      seeds = new Float32Array(total);
      seedPhase = new Float32Array(total);
      staticMask = new Float32Array(total);
      cellX = new Float32Array(cols);
      cellY = new Float32Array(rows);

      const quietX = isPortrait ? 0.44 : 0.2;
      const quietYCenter = isPortrait ? 0.33 : 0.385;

      for (let i = 0; i < cols; i++) {
        cellX[i] = (i + 0.5) * step;
      }

      for (let j = 0; j < rows; j++) {
        const y = (j + 0.5) * rowStep;
        cellY[j] = y;
        const rowBias = 0.45 * hash(j * 3.1, 7.7);
        const ey = (y / H - quietYCenter) / 0.085;
        const eySq = ey * ey;
        const rowOffset = j * cols;

        for (let i = 0; i < cols; i++) {
          const idx = rowOffset + i;
          const seed = 0.55 * hash(i, j) + rowBias;
          seeds[idx] = seed;
          seedPhase[idx] = seed * 40;

          const cx = Math.abs((i + 0.5) / cols - 0.5);
          const centerFade = smooth(0.035, 0.11, cx);
          if (centerFade <= 0.001) {
            staticMask[idx] = 0;
            continue;
          }

          const ex = cx / quietX;
          const quietFade = smooth(0.85, 1.25, Math.sqrt(ex * ex + eySq));
          staticMask[idx] = centerFade * quietFade;
        }
      }

      dotSprites = createDotSprites(R, DPR);
    };

    const drawHandIntoField = (
      fCtx: CanvasRenderingContext2D,
      tile: HTMLCanvasElement,
      left: boolean,
      a: number,
      hw: number,
      hh: number,
      cy: number,
    ) => {
      const ph = left ? 0 : Math.PI;
      const reach = (0.035 * Math.sin(a + ph) + 0.012 * Math.sin(2 * a + 1.3 + ph)) * W;
      const scale = 1 + 0.07 * Math.sin(a + 0.9 + ph);
      const rot = (left ? 1 : -1) * 0.045 * Math.sin(a + 2.1 + ph);
      const x = left ? reach - W * 0.045 : W - hw + W * 0.045 - reach;
      const pivotX = left ? 0 : W;

      fCtx.save();
      fCtx.scale(cols / W, rows / H);
      fCtx.translate(pivotX, cy);
      fCtx.rotate(rot);
      fCtx.scale(scale, scale);
      fCtx.translate(-pivotX, -cy);
      fCtx.drawImage(tile, x, cy - hh / 2, hw, hh);
      fCtx.restore();
    };

    const render = (rawSec: number) => {
      if (!tiles || !ctxA || !ctxB || W <= 0 || H <= 0 || dotSprites.length < 4) return;

      const t = ((rawSec % LOOP) + LOOP) % LOOP;
      pausedAtSec = t;
      const a = (2 * Math.PI * t) / LOOP;
      const hw = W * (isPortrait ? 0.66 : 0.53);
      const hh = hw * HAND_ASPECT;
      const cy = H * (isPortrait ? 0.66 : 0.54);

      const mL = mixAt(t, 6.2, 14.6, 1.6);
      const mR = mixAt(t, 2.4, 10.4, 1.6);
      const needA = mL < 0.9999 || mR < 0.9999;
      const needB = mL > 0.0001 || mR > 0.0001;

      let dataA: Uint8ClampedArray | null = null;
      let dataB: Uint8ClampedArray | null = null;

      if (needA) {
        ctxA.fillStyle = '#ffffff';
        ctxA.fillRect(0, 0, cols, rows);
        drawHandIntoField(ctxA, tiles.LA, true, a, hw, hh, cy);
        drawHandIntoField(ctxA, tiles.RA, false, a, hw, hh, cy);
        dataA = ctxA.getImageData(0, 0, cols, rows).data;
      }

      if (needB) {
        ctxB.fillStyle = '#ffffff';
        ctxB.fillRect(0, 0, cols, rows);
        drawHandIntoField(ctxB, tiles.LB, true, a, hw, hh, cy);
        drawHandIntoField(ctxB, tiles.RB, false, a, hw, hh, cy);
        dataB = ctxB.getImageData(0, 0, cols, rows).data;
      }

      ctx.clearRect(0, 0, W, H);

      const tick = Math.floor(t * 7);
      const halfCols = cols * 0.5;
      const tShimmer = t * 3.2;
      const maxCol = cols - 1;

      const s0 = dotSprites[0];
      const s1 = dotSprites[1];
      const s2 = dotSprites[2];
      const s3 = dotSprites[3];

      const lSwitching = mL > 0.001 && mL < 0.999;
      const rSwitching = mR > 0.001 && mR < 0.999;

      for (let j = 0; j < rows; j++) {
        const shift =
          hash(j, tick) > 0.965 ? Math.round((hash(tick, j) - 0.5) * 8) : 0;
        const y = cellY[j];
        const rowOffset = j * cols;

        for (let i = 0; i < cols; i++) {
          const idx = rowOffset + i;
          const mask = staticMask[idx];
          if (mask <= 0.001) continue;

          const seed = seeds[idx];
          const isLeft = i < halfCols;
          const m = isLeft ? mL : mR;
          const useB = seed < m;

          let si = i - shift;
          if (si < 0) si = 0;
          else if (si > maxCol) si = maxCol;

          const pixIdx = (rowOffset + si) << 2;
          const red = useB ? dataB![pixIdx] : dataA![pixIdx];

          // Fast integer exit: lum = red/255; (1 - lum - 0.16) <= 0 when red >= 214.2
          if (red >= 214) continue;

          let v = (0.84 - red * 0.0039215686) * 2.38095238;
          if (v > 1) v = 1;

          // Glitch-dissolve switching front
          if (isLeft ? lSwitching : rSwitching) {
            const dist = Math.abs(seed - m);
            if (dist < 0.12) {
              v *= dist * 8.33333333;
              if (hash(i + tick, j) <= 0.4) {
                v *= 0.3;
              }
            }
          }

          // Subtle shimmer + precomputed centre fade & copy quiet zone
          v *= (0.86 + 0.14 * fastSin(tShimmer + seedPhase[idx])) * mask;

          // Quantise into 5 crisp LED halftone levels [0, 0.26, 0.52, 0.78, 1.0]
          // Thresholds: level - 0.13 => [0.13, 0.39, 0.65, 0.87]
          if (v < 0.13) continue;

          let sprite: DotSprite;
          if (v >= 0.87) sprite = s3;
          else if (v >= 0.65) sprite = s2;
          else if (v >= 0.39) sprite = s1;
          else sprite = s0;

          const x = cellX[i];
          ctx.drawImage(
            sprite.canvas,
            x - sprite.half,
            y - sprite.half,
            sprite.logicalSize,
            sprite.logicalSize,
          );
        }
      }
    };

    window.__render = render;
    resize();

    const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const frame = (now: number) => {
      if (disposed || !isRunning) return;
      render((now - animStartTime) / 1000);
      rafId = window.requestAnimationFrame(frame);
    };

    const startLoop = () => {
      if (disposed || prefersReducedMotion || !tiles || isRunning) return;
      if (!isInViewport || !isPageVisible) return;
      isRunning = true;
      animStartTime = performance.now() - pausedAtSec * 1000;
      rafId = window.requestAnimationFrame(frame);
    };

    const stopLoop = () => {
      if (!isRunning) return;
      isRunning = false;
      window.cancelAnimationFrame(rafId);
    };

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (disposed) return;
      tiles = {
        LA: createTile(img, SRC.LA),
        RA: createTile(img, SRC.RA),
        LB: createTile(img, SRC.LB),
        RB: createTile(img, SRC.RB),
      };

      if (prefersReducedMotion) {
        render(0);
        return;
      }

      render(0);
      startLoop();
    };
    img.src = HAND_SHEET_URL;

    // Pause animation when hero scrolls out of viewport
    const observer = new IntersectionObserver(
      (entries) => {
        isInViewport = entries[0]?.isIntersecting ?? true;
        if (isInViewport) startLoop();
        else stopLoop();
      },
      { threshold: 0.01 },
    );
    observer.observe(canvas);

    const handleVisibility = () => {
      isPageVisible = !document.hidden;
      if (isPageVisible) startLoop();
      else stopLoop();
    };
    document.addEventListener('visibilitychange', handleVisibility);

    let resizeTimer = 0;
    const handleResize = () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => {
        resize();
        render(pausedAtSec);
      }, 100);
    };
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      stopLoop();
      observer.disconnect();
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('resize', handleResize);
      window.clearTimeout(resizeTimer);
      if (window.__render === render) {
        delete window.__render;
      }
    };
  }, []);

  return <canvas ref={canvasRef} id="dots" className="hero-canvas" aria-hidden="true" />;
}
