import { Composition } from 'remotion';
import { CARD_CLIP, CARD_DEFAULTS, CARD_FONTS, CARD_FONTS_DEFAULTS, CARD_STILL, DEFAULT_PROPS, GREETING } from './brand.js';
import { Card, CardFonts, CardVideo } from './Card.js';
import { Greeting } from './Greeting.js';

export const Root = () => (
  <>
    <Composition
      id={GREETING.id}
      component={Greeting}
      width={GREETING.width}
      height={GREETING.height}
      fps={GREETING.fps}
      durationInFrames={GREETING.durationInFrames}
      defaultProps={DEFAULT_PROPS}
    />
    <Composition id={CARD_STILL.id} component={Card} width={CARD_STILL.width} height={CARD_STILL.height} fps={CARD_STILL.fps} durationInFrames={CARD_STILL.durationInFrames} defaultProps={CARD_DEFAULTS} />
    <Composition id={CARD_CLIP.id} component={CardVideo} width={CARD_CLIP.width} height={CARD_CLIP.height} fps={CARD_CLIP.fps} durationInFrames={CARD_CLIP.durationInFrames} defaultProps={CARD_DEFAULTS} />
    <Composition id={CARD_FONTS.id} component={CardFonts} width={CARD_FONTS.width} height={CARD_FONTS.height} fps={CARD_FONTS.fps} durationInFrames={CARD_FONTS.durationInFrames} defaultProps={CARD_FONTS_DEFAULTS} />
  </>
);
