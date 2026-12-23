import { linearTiming, TransitionSeries } from '@remotion/transitions';
import { fade } from '@remotion/transitions/fade';
import { slide } from '@remotion/transitions/slide';
import {
  AbsoluteFill,
  Audio,
  interpolate,
  Sequence,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from 'remotion';
import { Scene1Intro } from './scenes/Scene1Intro';
import { Scene2DoctorInstall } from './scenes/Scene2DoctorInstall';
import { Scene3Discovery } from './scenes/Scene3Discovery';
import { Scene4CodeMode } from './scenes/Scene4CodeMode';
import { Scene5FirewallHitl } from './scenes/Scene5FirewallHitl';
import { Scene6BenchmarksOutro } from './scenes/Scene6BenchmarksOutro';
import { COLORS, SCENE_DURATIONS, TRANSITION_FRAMES } from './theme';

export function ToolwardDemo() {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();
  const progressPct = interpolate(frame, [0, durationInFrames], [0, 100], {
    extrapolateRight: 'clamp',
  });

  const timing = linearTiming({ durationInFrames: TRANSITION_FRAMES });

  // Transition start frames for subtle whoosh SFX
  const t1 = SCENE_DURATIONS.intro - TRANSITION_FRAMES;
  const t2 = t1 + SCENE_DURATIONS.setup - TRANSITION_FRAMES;
  const t3 = t2 + SCENE_DURATIONS.discovery - TRANSITION_FRAMES;
  const t4 = t3 + SCENE_DURATIONS.codeMode - TRANSITION_FRAMES;
  const t5 = t4 + SCENE_DURATIONS.firewall - TRANSITION_FRAMES;

  return (
    <AbsoluteFill style={{ backgroundColor: COLORS.bgVoid }}>
      {/* Warm ambient tech music bed (softly ducked so Grade-A voiceover is front & center) */}
      <Audio
        src={staticFile('audio/music-bed.wav')}
        volume={(f) =>
          interpolate(f, [0, 20, durationInFrames - 60, durationInFrames], [0, 0.15, 0.15, 0], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          })
        }
      />

      {/* Transition whooshes */}
      {[t1, t2, t3, t4, t5].map((startFrame) => (
        <Sequence key={startFrame} from={startFrame} durationInFrames={20}>
          <Audio src={staticFile('audio/sfx-whoosh.wav')} volume={0.22} />
        </Sequence>
      ))}

      <TransitionSeries>
        <TransitionSeries.Sequence durationInFrames={SCENE_DURATIONS.intro}>
          <Scene1Intro />
        </TransitionSeries.Sequence>

        <TransitionSeries.Transition presentation={fade()} timing={timing} />

        <TransitionSeries.Sequence durationInFrames={SCENE_DURATIONS.setup}>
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
          height: 6,
          backgroundColor: 'rgba(30, 39, 52, 0.88)',
          zIndex: 30,
        }}
      >
        <div
          style={{
            width: `${progressPct}%`,
            height: '100%',
            background: `linear-gradient(90deg, ${COLORS.emerald}, ${COLORS.cyan})`,
            boxShadow: `0 0 14px ${COLORS.emerald}88`,
          }}
        />
      </div>
    </AbsoluteFill>
  );
}
