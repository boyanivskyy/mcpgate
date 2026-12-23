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
  AnimatedCounter,
  PanelCard,
  TagPill,
  TelemetryBackdrop,
  ToolwardShieldIcon,
  VoiceCaption,
} from '../components/Primitives';
import { COLORS, FONTS } from '../theme';

const SERVERS = [
  { name: 'github', tools: 20, tokens: '6,820 tok', risk: 'untrustedInput', color: COLORS.amber },
  { name: 'postgres', tools: 16, tokens: '5,140 tok', risk: 'sensitiveRead', color: COLORS.cyan },
  {
    name: 'playwright',
    tools: 16,
    tokens: '5,490 tok',
    risk: 'untrustedInput',
    color: COLORS.amber,
  },
  { name: 'sentry', tools: 16, tokens: '4,620 tok', risk: 'telemetry', color: COLORS.violet },
  { name: 'sendkit', tools: 12, tokens: '3,483 tok', risk: 'externalSink', color: COLORS.crimson },
];

const META_TOOLS = [
  { name: 'discover', desc: 'Compact .d.ts signatures' },
  { name: 'run_code', desc: 'QuickJS-NG Wasm sandbox' },
  { name: 'call_tool', desc: 'Ajv-validated dispatch' },
  { name: 'inspect_handle', desc: 'SQLite @handle slices' },
];

