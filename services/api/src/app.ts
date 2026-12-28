import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { z } from 'zod';
import { routePath } from 'hono/route';
import { REGIONS, resolveLook } from '@archajon/shared';
import { recordError } from '@archajon/shared/error-digest';
import { signSession, validateInitData, verifySessionToken } from './auth.ts';
import { LANGS, emit } from './domain.ts';
import { trackSafe } from './funnel.ts';
import { dbCall } from './db-errors.ts';
import { ApiError } from './errors.ts';
import { assertGate, consentedSql } from './gate.ts';
import { policyRefusal, type CountryMode } from './policy.ts';
import { platformOf } from './devices.ts';
import { registerDevices } from './routes/devices.ts';
import { randomUUID } from 'node:crypto';
import { daysToNewYear, playersReader, shownPlayers } from './public-stats.ts';
import { featureReader } from './features.ts';
import { guardLedger, maintenanceReader } from './maintenance.ts';
import { parseBody, type AppEnv, type Deps } from './http.ts';
import { registerAccount } from './routes/account.ts';
import { registerAdmin } from './routes/admin.ts';
import { registerInternal } from './routes/internal.ts';
import { registerCardInternal } from './routes/card-internal.ts';
import { registerPointsInternal } from './routes/points-internal.ts';
import { registerGroupGameInternal } from './routes/group-game-internal.ts';
import { registerInvoices } from './routes/invoices.ts';
import { registerGifts } from './routes/gifts.ts';
import { registerSanta } from './routes/santa.ts';
import { friendsOf, registerLooks } from './routes/looks.ts';
import { registerSecrets } from './routes/secrets.ts';
import { registerBilling } from './routes/billing.ts';
import { registerContent } from './routes/content.ts';
import { registerDaily } from './routes/daily.ts';
import { registerInbox } from './routes/inbox.ts';
import { registerConsent } from './routes/consent.ts';
import { registerContentReports } from './routes/content-reports.ts';
import { registerSocial } from './routes/social.ts';
import { registerJobs } from './routes/jobs.ts';
import { registerLanding } from './routes/landing.ts';
import { registerLegal } from './routes/legal.ts';
import { registerStatic } from './routes/static.ts';
import { registerModeration } from './routes/moderation.ts';
import { registerLeaderboard } from './routes/leaderboard.ts';
import { registerLetters } from './routes/letters.ts';
import { registerLinkLetters } from './routes/link-letters.ts';
import { registerCompat } from './routes/compat.ts';
import { diagnoseIdToken, OidcError, verifyIdToken } from './oidc.ts';
import { registerFeed } from './routes/feed.ts';
import { registerTrees } from './routes/trees.ts';
import { registerGuest } from './routes/guest.ts';
import { registerFriendsTrees } from './routes/friends-trees.ts';
import { registerSocialProof } from './routes/social-proof.ts';
import { registerFindNumber } from './routes/find-number.ts';
import { registerPreparedShare } from './routes/prepared-share.ts';
import { registerChannelTrees } from './routes/channel-trees.ts';
import { registerSpin } from './routes/spin.ts';
import { registerRounds } from './routes/rounds.ts';
import { registerPlayPage } from './routes/play-page.ts';
import { registerOrnaments } from './routes/ornaments.ts';
import { registerShareCards } from './routes/share-cards.ts';
import { registerExperiments } from './routes/experiments.ts';
import { registerAvatars } from './routes/avatars.ts';

