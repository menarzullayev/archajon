import type { Lang } from '@archajon/shared';

export interface LlmPort {
  /** Returns the generated text. Must throw on provider errors. */
  generate(req: { prompt: string; language: Lang; /** 'wish': one short greeting-card wish for a kind of person (`prompt` is the kind); default: a poem about `prompt` */ task?: 'wish' }): Promise<{ text: string }>;
}
export interface ImagePort {
  generate(req: { prompt: string; inputPath?: string }): Promise<{ bytes: Uint8Array; ext: 'png' | 'jpg' }>;
}
export interface VideoPort {
  generate(req: { prompt: string; inputPath?: string }): Promise<{ bytes: Uint8Array }>;
}
export interface GreetingPort {
  /** Renders to `outPath` (the caller owns temp-file/rename handling). */
  render(req: { name: string; recipientKind: string; language: string; outPath: string }): Promise<{ frames: number; fps: number }>;
}
export interface CardRequest { name: string; recipientKind: string; language: string; design: string; style: string; wish: string; mark: boolean; signature?: string | null | undefined; outPath: string }
/** The collage of the three lettering styles on one design, with the recipient's name (ARCHA.64 K6). */
export interface CardFontsRequest { name: string; design: string; language: string; outPath: string }
/** decision 82: the 12 designs as numbered thumbnails (the premium ones with their Stars price). */
export interface CardDesignsRequest { designs: Array<{ id: string; premium: boolean }>; stars: number; outPath: string }
/** ARCHA.61: the chat card, drawn on the server. */
export interface CardPort {
  /** A PNG of the finished card. */
  still(req: CardRequest): Promise<void>;
  /** The animated card: a 6 s h264 clip with a music-box tune. */
  video(req: CardRequest): Promise<{ frames: number; fps: number }>;
  /** ARCHA.64 K3: the free sample of the animation: 3.5 s, small, silent, watermarked, low quality. */
  preview(req: CardRequest): Promise<{ frames: number; fps: number }>;
  /** A PNG with the three lettering styles written with the name. */
  fonts(req: CardFontsRequest): Promise<void>;
  /** A PNG of the 12 designs with their numbers (no words: one picture for every language). */
  designs(req: CardDesignsRequest): Promise<void>;
}
// idea 2+3: the owner's result picture (a PNG from Remotion's ResultPicture composition) and the numbers it draws (names already resolved, hidden ones as the label)
export interface ResultSnapshot { title: string; lang: string; total: number; url: string; ornaments: Array<{ name: string; score: number }> }
export interface ResultSource { snapshot(treeId: string): Promise<ResultSnapshot | null> }
export interface PicturePort { render(req: ResultSnapshot & { outPath: string }): Promise<void> }
export interface Ports {
  llm: LlmPort;
  image: ImagePort;
  video: VideoPort;
  greeting: GreetingPort;
  card: CardPort;
  /** optional so that the existing fakes and deployments without them still work; a result_picture job fails permanently without them */
  picture?: PicturePort;
  results?: ResultSource;
}
