import type { Lang } from '@archajon/shared';

export interface LlmPort {
  /** Returns the generated text. Must throw on provider errors. */
  generate(req: { prompt: string; language: Lang }): Promise<{ text: string }>;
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
export interface Ports {
  llm: LlmPort;
  image: ImagePort;
  video: VideoPort;
  greeting: GreetingPort;
}
