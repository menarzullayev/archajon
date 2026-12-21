import { Composition } from 'remotion';
import { CARD_CLIP, CARD_DEFAULTS, CARD_DESIGNS_DEFAULTS, CARD_DESIGNS_SHEET, CARD_FONTS, CARD_PREVIEW, CARD_FONTS_DEFAULTS, CARD_STILL, DEFAULT_PROPS, GREETING } from './brand.js';
import { Card, CardDesigns, CardFonts, CardPreview, CardVideo } from './Card.js';
import { Greeting } from './Greeting.js';
import { RESULT_PICTURE_DEFAULTS, ResultPicture } from './ResultPicture.js';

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
    <Composition id={CARD_PREVIEW.id} component={CardPreview} width={CARD_PREVIEW.width} height={CARD_PREVIEW.height} fps={CARD_PREVIEW.fps} durationInFrames={CARD_PREVIEW.durationInFrames} defaultProps={CARD_DEFAULTS} />
    <Composition id={CARD_DESIGNS_SHEET.id} component={CardDesigns} width={CARD_DESIGNS_SHEET.width} height={CARD_DESIGNS_SHEET.height} fps={CARD_DESIGNS_SHEET.fps} durationInFrames={CARD_DESIGNS_SHEET.durationInFrames} defaultProps={CARD_DESIGNS_DEFAULTS} />
    <Composition id={CARD_FONTS.id} component={CardFonts} width={CARD_FONTS.width} height={CARD_FONTS.height} fps={CARD_FONTS.fps} durationInFrames={CARD_FONTS.durationInFrames} defaultProps={CARD_FONTS_DEFAULTS} />
    <Composition id="ResultPicture" component={ResultPicture} width={1080} height={1350} fps={30} durationInFrames={1} defaultProps={RESULT_PICTURE_DEFAULTS} />
  </>
);
