export const VIDEO_FPS = 30;
export const VIDEO_WIDTH = 1920;
export const VIDEO_HEIGHT = 1080;

export const SCENE_DURATIONS = {
  intro: 180, // 6s: Hook & the 25,553-token MCP problem
  doctor: 240, // 8s: Step 1 — mcpgate doctor & install
  discovery: 210, // 7s: Step 2 — Compact .d.ts discovery
  codeMode: 270, // 9s: Step 3 — 4-tool join in 1 QuickJS-NG Wasm turn
  firewall: 270, // 9s: Step 4 — Live Lethal Trifecta intercept & HITL
  outro: 210, // 7s: Verified 4-way benchmark & quickstart
} as const;

export const TRANSITION_FRAMES = 15;

export const TOTAL_DURATION_FRAMES =
  SCENE_DURATIONS.intro +
  SCENE_DURATIONS.doctor +
  SCENE_DURATIONS.discovery +
  SCENE_DURATIONS.codeMode +
  SCENE_DURATIONS.firewall +
  SCENE_DURATIONS.outro -
  TRANSITION_FRAMES * 5;

export const COLORS = {
  bgVoid: '#090b0e',
  bgPanel: '#10141a',
  bgElevated: '#151b23',
  border: '#1f2733',
  borderStrong: '#2c3747',
  emerald: '#10f29a',
  emeraldDim: 'rgba(16, 242, 154, 0.14)',
  amber: '#ffb020',
  amberDim: 'rgba(255, 176, 32, 0.14)',
  crimson: '#ff3b5c',
  crimsonDim: 'rgba(255, 59, 92, 0.16)',
  cyan: '#38bdf8',
  cyanDim: 'rgba(56, 189, 248, 0.14)',
  textPrimary: '#e6edf3',
  textSecondary: '#b2becd',
  textMuted: '#7d899b',
} as const;

export const FONTS = {
  sans: "'Inter', 'SF Pro Display', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
  mono: "'JetBrains Mono', 'SF Mono', ui-monospace, Menlo, Monaco, Consolas, monospace",
} as const;
