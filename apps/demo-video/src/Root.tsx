import { Composition } from 'remotion';
import { ToolwardDemo } from './McpgateDemo';
import { TOTAL_DURATION_FRAMES, VIDEO_FPS, VIDEO_HEIGHT, VIDEO_WIDTH } from './theme';

export function RemotionRoot() {
  return (
    <Composition
      id="ToolwardDemo"
      component={ToolwardDemo}
      durationInFrames={TOTAL_DURATION_FRAMES}
      fps={VIDEO_FPS}
      width={VIDEO_WIDTH}
      height={VIDEO_HEIGHT}
    />
  );
}
