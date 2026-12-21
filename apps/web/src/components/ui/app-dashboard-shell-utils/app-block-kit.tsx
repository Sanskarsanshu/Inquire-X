"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";

export type AppBlockTheme = "auto" | "light" | "dark";
export type BjorkPalette = "bjork" | "mono" | "pastel" | "ocean" | "sage";

export interface BjorkPaletteOption {
  id: BjorkPalette;
  label: string;
  description: string;
  swatches: [string, string, string, string];
}

export const BJORK_PALETTES: BjorkPaletteOption[] = [
  {
    id: "bjork",
    label: "Warm Bjork",
    description: "Warm cream surfaces with terracotta accent",
    swatches: ["#f7f3ea", "#fffcf6", "#ec7d43", "#171717"],
  },
  {
    id: "mono",
    label: "Mono",
    description: "Crisp editorial paper & obsidian ink",
    swatches: ["#efefed", "#fcfcfb", "#121212", "#8e8e89"],
  },
  {
    id: "pastel",
    label: "Pastel",
    description: "Soft sky, mint & coastal blue",
    swatches: ["#e6ecef", "#fbfcfd", "#2a6f9a", "#a7e1ca"],
  },
  {
    id: "ocean",
    label: "Ocean",
    description: "Cool maritime slate & deep navy",
    swatches: ["#e4ebf0", "#f8fbfd", "#173f5f", "#9fcbef"],
  },
  {
    id: "sage",
    label: "Sage",
    description: "Botanical warm linen & forest sage",
    swatches: ["#e9ebe4", "#fafbf8", "#2f6b4f", "#bfe0c4"],
  },
];

export const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--bjork-accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[color:var(--bjork-ring-offset)]";

export const blockRoot =
  "bjork-root relative flex min-h-0 w-full overflow-hidden bg-[var(--bjork-bg)] text-[color:var(--bjork-text)] antialiased selection:bg-[var(--bjork-accent-soft)] selection:text-[color:var(--bjork-text)]";

/**
 * Full Bjork design-token stylesheet supporting Light + Dark across all 5 palettes
 * (Warm Bjork default, Mono, Pastel, Ocean, Sage) + shadcn token bridge so AIChatInput
 * and inner components automatically adapt to every theme & palette.
 */
