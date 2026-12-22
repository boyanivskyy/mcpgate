import { linearTiming, TransitionSeries } from '@remotion/transitions';
import { fade } from '@remotion/transitions/fade';
import { slide } from '@remotion/transitions/slide';
import { AbsoluteFill, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';
import { Scene1Intro } from './scenes/Scene1Intro';
import { Scene2DoctorInstall } from './scenes/Scene2DoctorInstall';
import { Scene3Discovery } from './scenes/Scene3Discovery';
import { Scene4CodeMode } from './scenes/Scene4CodeMode';
import { Scene5FirewallHitl } from './scenes/Scene5FirewallHitl';
import { Scene6BenchmarksOutro } from './scenes/Scene6BenchmarksOutro';
import { COLORS, SCENE_DURATIONS, TRANSITION_FRAMES } from './theme';

export function McpgateDemo() {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const progressPct = interpolate(frame, [0, durationInFrames], [0, 100], {
    extrapolateRight: 'clamp',
  });

  const timing = linearTiming({ durationInFrames: TRANSITION_FRAMES });

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bgVoid }}>
      <TransitionSeries>
        <TransitionSeries.Sequence durationInFrames={SCENE_DURATIONS.intro}>
          <Scene1Intro />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={timing} />

        <TransitionSeries.Sequence durationInFrames={SCENE_DURATIONS.doctor}>
          <Scene2DoctorInstall />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-right' })}
          timing={timing}
        />

        <TransitionSeries.Sequence durationInFrames={SCENE_DURATIONS.discovery}>
          <Scene3Discovery />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={timing} />

        <TransitionSeries.Sequence durationInFrames={SCENE_DURATIONS.codeMode}>
          <Scene4CodeMode />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition
          presentation={slide({ direction: 'from-right' })}
          timing={timing}
        />

        <TransitionSeries.Sequence durationInFrames={SCENE_DURATIONS.firewall}>
          <Scene5FirewallHitl />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={timing} />

        <TransitionSeries.Sequence durationInFrames={SCENE_DURATIONS.outro}>
          <Scene6BenchmarksOutro />
        </TransitionSeries.Sequence>
      </TransitionSeries>

      {/* Subtle global progress bar */}
      <div
        style={{
          position: 'absolute',
          left: 0,
          right: 0,
          bottom: 0,
          height: 5,
          backgroundColor: 'rgba(31, 39, 51, 0.85)',
        }}
      >
        <div
          style={{
            width: `${progressPct}%`,
            height: '100%',
            background: `linear-gradient(90deg, ${COLORS.emerald}, ${COLORS.cyan})`,
          }}
        />
      </div>
    </AbsoluteFill>
  );
}
