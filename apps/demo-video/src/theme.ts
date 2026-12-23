export const VIDEO_FPS = 30;
export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;

// Synced directly to broadcast-mastered Kokoro-82M male voiceover (am_michael)
export const SCENE_DURATIONS = {
  intro: 612, // 20.4s (VO: 19.63s) — Context Bomb -> Toolward Shield Slam
  setup: 586, // 19.5s (VO: 18.77s) — bun/npm/pnpm/yarn install + 5-harness broadcast
  discovery: 496, // 16.5s (VO: 15.75s) — 80 schemas -> 4 meta-tools (-94.3%)
  codeMode: 638, // 21.3s (VO: 20.52s) — QuickJS-NG Wasm Engine + @handle funnel
  firewall: 546, // 18.2s (VO: 17.45s) — Lethal Trifecta Live Firewall Intercept
  outro: 455, // 15.2s (VO: 13.50s) — Verified 4-way benchmark + npm/bun/pnpm/yarn Launch CTA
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
