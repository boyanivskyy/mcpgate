import type { CSSProperties, ReactNode } from 'react';
import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { COLORS, FONTS } from '../theme';

export function TelemetryBackdrop({
  accent = 'emerald',
  children,
}: {
  accent?: 'emerald' | 'crimson' | 'cyan' | 'amber' | 'violet';
  children: ReactNode;
}) {
  const frame = useCurrentFrame();
  const driftX = Math.sin(frame / 45) * 8;
  const driftY = Math.cos(frame / 55) * 6;
  const gridShift = (frame * 0.35) % 56;

  const glowColor =
    accent === 'crimson'
      ? 'rgba(255, 59, 92, 0.22)'
      : accent === 'cyan'
        ? 'rgba(56, 189, 248, 0.19)'
        : accent === 'amber'
          ? 'rgba(255, 176, 32, 0.18)'
          : accent === 'violet'
            ? 'rgba(167, 139, 250, 0.18)'
            : 'rgba(16, 242, 154, 0.18)';

  const secondaryGlow =
    accent === 'crimson' ? 'rgba(255, 176, 32, 0.10)' : 'rgba(56, 189, 248, 0.12)';

  return (
    <AbsoluteFill
      style={{
        backgroundColor: COLORS.bgVoid,
        backgroundImage: `
          radial-gradient(ellipse 65% 55% at ${22 + driftX}% ${14 + driftY}%, ${glowColor}, transparent 60%),
          radial-gradient(ellipse 55% 50% at ${82 - driftX * 0.7}% ${86 - driftY * 0.6}%, ${secondaryGlow}, transparent 58%),
          linear-gradient(rgba(38, 49, 66, 0.28) 1px, transparent 1px),
          linear-gradient(90deg, rgba(38, 49, 66, 0.28) 1px, transparent 1px)
        `,
        backgroundSize: '100% 100%, 100% 100%, 56px 56px, 56px 56px',
        backgroundPosition: `0 0, 0 0, ${gridShift}px ${gridShift}px, ${gridShift}px ${gridShift}px`,
        fontFamily: FONTS.sans,
        color: COLORS.textPrimary,
        padding: '48px 82px 108px',
        boxSizing: 'border-box',
        overflow: 'hidden',
      }}
    >
      {/* Subtle vignette for cinematic focus */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(circle at 50% 45%, transparent 55%, rgba(4, 6, 9, 0.65) 100%)',
          pointerEvents: 'none',
        }}
      />
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {children}
      </div>
    </AbsoluteFill>
  );
}

export function ToolwardShieldIcon({
  size = 54,
  color = COLORS.emerald,
  pulse = false,
}: {
  size?: number;
  color?: string;
  pulse?: boolean;
}) {
  const frame = useCurrentFrame();
  const glow = pulse ? 14 + Math.sin(frame / 7) * 8 : 12;

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.26),
        background: `linear-gradient(145deg, ${color}28, ${color}0a)`,
        border: `2px solid ${color}`,
        boxShadow: `0 0 ${glow}px ${color}66, inset 0 1px 0 rgba(255,255,255,0.2)`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <svg
        width={Math.round(size * 0.58)}
        height={Math.round(size * 0.58)}
        viewBox="0 0 24 24"
        fill="none"
      >
        <path
          d="M12 2.5L4.5 5.6V11.8C4.5 16.5 7.7 20.6 12 22C16.3 20.6 19.5 16.5 19.5 11.8V5.6L12 2.5Z"
          stroke={color}
          strokeWidth="2.2"
          strokeLinejoin="round"
          fill={`${color}22`}
        />
        <path
          d="M9 12.2L11.2 14.4L15.6 9.6"
          stroke={color}
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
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
  subtitle?: string;
  badgeColor?: string;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const progress = spring({ frame, fps, config: { damping: 18, stiffness: 150 } });
  const opacity = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: 'clamp' });
  const translateY = interpolate(progress, [0, 1], [24, 0]);

  return (
    <div
      style={{
        opacity,
        transform: `translateY(${translateY}px)`,
        marginBottom: 22,
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 18,
              fontWeight: 800,
              letterSpacing: '0.09em',
              textTransform: 'uppercase',
              color: badgeColor,
              backgroundColor: `${badgeColor}1c`,
              border: `1.5px solid ${badgeColor}66`,
              borderRadius: 999,
              padding: '6px 18px',
              boxShadow: `0 0 22px ${badgeColor}33`,
            }}
          >
            {stepLabel}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <ToolwardShieldIcon size={30} color={COLORS.emerald} />
          <span
            style={{
              fontFamily: FONTS.mono,
              fontSize: 18,
              fontWeight: 700,
              color: COLORS.textSecondary,
            }}
          >
            toolward
          </span>
          <span style={{ fontFamily: FONTS.mono, fontSize: 16, color: COLORS.emerald }}>
            v1.0.0
          </span>
        </div>
      </div>

      <h1
        style={{
          margin: 0,
          fontSize: 56,
          fontWeight: 900,
          letterSpacing: '-0.035em',
          lineHeight: 1.05,
          color: COLORS.textPrimary,
        }}
      >
        {title}
      </h1>
      {subtitle && (
        <p
          style={{
            margin: '10px 0 0',
            fontSize: 23,
            lineHeight: 1.36,
            color: COLORS.textSecondary,
            maxWidth: 1380,
          }}
        >
          {subtitle}
        </p>
      )}
    </div>
  );
}

