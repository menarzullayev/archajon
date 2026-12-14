import { Composition } from 'remotion';
import { DEFAULT_PROPS, GREETING } from './brand.js';
import { Greeting } from './Greeting.js';

export const Root = () => (
  <Composition
    id={GREETING.id}
    component={Greeting}
    width={GREETING.width}
    height={GREETING.height}
    fps={GREETING.fps}
    durationInFrames={GREETING.durationInFrames}
    defaultProps={DEFAULT_PROPS}
  />
);
