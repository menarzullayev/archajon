/** Decision (2026-12-21, overnight B4 item 1): an ornament is one of these 8 festive colours; the server accepts nothing else. */
export const ORNAMENT_COLORS = ['#e53935', '#d81b60', '#8e24aa', '#1e88e5', '#00897b', '#43a047', '#fdd835', '#ff7043'] as const;
export type OrnamentColor = (typeof ORNAMENT_COLORS)[number];

/** The tree has 12 branches (0..11) and 200 hanging slots (0..199); see core.tree_ornaments. */
export const ORNAMENT_BRANCHES = 12;
export const ORNAMENT_SLOTS = 200;
