import { interpolate, useCurrentFrame } from 'remotion';
import {
  PanelCard,
  StepHeader,
  TagPill,
  TelemetryBackdrop,
  TerminalWindow,
} from '../components/Primitives';
import { COLORS, FONTS } from '../theme';

const CODE_LINES = [
  "const reg = await mcp.sentry.list_regressions({ project: 'checkout-api' });",
  'const top = reg.regressions[0];',
  'const suspects = await mcp.sentry.list_suspect_commits({ issue_id: top.issue_id });',
  "const commit = await mcp.github.get_commit({ owner: 'acme', repo: 'platform', ref: suspects.commits[0].sha });",
  "const pr = await mcp.github.get_pull_request({ owner: 'acme', repo: 'platform', pull_number: commit.pull_number });",
  'return { issue: top.issue_id, sha: commit.sha, author: commit.author, pr: pr.number, review: pr.review_decision };',
];

const SUBCALLS = [
  { at: 46, label: '1. sentry.list_regressions', tokens: '1,180 tok kept in Wasm', ms: '0.6 ms' },
  { at: 74, label: '2. sentry.list_suspect_commits', tokens: '640 tok kept in Wasm', ms: '0.5 ms' },
  { at: 102, label: '3. github.get_commit', tokens: '1,420 tok kept in Wasm', ms: '0.7 ms' },
  { at: 130, label: '4. github.get_pull_request', tokens: '1,979 tok kept in Wasm', ms: '0.8 ms' },
];

export function Scene4CodeMode() {
  const frame = useCurrentFrame();
  const returnOpacity = interpolate(frame, [168, 186], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  return (
    <TelemetryBackdrop accent="emerald">
      <StepHeader
        stepLabel="Step 3 · QuickJS-NG Wasm Code Mode"
        title="Run a 4-tool cross-server join in ONE run_code turn"
        subtitle="Instead of bouncing raw JSON through the LLM 4 times, the agent writes TypeScript executed inside a zero-authority QuickJS-NG Wasm sandbox."
        badgeColor={COLORS.emerald}
      />

      <div style={{ display: 'grid', gridTemplateColumns: '1.15fr 1fr', gap: 28 }}>
        {/* Left: run_code editor */}
        <TerminalWindow
          title="run_code({ code }) — QuickJS-NG WebAssembly Isolate"
          delay={6}
          borderColor={`${COLORS.emerald}55`}
          style={{ height: 670 }}
        >
          <div style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
            <TagPill label="32 MB HEAP CAP" color={COLORS.cyan} />
            <TagPill label="CPU GAS LIMIT" color={COLORS.amber} />
            <TagPill label="NO fs / fetch / process" color={COLORS.emerald} />
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {CODE_LINES.map((line, idx) => {
              const appearAt = 16 + idx * 14;
              const opacity = interpolate(frame, [appearAt, appearAt + 10], [0, 1], {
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
                    lineHeight: 1.45,
                  }}
                >
                  <span style={{ color: COLORS.textMuted, minWidth: 22 }}>{idx + 1}</span>
                  <span
                    style={{
                      color: idx === CODE_LINES.length - 1 ? COLORS.emerald : COLORS.textPrimary,
                    }}
                  >
                    {line}
                  </span>
                </div>
              );
            })}
          </div>

          {/* Compact Final Return Box */}
          <div
            style={{
              marginTop: 28,
              opacity: returnOpacity,
              padding: '18px 20px',
              borderRadius: 12,
              backgroundColor: COLORS.emeraldDim,
              border: `1px solid ${COLORS.emerald}66`,
            }}
          >
            <div style={{ fontSize: 15, color: COLORS.emerald, fontWeight: 700, marginBottom: 8 }}>
              RETURNED TO LLM CONTEXT (ONLY 42 TOKENS · 1 TURN):
            </div>
            <div style={{ fontSize: 17, color: COLORS.textPrimary }}>
              {`{ "issue": "SEN-1000", "sha": "a1b2c3d", "author": "alice", "pr": 42, "review": "APPROVED" }`}
            </div>
          </div>
        </TerminalWindow>

        {/* Right: Live Wasm Execution Waterfall */}
        <PanelCard
          delay={20}
          style={{
            padding: '26px 28px',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 20,
              }}
            >
              <span style={{ fontFamily: FONTS.mono, fontSize: 20, fontWeight: 700 }}>
                Wasm Sub-Call Waterfall
              </span>
              <TagPill label="p95 OVERHEAD: 2.95 ms" color={COLORS.emerald} />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {SUBCALLS.map((call) => {
                const progress = interpolate(frame, [call.at, call.at + 18], [0, 1], {
                  extrapolateLeft: 'clamp',
                  extrapolateRight: 'clamp',
                });
                return (
                  <div
                    key={call.label}
                    style={{
                      opacity: progress,
                      transform: `translateX(${interpolate(progress, [0, 1], [18, 0])}px)`,
                      padding: '16px 20px',
                      borderRadius: 12,
                      backgroundColor: '#0d1117',
                      border: `1px solid ${COLORS.borderStrong}`,
                    }}
                  >
                    <div
                      style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}
                    >
                      <span
                        style={{
                          fontFamily: FONTS.mono,
                          fontSize: 18,
                          fontWeight: 700,
                          color: COLORS.cyan,
                        }}
                      >
                        {call.label}
                      </span>
                      <span style={{ fontFamily: FONTS.mono, fontSize: 16, color: COLORS.emerald }}>
                        ✓ {call.ms}
                      </span>
                    </div>
                    <div style={{ fontFamily: FONTS.mono, fontSize: 15, color: COLORS.textMuted }}>
                      {call.tokens} · never serialized to LLM
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div
            style={{
              marginTop: 20,
              padding: '18px 20px',
              borderRadius: 12,
              backgroundColor: COLORS.bgElevated,
              border: `1px solid ${COLORS.borderStrong}`,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            <div>
              <div style={{ fontFamily: FONTS.mono, fontSize: 15, color: COLORS.textMuted }}>
                MULTI-STEP TOKEN REDUCTION
              </div>
              <div
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: 34,
                  fontWeight: 800,
                  color: COLORS.emerald,
                }}
              >
                -80.1% tokens
              </div>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontFamily: FONTS.mono, fontSize: 15, color: COLORS.textMuted }}>
                OVERSIZED PAYLOADS
              </div>
              <div style={{ fontFamily: FONTS.mono, fontSize: 19, color: COLORS.cyan }}>
                @handle + SecretRedactor
              </div>
            </div>
          </div>
        </PanelCard>
      </div>
    </TelemetryBackdrop>
  );
}
