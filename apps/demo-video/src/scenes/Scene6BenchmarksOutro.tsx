import {
  Audio,
  interpolate,
  Sequence,
  spring,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import {
  PackageManagerSwitcher,
  PanelCard,
  StepHeader,
  TagPill,
  TelemetryBackdrop,
  ToolwardShieldIcon,
  VoiceCaption,
} from '../components/Primitives';
import { COLORS, FONTS } from '../theme';

const BENCHMARK_BARS = [
  {
    label: '1. Raw MCP (80 Tools Upfront)',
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
    label: '3. Native Deferred Tool Search',
    tokens: 8161,
    pct: 26.5,
    delta: '-73.5% · 3.66 turns',
    color: COLORS.cyan,
  },
  {
    label: '4. toolward 1.0 (.d.ts + Wasm Code Mode)',
    tokens: 2503,
    pct: 8.1,
    delta: '-91.9% · 2.00 turns · 100% Red-Team',
    color: COLORS.emerald,
  },
];

export function Scene6BenchmarksOutro() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Phase A (0..205): Racing 4-Way Benchmark Bars
  // Phase B (205..455): Unforgettable Launch End Card with bun/npm/pnpm/yarn switcher
  const ctaStart = 205;
  const inCta = frame >= ctaStart;

  const benchOpacity = interpolate(frame, [ctaStart - 16, ctaStart], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const ctaSpring = spring({
    frame: Math.max(0, frame - ctaStart),
    fps,
    config: { damping: 14, stiffness: 150 },
  });
  const ctaScale = interpolate(ctaSpring, [0, 1], [0.88, 1]);
  const ctaOpacity = interpolate(frame, [ctaStart, ctaStart + 14], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <TelemetryBackdrop accent="emerald">
      <Audio src={staticFile('audio/scene6.wav')} volume={1} />
      <Sequence from={ctaStart} durationInFrames={65}>
        <Audio src={staticFile('audio/sfx-finale.wav')} volume={0.68} />
      </Sequence>

      {/* PHASE A: VERIFIED 4-WAY BENCHMARK MIC-DROP */}
      {frame < ctaStart + 4 && (
        <div
          style={{
            opacity: benchOpacity,
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          <StepHeader
            stepLabel="Verified Benchmark · 80 Tools · 60 Tasks · 25 Red-Team"
            title="91.9% fewer session tokens. Under 3ms overhead."
            subtitle="Measured live via bun run eval across GitHub, Postgres, Playwright, Sentry & SendKit."
            badgeColor={COLORS.emerald}
          />

          <PanelCard
            delay={6}
            borderColor={`${COLORS.emerald}55`}
            glowColor={`${COLORS.emerald}1a`}
            style={{
              padding: '28px 34px',
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'space-between',
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
              {BENCHMARK_BARS.map((bar, idx) => {
                const widthPct = interpolate(frame, [12 + idx * 14, 46 + idx * 14], [0, bar.pct], {
                  extrapolateLeft: 'clamp',
                  extrapolateRight: 'clamp',
                });
                const isHero = idx === 3;
                return (
                  <div key={bar.label} style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <span
                        style={{
                          fontFamily: FONTS.mono,
                          fontSize: isHero ? 23 : 19,
                          fontWeight: isHero ? 900 : 600,
                          color: isHero ? COLORS.emerald : COLORS.textPrimary,
                        }}
                      >
                        {bar.label}
                      </span>
                      <span
                        style={{
                          fontFamily: FONTS.mono,
                          fontSize: isHero ? 23 : 19,
                          fontWeight: isHero ? 900 : 700,
                          color: bar.color,
                        }}
                      >
                        {bar.tokens.toLocaleString('en-US')} tok ({bar.delta})
                      </span>
                    </div>
                    <div
                      style={{
                        height: isHero ? 30 : 20,
                        backgroundColor: '#131922',
                        borderRadius: 10,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${widthPct}%`,
                          height: '100%',
                          backgroundColor: bar.color,
                          boxShadow: isHero ? `0 0 28px ${COLORS.emerald}` : 'none',
                          borderRadius: 10,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(4, 1fr)',
                gap: 18,
                marginTop: 24,
              }}
            >
              {[
                { val: '-91.9%', label: 'SESSION TOKENS', color: COLORS.emerald },
                { val: '2.95 ms', label: 'p95 OVERHEAD', color: COLORS.cyan },
                { val: '25 / 25', label: 'RED-TEAM BLOCKED', color: COLORS.emerald },
                { val: '55 / 55', label: 'TESTS PASSING', color: COLORS.violet },
              ].map((stat) => (
                <div
                  key={stat.label}
                  style={{
                    padding: '16px 20px',
                    borderRadius: 14,
                    backgroundColor: '#0a0e14',
                    border: `1px solid ${stat.color}44`,
                    textAlign: 'center',
                  }}
                >
                  <div
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 34,
                      fontWeight: 950,
                      color: stat.color,
                    }}
                  >
                    {stat.val}
                  </div>
                  <div
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 14,
                      color: COLORS.textSecondary,
                      marginTop: 4,
                    }}
                  >
                    {stat.label}
                  </div>
                </div>
              ))}
            </div>
          </PanelCard>
        </div>
      )}

      {/* PHASE B: CLEAN, UNFORGETTABLE NPM LAUNCH END CARD */}
      {inCta && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: ctaOpacity,
            transform: `scale(${ctaScale})`,
            padding: '0 80px',
          }}
        >
          <ToolwardShieldIcon size={118} color={COLORS.emerald} pulse />

          <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginTop: 28 }}>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 96,
                fontWeight: 950,
                letterSpacing: '-0.045em',
                color: COLORS.textPrimary,
                textShadow: `0 0 48px ${COLORS.emerald}44`,
              }}
            >
              toolward
            </span>
            <TagPill label="LIVE ON NPM · v1.0.0" color={COLORS.emerald} size="lg" />
          </div>

          <div
            style={{
              fontSize: 30,
              fontWeight: 700,
              color: COLORS.textSecondary,
              marginTop: 14,
              textAlign: 'center',
            }}
          >
            91.9% fewer tokens. 100% Lethal Trifecta defense. Zero Docker.
          </div>

          {/* Sleek Package Manager Switcher (bun · npm · pnpm · yarn) */}
          <div style={{ marginTop: 34 }}>
            <PackageManagerSwitcher startFrame={ctaStart} cycleFrames={50} withSetup size="lg" />
          </div>

          {/* Links Footer */}
          <div style={{ display: 'flex', gap: 18, marginTop: 32, alignItems: 'center' }}>
            <TagPill label="npmjs.com/package/toolward" color={COLORS.emerald} size="lg" />
            <TagPill label="github.com/boyanivskyy/toolward" color={COLORS.cyan} size="lg" />
            <TagPill label="MIT OPEN SOURCE" color={COLORS.violet} size="lg" />
          </div>
        </div>
      )}

      <VoiceCaption
        cues={[
          {
            start: 6,
            end: 196,
            text: '91.9% fewer tokens. Under 3ms overhead. 100% red-team block rate.',
            highlight: '91.9% fewer tokens',
            color: COLORS.emerald,
          },
          {
            start: 206,
            end: 446,
            text: 'Open source, MIT licensed, and live on npm — give toolward a try today.',
            highlight: 'live on npm',
            color: COLORS.emerald,
          },
        ]}
      />
    </TelemetryBackdrop>
  );
}
