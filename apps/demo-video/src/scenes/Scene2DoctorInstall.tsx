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
  StepHeader,
  TagPill,
  TelemetryBackdrop,
  TerminalWindow,
  TypedCommand,
  VoiceCaption,
} from '../components/Primitives';
import { COLORS, FONTS } from '../theme';

const HARNESSES = [
  {
    name: 'Antigravity',
    detail: 'Native Plugin + PreToolUse Hooks',
    at: 185,
    color: COLORS.emerald,
  },
  { name: 'Claude Code', detail: '~/.claude.json + Bash/CLI Hooks', at: 210, color: COLORS.cyan },
  { name: 'Cursor', detail: '~/.cursor/mcp.json + Backups', at: 235, color: COLORS.violet },
  { name: 'Codex CLI', detail: '~/.codex/config.toml Protected', at: 260, color: COLORS.amber },
  { name: 'ChatGPT', detail: 'Bearer-Auth Remote /mcp Connector', at: 285, color: COLORS.emerald },
];

export function Scene2DoctorInstall() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const undoSpring = spring({
    frame: Math.max(0, frame - 320),
    fps,
    config: { damping: 14, stiffness: 170 },
  });

  return (
    <TelemetryBackdrop accent="cyan">
      <Audio src={staticFile('audio/scene2.wav')} volume={1} />
      <Sequence from={185} durationInFrames={30}>
        <Audio src={staticFile('audio/sfx-chime.wav')} volume={0.55} />
      </Sequence>
      <Sequence from={320} durationInFrames={30}>
        <Audio src={staticFile('audio/sfx-chime.wav')} volume={0.62} />
      </Sequence>

      <StepHeader
        stepLabel="01 · 30-Second Setup"
        title="Zero Docker. One command protects every AI harness."
        subtitle="Install directly from npm. Reversible backups are created automatically — undo anytime with a single command."
        badgeColor={COLORS.cyan}
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 32, flex: 1 }}>
        {/* Left: Huge crisp spotlight terminal */}
        <TerminalWindow
          title="zsh — npm install & 1-command setup"
          delay={6}
          borderColor={`${COLORS.emerald}66`}
          glowColor={`${COLORS.emerald}1f`}
          style={{ height: 600 }}
        >
          <div style={{ display: 'flex', gap: 10, marginBottom: 24 }}>
            <TagPill label="NO DOCKER" color={COLORS.emerald} />
            <TagPill label="NO YAML" color={COLORS.cyan} />
            <TagPill label="BUN >= 1.3" color={COLORS.amber} />
          </div>

          <TypedCommand
            command="bun add -g toolward"
            startFrame={45}
            charsPerFrame={1.1}
            fontSize={27}
          />

          {frame > 78 && (
            <div style={{ marginTop: 12, fontSize: 19, color: COLORS.emerald, fontWeight: 600 }}>
              ✓ installed toolward@1.0.0 from registry.npmjs.org (0.51 MB)
            </div>
          )}

          {frame > 98 && (
            <div style={{ marginTop: 28 }}>
              <TypedCommand
                command="toolward setup"
                startFrame={102}
                charsPerFrame={1.1}
                fontSize={27}
              />
            </div>
          )}

          {frame > 132 && (
            <div
              style={{
                marginTop: 18,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
                fontSize: 19,
                lineHeight: 1.45,
              }}
            >
              <div style={{ color: COLORS.textSecondary }}>
                Scanning local AI harnesses &amp; MCP/plugin configs...
              </div>
              <div style={{ color: COLORS.emerald }}>✓ Backups saved → ~/.toolward/backups/</div>
              <div style={{ color: COLORS.emerald }}>
                ✓ Installed native plugin + PreToolUse firewall hooks
              </div>
              <div style={{ color: COLORS.cyan }}>
                ✓ Live FinOps &amp; HITL Dashboard ready:{' '}
                <span style={{ color: COLORS.textPrimary }}>toolward ui</span>
              </div>
            </div>
          )}

          {/* Everyday 4-command quick reference strip inside terminal */}
          {frame > 315 && (
            <div
              style={{
                marginTop: 32,
                padding: '18px 22px',
                borderRadius: 14,
                backgroundColor: COLORS.emeraldDim,
                border: `1.5px solid ${COLORS.emerald}`,
                transform: `scale(${interpolate(undoSpring, [0, 1], [0.9, 1])})`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <div>
                <div style={{ fontSize: 15, color: COLORS.emerald, fontWeight: 800 }}>
                  ZERO LOCK-IN · RESTORE EVERY BACKUP IN 1 SECOND
                </div>
                <div
                  style={{ fontSize: 23, color: COLORS.textPrimary, fontWeight: 800, marginTop: 4 }}
                >
                  $ toolward undo
                </div>
              </div>
              <TagPill label="100% REVERSIBLE" color={COLORS.emerald} size="lg" />
            </div>
          )}
        </TerminalWindow>

        {/* Right: 5 Harnesses Lighting Up Live */}
        <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {HARNESSES.map((h) => {
              const active = frame >= h.at;
              const pop = spring({
                frame: Math.max(0, frame - h.at),
                fps,
                config: { damping: 15, stiffness: 180 },
              });
              const scale = active ? interpolate(pop, [0, 1], [0.95, 1]) : 0.98;
              return (
                <div
                  key={h.name}
                  style={{
                    padding: '20px 26px',
                    borderRadius: 18,
                    background: active
                      ? `linear-gradient(135deg, ${h.color}1e, rgba(14, 19, 26, 0.96))`
                      : 'rgba(14, 19, 26, 0.72)',
                    border: `1.5px solid ${active ? h.color : COLORS.border}`,
                    boxShadow: active ? `0 12px 34px ${h.color}28` : 'none',
                    transform: `scale(${scale})`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    opacity: active ? 1 : 0.42,
                  }}
                >
                  <div>
                    <div
                      style={{
                        fontFamily: FONTS.sans,
                        fontSize: 25,
                        fontWeight: 800,
                        color: active ? COLORS.textPrimary : COLORS.textMuted,
                      }}
                    >
                      {h.name}
                    </div>
                    <div
                      style={{
                        fontFamily: FONTS.mono,
                        fontSize: 16,
                        color: active ? COLORS.textSecondary : COLORS.textMuted,
                        marginTop: 4,
                      }}
                    >
                      {h.detail}
                    </div>
                  </div>
                  <TagPill
                    label={active ? '✓ SHIELDED' : 'WAITING'}
                    color={active ? h.color : COLORS.textMuted}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <VoiceCaption
        cues={[
          {
            start: 6,
            end: 145,
            text: 'Zero Docker. Run bun add -g toolward && toolward setup.',
            highlight: 'toolward setup',
            color: COLORS.emerald,
          },
          {
            start: 150,
            end: 310,
            text: 'Protects Antigravity, Claude Code, Cursor, Codex & ChatGPT in 30 seconds.',
            highlight: '30 seconds',
            color: COLORS.cyan,
          },
          {
            start: 315,
            end: 405,
            text: 'Want to turn it off? One command restores everything: toolward undo.',
            highlight: 'toolward undo',
            color: COLORS.emerald,
          },
        ]}
      />
    </TelemetryBackdrop>
  );
}
