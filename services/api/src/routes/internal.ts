import type { Hono } from 'hono';
import { z } from 'zod';
import { LANGS as BOT_LANGS } from '@archajon/shared';
import { countPlayers } from '../public-stats.ts';
import { nextLevelFor } from '../domain.ts';
import { ApiError } from '../errors.ts';
import { internalBody } from '../internal-auth.ts';
import { track } from '../funnel.ts';
import type { AppEnv, Ctx, Deps } from '../http.ts';
import { FunnelEvents, GREETING_LOOKS, SOURCE_CODE, type FunnelEventName } from '@archajon/shared';
import * as L from '../letters-core.ts';
import * as K from '../link-letters.ts';
import { assertGate, consentedSql } from '../gate.ts';
import { AGE_BANDS } from './consent.ts';
import { verifyGuestToken } from '../guest-token.ts';

export const Member = z.strictObject({ userId: z.number().int().positive(), title: z.string().max(100).optional(), present: z.boolean() });
export const LanguageBody = z.strictObject({ lang: z.enum(BOT_LANGS) });
export const NotificationsBody = z.strictObject({ on: z.boolean() });
/** Idea 47: the buttons under a friend-answer push switch how friend answers arrive. */
export const FriendModeBody = z.strictObject({ mode: z.enum(['each', 'digest', 'off']) });
export const SourceBody = z.strictObject({ src: z.string().regex(SOURCE_CODE), referrerId: z.number().int().positive().optional() });
export const FunnelBody = z.strictObject({ userId: z.number().int().positive(), name: z.string(), props: z.record(z.string(), z.unknown()).default({}) });
const GreetingIn = z.strictObject({ kind: z.enum(['mother', 'father', 'sweetheart', 'friend', 'teacher', 'other']), name: z.string().min(1).max(24), opensNow: z.boolean(), look: z.enum(GREETING_LOOKS).optional() });
const Id = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
/** ARCHA.63: what the bot may ask about a person's letters (one door, one op per call; the person is named in the path, the HMAC says the bot is asking). */
const Profile = z.strictObject({ firstName: z.string().max(200), username: z.string().max(64).optional() });
export const LettersOp = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('status') }), z.strictObject({ op: z.literal('inbox') }), z.strictObject({ op: z.literal('sent') }), z.strictObject({ op: z.literal('targets') }),
  z.strictObject({ op: z.literal('write'), treeId: z.string().uuid(), body: z.string().trim().min(1).max(500), self: z.boolean().optional() }),
  z.strictObject({ op: z.literal('unlock'), letterId: Id }), z.strictObject({ op: z.literal('unlockAll') }),
  z.strictObject({ op: z.literal('invoice'), letterId: Id.optional() }),
  z.strictObject({ op: z.literal('block'), letterId: Id, on: z.boolean() }),
  z.strictObject({ op: z.literal('delete'), letterId: Id }),
  // letters by link (migration 0046): the person needs no tree; `profile` creates the account row of someone who never opened the Mini App
  z.strictObject({ op: z.literal('linkCreate'), body: z.string().trim().min(1).max(2000), anonymous: z.boolean(), profile: Profile, greeting: GreetingIn.optional() }),
  z.strictObject({ op: z.literal('linkClaim'), code: z.string().min(1).max(64), profile: Profile }),
  z.strictObject({ op: z.literal('greetingReminder'), id: Id }),
  z.strictObject({ op: z.literal('greetingLookOn') }),
  z.strictObject({ op: z.literal('linkList') }),
  // the same terms + age gate the Mini App has, for a person who only ever used the chat: what is missing, accepting the terms, declaring an age band
  z.strictObject({ op: z.literal('gate'), profile: Profile }), z.strictObject({ op: z.literal('consent'), profile: Profile }),
  z.strictObject({ op: z.literal('age'), band: z.enum(AGE_BANDS), profile: Profile }),
  z.strictObject({ op: z.literal('linkUnlock'), id: Id }), z.strictObject({ op: z.literal('linkBlock'), id: Id, on: z.boolean() }),
  z.strictObject({ op: z.literal('linkReport'), id: Id }), z.strictObject({ op: z.literal('linkInvoice'), id: Id }), z.strictObject({ op: z.literal('linkDelete'), id: Id }),
]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Service-to-service endpoints for the bot. They sit outside /v1 (no session) and are protected only by the HMAC. */
export function registerInternal(app: Hono<AppEnv>, deps: Deps): void {
  const { sql, config, now } = deps;
  const userId = (c: Ctx): number => {
    const uid = Number(c.req.param('id'));
    if (!Number.isSafeInteger(uid) || uid <= 0) throw new ApiError(400, 'INVALID_ID');
    return uid;
  };
  const json = async <S extends z.ZodType>(c: Ctx, schema: S): Promise<z.infer<S>> => {
    const raw = await guard(c);
    try { return schema.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
  };
  const guard = (c: Ctx): Promise<string> => internalBody(c, config.INTERNAL_HMAC_KEY, now());
  const summary = (r: { id: string; title: string; owner_id: number; n: number; owner_name?: string | null }) => ({ treeId: r.id, title: r.title, guessCount: r.n, ownerId: r.owner_id, ownerName: r.owner_name ?? null });

  // the bot asks before it lets a Stars payment through (pre_checkout): maintenance on = refuse
  app.get('/internal/maintenance', async (c) => {
    await guard(c);
    return c.json({ on: (await deps.maintenanceOn?.()) === true });
  });

  app.get('/internal/users/:id/tree', async (c) => {
    await guard(c);
    const uid = Number(c.req.param('id'));
    if (!Number.isSafeInteger(uid) || uid <= 0) throw new ApiError(400, 'INVALID_ID');
    const [t] = await sql<{ id: string; title: string; owner_id: number; n: number }[]>`
      select t.id, t.title, t.owner_id, t.guess_count::int as n
      from core.trees t where t.id = core.current_tree(${uid})`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    // decision 58: the best guesser (the same first slot the owner sees on the tree: best score, then the earliest) and the next level; a hidden name stays hidden (null)
    const [top] = await sql<{ display_name: string; name_hidden: boolean; score: number; total: number }[]>`
      select display_name, name_hidden, score::int as score, jsonb_array_length(answers)::int as total from core.guesses where tree_id = ${t.id} and deleted_at is null and (core.synthetic_visible() or guesser_id < 9000000000000) order by score desc, created_at, id limit 1`;
    // idea 43: with several trees /start also gives the totals (one friend counted once)
    const [all] = await sql<{ trees: number; friends: number }[]>`
      select count(distinct coalesce(t.series_id, t.id))::int as trees, count(distinct g.guesser_id)::int as friends from core.trees t
      left join core.guesses g on g.tree_id = t.id and g.deleted_at is null and (core.synthetic_visible() or g.guesser_id < 9000000000000)
      where t.owner_id = ${uid} and t.kind = 'personal' and t.deleted_at is null`;
    return c.json({ ...summary(t), top: top ? { name: top.name_hidden ? null : top.display_name, score: top.score, total: top.total } : null, next: nextLevelFor(t.n), trees: all!.trees, friends: all!.friends });
  });

  app.get('/internal/trees/:id', async (c) => {
    await guard(c);
    const id = c.req.param('id') ?? '';
    if (!UUID.test(id)) throw new ApiError(400, 'INVALID_ID');
    const [t] = await sql<{ id: string; title: string; owner_id: number; n: number; owner_name: string | null }[]>`
      select t.id, t.title, t.owner_id, t.guess_count::int as n,
             case when coalesce(us.show_name_publicly, true) then u.first_name end as owner_name
      from core.trees t join core.users u on u.id = t.owner_id left join core.user_settings us on us.user_id = t.owner_id
      where t.id = ${id.toLowerCase()} and t.deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    return c.json(summary(t));
  });

  // ARCHA.guest: the bot names the tree owner in the reply to a guest's p_ link. Only a valid, unexpired token of this server's key is read;
  // nothing is written and the token is not claimed (that is the Mini App's job, after the person connects).
  app.get('/internal/guest-trees/:token', async (c) => {
    await guard(c);
    const key = config.GUEST_TOKEN_KEY ? Buffer.from(config.GUEST_TOKEN_KEY, 'base64') : null;
    const v = key && key.length >= 32 ? verifyGuestToken(key, c.req.param('token') ?? '', Math.floor(Date.now() / 1000)) : null;
    if (!v) throw new ApiError(404, 'NOT_FOUND');
    const [t] = await sql<{ id: string; title: string; owner_id: number; n: number; owner_name: string | null }[]>`
      select t.id, t.title, t.owner_id, t.guess_count::int as n,
             case when coalesce(us.show_name_publicly, true) then u.first_name end as owner_name
      from core.trees t join core.users u on u.id = t.owner_id left join core.user_settings us on us.user_id = t.owner_id
      where t.id = ${v.treeId} and t.deleted_at is null`;
    if (!t) throw new ApiError(404, 'NOT_FOUND');
    return c.json({ treeId: t.id, title: t.title, ownerName: t.owner_name });
  });

  // The bot saw this person in the group (getChatMember / a command in the group) or saw them leave.
  app.post('/internal/groups/:chatId/members', async (c) => {
    const raw = await guard(c);
    const chatId = Number(c.req.param('chatId'));
    if (!Number.isSafeInteger(chatId) || chatId === 0) throw new ApiError(400, 'INVALID_ID');
    let b: z.infer<typeof Member>;
    try { b = Member.parse(JSON.parse(raw)); } catch { throw new ApiError(400, 'INVALID_BODY'); }
    await sql`select core.confirm_member(${chatId}, ${b.title ?? null}, ${b.userId}, ${b.present})`;
    return c.json({ ok: true });
  });

  // ARCHA.32: what the bot needs to know about a person before it answers. Never creates a user: a person who has not opened the Mini App has no row.
  app.get('/internal/users/:id/status', async (c) => {
    await guard(c);
    const uid = userId(c);
    // decision 56: the answered-questions count of the unfinished tree, only while fresh (30 days)
    const [u] = await sql<{ banned: boolean; language_code: string; notify_all: boolean | null; timezone: string; draft_answered: number | null }[]>`
      select u.banned_at is not null as banned, u.language_code, us.notify_all, u.timezone,
             case when u.draft_answered_at > now() - interval '30 days' then u.draft_answered::int end as draft_answered
      from core.users u left join core.user_settings us on us.user_id = u.id where u.id = ${uid} and u.deleted_at is null`;
    if (!u) return c.json({ exists: false, banned: false, language: null, notificationsOn: true, timezone: null, draftAnswered: null });
    return c.json({ exists: true, banned: u.banned, language: u.language_code, notificationsOn: u.notify_all ?? true, timezone: u.timezone, draftAnswered: u.draft_answered });
  });

  // ARCHA.57 G2: real players = people with a personal tree (not deleted). The bot shows it only above 1 000 and caches it for 10 minutes.
  app.get('/internal/stats/players', async (c) => {
    await guard(c);
    return c.json({ players: await countPlayers(sql) });
  });

  // the bot's /lang and first-message buttons: keeps the language the notifications are rendered in equal to the one the person chose
  app.post('/internal/users/:id/language', async (c) => {
    const uid = userId(c);
    const b = await json(c, LanguageBody);
    const r = await sql.begin(async (tx) => {
      const u = await tx`update core.users set language_code = ${b.lang}, language_chosen = true where id = ${uid} and deleted_at is null returning 1`;
      if (u.length === 0) return false;
      // user_settings.language is a foreign key to core.languages: a language the table does not know stays only in users.language_code
      await tx`update core.user_settings set language = ${b.lang}, updated_at = now() where user_id = ${uid} and exists (select 1 from core.languages where code = ${b.lang})`;
      return true;
    });
    return c.json({ updated: r });
  });

  // /stop and "turn back on": one switch for every non-transactional notification (core.enqueue_notification honours it)
  app.post('/internal/users/:id/notifications', async (c) => {
    const uid = userId(c);
    const b = await json(c, NotificationsBody);
    const r = await sql`
      insert into core.user_settings(user_id, notify_all, language)
        select u.id, ${b.on}, coalesce((select l.code from core.languages l where l.code = u.language_code), 'uz') from core.users u where u.id = ${uid} and u.deleted_at is null
      on conflict (user_id) do update set notify_all = ${b.on}, updated_at = now() returning 1`;
    return c.json({ updated: r.length > 0 });
  });

  // idea 47: "Jamlab yuborilsin" / "Har biri alohida" under a friend-answer push (the trigger of 0120 keeps notify_guess in step)
  app.post('/internal/users/:id/friend-mode', async (c) => {
    const uid = userId(c);
    const b = await json(c, FriendModeBody);
    const r = await sql`
      insert into core.user_settings(user_id, guess_mode, language)
        select u.id, ${b.mode}, coalesce((select l.code from core.languages l where l.code = u.language_code), 'uz') from core.users u where u.id = ${uid} and u.deleted_at is null
      on conflict (user_id) do update set guess_mode = ${b.mode}, updated_at = now() returning 1`;
    return c.json({ updated: r.length > 0 });
  });

  // the bot saw /start src_<code> (or ref_<id> as 'ref'): the FIRST source of a person is kept, a later one changes nothing. No account is needed or created.
  app.post('/internal/users/:id/source', async (c) => {
    const uid = userId(c);
    const b = await json(c, SourceBody);
    // decision 102 A: ref_<id> also carries the inviter (kept only with the first start, and only for a person without an account yet)
    const [r] = await sql<{ recorded: boolean }[]>`select core.record_start(${uid}, ${b.src}, ${b.referrerId ?? null}) as recorded`;
    return c.json({ recorded: r!.recorded });
  });

  // funnel events from the bot: the id is anonymised here (ANON_PEPPER) and only schema-checked props are stored
  app.post('/internal/funnel', async (c) => {
    const b = await json(c, FunnelBody);
    if (!Object.hasOwn(FunnelEvents, b.name)) throw new ApiError(400, 'INVALID_BODY');
    const name = b.name as FunnelEventName;
    if (!FunnelEvents[name].safeParse(b.props).success) throw new ApiError(400, 'INVALID_BODY');
    try { return c.json({ tracked: await track(sql, config.ANON_PEPPER, b.userId, name, b.props as never) }); } catch { return c.json({ tracked: false }); }
  });

  // ARCHA.63: the chat's letters (status message, lists, writing, early opening, blocking). Same rules as /v1: the API logic is shared (letters-core.ts).
  app.post('/internal/users/:id/letters', async (c) => {
    const uid = userId(c);
    const b = await json(c, LettersOp);
    if (b.op === 'linkCreate' || b.op === 'linkClaim' || b.op === 'gate' || b.op === 'consent' || b.op === 'age') await K.ensureUser(deps, uid, b.profile);
    // the chat gate: writing or taking a letter by link needs accepted terms + privacy (current version) and an allowed age, like the Mini App (FLOWS-2)
    const gate = async () => {
      const [g] = await sql<{ age_band: string | null; age_ok: boolean; consented: boolean; banned: boolean }[]>`
        select age_band, banned_at is not null as banned, core.age_ok(id) as age_ok,
               ${consentedSql(sql, config)} as consented
        from core.users u where id = ${uid}`;
      return g ?? { age_band: null, age_ok: false, consented: false, banned: false };
    };
    if (b.op === 'linkCreate' || b.op === 'linkClaim') { const g = await gate(); if (!g.banned) assertGate(g); }
    if (b.op === 'gate') { const g = await gate(); return c.json({ consented: g.consented, band: g.age_band, ageOk: g.age_band !== null && g.age_ok }); }
    const [u] = await sql`select 1 from core.users where id = ${uid} and deleted_at is null and banned_at is null`;
    if (!u) throw new ApiError(404, 'NO_ACCOUNT');
    if (b.op === 'age') {
      const [r] = await sql<{ result: 'ok' | 'same' | 'locked' | 'blocked' }[]>`select core.declare_age(${uid}, ${b.band}) as result`;
      return c.json({ result: r!.result });
    }
    if (b.op === 'consent') {
      { const g0 = await gate(); if (g0.age_band !== null && !g0.age_ok) throw new ApiError(403, 'AGE_RESTRICTED'); }
      for (const [kind, version] of [['terms', config.CONSENT_TERMS_VERSION], ['privacy', config.CONSENT_PRIVACY_VERSION]] as const) {
        await sql`select core.record_consent(${uid}, ${kind}, ${version}, true, 'bot', (select language_code from core.users where id = ${uid}))`;
      }
      return c.json({ consented: true });
    }
    switch (b.op) {
      case 'status': return c.json(await L.status(deps, uid));
      case 'inbox': return c.json(await L.inbox(deps, uid));
      case 'sent': return c.json(await L.sent(deps, uid));
      case 'targets': return c.json(await L.targets(deps, uid));
      case 'write': return c.json(await L.writeLetter(deps, uid, b.treeId.toLowerCase(), b.body, b.self === true), 201);
      case 'unlock': return c.json(await L.unlockOne(deps, uid, b.letterId));
      case 'unlockAll': return c.json(await L.unlockAll(deps, uid));
      case 'invoice': return c.json(await L.earlyInvoice(deps, uid, b.letterId ?? null), 201);
      case 'block': return c.json(await L.block(deps, uid, b.letterId, b.on));
      case 'delete': return c.json(await L.remove(deps, uid, b.letterId));
      case 'linkCreate': {
        if (b.greeting && b.anonymous) return c.json({ error: 'GREETING_NOT_ANONYMOUS' }, 422);
        return c.json(await K.create(deps, uid, b.body, b.anonymous, b.greeting ?? null), 201);
      }
      case 'greetingLookOn': return c.json({ on: deps.featureOn ? await deps.featureOn('greeting_look') : false });
      case 'linkClaim': {
        const r = await K.claim(deps, uid, b.code);
        return c.json({ ...r, greeting: await K.greetingInfo(deps, r.id) });
      }
      case 'greetingReminder': return c.json(await K.requestReminder(deps, uid, b.id));
      case 'linkList': return c.json(await K.list(deps, uid));
      case 'linkUnlock': return c.json(await K.unlock(deps, uid, b.id));
      case 'linkBlock': return c.json(await K.block(deps, uid, b.id, b.on));
      case 'linkInvoice': return c.json(await K.invoice(deps, uid, b.id), 201);
      case 'linkReport': return c.json(await K.report(deps, uid, b.id));
      case 'linkDelete': return c.json(await K.remove(deps, uid, b.id));
    }
  });
}
