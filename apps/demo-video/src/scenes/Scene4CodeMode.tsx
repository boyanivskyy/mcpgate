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
  PanelCard,
  StepHeader,
  TagPill,
  TelemetryBackdrop,
  TerminalWindow,
  VoiceCaption,
} from '../components/Primitives';
import { COLORS, FONTS } from '../theme';

const CODE_LINES = [
  "const reg = await mcp.sentry.list_regressions({ project: 'checkout' });",
  'const suspects = await mcp.sentry.list_suspect_commits({ issue_id: reg[0].id });',
  "const commit = await mcp.github.get_commit({ owner: 'acme', ref: suspects[0].sha });",
  'const pr = await mcp.github.get_pull_request({ pull_number: commit.pr });',
  'return { issue: reg[0].id, author: commit.author, pr: pr.number, status: pr.state };',
];

const SUBCALLS = [
  { at: 72, label: 'sentry.list_regressions', kept: '1,180 tok in Wasm', ms: '0.6 ms' },
  { at: 118, label: 'sentry.list_suspect_commits', kept: '640 tok in Wasm', ms: '0.5 ms' },
  { at: 164, label: 'github.get_commit', kept: '1,420 tok in Wasm', ms: '0.7 ms' },
  { at: 210, label: 'github.get_pull_request', kept: '1,979 tok in Wasm', ms: '0.8 ms' },
];

