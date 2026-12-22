/** The kill switches in core.feature_flags (migration 0048): every one is on by default and an admin turns a group off with system.flag_set. Only `enabled` counts (not rollout_percent). */
export const FEATURE_SWITCHES = ['ai_jobs', 'link_letters', 'send_points', 'card_chat', 'greeting_look'] as const;
export type FeatureSwitch = (typeof FEATURE_SWITCHES)[number];
