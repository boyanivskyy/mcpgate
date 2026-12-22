import { Composition } from 'remotion';
import { McpgateDemo } from './McpgateDemo';
import { TOTAL_DURATION_FRAMES, VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from './theme';

export function RemotionRoot() {
  return (
    <Composition
      id="McpgateDemo"
      component={McpgateDemo}
      durationInFrames={TOTAL_DURATION_FRAMES}
      fps={VIDEO_FPS}
      width={VIDEO_WIDTH}
      height={VIDEO_HEIGHT}
    />
  );
}
