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
    at: 285,
    color: COLORS.emerald,
  },
  { name: 'Claude Code', detail: '~/.claude.json + Bash/CLI Hooks', at: 315, color: COLORS.cyan },
  { name: 'Cursor', detail: '~/.cursor/mcp.json + Backups', at: 345, color: COLORS.violet },
  { name: 'Codex CLI', detail: '~/.codex/config.toml Protected', at: 375, color: COLORS.amber },
  { name: 'ChatGPT', detail: 'Bearer-Auth Remote /mcp Connector', at: 405, color: COLORS.emerald },
];

export function Scene2DoctorInstall() {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const undoSpring = spring({
    frame: Math.max(0, frame - 460),
    fps,
    config: { damping: 14, stiffness: 170 },
  });

  return (
    <TelemetryBackdrop accent="cyan">
      <Audio src={staticFile('audio/scene2.wav')} volume={1} />
      <Sequence from={285} durationInFrames={30}>
        <Audio src={staticFile('audio/sfx-chime.wav')} volume={0.5} />
      </Sequence>
      <Sequence from={460} durationInFrames={30}>
        <Audio src={staticFile('audio/sfx-chime.wav')} volume={0.58} />
      </Sequence>

      <StepHeader
        stepLabel="01 · 30-Second Setup"
        title="Install with bun, npm, pnpm, or yarn. One setup."
        subtitle="Zero Docker and zero YAML boilerplate. Reversible backups are saved automatically — undo anytime."
        badgeColor={COLORS.cyan}
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 32, flex: 1 }}>
        {/* Left: Package manager switcher + setup terminal */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <PackageManagerSwitcher startFrame={55} cycleFrames={42} size="md" />

          <TerminalWindow
            title="zsh — toolward setup"
            delay={12}
            borderColor={`${COLORS.emerald}66`}
            glowColor={`${COLORS.emerald}1f`}
            style={{ height: 472 }}
          >
            <TypedCommand
              command="toolward setup"
              startFrame={165}
              charsPerFrame={1.1}
              fontSize={26}
            />

            {frame > 195 && (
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
                  ✓ Live Telemetry Dashboard:{' '}
                  <span style={{ color: COLORS.textPrimary }}>toolward ui</span>
                </div>
              </div>
            )}

            {frame > 455 && (
              <div
                style={{
                  marginTop: 28,
                  padding: '16px 20px',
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
                  <div style={{ fontSize: 14, color: COLORS.emerald, fontWeight: 800 }}>
                    ZERO LOCK-IN · RESTORE EVERY BACKUP IN 1 SECOND
                  </div>
                  <div
                    style={{
                      fontSize: 22,
                      color: COLORS.textPrimary,
                      fontWeight: 800,
                      marginTop: 4,
                    }}
                  >
                    $ toolward undo
                  </div>
                </div>
                <TagPill label="100% REVERSIBLE" color={COLORS.emerald} size="lg" />
              </div>
            )}
          </TerminalWindow>
        </div>

        {/* Right: 5 Harnesses Lighting Up Live */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 15 }}>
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

      <VoiceCaption
        cues={[
          {
            start: 6,
            end: 255,
            text: 'Install globally with bun, npm, pnpm, or yarn — then run toolward setup.',
            highlight: 'bun, npm, pnpm, or yarn',
            color: COLORS.emerald,
          },
          {
            start: 260,
            end: 450,
            text: 'Shields Antigravity, Claude Code, Cursor, Codex & ChatGPT in 30 seconds.',
            highlight: '30 seconds',
            color: COLORS.cyan,
          },
          {
            start: 455,
            end: 578,
            text: 'Want to turn it off? One command restores everything: toolward undo.',
            highlight: 'toolward undo',
            color: COLORS.emerald,
          },
        ]}
      />
    </TelemetryBackdrop>
  );
}