export function Scene4CodeMode() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const handleSpring = spring({
    frame: Math.max(0, frame - 295),
    fps,
    config: { damping: 15, stiffness: 170 },
  });
  const kpiSpring = spring({
    frame: Math.max(0, frame - 395),
    fps,
    config: { damping: 14, stiffness: 180 },
  });

  // Animated traveling pulse along Wasm circuit
  const packetX = (frame * 8) % 100;

  return (
    <TelemetryBackdrop accent="emerald">
      <Audio src={staticFile('audio/scene4.wav')} volume={1} />
      <Sequence from={295} durationInFrames={30}>
        <Audio src={staticFile('audio/sfx-chime.wav')} volume={0.55} />
      </Sequence>
      <Sequence from={395} durationInFrames={40}>
        <Audio src={staticFile('audio/sfx-shield.wav')} volume={0.58} />
      </Sequence>

      <StepHeader
        stepLabel="03 · QuickJS-NG Wasm Code Mode"
        title="Run multi-step tool joins in ONE sandboxed turn"
        subtitle="Intermediate payloads stay inside a zero-authority WebAssembly isolate — giant logs offload to SQLite @handles with secrets scrubbed."
        badgeColor={COLORS.emerald}
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 28, flex: 1 }}>
        {/* Left: run_code Sandbox */}
        <TerminalWindow
          title="run_code() — QuickJS-NG WebAssembly Isolate"
          delay={8}
          borderColor={`${COLORS.emerald}66`}
          glowColor={`${COLORS.emerald}1e`}
          style={{ height: 600 }}
        >
          <div style={{ display: 'flex', gap: 10, marginBottom: 20, flexWrap: 'wrap' }}>
            <TagPill label="32 MB HEAP CAP" color={COLORS.cyan} />
            <TagPill label="CPU GAS LIMIT" color={COLORS.amber} />
            <TagPill label="NO DISK · NO NET" color={COLORS.emerald} />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 13 }}>
            {CODE_LINES.map((line, idx) => {
              const appearAt = 24 + idx * 24;
              const opacity = interpolate(frame, [appearAt, appearAt + 12], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              });
              return (
                <div
                  key={line}
                  style={{
                    opacity,
                    display: 'flex',
                    gap: 14,
                    fontSize: 16.5,
                    lineHeight: 1.48,
                  }}
                >
                  <span style={{ color: COLORS.textMuted, minWidth: 22 }}>{idx + 1}</span>
                  <span
                    style={{
                      color: idx === CODE_LINES.length - 1 ? COLORS.emerald : COLORS.textPrimary,
                      fontWeight: idx === CODE_LINES.length - 1 ? 700 : 500,
                    }}
                  >
                    {line}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Animated Wasm Execution Pulse Bar */}
          <div
            style={{
              marginTop: 24,
              height: 6,
              borderRadius: 3,
              backgroundColor: '#131a24',
              overflow: 'hidden',
              position: 'relative',
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: `${packetX - 20}%`,
                width: '28%',
                height: '100%',
                background: `linear-gradient(90deg, transparent, ${COLORS.emerald}, ${COLORS.cyan}, transparent)`,
              }}
            />
          </div>

          {/* Compact Final Return Box */}
          <div
            style={{
              marginTop: 24,
              opacity: interpolate(frame, [240, 260], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              }),
              padding: '18px 22px',
              borderRadius: 14,
              backgroundColor: COLORS.emeraldDim,
              border: `1.5px solid ${COLORS.emerald}`,
              boxShadow: `0 0 28px ${COLORS.emerald}2a`,
            }}
          >
            <div style={{ fontSize: 15, color: COLORS.emerald, fontWeight: 800, marginBottom: 6 }}>
              RETURNED TO LLM CONTEXT · ONLY 42 TOKENS (1 TURN):
            </div>
            <div style={{ fontSize: 17.5, color: COLORS.textPrimary, fontWeight: 600 }}>
              {`{ "issue": "SEN-1000", "author": "alice", "pr": 42, "status": "APPROVED" }`}
            </div>
          </div>
        </TerminalWindow>

        {/* Right: Sub-Call Waterfall + @handle Offload Funnel */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          <PanelCard delay={24} style={{ padding: '22px 26px' }} borderColor={`${COLORS.cyan}55`}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 16,
              }}
            >
              <span style={{ fontFamily: FONTS.mono, fontSize: 19, fontWeight: 800 }}>
                4 Sub-Calls Inside Isolate
              </span>
              <TagPill label="p95: 2.95 ms" color={COLORS.emerald} />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
              {SUBCALLS.map((call) => {
                const progress = interpolate(frame, [call.at, call.at + 16], [0, 1], {
                  extrapolateLeft: 'clamp',
                  extrapolateRight: 'clamp',
                });
                return (
                  <div
                    key={call.label}
                    style={{
                      opacity: progress,
                      transform: `translateX(${interpolate(progress, [0, 1], [18, 0])}px)`,
                      padding: '12px 16px',
                      borderRadius: 12,
                      backgroundColor: '#0a0e14',
                      border: `1px solid ${COLORS.borderStrong}`,
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <div>
                      <div
                        style={{
                          fontFamily: FONTS.mono,
                          fontSize: 17,
                          fontWeight: 800,
                          color: COLORS.cyan,
                        }}
                      >
                        {call.label}
                      </div>
                      <div
                        style={{ fontFamily: FONTS.mono, fontSize: 14, color: COLORS.textMuted }}
                      >
                        {call.kept} · never sent to LLM
                      </div>
                    </div>
                    <span
                      style={{
                        fontFamily: FONTS.mono,
                        fontSize: 16,
                        fontWeight: 800,
                        color: COLORS.emerald,
                      }}
                    >
                      ✓ {call.ms}
                    </span>
                  </div>
                );
              })}
            </div>
          </PanelCard>

          {/* @handle Offloading + Secret Redaction Card */}
          <div
            style={{
              opacity: interpolate(frame, [295, 315], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              }),
              transform: `scale(${interpolate(handleSpring, [0, 1], [0.94, 1])})`,
              padding: '20px 26px',
              borderRadius: 18,
              background:
                'linear-gradient(135deg, rgba(56, 189, 248, 0.14), rgba(14, 19, 26, 0.98))',
              border: `1.5px solid ${COLORS.cyan}`,
              boxShadow: `0 0 32px ${COLORS.cyan}26`,
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 10,
              }}
            >
              <span
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 18,
                  fontWeight: 800,
                  color: COLORS.cyan,
                }}
              >
                SQLite @handle + Secret Redactor
              </span>
              <TagPill label="-98.8% LOG SIZE" color={COLORS.emerald} />
            </div>
            <div style={{ fontFamily: FONTS.mono, fontSize: 17, color: COLORS.textPrimary }}>
              <span style={{ color: COLORS.crimson, textDecoration: 'line-through' }}>
                21,602 tok log
              </span>{' '}
              →{' '}
              <span style={{ color: COLORS.emerald, fontWeight: 800 }}>@handle_e7a7 (261 tok)</span>
            </div>
            <div
              style={{ fontFamily: FONTS.mono, fontSize: 15, color: COLORS.amber, marginTop: 6 }}
            >
              API keys auto-scrubbed → [REDACTED:AWS_ACCESS_KEY]
            </div>
          </div>

          {/* Hero Runtime Stat */}
          <div
            style={{
              opacity: interpolate(frame, [395, 412], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              }),
              transform: `scale(${interpolate(kpiSpring, [0, 1], [0.9, 1])})`,
              padding: '18px 26px',
              borderRadius: 18,
              backgroundColor: COLORS.emeraldDim,
              border: `2px solid ${COLORS.emerald}`,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 34,
                fontWeight: 950,
                color: COLORS.emerald,
              }}
            >
              1 TURN · -80.1%
            </span>
            <span style={{ fontFamily: FONTS.mono, fontSize: 18, color: COLORS.textPrimary }}>
              RUNTIME TOKENS SAVED
            </span>
          </div>
        </div>
      </div>

      <VoiceCaption
        cues={[
          {
            start: 6,
            end: 215,
            text: 'Multi-step joins run inside a zero-authority QuickJS-NG Wasm sandbox.',
            highlight: 'QuickJS-NG Wasm sandbox',
            color: COLORS.emerald,
          },
          {
            start: 220,
            end: 385,
            text: 'Oversized logs offload to SQLite @handles — with leaked secrets auto-scrubbed.',
            highlight: 'SQLite @handles',
            color: COLORS.cyan,
          },
          {
            start: 390,
            end: 492,
            text: 'One turn. 80.1% fewer runtime tokens.',
            highlight: '80.1% fewer runtime tokens',
            color: COLORS.emerald,
          },
        ]}
      />
    </TelemetryBackdrop>
  );
}
