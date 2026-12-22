import { interpolate, useCurrentFrame } from 'remotion';
import {
  PanelCard,
  StepHeader,
  TagPill,
  TelemetryBackdrop,
  TerminalWindow,
  TypedCommand,
} from '../components/Primitives';
import { COLORS, FONTS } from '../theme';

const DOCTOR_LINES: Array<{ at: number; text: string; color?: string; bold?: boolean }> = [
  {
    at: 36,
    text: 'Scanning local MCP configs (.mcp.json, ~/.cursor/mcp.json)...',
    color: COLORS.textMuted,
  },
  { at: 48, text: 'Connected 5 downstream servers · 80 tools indexed', color: COLORS.textPrimary },
  {
    at: 62,
    text: 'Upfront schema tax:  25,553 tokens/turn  →  1,462 with mcpgate (-94.3%)',
    color: COLORS.emerald,
    bold: true,
  },
  {
    at: 78,
    text: '[HIGH] Lethal Trifecta path detected across configured servers:',
    color: COLORS.crimson,
    bold: true,
  },
  {
    at: 90,
    text: '       playwright (untrustedInput) → postgres (sensitiveRead) → sendkit (externalSink)',
    color: COLORS.amber,
  },
  {
    at: 104,
    text: '[WARN] 1 plaintext API token found in raw env config — switch to ${env.KEY}',
    color: COLORS.amber,
  },
];

export function Scene2DoctorInstall() {
  const frame = useCurrentFrame();

  const installReveal = interpolate(frame, [132, 150], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <TelemetryBackdrop accent="amber">
      <StepHeader
        stepLabel="Step 1 · Audit & Install"
        title="X-Ray your MCP setup in 2 seconds — then install safely"
        subtitle="Run mcpgate doctor read-only to expose token waste and Lethal Trifecta risk, then migrate with automatic backups."
        badgeColor={COLORS.amber}
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 0.95fr', gap: 28, flex: 1 }}>
        {/* Left: Live terminal */}
        <TerminalWindow title="zsh — mcpgate doctor" delay={6} style={{ height: 670 }}>
          <TypedCommand command="bun run doctor" startFrame={10} charsPerFrame={1.2} />

          <div style={{ marginTop: 22, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {DOCTOR_LINES.map((line) => {
              const opacity = interpolate(frame, [line.at, line.at + 10], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              });
              return (
                <div
                  key={line.text}
                  style={{
                    opacity,
                    color: line.color ?? COLORS.textPrimary,
                    fontWeight: line.bold ? 700 : 400,
                    fontSize: 18,
                  }}
                >
                  {line.text}
                </div>
              );
            })}
          </div>

          <div style={{ marginTop: 34, opacity: installReveal }}>
            <TypedCommand
              command="mcpgate install --target .mcp.json"
              startFrame={138}
              charsPerFrame={1.5}
            />
            {frame > 175 && (
              <div style={{ marginTop: 14, fontSize: 18, color: COLORS.emerald }}>
                ✓ Backup saved → .mcpgate/backup/mcp.json.bak
                <br />✓ Migrated 5 servers → mcpgate.config.json
                <br />✓ Rewired .mcp.json → mcpgate start (undo anytime: mcpgate restore)
              </div>
            )}
          </div>
        </TerminalWindow>

        {/* Right: Generated config card */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
          <PanelCard
            delay={24}
            style={{ padding: '26px 28px' }}
            borderColor={`${COLORS.emerald}44`}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 16,
              }}
            >
              <span style={{ fontFamily: FONTS.mono, fontSize: 20, fontWeight: 700 }}>
                .mcp.json (rewired)
              </span>
              <TagPill label="REVERSIBLE" color={COLORS.emerald} />
            </div>
            <pre
              style={{
                margin: 0,
                fontFamily: FONTS.mono,
                fontSize: 17,
                lineHeight: 1.55,
                color: COLORS.textSecondary,
              }}
            >
              {`{
  "mcpServers": {
    "mcpgate": {
      "command": "bun",
      "args": ["run", "mcpgate", "start",
               "--config", "mcpgate.config.json"]
    }
  }
}`}
            </pre>
          </PanelCard>

          <PanelCard delay={128} style={{ padding: '26px 28px' }} borderColor={`${COLORS.cyan}44`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
              <span style={{ fontFamily: FONTS.mono, fontSize: 20, fontWeight: 700 }}>
                Lockfile Supply-Chain Guard
              </span>
              <TagPill label="SHA-256" color={COLORS.cyan} />
            </div>
            <div
              style={{
                fontFamily: FONTS.mono,
                fontSize: 18,
                color: COLORS.cyan,
                marginBottom: 10,
              }}
            >
              $ mcpgate lock approve
            </div>
            <p style={{ margin: 0, fontSize: 18, lineHeight: 1.48, color: COLORS.textSecondary }}>
              Hashes every downstream tool description & schema into{' '}
              <code style={{ color: COLORS.textPrimary }}>mcpgate.lock.json</code>. Silent
              post-install rug-pulls are quarantined automatically.
            </p>
          </PanelCard>
        </div>
      </div>
    </TelemetryBackdrop>
  );
}
