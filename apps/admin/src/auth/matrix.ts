// The role x action matrix as written in docs/admin/STATUS.md (hand-copied; matrix.test.ts fails when the two differ).
// It only feeds the "Roles" reference screen. What a person may do comes from GET /v1/admin/actions: the UI hides, the API decides.
import type { Risk, Role } from '../api/admin.ts';
export const ROLES: readonly Role[] = ['owner', 'moderator', 'support', 'viewer', 'finance'];
const L = 'low', M = 'medium', H = 'high';
const r = (risk: Risk, roles: string): [Risk, string] => [risk, roles];
export const MATRIX: Record<string, [Risk, string]> = {
  'users.search': r(L, 'omsf'), 'users.card': r(L, 'omsf'), 'users.card_show': r(M, 'oms'), 'users.ban': r(M, 'om'), 'users.unban': r(M, 'om'), 'users.requests': r(L, 'oms'),
  'users.force_deletion': r(H, 'o'), 'users.force_export': r(M, 'os'), 'users.revoke_sessions': r(M, 'oms'),
  'finance.refunds_list': r(L, 'osf'), 'finance.refund_approve': r(H, 'of'), 'finance.refund_reject': r(M, 'of'), 'finance.flags_list': r(L, 'of'), 'finance.flag_review': r(M, 'of'), 'finance.marathon_flag_review': r(M, 'of'),
  'finance.report_revenue': r(L, 'ovf'), 'finance.report_subscriptions': r(L, 'ovf'), 'finance.points_adjust': r(H, 'o'),
  'marketing.sources_report': r(L, 'ovf'),
  'content.reports_list': r(L, 'omsv'), 'content.report_status': r(M, 'om'), 'content.question_hide': r(M, 'om'), 'content.question_restore': r(M, 'om'), 'content.blocklist_list': r(L, 'omsv'),
  'content.blocklist_add': r(M, 'om'), 'content.blocklist_toggle': r(M, 'om'), 'content.legal_list': r(L, 'omsvf'), 'content.legal_publish': r(H, 'o'),
  'moderation.reports_list': r(L, 'om'), 'moderation.appeals_list': r(L, 'om'), 'moderation.appeal_decide': r(M, 'om'), 'moderation.history': r(L, 'oms'), 'moderation.letter_show': r(M, 'om'),
  'moderation.media_show': r(M, 'om'), 'moderation.bulk_ban': r(H, 'om'),
  'system.status': r(L, 'omsvf'), 'system.flags_list': r(L, 'omsvf'), 'system.flag_set': r(M, 'o'), 'system.config_list': r(L, 'ov'), 'system.config_set': r(H, 'o'),
  'support.tickets_list': r(L, 'os'), 'support.ticket_show': r(M, 'os'), 'support.reply': r(M, 'os'), 'support.link_charge': r(M, 'os'), 'support.close': r(M, 'os'),
  'incidents.list': r(L, 'o'), 'incidents.get': r(L, 'o'), 'incidents.ack': r(L, 'o'),
  'extras.owner_stats': r(L, 'ov'), 'extras.promo_list': r(L, 'of'), 'extras.promo_create': r(M, 'o'), 'extras.promo_deactivate': r(M, 'o'), 'extras.broadcast': r(H, 'o'), 'extras.prices_apply': r(H, 'o'),
  'admin.view_log': r(L, 'o'), 'admin.audit': r(L, 'o'), 'admin.roles_list': r(L, 'o'), 'admin.role_set': r(H, 'o'), 'admin.role_remove': r(H, 'o'), 'inbox.poll': r(L, 'o'), 'inbox.summary': r(L, 'o'),
};
export const ROLE_LETTER: Record<Role, string> = { owner: 'o', moderator: 'm', support: 's', viewer: 'v', finance: 'f' };
