import { AbsoluteFill } from 'remotion';
import { renderResultPicture, type ResultPictureInput } from '@archajon/shared/result-picture';

// idea 2+3: the owner's result picture. The SVG is built by @archajon/shared (one source for the layout and for the escaping of every name);
// Chromium draws it as a still. Hidden names arrive already as the label "Anonim": no other name is passed in.
// Remotion passes the composition props as a plain record; the shape is ResultPictureInput
export const ResultPicture = (props: Record<string, unknown>) => (
  <AbsoluteFill style={{ background: '#0b2a4a' }}>
    <div style={{ width: 1080, height: 1350 }} dangerouslySetInnerHTML={{ __html: renderResultPicture(props as unknown as ResultPictureInput) }} />
  </AbsoluteFill>
);

export const RESULT_PICTURE_DEFAULTS: ResultPictureInput = {
  title: 'Archa', lang: 'uz', total: 3, url: 'https://t.me/archajon_game',
  ornaments: [{ name: 'Ali', score: 9 }, { name: 'Anonim', score: 6 }, { name: 'Dilnoza', score: 4 }],
};