export const MAX_BODY_BYTES = 64 * 1024;
/** base64 of SELFIE_MAX_BYTES plus the JSON frame */
export const SELFIE_BODY_BYTES = 4_200_000;
const BANNED_MAY = /^\/v1\/(me\/moderation|moderation\/\d+\/appeal|me\/deletion|me\/export(\/[0-9a-f-]{36}\/download)?)$/;
/** FLOWS-2: routes open to a signed-in person who has not yet accepted the terms or declared an age (the gate itself, data rights, reporting, staff routes). */
const GATE_OPEN = /^\/v1\/(me|me\/consents|me\/age|stats|feed\/recent|reports|content-reports|admin\/.+)$/;
/** Onboarding v2 (the owner's decision 2026-12-18): a person who opens a friend's link sees the tree and its questions before accepting the terms; only submitting is refused. GET only, never the caller's own tree. */
const GATE_OPEN_READ = /^\/v1\/trees\/(?!me(?:\/|$))[^/]+(?:\/quiz)?$/;
const TREE_START_PARAM = /^tree_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export const AuthBody = z.strictObject({ initData: z.string().min(1).max(8192), startParam: z.string().max(100).optional() });
/** ARCHA.35: what the web admin sends back from Telegram's authorization redirect. The verifier is PKCE's (RFC 7636: 43-128 unreserved characters). */
export const OidcBody = z.strictObject({
  code: z.string().min(1).max(2048),
  codeVerifier: z.string().min(43).max(128).regex(/^[A-Za-z0-9\-._~]+$/),
  redirectUri: z.string().url().max(500),
  nonce: z.string().min(16).max(128),
});
export const MeBody = z
  .strictObject({ /** null = "Boshqa" (ARCHA.57 G7): the person leaves the regional ranking */ region: z.enum(REGIONS).nullable().optional(), languageCode: z.enum(LANGS).optional(), timezone: z.string().min(1).max(64).regex(/^[A-Za-z0-9_+\-/]+$/).optional(),
    /** owner decision 54: true = my Telegram photo is not shown in my ball on any tree */ hidePhoto: z.boolean().optional() })
  .refine((b) => b.region !== undefined || b.languageCode !== undefined || b.timezone !== undefined || b.hidePhoto !== undefined);

/** "GET /v1/trees/:id": the route PATTERN of the handler (or middleware) that failed, never the real path, which holds ids. For the error digest (decision 47). */
export function routeLabel(c: Context): string {
  try { return `${c.req.method} ${routePath(c) || 'unmatched'}`; } catch { return `${c.req.method} unmatched`; }
}