export const BJORK_SHELL_CSS = `
.bjork-root {
  --bjork-bg: #f7f3ea;
  --bjork-surface: #fffcf6;
  --bjork-surface-muted: rgba(250, 246, 237, 0.94);
  --bjork-surface-hover: #f5efe3;
  --bjork-surface-active: #efe7d8;
  --bjork-panel: #f8f2e7;
  --bjork-menu: rgba(255, 252, 246, 0.98);
  --bjork-field: rgba(255, 252, 246, 0.96);
  --bjork-field-muted: rgba(248, 242, 231, 0.82);
  --bjork-field-inset: rgba(239, 231, 216, 0.72);
  --bjork-error-bg: #fff0e8;
  --bjork-text: #171717;
  --bjork-text-strong: rgba(23, 23, 23, 0.9);
  --bjork-text-medium: rgba(23, 23, 23, 0.72);
  --bjork-text-muted: rgba(23, 23, 23, 0.56);
  --bjork-text-soft: rgba(23, 23, 23, 0.46);
  --bjork-text-faint: rgba(23, 23, 23, 0.22);
  --bjork-inverted-text: #fff8f0;
  --bjork-border: #eee6db;
  --bjork-border-muted: #f5ede2;
  --bjork-border-strong: #e1d7c8;
  --bjork-thumb: #a49b8e;
  --bjork-track: #ded6ca;
  --bjork-accent: #ec7d43;
  --bjork-accent-hover: #f0935f;
  --bjork-accent-soft: rgba(236, 125, 67, 0.12);
  --bjork-accent-muted: rgba(236, 125, 67, 0.22);
  --bjork-accent-foreground: #3f2112;
  --blk-accent-ink: #b9531e;
  --blk-accent-fill: #ec7d43;
  --blk-accent-fill-ink: #fffaf5;
  --blk-chart-ghost: rgba(23, 23, 23, 0.28);
  --blk-success: #1b6b4c;
  --blk-success-soft: rgba(27, 107, 76, 0.11);
  --blk-warning: #8f5c0c;
  --blk-warning-soft: rgba(143, 92, 12, 0.12);
  --blk-error: #b33a24;
  --blk-error-soft: rgba(179, 58, 36, 0.11);
  --bjork-shadow-surface:
    inset 0 7px 14px rgba(88, 72, 49, 0.045),
    inset 0 0.5px 0.5px rgba(255, 255, 255, 0.92),
    inset 1px 0 0 rgba(88, 72, 49, 0.026),
    inset -1px 0 0 rgba(255, 255, 255, 0.68),
    0 14px 22px -9px rgba(66, 52, 33, 0.11);
  --bjork-shadow-soft:
    inset 0 1px 0 rgba(88, 72, 49, 0.045),
    inset 0 0.5px 0.5px rgba(255, 255, 255, 0.86);
  --bjork-shadow-panel:
    inset 0 1px 0 rgba(88, 72, 49, 0.04),
    inset 1px 0 0 rgba(88, 72, 49, 0.024),
    inset -1px 0 0 rgba(255, 255, 255, 0.64),
    0 18px 38px -30px rgba(66, 52, 33, 0.2);
  --bjork-shadow-menu:
    inset 0 1px 0 rgba(88, 72, 49, 0.04),
    inset 0 12px 24px rgba(88, 72, 49, 0.022),
    inset 1px 0 0 rgba(88, 72, 49, 0.024),
    inset -1px 0 0 rgba(255, 255, 255, 0.62),
    0 22px 44px -26px rgba(66, 52, 33, 0.22);
  --bjork-shadow-inset:
    inset 0 1px 10px rgba(88, 72, 49, 0.12),
    inset 0 0.5px 0.5px rgba(255, 255, 255, 0.72);
  --bjork-ring-offset: #f7f3ea;

  /* Bridge shadcn + legacy Corbel inner components seamlessly */
  --background: 42 41% 94%;
  --foreground: 0 0% 9%;
  --card: 40 100% 98%;
  --card-foreground: 0 0% 9%;
  --muted: 39 36% 90%;
  --muted-foreground: 0 0% 42%;
  --primary: 21 82% 59%;
  --primary-foreground: 30 100% 98%;
  --accent: 39 36% 91%;
  --accent-foreground: 0 0% 9%;
  --border: 35 32% 89%;
  --ring: 21 82% 59%;

  --cb-bg: var(--bjork-bg);
  --cb-glass: var(--bjork-surface);
  --cb-glass-2: var(--bjork-panel);
  --cb-glass-3: var(--bjork-surface);
  --cb-rim: var(--bjork-border);
  --cb-float: var(--bjork-surface);
  --cb-surface: var(--bjork-surface);
  --cb-surface-2: var(--bjork-panel);
  --cb-well: var(--bjork-surface-active);
  --cb-line: var(--bjork-border);
  --cb-line-2: var(--bjork-border-strong);
  --cb-shadow: var(--bjork-shadow-surface);
  --cb-shadow-pop: var(--bjork-shadow-menu);
  --cb-text: var(--bjork-text);
  --cb-muted: var(--bjork-text-muted);
  --cb-faint: var(--bjork-text-soft);
  --cb-primary: var(--bjork-accent);
  --cb-primary-ink: var(--blk-accent-ink);
  --cb-primary-soft: var(--bjork-accent-soft);
  --cb-pill: var(--bjork-text);
  --cb-on-pill: var(--bjork-surface);
  --cb-up: var(--blk-success);
  --cb-up-soft: var(--blk-success-soft);
  --cb-down: var(--blk-error);
  --cb-down-soft: var(--blk-error-soft);
  --cb-warn: var(--blk-warning);
  --cb-warn-soft: var(--blk-warning-soft);
  --cb-sat: 1;
  color-scheme: light;
}

.bjork-root[data-theme="dark"] {
  --bjork-bg: #111111;
  --bjork-surface: #151515;
  --bjork-surface-muted: rgba(22, 22, 22, 0.92);
  --bjork-surface-hover: #1b1b1b;
  --bjork-surface-active: #232323;
  --bjork-panel: #0d0d0d;
  --bjork-menu: rgba(18, 18, 18, 0.98);
  --bjork-field: rgba(20, 20, 20, 0.95);
  --bjork-field-muted: rgba(18, 18, 18, 0.55);
  --bjork-field-inset: rgba(9, 9, 9, 0.75);
  --bjork-error-bg: #1a100c;
  --bjork-text: #ededed;
  --bjork-text-strong: rgba(237, 237, 237, 0.92);
  --bjork-text-medium: rgba(237, 237, 237, 0.74);
  --bjork-text-muted: rgba(237, 237, 237, 0.6);
  --bjork-text-soft: rgba(237, 237, 237, 0.44);
  --bjork-text-faint: rgba(237, 237, 237, 0.22);
  --bjork-inverted-text: #080808;
  --bjork-border: #242424;
  --bjork-border-muted: #1c1c1c;
  --bjork-border-strong: #353535;
  --bjork-thumb: #626262;
  --bjork-track: #090909;
  --bjork-accent: #ec5c13;
  --bjork-accent-hover: #f07832;
  --bjork-accent-soft: rgba(236, 92, 19, 0.16);
  --bjork-accent-muted: rgba(236, 92, 19, 0.28);
  --bjork-accent-foreground: #fff2ea;
  --blk-accent-ink: #f58c52;
  --blk-accent-fill: #ec5c13;
  --blk-accent-fill-ink: #fff8f2;
  --blk-chart-ghost: rgba(237, 237, 237, 0.25);
  --blk-success: #6fd3b0;
  --blk-success-soft: rgba(111, 211, 176, 0.14);
  --blk-warning: #e8bd62;
  --blk-warning-soft: rgba(232, 189, 98, 0.14);
  --blk-error: #f2937c;
  --blk-error-soft: rgba(242, 147, 124, 0.14);
  --bjork-shadow-surface:
    inset 0 7px 14px rgba(255, 255, 255, 0.025),
    inset 0 0.5px 0.5px rgba(255, 255, 255, 0.06),
    0 14px 20px -6px rgba(0, 0, 0, 0.45);
  --bjork-shadow-soft: inset 0 1px 0 rgba(255, 255, 255, 0.045);
  --bjork-shadow-panel:
    inset 0 1px 0 rgba(255, 255, 255, 0.035),
    0 18px 36px -28px rgba(0, 0, 0, 0.9);
  --bjork-shadow-menu:
    inset 0 1px 0 rgba(255, 255, 255, 0.055),
    0 22px 42px -22px rgba(0, 0, 0, 0.9);
  --bjork-shadow-inset: inset 0 1px 10px rgba(0, 0, 0, 0.45);
  --bjork-ring-offset: #111111;

  --background: 0 0% 7%;
  --foreground: 0 0% 93%;
  --card: 0 0% 9%;
  --card-foreground: 0 0% 93%;
  --muted: 0 0% 14%;
  --muted-foreground: 0 0% 62%;
  --primary: 20 85% 50%;
  --primary-foreground: 0 0% 98%;
  --accent: 0 0% 15%;
  --accent-foreground: 0 0% 93%;
  --border: 0 0% 16%;
  --ring: 20 85% 50%;
  color-scheme: dark;
}

/* ── PALETTE: MONO ─────────────────────────────────────────────────── */
.bjork-root[data-palette="mono"] {
  --bjork-bg: #efefed;
  --bjork-surface: #fcfcfb;
  --bjork-surface-hover: #f3f3f0;
  --bjork-surface-active: #e6e6e2;
  --bjork-panel: #f6f6f4;
  --bjork-menu: rgba(252, 252, 251, 0.98);
  --bjork-field: #ffffff;
  --bjork-field-inset: #e8e8e4;
  --bjork-border: #e2e2de;
  --bjork-border-strong: #cfcfca;
  --bjork-accent: #141414;
  --bjork-accent-hover: #2c2c2c;
  --bjork-accent-soft: rgba(18, 18, 18, 0.08);
  --blk-accent-ink: #141414;
  --blk-accent-fill: #141414;
  --blk-accent-fill-ink: #ffffff;
  --bjork-ring-offset: #efefed;
  --primary: 0 0% 8%;
  --primary-foreground: 0 0% 98%;
  --ring: 0 0% 12%;
  --cb-sat: 0;
}
.bjork-root[data-palette="mono"][data-theme="dark"] {
  --bjork-bg: #0b0b0b;
  --bjork-surface: #141414;
  --bjork-surface-muted: rgba(20, 20, 20, 0.94);
  --bjork-surface-hover: #1c1c1c;
  --bjork-surface-active: #252525;
  --bjork-panel: #101010;
  --bjork-menu: rgba(20, 20, 20, 0.98);
  --bjork-field: rgba(20, 20, 20, 0.96);
  --bjork-field-muted: rgba(16, 16, 16, 0.65);
  --bjork-field-inset: rgba(9, 9, 9, 0.8);
  --bjork-border: #262626;
  --bjork-border-muted: #1b1b1b;
  --bjork-border-strong: #3a3a3a;
  --bjork-accent: #ededeb;
  --bjork-accent-hover: #ffffff;
  --bjork-accent-soft: rgba(237, 237, 235, 0.12);
  --bjork-accent-muted: rgba(237, 237, 235, 0.24);
  --blk-accent-ink: #ffffff;
  --blk-accent-fill: #ededeb;
  --blk-accent-fill-ink: #0e0e0e;
  --bjork-ring-offset: #0b0b0b;
  --primary: 0 0% 93%;
  --primary-foreground: 0 0% 7%;
  --ring: 0 0% 88%;
}

/* ── PALETTE: PASTEL ───────────────────────────────────────────────── */
.bjork-root[data-palette="pastel"] {
  --bjork-bg: #e6ecef;
  --bjork-surface: #fbfcfd;
  --bjork-surface-hover: #edf3f6;
  --bjork-surface-active: #dce8ef;
  --bjork-panel: #f0f5f7;
  --bjork-field: #ffffff;
  --bjork-field-inset: #dfe9ee;
  --bjork-border: #d5e1e8;
  --bjork-border-strong: #bfd1dc;
  --bjork-accent: #2a6f9a;
  --bjork-accent-hover: #3583b4;
  --bjork-accent-soft: rgba(42, 111, 154, 0.12);
  --blk-accent-ink: #1d5578;
  --blk-accent-fill: #2a6f9a;
  --blk-accent-fill-ink: #ffffff;
  --bjork-ring-offset: #e6ecef;
  --primary: 203 57% 38%;
  --primary-foreground: 0 0% 100%;
  --ring: 203 57% 38%;
}
.bjork-root[data-palette="pastel"][data-theme="dark"] {
  --bjork-bg: #0c1216;
  --bjork-surface: #152028;
  --bjork-surface-muted: rgba(21, 32, 40, 0.94);
  --bjork-surface-hover: #1b2933;
  --bjork-surface-active: #233542;
  --bjork-panel: #10181f;
  --bjork-menu: rgba(18, 28, 35, 0.98);
  --bjork-field: rgba(18, 28, 35, 0.96);
  --bjork-field-muted: rgba(15, 24, 30, 0.65);
  --bjork-field-inset: rgba(10, 16, 20, 0.8);
  --bjork-border: #22323d;
  --bjork-border-muted: #19262f;
  --bjork-border-strong: #324756;
  --bjork-accent: #79b6e3;
  --bjork-accent-hover: #97c8ec;
  --bjork-accent-soft: rgba(121, 182, 227, 0.16);
  --bjork-accent-muted: rgba(121, 182, 227, 0.28);
  --blk-accent-ink: #a9d2f1;
  --blk-accent-fill: #79b6e3;
  --blk-accent-fill-ink: #0d1922;
  --bjork-ring-offset: #0c1216;
  --primary: 205 64% 68%;
  --primary-foreground: 205 40% 10%;
  --ring: 205 64% 68%;
}

/* ── PALETTE: OCEAN ────────────────────────────────────────────────── */
.bjork-root[data-palette="ocean"] {
  --bjork-bg: #e4ebf0;
  --bjork-surface: #f9fcfe;
  --bjork-surface-hover: #eaf1f7;
  --bjork-surface-active: #d9e5f0;
  --bjork-panel: #edf3f8;
  --bjork-field: #ffffff;
  --bjork-field-inset: #dae5ef;
  --bjork-border: #d0dde9;
  --bjork-border-strong: #b6c9db;
  --bjork-accent: #173f5f;
  --bjork-accent-hover: #21537c;
  --bjork-accent-soft: rgba(23, 63, 95, 0.12);
  --blk-accent-ink: #173f5f;
  --blk-accent-fill: #173f5f;
  --blk-accent-fill-ink: #ffffff;
  --bjork-ring-offset: #e4ebf0;
  --primary: 207 61% 23%;
  --primary-foreground: 0 0% 100%;
  --ring: 207 61% 23%;
}
.bjork-root[data-palette="ocean"][data-theme="dark"] {
  --bjork-bg: #0a1118;
  --bjork-surface: #121e2b;
  --bjork-surface-muted: rgba(18, 30, 43, 0.94);
  --bjork-surface-hover: #182738;
  --bjork-surface-active: #203349;
  --bjork-panel: #0e1721;
  --bjork-menu: rgba(16, 27, 39, 0.98);
  --bjork-field: rgba(16, 27, 39, 0.96);
  --bjork-field-muted: rgba(13, 22, 32, 0.65);
  --bjork-field-inset: rgba(9, 15, 22, 0.8);
  --bjork-border: #1e3145;
  --bjork-border-muted: #162535;
  --bjork-border-strong: #2c4661;
  --bjork-accent: #68b0e2;
  --bjork-accent-hover: #8ac4ec;
  --bjork-accent-soft: rgba(104, 176, 226, 0.16);
  --bjork-accent-muted: rgba(104, 176, 226, 0.28);
  --blk-accent-ink: #9fcbef;
  --blk-accent-fill: #68b0e2;
  --blk-accent-fill-ink: #0a1520;
  --bjork-ring-offset: #0a1118;
  --primary: 205 68% 65%;
  --primary-foreground: 207 50% 10%;
  --ring: 205 68% 65%;
}

/* ── PALETTE: SAGE ─────────────────────────────────────────────────── */
.bjork-root[data-palette="sage"] {
  --bjork-bg: #e9ebe4;
  --bjork-surface: #fbfcf9;
  --bjork-surface-hover: #eff2eb;
  --bjork-surface-active: #e0e6da;
  --bjork-panel: #f1f3ec;
  --bjork-field: #ffffff;
  --bjork-field-inset: #e2e7dc;
  --bjork-border: #d8dfd1;
  --bjork-border-strong: #c2ccb8;
  --bjork-accent: #2f6b4f;
  --bjork-accent-hover: #3b8261;
  --bjork-accent-soft: rgba(47, 107, 79, 0.12);
  --blk-accent-ink: #245640;
  --blk-accent-fill: #2f6b4f;
  --blk-accent-fill-ink: #ffffff;
  --bjork-ring-offset: #e9ebe4;
  --primary: 152 39% 30%;
  --primary-foreground: 0 0% 100%;
  --ring: 152 39% 30%;
}
.bjork-root[data-palette="sage"][data-theme="dark"] {
  --bjork-bg: #0c120f;
  --bjork-surface: #141e18;
  --bjork-surface-muted: rgba(20, 30, 24, 0.94);
  --bjork-surface-hover: #1a2820;
  --bjork-surface-active: #22352a;
  --bjork-panel: #101713;
  --bjork-menu: rgba(18, 28, 22, 0.98);
  --bjork-field: rgba(18, 28, 22, 0.96);
  --bjork-field-muted: rgba(14, 22, 17, 0.65);
  --bjork-field-inset: rgba(9, 15, 11, 0.8);
  --bjork-border: #203127;
  --bjork-border-muted: #17241d;
  --bjork-border-strong: #2e4739;
  --bjork-accent: #8fd1ad;
  --bjork-accent-hover: #a8dec0;
  --bjork-accent-soft: rgba(143, 209, 173, 0.16);
  --bjork-accent-muted: rgba(143, 209, 173, 0.28);
  --blk-accent-ink: #b9e3c8;
  --blk-accent-fill: #8fd1ad;
  --blk-accent-fill-ink: #0c1a12;
  --bjork-ring-offset: #0c120f;
  --primary: 147 42% 69%;
  --primary-foreground: 152 35% 10%;
  --ring: 147 42% 69%;
}

.bjork-root .hide-scrollbar {
  scrollbar-width: none;
}
.bjork-root .hide-scrollbar::-webkit-scrollbar {
  display: none;
}
.bjork-root .bjork-scroll {
  scrollbar-width: thin;
  scrollbar-color: var(--bjork-border-strong) transparent;
}
.bjork-root .cb-pane {
  border-radius: 16px;
  border: 1px solid var(--bjork-border);
  background: var(--bjork-surface);
  box-shadow: var(--bjork-shadow-surface);
}
.bjork-root .cb-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 36px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid var(--bjork-border);
  background: var(--bjork-surface);
  color: var(--bjork-text);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  box-shadow: var(--bjork-shadow-soft);
  transition: background-color 0.15s, border-color 0.15s;
}
.bjork-root .cb-btn:hover {
  background: var(--bjork-surface-hover);
}
.bjork-root .cb-btn-ink {
  background: var(--blk-accent-fill);
  color: var(--blk-accent-fill-ink);
  border-color: transparent;
}
.bjork-root .cb-btn-ink:hover {
  background: var(--bjork-accent-hover);
}
.bjork-root .cb-btn-ghost {
  background: transparent;
  border-color: transparent;
  box-shadow: none;
  color: var(--bjork-text-muted);
}
.bjork-root .cb-btn-ghost:hover {
  background: var(--bjork-surface-hover);
  color: var(--bjork-text);
}
.bjork-root .cb-btn-sm {
  height: 32px;
  padding: 0 11px;
  font-size: 12px;
}
.bjork-root .cb-input {
  width: 100%;
  height: 38px;
  padding: 0 12px;
  border-radius: 10px;
  border: 1px solid var(--bjork-border);
  background: var(--bjork-field);
  color: var(--bjork-text);
  font-size: 13.5px;
  outline: none;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.bjork-root .cb-input::placeholder {
  color: var(--bjork-text-soft);
}
.bjork-root .cb-input:focus {
  border-color: var(--bjork-accent);
  box-shadow: 0 0 0 3px var(--bjork-accent-soft);
}
.bjork-root .cb-muted { color: var(--bjork-text-muted); }
.bjork-root .cb-faint { color: var(--bjork-text-soft); }
.bjork-root .cb-av {
  display: inline-grid;
  place-items: center;
  flex: none;
  border-radius: 9999px;
  font-weight: 700;
  background: var(--bjork-accent-soft);
  color: var(--blk-accent-ink);
}
`;

