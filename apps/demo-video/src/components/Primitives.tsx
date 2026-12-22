import type { CSSProperties, ReactNode } from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONTS } from '../theme';

export function TelemetryBackdrop({
  accent = 'emerald',
  children,
}: {
  accent?: 'emerald' | 'crimson' | 'cyan' | 'amber';
  children: ReactNode;
}) {
  const frame = useCurrentFrame();
  const driftX = interpolate(frame, [0, 300], [0, 28], { extrapolateRight: 'clamp' });
  const glowColor =
    accent === 'crimson'
      ? 'rgba(255, 59, 92, 0.13)'
      : accent === 'cyan'
        ? 'rgba(56, 189, 248, 0.12)'
        : accent === 'amber'
          ? 'rgba(255, 176, 32, 0.11)'
          : 'rgba(16, 242, 154, 0.11)';

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.bgVoid,
        backgroundImage: `
          radial-gradient(circle at ${18 + driftX * 0.12}% 8%, ${glowColor}, transparent 42%),
          radial-gradient(circle at 86% 90%, rgba(56, 189, 248, 0.08), transparent 40%),
          linear-gradient(rgba(31, 39, 51, 0.34) 1px, transparent 1px),
          linear-gradient(90deg, rgba(31, 39, 51, 0.34) 1px, transparent 1px)
        `,
        backgroundSize: '100% 100%, 100% 100%, 48px 48px, 48px 48px',
        fontFamily: FONTS.sans,
        color: COLORS.textPrimary,
        padding: '64px 88px',
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      {children}
    </AbsoluteFill>
  );
}