export function createApp(rawDeps: Deps): Hono<AppEnv> {
  const maintenanceOn = maintenanceReader(rawDeps.sql, rawDeps.now);
  const deps: Deps = { ...rawDeps, ledger: guardLedger(rawDeps.ledger, maintenanceOn), maintenanceOn, featureOn: featureReader(rawDeps.sql, rawDeps.now) };
  const { sql, config, ledger, now } = deps;
  const app = new Hono<AppEnv>();
  const limits = deps.limits ?? { perUser: 240, writesPerUser: 60, authPerIp: 30 };
  const hit = async (c: Context, key: string, max: number) => {
    const [r] = await sql<{ ok: boolean }[]>`select core.hit_rate_limit(${key}, 60, ${max}) as ok`;
    if (!r!.ok) { c.header('retry-after', '60'); throw new ApiError(429, 'RATE_LIMITED'); }
  };

  // security headers on everything (the API serves JSON only; nothing here is meant to be framed, sniffed or cached)
  app.use('*', async (c, next) => {
    await next();
    c.header('x-content-type-options', 'nosniff');
    c.header('referrer-policy', 'no-referrer');
    c.header('strict-transport-security', 'max-age=31536000; includeSubDomains');
    // the Mini App files (routes/static.ts) bring their own CSP, which allows Telegram's web clients to frame them; frame-ancestors replaces x-frame-options there
    if (!c.res.headers.has('content-security-policy')) {
      c.header('x-frame-options', 'DENY');
      c.header('content-security-policy', "default-src 'none'; frame-ancestors 'none'");
    }
    if (!c.res.headers.has('cache-control')) c.header('cache-control', 'no-store');
  });

  // ARCHA.64 K7: the bot's selfie upload is the one body that may be big (a base64 photo, still capped); every other route keeps the small cap
  const small = bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: 'PAYLOAD_TOO_LARGE' }, 413) });
  const selfie = bodyLimit({ maxSize: SELFIE_BODY_BYTES, onError: (c) => c.json({ error: 'PAYLOAD_TOO_LARGE' }, 413) });
  app.use('*', (c, next) => (c.req.method === 'POST' && /^\/internal\/users\/[0-9]+\/card\/selfie$/.test(c.req.path) ? selfie(c, next) : small(c, next)));

  app.onError((err, c) => {
    // Decision 47: only the unexpected (a non-ApiError, or an ApiError that is a 5xx such as a dependency being down) reaches the owner's grouped digest; the other ApiErrors are the client's mistakes.
    if (!(err instanceof ApiError) || err.status >= 500) recordError('api', err, routeLabel(c));
    if (err instanceof ApiError) return c.json({ error: err.code }, err.status);
    // Log the class only: messages from drivers may contain query values.
    console.error('unhandled error', err instanceof Error ? err.name : 'unknown');
    return c.json({ error: 'INTERNAL' }, 500);
  });
  app.notFound((c) => c.json({ error: 'NOT_FOUND' }, 404));

  app.get('/health', async (c) => {
    try {
      await sql`select 1`;
      return c.json({ ok: true, db: 'up' });
    } catch {
      return c.json({ ok: false, db: 'down' }, 503);
    }
  });

  app.post('/v1/auth', async (c) => {
    // behind the Cloudflare tunnel the client address is in cf-connecting-ip; without it (local tests, direct calls) there is nothing to key on
    const ip = c.req.header('cf-connecting-ip');
    if (ip) await hit(c, `auth:${ip.slice(0, 64)}`, limits.authPerIp);
    const body = await parseBody(c, AuthBody);
    const r = validateInitData(body.initData, {
      botToken: config.BOT_TOKEN,
      maxAgeSeconds: config.INITDATA_MAX_AGE_SECONDS,
      nowMs: now(),
    });
    if (!r.ok) throw new ApiError(401, r.reason === 'EXPIRED' ? 'INIT_DATA_EXPIRED' : 'INVALID_INIT_DATA');
    const { user } = r.data;
    // The signed start_param wins over the client-supplied one.
    const treeMatch = TREE_START_PARAM.exec(r.data.startParam ?? body.startParam ?? '');

    const result = await sql.begin(async (tx) => {
      // The referrer is resolved BEFORE the insert and written only on insert: it is immutable afterwards by construction.
      let referrerId: number | null = null;
      if (treeMatch) {
        const [t] = await tx<{ owner_id: number }[]>`select owner_id from core.trees where id = ${treeMatch[1]!.toLowerCase()}::uuid`;
        if (t && t.owner_id !== user.id) referrerId = t.owner_id;
      }
      // decision 102 A: the inviter of a first /start ref_<id> (the bot stored it in core.user_sources; that row only ever takes a valid inviter)
      if (referrerId === null) {
        const [s] = await tx<{ referrer_id: string }[]>`select s.referrer_id from core.user_sources s join core.users r on r.id = s.referrer_id and r.deleted_at is null where s.user_id = ${user.id} and s.referrer_id is not null`;
        if (s && Number(s.referrer_id) !== user.id) referrerId = Number(s.referrer_id);
      }
      // language_code is only set on insert (always uz: ARCHA.32, never Telegram's language) so a later PUT /v1/me or bot choice is not overwritten at the next login.
      const [row] = await tx<{ inserted: boolean; region: string | null; language_code: string; language_chosen: boolean; timezone: string; banned_at: Date | null }[]>`
        insert into core.users (id, username, first_name, language_code, is_premium, referrer_id)
        values (${user.id}, ${user.username}, ${user.firstName}, 'uz', ${user.isPremium}, ${referrerId})
        on conflict (id) do update
          set username = excluded.username, first_name = excluded.first_name,
              is_premium = excluded.is_premium, last_seen_at = now()
          where core.users.age_band is distinct from 'under13'
        returning (xmax = 0) as inserted, region, language_code, language_chosen, timezone, banned_at`;
      // ARCHA.32: a person who declared under 13 is wiped (core.declare_age) and must not get an account back: the conflict update above is skipped for them
      if (!row) throw new ApiError(403, 'AGE_RESTRICTED');
      // #15: a blocked person still gets a session, but the /v1/* middleware lets it reach only BANNED_MAY (the decision, the appeal, the data rights)
      if (row.inserted) await emit(tx, 'user.registered.v1', { userId: user.id, referrerId });
      return { row, referrerId, restricted: row.banned_at !== null };
    });

    // Onboarding v2: a person who has not chosen a language may already have chosen one in the bot (kept there, nothing in the account when they never opened the Mini App):
    // ask the bot once per login while nothing is chosen; a bot that does not answer in 0.7 s changes nothing
    let { language_code: languageCode, language_chosen: languageChosen } = result.row;
    if (!languageChosen && !result.restricted && deps.botLanguage) {
      const fromBot = await deps.botLanguage.get(user.id).catch(() => null);
      if (fromBot && /^[a-z]{2,3}$/.test(fromBot)) {
        const [set] = await sql<{ language_code: string }[]>`update core.users set language_code = ${fromBot}, language_chosen = true where id = ${user.id} and not language_chosen returning language_code`;
        if (set) { languageCode = set.language_code; languageChosen = true; }
      }
    }

    // ARCHA.62 B5: the referral point is no longer paid for opening the app; it is paid when the newcomer creates a tree or guesses on the inviter's tree (routes/trees.ts)

    if (!result.restricted) await trackSafe(sql, config.ANON_PEPPER, user.id, 'miniapp_opened', {});
    // Qurilmalar: every sign-in is a session row with the client's platform (initData carries none: the User-Agent decides, best effort)
    const issuedMs = now();
    const jti = randomUUID();
    const platform = platformOf(c.req.header('user-agent'));
    await sql`insert into core.user_sessions(jti, user_id, issued_at, expires_at, platform) values (${jti}::uuid, ${user.id}, to_timestamp(${issuedMs / 1000}), to_timestamp(${issuedMs / 1000 + config.SESSION_TTL_SECONDS}), ${platform})`;
    await sql`insert into core.user_clients(user_id, platform, last_seen) values (${user.id}, ${platform}, now()) on conflict (user_id) do update set platform = excluded.platform, last_seen = now()`;
    const token = signSession(user.id, issuedMs, config.SESSION_TTL_SECONDS, config.SESSION_KEY, jti);
    return c.json({
      token,
      expiresIn: config.SESSION_TTL_SECONDS,
      user: { id: user.id, firstName: user.firstName, languageCode, languageChosen, region: result.row.region, timezone: result.row.timezone, isNew: result.row.inserted },
      restricted: result.restricted,
    });
  });

  // ARCHA.35 web login for STAFF: Telegram's OIDC code -> id_token -> the verified Telegram id -> a session token. It never creates a user (no consent or
  // age gate runs here): only a person who already has an admin role and a live, unbanned account gets a token, and every refusal is the same 401.
  app.post('/v1/auth/oidc', async (c) => {
    const ip = c.req.header('cf-connecting-ip');
    if (ip) await hit(c, `auth:${ip.slice(0, 64)}`, limits.authPerIp);
    const body = await parseBody(c, OidcBody);
    const clientId = config.TG_OIDC_CLIENT_ID;
    const redirects = (config.TG_OIDC_REDIRECT_URIS ?? '').split(',').map((u) => u.trim()).filter(Boolean);
    if (!clientId || !config.TG_OIDC_CLIENT_SECRET || redirects.length === 0 || !deps.oidc) throw new ApiError(503, 'NOT_CONFIGURED');
    if (!redirects.includes(body.redirectUri)) { console.warn('oidc refused: redirect_uri is not in TG_OIDC_REDIRECT_URIS'); throw new ApiError(401, 'UNAUTHORIZED'); }
    let login;
    let idTokenForLog = '';
    try {
      const idToken = await deps.oidc.exchange({ code: body.code, codeVerifier: body.codeVerifier, redirectUri: body.redirectUri });
      idTokenForLog = idToken;
      login = await verifyIdToken(idToken, { clientId, nonce: body.nonce, nowMs: now(), port: deps.oidc });
    } catch (e) {
      if (e instanceof OidcError && e.kind === 'UNAVAILABLE') throw new ApiError(502, 'OIDC_UNAVAILABLE');
      if (e instanceof OidcError) { console.warn(`oidc refused: ${e.detail ?? e.kind}`); throw new ApiError(401, 'UNAUTHORIZED'); }
      throw e;
    }
    if (!login) { console.warn(`oidc refused: id_token ${idTokenForLog ? diagnoseIdToken(idTokenForLog, { clientId, nonce: body.nonce, nowMs: now() }) : 'not received'}`); throw new ApiError(401, 'UNAUTHORIZED'); }
    const [u] = await sql<{ id: number; first_name: string; language_code: string; language_chosen: boolean; region: string | null; banned_at: Date | null }[]>`
      select u.id, u.first_name, u.language_code, u.language_chosen, u.region, u.banned_at from core.users u join core.admin_users a on a.user_id = u.id
      where u.id = ${login.telegramId} and u.deleted_at is null and u.age_band is distinct from 'under13'`;
    if (!u) { console.warn(`oidc refused: telegram id ${login.telegramId} has no live admin role`); throw new ApiError(401, 'UNAUTHORIZED'); }
    if (u.banned_at) throw new ApiError(403, 'BANNED');
    await sql`update core.users set last_seen_at = now() where id = ${u.id}`;
    const token = signSession(u.id, now(), config.ADMIN_SESSION_TTL_SECONDS, config.SESSION_KEY);
    return c.json({ token, expiresIn: config.ADMIN_SESSION_TTL_SECONDS, user: { id: u.id, firstName: u.first_name, languageCode: u.language_code, languageChosen: u.language_chosen, region: u.region, isNew: false }, restricted: false });
  });

  // Everything below /v1 needs a valid, unexpired session token and a non-banned user.
  app.use('/v1/*', async (c, next) => {
    if (c.req.path === '/v1/auth') return next();
    if (c.req.path.startsWith('/v1/guest/')) return next();   // idea 31: anonymous browser play; the handlers limit and check everything they touch
    const m = /^Bearer (\S+)$/.exec(c.req.header('authorization') ?? '');
    const session = m ? verifySessionToken(m[1]!, now(), config.SESSION_KEY) : null;
    if (session === null) throw new ApiError(401, 'UNAUTHORIZED');
    const uid = session.uid;
    const [u] = await sql<{ banned_at: Date | null; revoked: boolean; session_ok: boolean; age_band: string | null; age_ok: boolean; purchase_ok: boolean; country_mode: CountryMode; consented: boolean }[]>`
      select banned_at, (${session.jti}::uuid is null or exists (select 1 from core.user_sessions s where s.jti = ${session.jti}::uuid and s.revoked_at is null)) as session_ok, (sessions_revoked_at is not null and ${session.iat} <= extract(epoch from sessions_revoked_at)::bigint) as revoked, age_band, core.age_ok(id) as age_ok, core.age_ok(id, true) as purchase_ok, core.country_mode(u.country_code) as country_mode,
             ${consentedSql(sql, config)} as consented
      from core.users u where id = ${uid}`;
    // ARCHA.30 "revoke sessions": a token issued at or before the moment staff revoked them is dead (a fresh login after it works)
    if (!u || u.revoked || !u.session_ok) throw new ApiError(401, 'UNAUTHORIZED');
    // a banned user must still be able to see the decision, appeal it and use the data rights (deletion, export)
    if (u.banned_at && !BANNED_MAY.test(c.req.path)) throw new ApiError(403, 'BANNED');
    // FLOWS-2: the API itself refuses everything else until terms + privacy (at the required version) and an allowed age exist
    let gateOpen = true;
    if (!u.banned_at && !GATE_OPEN.test(c.req.path) && !BANNED_MAY.test(c.req.path)) {
      try { assertGate(u); } catch (e) {
        // a missing acceptance or age may still READ a friend's tree and quiz; a refused age (AGE_RESTRICTED) and every other route stay closed
        const readOnly = (c.req.method === 'GET' || c.req.method === 'HEAD') && GATE_OPEN_READ.test(c.req.path);
        if (!(readOnly && e instanceof ApiError && (e.code === 'CONSENT_REQUIRED' || e.code === 'AGE_REQUIRED'))) throw e;
        gateOpen = false;
      }
    }
    // G17: the country's policy (blocked: every gated route; limited: no Stars purchases) and the purchase age; after the gate, so a missing age still says AGE_REQUIRED
    if (!BANNED_MAY.test(c.req.path)) { const refused = policyRefusal({ mode: u.country_mode, purchaseOk: u.purchase_ok }, c.req.method, c.req.path); if (refused) throw refused; }
    c.set('userId', uid);
    c.set('sessionJti', session.jti);
    c.set('gateOpen', gateOpen);
    await hit(c, `u:${uid}`, limits.perUser);
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') await hit(c, `w:${uid}`, limits.writesPerUser);
    return next();
  });

  app.get('/v1/me', async (c) => {
    const uid = c.get('userId');
    const [u] = await sql<{ id: number; created_ms: number; first_name: string; username: string | null; region: string | null; language_code: string; timezone: string; has_tree: boolean; look: unknown; hide_photo: boolean; draft_answered: number | null; invited_by: { name: string | null; treeId: string | null } | null }[]>`
      select u.id, (extract(epoch from u.created_at) * 1000)::float8 as created_ms, u.first_name, u.username, u.region, u.language_code, u.timezone, u.look, coalesce(own.hide_photo, false) as hide_photo,
             exists(select 1 from core.trees where owner_id = u.id and kind = 'personal' and deleted_at is null) as has_tree,
             case when u.draft_answered_at > now() - interval '30 days' then u.draft_answered::int end as draft_answered,
             case when r.id is null then null else jsonb_build_object(
               'name', case when coalesce(us.show_name_publicly, true) and exists(
                 select 1 from core.trees it where it.owner_id = r.id and it.kind = 'personal' and it.deleted_at is null and it.visibility = 'link'
               ) then r.first_name end,
               'treeId', core.current_tree(r.id)
             ) end as invited_by
      from core.users u
      left join core.users r on r.id = u.referrer_id and r.deleted_at is null
      left join core.user_settings us on us.user_id = r.id
      left join core.user_settings own on own.user_id = u.id
      where u.id = ${uid}`;
    if (!u) throw new ApiError(404, 'NOT_FOUND');
    // tree workshop: the saved look resolved against what the ledger says the person owns; if the ledger is down the free looks still answer
    let owned: string[] = []; let pro = false;
    try { const e = await ledger.entitlements(uid); owned = e.items.map((i) => i.id); pro = e.pro.active; } catch { /* the profile stays available */ }
    const friends = await friendsOf(sql, uid);   // idea 50: a background opened by friends
    return c.json({ id: u.id, createdAt: u.created_ms, firstName: u.first_name, username: u.username, region: u.region, languageCode: u.language_code, timezone: u.timezone, hasTree: u.has_tree, draftAnswered: u.draft_answered, invitedBy: u.invited_by ?? null, hidePhoto: u.hide_photo, look: resolveLook(u.look, owned, pro, friends) });
  });

  // the numbers of the first screen (open to a person who has not accepted the terms yet: they are not personal): players above 1 000, days to New Year inside the 45-day window
  const countPlayers = playersReader(sql, now);
  app.get('/v1/stats', async (c) => c.json({ players: shownPlayers(await countPlayers()), days: daysToNewYear(now()) }));

  app.put('/v1/me', async (c) => {
    const uid = c.get('userId');
    const b = await parseBody(c, MeBody);
    // the device time zone (W3): validated, rate limited and applied to the owner's closed wishes by one database function
    if (b.timezone !== undefined) await dbCall(() => sql`select * from core.set_user_timezone(${uid}, ${b.timezone!})`);
    const [u] = await sql<{ region: string | null; language_code: string; timezone: string }[]>`
      update core.users set region = case when ${b.region !== undefined} then ${b.region ?? null}::text else region end, language_code = coalesce(${b.languageCode ?? null}, language_code),
        language_chosen = language_chosen or ${b.languageCode !== undefined}
      where id = ${uid} returning region, language_code, timezone`;
    // onboarding v2: a language chosen in the Mini App is the bot's language too (best effort: the bot may be down, the account already has it)
    // owner decision 54: the settings row may not exist yet (it is created lazily, like the bot's /stop does)
    if (b.hidePhoto !== undefined) {
      await sql`
        insert into core.user_settings(user_id, hide_photo, language)
          select u.id, ${b.hidePhoto}, coalesce((select l.code from core.languages l where l.code = u.language_code), 'uz') from core.users u where u.id = ${uid}
        on conflict (user_id) do update set hide_photo = ${b.hidePhoto}, updated_at = now()`;
    }
    if (b.languageCode !== undefined && deps.botLanguage) void deps.botLanguage.set(uid, b.languageCode).catch(() => undefined);
    return c.json({ region: u?.region ?? null, languageCode: u?.language_code, timezone: u?.timezone });
  });

  registerFeed(app, deps);
  registerTrees(app, deps);
  registerGuest(app, deps);
  registerFriendsTrees(app, deps);
  registerSocialProof(app, deps);
  registerFindNumber(app, deps);
  registerPreparedShare(app, deps);
  registerChannelTrees(app, deps);
  registerSpin(app, deps);
  registerRounds(app, deps);
  registerPlayPage(app, deps);
  registerOrnaments(app, deps);
  registerShareCards(app, deps);
  registerExperiments(app, deps);
  registerAvatars(app, deps);
  registerLetters(app, deps);
  registerLinkLetters(app, deps);
  registerCompat(app, deps);
  registerLeaderboard(app, deps);
  registerContent(app, deps);
  registerContentReports(app, deps);
  registerSocial(app, deps);
  registerAccount(app, deps);
  registerModeration(app, deps);
  registerSecrets(app, deps);
  registerInvoices(app, deps);
  registerLooks(app, deps);
  registerBilling(app, deps);
  registerDaily(app, deps);
  registerInbox(app, deps);
  registerConsent(app, deps);
  registerJobs(app, deps);
  registerAdmin(app, deps);
  registerInternal(app, deps);
  registerCardInternal(app, deps);
  registerPointsInternal(app, deps);
  registerGroupGameInternal(app, deps);
  registerGifts(app, deps);
  registerDevices(app, deps);
  registerSanta(app, deps);
  registerStatic(app, deps);
  registerLegal(app, deps);
  registerLanding(app, deps);
  return app;
}