export function useAppBlockTheme(theme: AppBlockTheme = "auto") {
  const [resolved, setResolved] = useState<"light" | "dark">("light");
  useEffect(() => {
    if (theme !== "auto") {
      setResolved(theme);
      return;
    }
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const sync = () => setResolved(mq.matches ? "dark" : "light");
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, [theme]);

  const style = useMemo<CSSProperties>(() => ({}), []);
  return { resolved, style };
}

export function useBlockReducedMotion(): boolean {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => setReduced(mq.matches);
    sync();
    mq.addEventListener("change", sync);
    return () => mq.removeEventListener("change", sync);
  }, []);
  return reduced;
}

export function useElementWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(1280);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    setWidth(el.getBoundingClientRect().width);
    const ro = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width);
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return width;
}

export function useAnnouncer() {
  const [msg, setMsg] = useState("");
  const timer = useRef<number | null>(null);
  const announce = useCallback((text: string) => {
    setMsg(text);
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setMsg(""), 2400);
  }, []);
  const region = (
    <span className="sr-only" role="status" aria-live="polite">
      {msg}
    </span>
  );
  return { announce, region };
}

export function BlockButton({
  variant = "primary",
  size = "md",
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost";
  size?: "sm" | "md";
}) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-[9px] font-medium transition-colors duration-150 disabled:pointer-events-none disabled:opacity-45",
        size === "sm" ? "h-8 px-2.5 text-[12.5px] [&_svg]:size-3.5" : "h-9 px-3.5 text-[13px] [&_svg]:size-4",
        variant === "primary" &&
          "bg-[var(--blk-accent-fill)] text-[color:var(--blk-accent-fill-ink)] shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] hover:bg-[var(--bjork-accent-hover)]",
        variant === "secondary" &&
          "border border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] text-[color:var(--bjork-text)] shadow-[var(--bjork-shadow-soft)] hover:bg-[var(--bjork-surface-hover)]",
        variant === "ghost" &&
          "text-[color:var(--bjork-text-muted)] hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)]",
        focusRing,
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function IconButton({
  label,
  size = "md",
  pressed,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  size?: "sm" | "md";
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={pressed}
      title={label}
      className={cn(
        "inline-flex shrink-0 cursor-pointer items-center justify-center rounded-[9px] text-[color:var(--bjork-text-muted)] transition-colors duration-150 hover:bg-[var(--bjork-surface-hover)] hover:text-[color:var(--bjork-text)] disabled:pointer-events-none disabled:opacity-40",
        size === "sm" ? "size-7 [&_svg]:size-3.5" : "size-8 [&_svg]:size-[17px]",
        focusRing,
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function InitialsAvatar({ name, size = 28 }: { name: string; size?: number }) {
  const initials = name
    .replace(/&/g, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");

  return (
    <span
      aria-hidden="true"
      className="inline-grid shrink-0 place-items-center rounded-full border border-[color:var(--bjork-border)] bg-[var(--bjork-accent-soft)] font-mono font-semibold text-[color:var(--blk-accent-ink)]"
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.39)) }}
    >
      {initials || "IX"}
    </span>
  );
}

export function Kbd({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <kbd
      className={cn(
        "inline-grid h-[18px] min-w-[18px] place-items-center rounded-[5px] border border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] px-1 font-mono text-[10px] font-medium text-[color:var(--bjork-text-soft)]",
        className,
      )}
    >
      {children}
    </kbd>
  );
}

export function BlockDrawer({
  open,
  onClose,
  label,
  children,
}: {
  open: boolean;
  onClose: () => void;
  label: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex" role="dialog" aria-modal="true" aria-label={label}>
      <button
        type="button"
        aria-label="Close drawer backdrop"
        onClick={onClose}
        className="fixed inset-0 bg-black/45 backdrop-blur-[2px]"
      />
      <aside className="relative z-10 flex h-full w-[264px] max-w-[85vw] flex-col border-r border-[color:var(--bjork-border)] bg-[var(--bjork-panel)] shadow-2xl">
        {children}
      </aside>
    </div>
  );
}

export function BjorkPalettePicker({
  value,
  onChange,
}: {
  value: BjorkPalette;
  onChange: (next: BjorkPalette) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Colour palette"
      className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3"
    >
      {BJORK_PALETTES.map((p) => {
        const active = p.id === value;
        return (
          <button
            key={p.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(p.id)}
            className={cn(
              "group flex flex-col gap-2 rounded-[14px] border p-3 text-left transition-all",
              active
                ? "border-[color:var(--bjork-accent)] bg-[var(--bjork-accent-soft)] shadow-[var(--bjork-shadow-soft)]"
                : "border-[color:var(--bjork-border)] bg-[var(--bjork-surface)] hover:bg-[var(--bjork-surface-hover)]",
              focusRing,
            )}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                {p.swatches.map((hex, i) => (
                  <span
                    key={i}
                    className="size-4 rounded-full border border-black/15 shadow-xs"
                    style={{ background: hex }}
                  />
                ))}
              </span>
              {active && (
                <span className="grid size-5 place-items-center rounded-full bg-[var(--blk-accent-fill)] text-[color:var(--blk-accent-fill-ink)]">
                  <Check className="size-3" strokeWidth={2.8} />
                </span>
              )}
            </div>
            <div>
              <p className="text-[13px] font-semibold leading-tight text-[color:var(--bjork-text)]">
                {p.label}
              </p>
              <p className="mt-0.5 text-[11.5px] leading-snug text-[color:var(--bjork-text-muted)]">
                {p.description}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
