import { interpolate, useCurrentFrame } from 'remotion';
import {
  AnimatedCounter,
  PanelCard,
  StepHeader,
  TagPill,
  TelemetryBackdrop,
} from '../components/Primitives';
import { COLORS, FONTS } from '../theme';

const RAW_JSON_SAMPLE = `{
  "name": "list_regressions",
  "description": "List recently regressed Sentry issues...",
  "inputSchema": {
    "type": "object",
    "properties": {
      "project": { "type": "string", "description": "Sentry project slug." },
      "window_hours": { "type": "integer", "minimum": 1, "maximum": 168 },
      "request_id": { "type": "string", "description": "Optional trace id" },
      "include_metadata": { "type": "boolean", "default": false }
    },
    "required": ["project"]
  }
}
// ... × 80 tools dumped into EVERY Turn 1 system prompt`;

const COMPACT_DTS = `// discover({ query: "sentry regressions github commit", format: "ts" })
declare namespace mcp {
  namespace sentry {
    /** List regressed Sentry issues after a deploy */
    function list_regressions(args: {
      project: string;
      window_hours?: number;
    }): Promise<unknown>;

    function list_suspect_commits(args: {
      issue_id: string;
    }): Promise<unknown>;
  }
  namespace github {
    function get_commit(args: {
      owner: string; repo: string; ref: string;
    }): Promise<unknown>;
  }
}`;

export function Scene3Discovery() {
  const frame = useCurrentFrame();
  const barWidthRaw = interpolate(frame, [16, 48], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const barWidthGate = interpolate(frame, [38, 72], [0, 5.7], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <TelemetryBackdrop accent="cyan">
      <StepHeader
        stepLabel="Step 2 · Compact .d.ts Discovery"
        title="Discover tools on demand as concise TypeScript signatures"
        subtitle="SQLite FTS5 BM25 returns typed .d.ts declarations ready for Code Mode, while compiled Ajv validates every argument before dispatch."
        badgeColor={COLORS.cyan}
      />

      {/* Token comparison strip */}
      <PanelCard delay={6} style={{ padding: '22px 28px', marginBottom: 24 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <span
              style={{ width: 230, fontFamily: FONTS.mono, fontSize: 18, color: COLORS.textMuted }}
            >
              Raw MCP (80 tools)
            </span>
            <div
              style={{
                flex: 1,
                height: 22,
                backgroundColor: '#1a202a',
                borderRadius: 8,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${barWidthRaw}%`,
                  height: '100%',
                  background: `linear-gradient(90deg, ${COLORS.crimson}, #ff6b81)`,
                  borderRadius: 8,
                }}
              />
            </div>
            <span
              style={{
                width: 210,
                textAlign: 'right',
                fontSize: 22,
                fontWeight: 700,
                color: COLORS.crimson,
              }}
            >
              <AnimatedCounter
                from={0}
                to={25553}
                startFrame={16}
                durationFrames={32}
                suffix=" tok"
              />
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
            <span
              style={{
                width: 230,
                fontFamily: FONTS.mono,
                fontSize: 18,
                color: COLORS.emerald,
                fontWeight: 700,
              }}
            >
              mcpgate (4 meta + 1)
            </span>
            <div
              style={{
                flex: 1,
                height: 22,
                backgroundColor: '#1a202a',
                borderRadius: 8,
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${barWidthGate}%`,
                  height: '100%',
                  backgroundColor: COLORS.emerald,
                  borderRadius: 8,
                }}
              />
            </div>
            <span
              style={{
                width: 210,
                textAlign: 'right',
                fontSize: 22,
                fontWeight: 800,
                color: COLORS.emerald,
              }}
            >
              <AnimatedCounter
                from={25553}
                to={1462}
                startFrame={38}
                durationFrames={34}
                suffix=" tok (-94%)"
              />
            </span>
          </div>
        </div>
      </PanelCard>

      {/* Side-by-side schema vs .d.ts */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.1fr', gap: 26 }}>
        <PanelCard delay={18} borderColor={`${COLORS.crimson}44`} style={{ padding: '22px 26px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 19,
                color: COLORS.crimson,
                fontWeight: 700,
              }}
            >
              BEFORE · Raw JSON Schema Boilerplate
            </span>
            <TagPill label="NOISY" color={COLORS.crimson} />
          </div>
          <pre
            style={{
              margin: 0,
              fontFamily: FONTS.mono,
              fontSize: 16,
              lineHeight: 1.5,
              color: COLORS.textMuted,
              whiteSpace: 'pre-wrap',
            }}
          >
            {RAW_JSON_SAMPLE}
          </pre>
        </PanelCard>

        <PanelCard delay={36} borderColor={`${COLORS.emerald}66`} style={{ padding: '22px 26px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 19,
                color: COLORS.emerald,
                fontWeight: 700,
              }}
            >
              AFTER · mcpgate discover() → .d.ts
            </span>
            <TagPill label="AJV PRE-VALIDATED" color={COLORS.emerald} />
          </div>
          <pre
            style={{
              margin: 0,
              fontFamily: FONTS.mono,
              fontSize: 16.5,
              lineHeight: 1.48,
              color: COLORS.textPrimary,
              whiteSpace: 'pre-wrap',
            }}
          >
            {COMPACT_DTS}
          </pre>
        </PanelCard>
      </div>
    </TelemetryBackdrop>
  );
}
