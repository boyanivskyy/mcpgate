import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { AnimatedCounter, PanelCard, TagPill, TelemetryBackdrop } from '../components/Primitives';
import { COLORS, FONTS } from '../theme';

const SERVERS = [
  { name: 'github', tools: 20, tag: 'untrustedInput', color: COLORS.amber },
  { name: 'postgres', tools: 16, tag: 'sensitiveRead', color: COLORS.cyan },
  { name: 'playwright', tools: 16, tag: 'untrustedInput', color: COLORS.amber },
  { name: 'sentry', tools: 16, tag: 'telemetry', color: COLORS.textMuted },
  { name: 'sendkit', tools: 12, tag: 'externalSink', color: COLORS.crimson },
];

export function Scene1Intro() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const titleSpring = spring({ frame, fps, config: { damping: 18, stiffness: 120 } });
  const titleY = interpolate(titleSpring, [0, 1], [36, 0]);
  const titleOpacity = interpolate(frame, [0, 18], [0, 1], { extrapolateRight: 'clamp' });

  const problemOpacity = interpolate(frame, [52, 72], [0, 1], { extrapolateRight: 'clamp' });

  return (
    <TelemetryBackdrop accent="emerald">
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          height: '100%',
        }}
      >
        {/* Top brand mark */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            opacity: titleOpacity,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <div
              style={{
                width: 46,
                height: 46,
                borderRadius: 12,
                backgroundColor: COLORS.emeraldDim,
                border: `1.5px solid ${COLORS.emerald}`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: FONTS.mono,
                fontSize: 24,
                fontWeight: 800,
                color: COLORS.emerald,
              }}
            >
              M
            </div>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 28,
                fontWeight: 800,
                letterSpacing: '-0.02em',
              }}
            >
              mcpgate
            </span>
            <TagPill label="WASM CODE-MODE + FIREWALL" color={COLORS.emerald} />
          </div>
          <span style={{ fontFamily: FONTS.mono, fontSize: 18, color: COLORS.textMuted }}>
            HOW TO USE MCPGATE · 45s WALKTHROUGH
          </span>
        </div>

        {/* Center Hero */}
        <div
          style={{
            transform: `translateY(${titleY}px)`,
            opacity: titleOpacity,
            marginTop: 18,
          }}
        >
          <h1
            style={{
              margin: 0,
              fontSize: 82,
              fontWeight: 900,
              letterSpacing: '-0.04em',
              lineHeight: 1.02,
            }}
          >
            Stop burning{' '}
            <span style={{ color: COLORS.crimson }}>
              <AnimatedCounter from={0} to={25553} startFrame={16} durationFrames={38} />
            </span>{' '}
            tokens
            <br />
            before Turn 1 even starts.
          </h1>
          <p
            style={{
              margin: '24px 0 0',
              fontSize: 28,
              lineHeight: 1.4,
              color: COLORS.textSecondary,
              maxWidth: 1380,
            }}
          >
            Connecting 5 MCP servers (80 tools) floods your agent with verbose JSON Schemas and
            exposes your session to{' '}
            <span style={{ color: COLORS.amber, fontWeight: 700 }}>
              indirect prompt-injection exfiltration
            </span>
            .
          </p>
        </div>

        {/* Bottom 5-server strip + Warning callout */}
        <div style={{ opacity: problemOpacity }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 18 }}>
            {SERVERS.map((srv, idx) => (
              <PanelCard
                key={srv.name}
                delay={58 + idx * 7}
                style={{ padding: '22px 24px' }}
                borderColor={`${srv.color}44`}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 12,
                  }}
                >
                  <span style={{ fontFamily: FONTS.mono, fontSize: 22, fontWeight: 700 }}>
                    {srv.name}
                  </span>
                  <span
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 18,
                      color: COLORS.textMuted,
                    }}
                  >
                    {srv.tools} tools
                  </span>
                </div>
                <TagPill label={srv.tag} color={srv.color} />
              </PanelCard>
            ))}
          </div>

          <div
            style={{
              marginTop: 22,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '18px 28px',
              borderRadius: 14,
              backgroundColor: COLORS.emeraldDim,
              border: `1px solid ${COLORS.emerald}55`,
            }}
          >
            <span style={{ fontSize: 22, fontWeight: 700, color: COLORS.emerald }}>
              mcpgate collapses 80 tools into 4 meta-tools + QuickJS-NG Wasm + Runtime Taint
              Firewall
            </span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 20, color: COLORS.textPrimary }}>
              4 steps to set up →
            </span>
          </div>
        </div>
      </div>
    </TelemetryBackdrop>
  );
}
