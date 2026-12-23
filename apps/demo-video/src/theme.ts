export const VIDEO_FPS = 30;
export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;

// Synced directly to Grade-A mastered Kokoro-82M voiceover (af_heart)
export const SCENE_DURATIONS = {
  intro: 575, // 19.2s (VO: 18.40s) — Context Bomb -> Toolward Shield Slam
  setup: 532, // 17.7s (VO: 17.00s) — bun/npm/pnpm/yarn install + 5-harness broadcast
  discovery: 448, // 14.9s (VO: 14.15s) — 80 schemas -> 4 meta-tools (-94.3%)
  codeMode: 584, // 19.5s (VO: 18.70s) — QuickJS-NG Wasm Engine + @handle funnel
  firewall: 498, // 16.6s (VO: 15.80s) — Lethal Trifecta Live Firewall Intercept
  outro: 420, // 14.0s (VO: 12.28s) — Verified 4-way benchmark + npm/bun/pnpm/yarn Launch CTA
} as const;

export const TRANSITION_FRAMES = 15;

export const TOTAL_DURATION_FRAMES =
  SCENE_DURATIONS.intro +
  SCENE_DURATIONS.setup +
  SCENE_DURATIONS.discovery +
  SCENE_DURATIONS.codeMode +
  SCENE_DURATIONS.firewall +
  SCENE_DURATIONS.outro -
  TRANSITION_FRAMES * 5;

export const COLORS = {
  bgVoid: '#07090d',
  bgPanel: '#0e131a',
  bgElevated: '#141b24',
  border: '#1e2734',
  borderStrong: '#2c394b',
  emerald: '#10f29a',
  emeraldDim: 'rgba(16, 242, 154, 0.14)',
  amber: '#ffb020',
  amberDim: 'rgba(255, 176, 32, 0.14)',
  crimson: '#ff3b5c',
  crimsonDim: 'rgba(255, 59, 92, 0.16)',
  cyan: '#38bdf8',
  cyanDim: 'rgba(56, 189, 248, 0.14)',
  violet: '#a78bfa',
  violetDim: 'rgba(167, 139, 250, 0.14)',
  textPrimary: '#eef4fa',
  textSecondary: '#b2becd',
  textMuted: '#7d899b',
} as const;

export const FONTS = {
  sans: "'Inter', 'SF Pro Display', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  mono: "'JetBrains Mono', 'SF Mono', ui-monospace, Menlo, Monaco, Consolas, monospace",
} as const;