export function PanelCard({
  children,
  style,
  borderColor = COLORS.border,
  delay = 0,
  glowColor,
}: {
  children: ReactNode;
  style?: CSSProperties;
  borderColor?: string;
  delay?: number;
  glowColor?: string;
}) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const localFrame = Math.max(0, frame - delay);
  const progress = spring({ frame: localFrame, fps, config: { damping: 18, stiffness: 140 } });
  const opacity = interpolate(localFrame, [0, 10], [0, 1], { extrapolateRight: 'clamp' });
  const translateY = interpolate(progress, [0, 1], [22, 0]);
  const scale = interpolate(progress, [0, 1], [0.97, 1]);

  return (
    <div
      style={{
        background: 'linear-gradient(165deg, rgba(22, 29, 40, 0.94), rgba(11, 15, 22, 0.98))',
        border: `1.5px solid ${borderColor}`,
        borderRadius: 20,
        boxShadow: glowColor
          ? `0 24px 60px rgba(0, 0, 0, 0.55), 0 0 42px ${glowColor}, inset 0 1px 0 rgba(255, 255, 255, 0.06)`
          : '0 24px 60px rgba(0, 0, 0, 0.5), inset 0 1px 0 rgba(255, 255, 255, 0.05)',
        opacity,
        transform: `translateY(${translateY}px) scale(${scale})`,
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
  glowColor,
}: {
  title: string;
  children: ReactNode;
  style?: CSSProperties;
  delay?: number;
  borderColor?: string;
  glowColor?: string;
}) {
  return (
    <PanelCard
      delay={delay}
      borderColor={borderColor}
      glowColor={glowColor}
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
          padding: '14px 22px',
          backgroundColor: '#090d12',
          borderBottom: `1px solid ${COLORS.border}`,
        }}
      >
        <div style={{ display: 'flex', gap: 9, alignItems: 'center' }}>
          <span
            style={{ width: 13, height: 13, borderRadius: '50%', backgroundColor: '#ff5f56' }}
          />
          <span
            style={{ width: 13, height: 13, borderRadius: '50%', backgroundColor: '#ffbd2e' }}
          />
          <span
            style={{ width: 13, height: 13, borderRadius: '50%', backgroundColor: '#27c93f' }}
          />
        </div>
        <span
          style={{
            fontFamily: FONTS.mono,
            fontSize: 16,
            fontWeight: 600,
            color: COLORS.textMuted,
          }}
        >
          {title}
        </span>
        <div style={{ width: 56 }} />
      </div>
      <div
        style={{
          padding: '24px 28px',
          fontFamily: FONTS.mono,
          fontSize: 21,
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
  fontSize = 24,
}: {
  prompt?: string;
  command: string;
  startFrame?: number;
  charsPerFrame?: number;
  fontSize?: number;
}) {
  const frame = useCurrentFrame();
  const elapsed = Math.max(0, frame - startFrame);
  const visibleChars = Math.min(command.length, Math.floor(elapsed * charsPerFrame));
  const done = visibleChars >= command.length;
  const showCursor = frame >= startFrame && (!done || Math.floor(frame / 10) % 2 === 0);

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize }}>
      <span style={{ color: COLORS.emerald, fontWeight: 800 }}>{prompt}</span>
      <span style={{ color: COLORS.textPrimary, fontWeight: 700 }}>
        {command.slice(0, visibleChars)}
      </span>
      {showCursor && (
        <span
          style={{
            display: 'inline-block',
            width: 12,
            height: Math.round(fontSize * 1.1),
            backgroundColor: COLORS.emerald,
            boxShadow: `0 0 12px ${COLORS.emerald}`,
            verticalAlign: 'middle',
          }}
        />
      )}
    </div>
  );
}

