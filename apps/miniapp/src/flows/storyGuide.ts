import type { Key } from '@archajon/shared/i18n/lazy';

/** idea 32: how to put the ready picture and link into a story, per app. The app names are brands and stay as they are. */
export const STORY_PLATFORMS: readonly { id: 'instagram' | 'whatsapp' | 'tiktok'; name: string; steps: readonly [Key, Key, Key] }[] = [
  { id: 'instagram', name: 'Instagram', steps: ['uiGuideIg1', 'uiGuideIg2', 'uiGuideIg3'] },
  { id: 'whatsapp', name: 'WhatsApp', steps: ['uiGuideWa1', 'uiGuideWa2', 'uiGuideWa3'] },
  { id: 'tiktok', name: 'TikTok', steps: ['uiGuideTt1', 'uiGuideTt2', 'uiGuideTt3'] },
];