export function Scene1Intro() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  // Phase A (0..465): The Context Bomb & Prompt-Injection Exposure
  // Phase B (465..575): "So I built toolward." — Dramatic Emerald Shield Slam Takeover
  const revealStart = 465;
  const inReveal = frame >= revealStart;

  const chaosOpacity = interpolate(frame, [revealStart - 16, revealStart], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const chaosScale = interpolate(frame, [revealStart - 16, revealStart], [1, 0.92], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const gaugePct = interpolate(frame, [12, 115], [4, 96], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const dangerPulse = 0.72 + 0.28 * Math.sin(frame / 5);

  const shieldSpring = spring({
    frame: Math.max(0, frame - revealStart),
    fps,
    config: { damping: 13, stiffness: 180 },
  });
  const shieldScale = interpolate(shieldSpring, [0, 1], [1.65, 1]);
  const shieldOpacity = interpolate(frame, [revealStart, revealStart + 10], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const ringRadius = interpolate(frame, [revealStart, revealStart + 50], [90, 520], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const ringOpacity = interpolate(frame, [revealStart, revealStart + 50], [0.75, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <TelemetryBackdrop accent={inReveal ? 'emerald' : 'crimson'}>
      {/* Charismatic neural voiceover */}
      <Audio src={staticFile('audio/scene1.wav')} volume={1} />
      {/* Shield slam SFX right on "Meet toolward." */}
      <Sequence from={revealStart} durationInFrames={45}>
        <Audio src={staticFile('audio/sfx-shield.wav')} volume={0.78} />
      </Sequence>

      {/* PHASE A: THE CONTEXT BOMB */}
      {frame < revealStart + 4 && (
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            height: '100%',
            opacity: chaosOpacity,
            transform: `scale(${chaosScale})`,
          }}
        >
          {/* Top Warning Ticker */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <TagPill label="BEFORE TOOLWARD · RAW MCP BLOAT" color={COLORS.crimson} size="lg" />
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  backgroundColor: COLORS.crimson,
                  boxShadow: `0 0 16px ${COLORS.crimson}`,
                  opacity: dangerPulse,
                }}
              />
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 19,
                  fontWeight: 700,
                  color: COLORS.crimson,
                }}
              >
                TURN 0 SYSTEM PROMPT OVERFLOW
              </span>
            </div>
          </div>

          {/* Giant Kinetic Hero Counter */}
          <div>
            <div
              style={{
                fontSize: 96,
                fontWeight: 950,
                letterSpacing: '-0.045em',
                lineHeight: 0.98,
              }}
            >
              <span
                style={{
                  color: COLORS.crimson,
                  textShadow: `0 0 42px ${COLORS.crimson}55`,
                }}
              >
                <AnimatedCounter from={0} to={25553} startFrame={8} durationFrames={68} />
              </span>{' '}
              <span style={{ color: COLORS.textPrimary }}>tokens burned</span>
              <br />
              <span style={{ color: COLORS.textSecondary, fontSize: 66 }}>
                before you even ask Turn 1.
              </span>
            </div>

            {/* Live Filling Context Window Bar */}
            <div style={{ marginTop: 34 }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontFamily: FONTS.mono,
                  fontSize: 18,
                  marginBottom: 10,
                }}
              >
                <span style={{ color: COLORS.textSecondary, fontWeight: 700 }}>
                  UPFRONT MCP TOOL SCHEMAS INJECTED EVERY TURN (80 TOOLS)
                </span>
                <span style={{ color: COLORS.crimson, fontWeight: 800 }}>
                  {Math.round(gaugePct)}% WASTED CONTEXT
                </span>
              </div>
              <div
                style={{
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: '#121721',
                  border: `1.5px solid ${COLORS.crimson}55`,
                  overflow: 'hidden',
                  padding: 3,
                }}
              >
                <div
                  style={{
                    width: `${gaugePct}%`,
                    height: '100%',
                    borderRadius: 10,
                    background: `linear-gradient(90deg, ${COLORS.amber}, ${COLORS.crimson})`,
                    boxShadow: `0 0 28px ${COLORS.crimson}88`,
                  }}
                />
              </div>
            </div>
          </div>

          {/* 5 MCP Servers + Prompt Injection Alert */}
          <div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 18 }}>
              {SERVERS.map((srv, idx) => (
                <PanelCard
                  key={srv.name}
                  delay={86 + idx * 10}
                  borderColor={`${srv.color}66`}
                  style={{ padding: '20px 22px' }}
                >
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 8,
                    }}
                  >
                    <span style={{ fontFamily: FONTS.mono, fontSize: 22, fontWeight: 800 }}>
                      {srv.name}
                    </span>
                    <span
                      style={{
                        fontFamily: FONTS.mono,
                        fontSize: 16,
                        color: COLORS.crimson,
                        fontWeight: 700,
                      }}
                    >
                      {srv.tokens}
                    </span>
                  </div>
                  <div
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 15,
                      color: COLORS.textMuted,
                      marginBottom: 12,
                    }}
                  >
                    {srv.tools} JSON schemas
                  </div>
                  <TagPill label={srv.risk} color={srv.color} />
                </PanelCard>
              ))}
            </div>

            {frame > 195 && (
              <div
                style={{
                  marginTop: 22,
                  padding: '18px 28px',
                  borderRadius: 16,
                  backgroundColor: 'rgba(255, 59, 92, 0.14)',
                  border: `1.5px solid ${COLORS.crimson}`,
                  boxShadow: `0 0 32px rgba(255, 59, 92, ${0.28 * dangerPulse})`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                }}
              >
                <span
                  style={{
                    fontFamily: FONTS.mono,
                    fontSize: 22,
                    fontWeight: 800,
                    color: COLORS.crimson,
                  }}
                >
                  ⚠ PROMPT-INJECTION EXFILTRATION EXPOSURE: untrustedInput × sensitiveRead →
                  externalSink
                </span>
                <TagPill label="NO RUNTIME FIREWALL" color={COLORS.crimson} />
              </div>
            )}
          </div>
        </div>
      )}

      {/* PHASE B: DRAMATIC "MEET TOOLWARD" SHIELD SLAM */}
      {inReveal && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            opacity: shieldOpacity,
          }}
        >
          {/* Expanding emerald shockwave ring */}
          <div
            style={{
              position: 'absolute',
              width: ringRadius * 2,
              height: ringRadius * 2,
              borderRadius: '50%',
              border: `3px solid ${COLORS.emerald}`,
              opacity: ringOpacity,
              boxShadow: `0 0 60px ${COLORS.emerald}`,
            }}
          />

          <div
            style={{
              transform: `scale(${shieldScale})`,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 24,
            }}
          >
            <ToolwardShieldIcon size={126} color={COLORS.emerald} pulse />

            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 94,
                  fontWeight: 950,
                  letterSpacing: '-0.04em',
                  color: COLORS.textPrimary,
                  textShadow: `0 0 48px ${COLORS.emerald}44`,
                }}
              >
                toolward
              </span>
              <TagPill label="v1.0.0 ON NPM" color={COLORS.emerald} size="lg" />
            </div>

            <div
              style={{
                fontSize: 30,
                fontWeight: 700,
                color: COLORS.textSecondary,
                textAlign: 'center',
              }}
            >
              Wasm Code-Mode MCP Gateway &amp; Runtime Lethal Trifecta Firewall
            </div>

            <div style={{ display: 'flex', gap: 18, marginTop: 14 }}>
              {META_TOOLS.map((tool, i) => (
                <PanelCard
                  key={tool.name}
                  delay={revealStart + 12 + i * 6}
                  borderColor={`${COLORS.emerald}66`}
                  glowColor={`${COLORS.emerald}22`}
                  style={{ padding: '16px 24px', textAlign: 'center' }}
                >
                  <div
                    style={{
                      fontFamily: FONTS.mono,
                      fontSize: 22,
                      fontWeight: 800,
                      color: COLORS.emerald,
                    }}
                  >
                    {tool.name}
                  </div>
                  <div style={{ fontSize: 16, color: COLORS.textSecondary, marginTop: 4 }}>
                    {tool.desc}
                  </div>
                </PanelCard>
              ))}
            </div>
          </div>
        </div>
      )}

      <VoiceCaption
        cues={[
          {
            start: 6,
            end: 210,
            text: "Here's a wild stat: your AI agent burns 25,553 tokens before Turn 1.",
            highlight: '25,553 tokens',
            color: COLORS.crimson,
          },
          {
            start: 215,
            end: 455,
            text: 'Raw MCP schemas flood every prompt — exposing you to prompt-injection attacks.',
            highlight: 'prompt-injection attacks',
            color: COLORS.amber,
          },
          {
            start: 465,
            end: 568,
            text: 'So I built toolward 1.0 — zero-Docker Wasm Gateway & Runtime Firewall.',
            highlight: 'toolward 1.0',
            color: COLORS.emerald,
          },
        ]}
      />
    </TelemetryBackdrop>
  );
}