export function TagPill({
  label,
  color,
  size = 'md',
}: {
  label: string;
  color: string;
  size?: 'md' | 'lg';
}) {
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        whiteSpace: 'nowrap',
        flexShrink: 0,
        fontFamily: FONTS.mono,
        fontSize: size === 'lg' ? 19 : 16,
        fontWeight: 800,
        color,
        backgroundColor: `${color}1e`,
        border: `1.5px solid ${color}66`,
        borderRadius: 10,
        padding: size === 'lg' ? '7px 16px' : '5px 13px',
        letterSpacing: '0.03em',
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

/** Sleek Vite/shadcn-style animated package manager tab bar (bun · npm · pnpm · yarn) */
export function PackageManagerSwitcher({
  startFrame = 0,
  cycleFrames = 42,
  withSetup = false,
  size = 'md',
}: {
  startFrame?: number;
  cycleFrames?: number;
  withSetup?: boolean;
  size?: 'md' | 'lg';
}) {
  const frame = useCurrentFrame();
  const MANAGERS = [
    { id: 'bun', cmd: 'bun add -g toolward', color: COLORS.emerald },
    { id: 'npm', cmd: 'npm i -g toolward', color: COLORS.crimson },
    { id: 'pnpm', cmd: 'pnpm add -g toolward', color: COLORS.amber },
    { id: 'yarn', cmd: 'yarn global add toolward', color: COLORS.cyan },
  ] as const;

  const elapsed = Math.max(0, frame - startFrame);
  const activeIdx = Math.floor(elapsed / cycleFrames) % MANAGERS.length;
  const current = MANAGERS[activeIdx]!;
  const isLg = size === 'lg';

  return (
    <div
      style={{
        borderRadius: isLg ? 20 : 14,
        backgroundColor: '#090d13',
        border: `1.5px solid ${COLORS.emerald}88`,
        boxShadow: isLg
          ? `0 0 56px ${COLORS.emerald}36, 0 24px 60px rgba(0,0,0,0.6)`
          : `0 10px 28px rgba(0,0,0,0.45)`,
        overflow: 'hidden',
      }}
    >
      {/* Tab Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: isLg ? '10px 20px' : '8px 14px',
          backgroundColor: '#0d131c',
          borderBottom: `1px solid ${COLORS.border}`,
        }}
      >
        <div style={{ display: 'flex', gap: 8 }}>
          {MANAGERS.map((pm, idx) => {
            const active = idx === activeIdx;
            return (
              <span
                key={pm.id}
                style={{
                  fontFamily: FONTS.mono,
                  fontSize: isLg ? 17 : 15,
                  fontWeight: 800,
                  padding: isLg ? '5px 16px' : '4px 12px',
                  borderRadius: 8,
                  color: active ? COLORS.bgVoid : COLORS.textMuted,
                  backgroundColor: active ? COLORS.emerald : 'transparent',
                  boxShadow: active ? `0 0 18px ${COLORS.emerald}66` : 'none',
                }}
              >
                {pm.id}
              </span>
            );
          })}
        </div>
        <span
          style={{
            fontFamily: FONTS.mono,
            fontSize: isLg ? 15 : 13,
            color: COLORS.textMuted,
            fontWeight: 600,
          }}
        >
          Bun &gt;= 1.3 runtime
        </span>
      </div>

      {/* Command Body */}
      <div
        style={{
          padding: isLg ? '22px 34px' : '16px 20px',
          fontFamily: FONTS.mono,
          fontSize: isLg ? 32 : 24,
          fontWeight: 800,
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          whiteSpace: 'nowrap',
        }}
      >
        <span style={{ color: COLORS.emerald }}>$</span>
        <span style={{ color: COLORS.textPrimary }}>
          {current.cmd}
          {withSetup ? ' && toolward setup' : ''}
        </span>
      </div>
    </div>
  );
}

/** Crisp LinkedIn-friendly kinetic caption strip synced to narration beats */
export function VoiceCaption({
  cues,
}: {
  cues: Array<{ start: number; end: number; text: string; highlight?: string; color?: string }>;
}) {
  const frame = useCurrentFrame();
  const active = cues.find((c) => frame >= c.start && frame < c.end);
  if (!active) {
    return null;
  }

  const fadeIn = interpolate(frame, [active.start, active.start + 8], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const fadeOut = interpolate(frame, [active.end - 8, active.end], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const opacity = Math.min(fadeIn, fadeOut);
  const y = interpolate(frame, [active.start, active.start + 10], [8, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });

  const parts = active.highlight ? active.text.split(active.highlight) : [active.text];

  return (
    <div
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: -82,
        display: 'flex',
        justifyContent: 'center',
        pointerEvents: 'none',
        zIndex: 20,
        opacity,
        transform: `translateY(${y}px)`,
      }}
    >
      <div
        style={{
          padding: '10px 26px',
          borderRadius: 999,
          backgroundColor: 'rgba(7, 9, 13, 0.88)',
          border: `1.5px solid ${active.color ?? COLORS.emerald}55`,
          boxShadow: '0 14px 36px rgba(0, 0, 0, 0.65)',
          fontFamily: FONTS.sans,
          fontSize: 24,
          fontWeight: 700,
          color: COLORS.textPrimary,
          letterSpacing: '-0.01em',
        }}
      >
        {active.highlight && parts.length === 2 ? (
          <>
            {parts[0]}
            <span style={{ color: active.color ?? COLORS.emerald, fontWeight: 900 }}>
              {active.highlight}
            </span>
            {parts[1]}
          </>
        ) : (
          active.text
        )}
      </div>
    </div>
  );
}
