/** Where the Mini App talks to: same origin in production (archajon.bugvector.uz serves /v1/*), the Vite proxy in dev. */
export const API_BASE = import.meta.env.VITE_API_BASE ?? '';
/** The bot's @username (without @): builds the t.me share link. Set VITE_BOT_USERNAME at build time. */
export const BOT_USERNAME = (import.meta.env.VITE_BOT_USERNAME as string | undefined) ?? '';
/** Optional image/video URL for "share to story"; the button stays hidden without it. */
/** ARCHA.57 G8: without VITE_STORY_MEDIA_URL the story shows our own picture, served with the Mini App (public/story.png, 9:16). */
export const STORY_MEDIA_URL = (import.meta.env.VITE_STORY_MEDIA_URL as string | undefined) ?? `${location.origin}${import.meta.env.BASE_URL}story.png`;