export function StepHeader({
  stepLabel,
  title,
  subtitle,
  badgeColor = COLORS.emerald,
}: {
  stepLabel: string;
  title: string;
  subtitle: string;
  badgeColor?: string;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const progress = spring({ frame, fps, config: { damping: 20, stiffness: 140 } });
  const opacity = interpolate(frame, [0, 14], [0, 1], { extrapolateRight: 'clamp' });
  const translateY = interpolate(progress, [0, 1], [22, 0]);

  return (
    <div
      style={{
        opacity,
        transform: `translateY(${translateY}px)`,
        marginBottom: 34,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, marginBottom: 14 }}>
        <span
          style={{
            fontFamily: FONTS.mono,
            fontSize: 18,
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: badgeColor,
            backgroundColor: `${badgeColor}1a`,
            border: `1px solid ${badgeColor}55`,
            borderRadius: 999,
            padding: '6px 16px',
          }}
        >
          {stepLabel}
        </span>
        <span
          style={{
            fontFamily: FONTS.mono,
            fontSize: 17,
            color: COLORS.textMuted,
          }}
        >
          mcpgate v2 · Zero-Docker Local Gateway
        </span>
      </div>
      <h1
        style={{
          margin: 0,
          fontSize: 52,
          fontWeight: 800,
          letterSpacing: '-0.03em',
          lineHeight: 1.08,
          color: COLORS.textPrimary,
        }}
      >
        {title}
      </h1>
      <p
        style={{
          margin: '12px 0 0',
          fontSize: 24,
          lineHeight: 1.38,
          color: COLORS.textSecondary,
          maxWidth: 1320,
        }}
      >
        {subtitle}
      </p>
    </div>
  );
}

export function PanelCard({
  children,
  style,
  borderColor = COLORS.border,
  delay = 0,
}: {
  children: ReactNode;
  style?: CSSProperties;
  borderColor?: string;
  delay?: number;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const localFrame = Math.max(0, frame - delay);
  const progress = spring({ frame: localFrame, fps, config: { damping: 22, stiffness: 130 } });
  const opacity = interpolate(localFrame, [0, 12], [0, 1], { extrapolateRight: 'clamp' });
  const translateY = interpolate(progress, [0, 1], [18, 0]);

  return (
    <div
      style={{
        background: 'linear-gradient(180deg, rgba(21, 27, 35, 0.94), rgba(16, 20, 26, 0.98))',
        border: `1px solid ${borderColor}`,
        borderRadius: 18,
        boxShadow: '0 22px 54px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.04)',
        opacity,
        transform: `translateY(${translateY}px)`,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export function TerminalWindow({
  title,
  children,
  style,
  delay = 0,
  borderColor = COLORS.borderStrong,
}: {
  title: string;
  children: ReactNode;
  style?: CSSProperties;
  delay?: number;
  borderColor?: string;
}) {
  return (
    <PanelCard
      delay={delay}
      borderColor={borderColor}
      style={{
        overflow: 'hidden',
        display: 'flex',
        flexDirection: 'column',
        ...style,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '14px 20px',
          backgroundColor: '#0c1015',
          borderBottom: `1px solid ${COLORS.border}`,
        }}
      >
        <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
          <span
            style={{ width: 12, height: 12, borderRadius: '50%', backgroundColor: '#ff5f56' }}
          />
          <span
            style={{ width: 12, height: 12, borderRadius: '50%', backgroundColor: '#ffbd2e' }}
          />
          <span
            style={{ width: 12, height: 12, borderRadius: '50%', backgroundColor: '#27c93f' }}
          />
        </div>
        <span
          style={{
            fontFamily: FONTS.mono,
            fontSize: 16,
            color: COLORS.textMuted,
          }}
        >
          {title}
        </span>
        <div style={{ width: 54 }} />
      </div>
      <div
        style={{
          padding: '22px 26px',
          fontFamily: FONTS.mono,
          fontSize: 20,
          lineHeight: 1.55,
          color: COLORS.textPrimary,
          flex: 1,
        }}
      >
        {children}
      </div>
    </PanelCard>
  );
}

export function TypedCommand({
  prompt = '$',
  command,
  startFrame = 8,
  charsPerFrame = 1.4,
}: {
  prompt?: string;
  command: string;
  startFrame?: number;
  charsPerFrame?: number;
}) {
  const frame = useCurrentFrame();
  const elapsed = Math.max(0, frame - startFrame);
  const visibleChars = Math.min(command.length, Math.floor(elapsed * charsPerFrame));
  const done = visibleChars >= command.length;
  const showCursor = !done || Math.floor(frame / 12) % 2 === 0;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
      <span style={{ color: COLORS.emerald, fontWeight: 700 }}>{prompt}</span>
      <span style={{ color: COLORS.textPrimary }}>{command.slice(0, visibleChars)}</span>
      {showCursor && (
        <span
          style={{
            display: 'inline-block',
            width: 11,
            height: 24,
            backgroundColor: COLORS.emerald,
            verticalAlign: 'middle',
          }}
        />
      )}
    </div>
  );
}

export function TagPill({ label, color }: { label: string; color: string }) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        whiteSpace: 'nowrap',
        flexShrink: 0,
        fontFamily: FONTS.mono,
        fontSize: 16,
        fontWeight: 700,
        color,
        backgroundColor: `${color}1c`,
        border: `1px solid ${color}55`,
        borderRadius: 8,
        padding: '4px 12px',
        letterSpacing: '0.02em',
      }}
    >
      {label}
    </span>
  );
}

export function AnimatedCounter({
  from,
  to,
  startFrame,
  durationFrames,
  suffix = '',
  prefix = '',
}: {
  from: number;
  to: number;
  startFrame: number;
  durationFrames: number;
  suffix?: string;
  prefix?: string;
}) {
  const frame = useCurrentFrame();
  const value = Math.round(
    interpolate(frame, [startFrame, startFrame + durationFrames], [from, to], {
      extrapolateLeft: 'clamp',
      extrapolateRight: 'clamp',
    }),
  );
  return (
    <span style={{ fontFamily: FONTS.mono, fontVariantNumeric: 'tabular-nums' }}>
      {prefix}
      {value.toLocaleString('en-US')}
      {suffix}
    </span>
  );
}
