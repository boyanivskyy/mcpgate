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
  StepHeader,
  TagPill,
  TelemetryBackdrop,
  VoiceCaption,
} from '../components/Primitives';
import { COLORS, FONTS } from '../theme';

const RAW_JSON_SAMPLE = `{
  "name": "list_regressions",
  "description": "List recently regressed Sentry issues with full stack metadata...",
  "inputSchema": {
    "type": "object",
    "properties": {
      "project": { "type": "string", "description": "Sentry project slug" },
      "window_hours": { "type": "integer", "minimum": 1, "maximum": 168 },
      "include_metadata": { "type": "boolean", "default": false }
    },
    "required": ["project"]
  }
}
// ... repeated × 80 tools on EVERY SINGLE TURN`;

const COMPACT_DTS = `// discover({ query: "sentry regressions github commit" })
declare namespace mcp {
  namespace sentry {
    /** List regressed Sentry issues */
    function list_regressions(args: {
      project: string; window_hours?: number;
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
  const { fps } = useVideoConfig();

  const barWidthRaw = interpolate(frame, [16, 62], [0, 100], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const barWidthGate = interpolate(frame, [72, 130], [100, 5.7], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const statSpring = spring({
    frame: Math.max(0, frame - 350),
    fps,
    config: { damping: 14, stiffness: 170 },
  });

  return (
    <TelemetryBackdrop accent="emerald">
      <Audio src={staticFile('audio/scene3.wav')} volume={1} />
      <Sequence from={350} durationInFrames={30}>
        <Audio src={staticFile('audio/sfx-chime.wav')} volume={0.58} />
      </Sequence>

      <StepHeader
        stepLabel="02 · Compact .d.ts Discovery"
        title="Collapse 80 schemas into 4 smart meta-tools"
        subtitle="SQLite WAL + FTS5 indexes every tool locally and serves crisp TypeScript signatures only when the agent needs them."
        badgeColor={COLORS.emerald}
      />

      {/* Dramatic Animated Token Compression Bar */}
      <PanelCard
        delay={8}
        borderColor={`${COLORS.emerald}55`}
        glowColor={`${COLORS.emerald}1a`}
        style={{ padding: '24px 30px', marginBottom: 24 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              <span
                style={{
                  width: 220,
                  fontFamily: FONTS.mono,
                  fontSize: 19,
                  color: COLORS.textMuted,
                }}
              >
                Raw MCP (80 tools)
              </span>
              <div
                style={{
                  flex: 1,
                  height: 24,
                  backgroundColor: '#131922',
                  borderRadius: 10,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${barWidthRaw}%`,
                    height: '100%',
                    background: `linear-gradient(90deg, ${COLORS.amber}, ${COLORS.crimson})`,
                    borderRadius: 10,
                  }}
                />
              </div>
              <span
                style={{
                  width: 170,
                  textAlign: 'right',
                  fontSize: 24,
                  fontWeight: 800,
                  color: COLORS.crimson,
                }}
              >
                <AnimatedCounter
                  from={0}
                  to={25553}
                  startFrame={16}
                  durationFrames={46}
                  suffix=" tok"
                />
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
              <span
                style={{
                  width: 220,
                  fontFamily: FONTS.mono,
                  fontSize: 19,
                  color: COLORS.emerald,
                  fontWeight: 800,
                }}
              >
                toolward (4 meta)
              </span>
              <div
                style={{
                  flex: 1,
                  height: 24,
                  backgroundColor: '#131922',
                  borderRadius: 10,
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${barWidthGate}%`,
                    height: '100%',
                    backgroundColor: COLORS.emerald,
                    boxShadow: `0 0 22px ${COLORS.emerald}`,
                    borderRadius: 10,
                  }}
                />
              </div>
              <span
                style={{
                  width: 170,
                  textAlign: 'right',
                  fontSize: 24,
                  fontWeight: 900,
                  color: COLORS.emerald,
                }}
              >
                <AnimatedCounter
                  from={25553}
                  to={1462}
                  startFrame={72}
                  durationFrames={58}
                  suffix=" tok"
                />
              </span>
            </div>
          </div>

          {/* Big Hero -94.3% Badge */}
          <div
            style={{
              padding: '18px 26px',
              borderRadius: 18,
              backgroundColor: COLORS.emeraldDim,
              border: `2px solid ${COLORS.emerald}`,
              boxShadow: `0 0 36px ${COLORS.emerald}44`,
              textAlign: 'center',
              transform: `scale(${frame >= 350 ? interpolate(statSpring, [0, 1], [0.82, 1]) : 0.92})`,
              opacity: interpolate(frame, [105, 130], [0, 1], {
                extrapolateLeft: 'clamp',
                extrapolateRight: 'clamp',
              }),
            }}
          >
            <div
              style={{
                fontFamily: FONTS.mono,
                fontSize: 48,
                fontWeight: 950,
                color: COLORS.emerald,
                lineHeight: 1,
              }}
            >
              -94.3%
            </div>
            <div
              style={{
                fontFamily: FONTS.mono,
                fontSize: 14,
                fontWeight: 700,
                color: COLORS.textPrimary,
                marginTop: 6,
              }}
            >
              UPFRONT BLOAT
            </div>
          </div>
        </div>
      </PanelCard>

      {/* Side-by-side Transformation */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 90px 1.12fr',
          gap: 16,
          alignItems: 'stretch',
          flex: 1,
        }}
      >
        <PanelCard
          delay={24}
          borderColor={`${COLORS.crimson}44`}
          style={{ padding: '22px 26px', opacity: 0.85 }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 18,
                color: COLORS.crimson,
                fontWeight: 800,
              }}
            >
              BEFORE · Raw JSON Schema
            </span>
            <TagPill label="NOISY" color={COLORS.crimson} />
          </div>
          <pre
            style={{
              margin: 0,
              fontFamily: FONTS.mono,
              fontSize: 16.5,
              lineHeight: 1.52,
              color: COLORS.textMuted,
              whiteSpace: 'pre-wrap',
            }}
          >
            {RAW_JSON_SAMPLE}
          </pre>
        </PanelCard>

        {/* Glowing morph arrow */}
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
          }}
        >
          <div
            style={{
              width: 68,
              height: 68,
              borderRadius: '50%',
              backgroundColor: COLORS.emeraldDim,
              border: `2px solid ${COLORS.emerald}`,
              boxShadow: `0 0 28px ${COLORS.emerald}55`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 32,
              fontWeight: 900,
              color: COLORS.emerald,
            }}
          >
            →
          </div>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 13,
              fontWeight: 800,
              color: COLORS.cyan,
              textAlign: 'center',
            }}
          >
            FTS5
            <br />
            BM25
          </span>
        </div>

        <PanelCard
          delay={68}
          borderColor={`${COLORS.emerald}77`}
          glowColor={`${COLORS.emerald}22`}
          style={{ padding: '22px 26px' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
            <span
              style={{
                fontFamily: FONTS.mono,
                fontSize: 18,
                color: COLORS.emerald,
                fontWeight: 800,
              }}
            >
              AFTER · toolward discover() → .d.ts
            </span>
            <TagPill label="AJV PRE-VALIDATED" color={COLORS.emerald} />
          </div>
          <pre
            style={{
              margin: 0,
              fontFamily: FONTS.mono,
              fontSize: 17,
              lineHeight: 1.48,
              color: COLORS.textPrimary,
              whiteSpace: 'pre-wrap',
            }}
          >
            {COMPACT_DTS}
          </pre>
        </PanelCard>
      </div>

      <VoiceCaption
        cues={[
          {
            start: 6,
            end: 330,
            text: '80 bulky schemas collapse into 4 smart meta-tools with on-demand .d.ts signatures.',
            highlight: '4 smart meta-tools',
            color: COLORS.cyan,
          },
          {
            start: 335,
            end: 488,
            text: "25,553 tokens down to 1,462 — that's 94.3% less upfront bloat.",
            highlight: '94.3% less upfront bloat',
            color: COLORS.emerald,
          },
        ]}
      />
    </TelemetryBackdrop>
  );
}
