import { content } from './actions/content.ts';
import { questionStats, restrictions } from './actions/restrictions.ts';
import { extras } from './actions/extras.ts';
import { finance } from './actions/finance.ts';
import { incidents } from './actions/incidents.ts';
import { moderation } from './actions/moderation.ts';
import { platform } from './actions/platform.ts';
import { policy } from './actions/policy.ts';
import { support } from './actions/support.ts';
import { system } from './actions/system.ts';
import { users } from './actions/users.ts';
import type { AdminAction } from './types.ts';

/** Every admin action there is. The role x action matrix is each action's `roles`; test/admin-matrix.test.ts holds the same matrix written out by hand and fails when they differ. */
export const ALL_ACTIONS: readonly AdminAction[] = [...users, ...finance, ...content, ...moderation, ...system, ...support, ...extras, ...platform, ...policy, ...restrictions, ...questionStats, ...incidents];
export const ACTIONS: ReadonlyMap<string, AdminAction> = new Map(ALL_ACTIONS.map((a) => [a.name, a]));
if (ACTIONS.size !== ALL_ACTIONS.length) throw new Error('duplicate admin action name');
