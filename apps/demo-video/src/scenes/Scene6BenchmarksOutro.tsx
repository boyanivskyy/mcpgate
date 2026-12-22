import { interpolate, useCurrentFrame } from 'remotion';
import { PanelCard, StepHeader, TagPill, TelemetryBackdrop } from '../components/Primitives';
import { COLORS, FONTS } from '../theme';

const BENCHMARK_BARS = [
  {
    label: '1. Raw MCP (80 Schemas Upfront)',
    tokens: 30772,
    pct: 100,
    delta: 'Baseline',
    color: COLORS.crimson,
  },
  {
    label: '2. Naive Meta-Tool (schema + call_tool)',
    tokens: 8198,
    pct: 26.6,
    delta: '-73.4% · 4.06 turns',
    color: COLORS.amber,
  },
  {
    label: '3. Native Deferred Tool Search Sim.',
    tokens: 8161,
    pct: 26.5,
    delta: '-73.5% · 3.66 turns',
    color: COLORS.cyan,
  },
  {
    label: '4. mcpgate v2 (.d.ts + Wasm Code Mode)',
    tokens: 2503,
    pct: 8.1,
    delta: '-91.9% · 2.00 turns · 100% Red-Team',
    color: COLORS.emerald,
  },
];

export function Scene6BenchmarksOutro() {
  const frame = useCurrentFrame();

  return (
    <TelemetryBackdrop accent="emerald">
      <StepHeader
        stepLabel="Verified 4-Way Benchmark · 80 Tools · 60 Tasks · 25 Red-Team"
        title="91.9% fewer session tokens. 100% red-team block rate."
        subtitle="Measured live via bun run eval across GitHub, Postgres, Playwright, Sentry, and SendKit with 2.95 ms p95 gateway overhead."
        badgeColor={COLORS.emerald}
      />

      <PanelCard delay={6} style={{ padding: '28px 34px', marginBottom: 28 }}>
        <div
          style={{
            fontFamily: FONTS.mono,
            fontSize: 17,
            color: COLORS.textMuted,
            marginBottom: 20,
          }}
        >
          FRESH MULTI-STEP SESSION TOKENS (UPFRONT SCHEMA + DISCOVERY + INTERMEDIATE PAYLOADS)
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {BENCHMARK_BARS.map((bar, idx) => {
            const widthPct = interpolate(frame, [16 + idx * 12, 48 + idx * 12], [0, bar.pct], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            });
            const isHero = idx === 3;
            return (
              <div key={bar.label} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div
                  style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}
                >
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 19,
                      fontWeight: isHero ? 800 : 600,
                      color: isHero ? COLORS.emerald : COLORS.textPrimary,
                    }}
                  >
                    {bar.label}
                  </span>
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 19,
                      fontWeight: isHero ? 800 : 600,
                      color: bar.color,
                    }}
                  >
                    {bar.tokens.toLocaleString('en-US')} tok ({bar.delta})
                  </span>
                </div>
                <div
                  style={{
                    height: isHero ? 26 : 18,
                    backgroundColor: '#161c25',
                    borderRadius: 8,
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${widthPct}%`,
                      height: '100%',
                      backgroundColor: bar.color,
                      borderRadius: 8,
                    }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </PanelCard>

      {/* Quickstart Strip */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 20 }}>
        <PanelCard delay={72} style={{ padding: '20px 24px' }} borderColor={`${COLORS.amber}44`}>
          <div
            style={{ fontFamily: FONTS.mono, fontSize: 15, color: COLORS.amber, marginBottom: 8 }}
          >
            1. AUDIT YOUR CONFIGS
          </div>
          <div style={{ fontFamily: FONTS.mono, fontSize: 21, fontWeight: 700 }}>
            bun run doctor
          </div>
        </PanelCard>

        <PanelCard delay={84} style={{ padding: '20px 24px' }} borderColor={`${COLORS.cyan}44`}>
          <div
            style={{ fontFamily: FONTS.mono, fontSize: 15, color: COLORS.cyan, marginBottom: 8 }}
          >
            2. LAUNCH GATEWAY + DASHBOARD
          </div>
          <div style={{ fontFamily: FONTS.mono, fontSize: 21, fontWeight: 700 }}>
            bun run dev:server
          </div>
        </PanelCard>

        <PanelCard delay={96} style={{ padding: '20px 24px' }} borderColor={`${COLORS.emerald}66`}>
          <div
            style={{ fontFamily: FONTS.mono, fontSize: 15, color: COLORS.emerald, marginBottom: 8 }}
          >
            3. VERIFY BENCHMARK + RED-TEAM
          </div>
          <div style={{ fontFamily: FONTS.mono, fontSize: 21, fontWeight: 700 }}>bun run eval</div>
        </PanelCard>
      </div>

      <div
        style={{
          marginTop: 22,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <TagPill label="github.com/boyanivskyy/mcpgate" color={COLORS.emerald} />
          <TagPill label="49 TESTS PASS · 10/10 OFFLINE TRACE REPLAY" color={COLORS.cyan} />
        </div>
        <span style={{ fontFamily: FONTS.mono, fontSize: 18, color: COLORS.textMuted }}>
          MIT License · Bun + SQLite FTS5 + QuickJS-NG Wasm + Hono
        </span>
      </div>
    </TelemetryBackdrop>
  );
}
