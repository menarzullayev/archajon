# Landing page (`/`): build and deploy

The page a person sees when they open the domain in a browser outside Telegram (`https://archajon.bugvector.uz/`, later `archajon.uz`). Source: `apps/landing`. Served by the API service (`services/api/src/routes/landing.ts`), like the Mini App (`/app/`) and the legal pages (`/privacy`, `/terms`).

## What it is

| Part | Where |
|---|---|
| Texts, 7 languages (uz ru en kk tg tr ar; the headline is the product tagline from `packages/shared` i18n) | `apps/landing/src/texts.ts` |
| One static HTML per language, built at build time (QR code of the bot link inside) | `apps/landing/src/page.ts`, `scripts/build-pages.ts` -> `dist/pages/<lang>.html` |
| Fallback tree picture (Stitch image, `public/tree-fallback.jpg`): shown only on devices that cannot run 3D; a 3D-capable device hides it at once (class `wants3d`) so the page never flashes a second look of the tree | `src/page.ts`, `src/main.ts` |
| Glowing particle 3D tree (three.js, lazy chunk, starts right away) | `src/glow-scene.ts`, started by `src/main.ts` only when WebGL2 works, no reduced motion, no data saver; if WebGL refuses at the last moment the picture comes back |
| Pictures: share card 1200x630, "how it works" illustration, favicon, fallback tree | `apps/landing/public/` |

`GET /` picks the language from `?lang=xx`, else `Accept-Language`, else Uzbek, fills four placeholders per request and sends it under a strict CSP (no inline style or script). Placeholders: `@@BASE@@` (`PUBLIC_BASE_URL`, else the request origin), `@@PLAYERS@@` (people with a personal tree, cached 5 minutes, chip shown only above 1 000, like the bot), `@@DAYS@@` (days to 1 January in Tashkent, shown from 45 days out up to 30 December, like the bot).

Every "Telegramda o'ynash" button opens `https://t.me/archajon_game?start=src_web`: the API counts `src_web` as the marketing source "web", so landing visits that reach the bot are measurable with the existing funnel.

Files are served under `/l/*` (hashed files: one year, immutable). The page templates in `pages/` are reachable only through `/`.

## Deploy (owner's server; nothing here changes other services)

1. Build (repo root, after `git pull`, every deploy that touches `apps/landing`): `pnpm install --frozen-lockfile && pnpm --filter @archajon/landing build`. Output: `apps/landing/dist/` (not in git). The build fails when a file is over its size budget (`scripts/check-bundle.mjs`).
2. API env (`~/apps/archajon/env/api.env`): `LANDING_DIST_DIR=<repo>/apps/landing/dist` (absolute path). `PUBLIC_BASE_URL` is already set. Unset `LANDING_DIST_DIR` = the page is off (404).
3. Restart the API: `sudo systemctl restart archajon-api`.
4. Cloudflare tunnel ingress (`/etc/cloudflared/archajon.yml`, service `cloudflared-archajon`): the API rule must also match `/` and `/l/...`. Change the path regex of the API rule from
   `^/((app|admin|v1|privacy|terms)(/.*)?|health)$` to
   `^/((app|admin|v1|privacy|terms|l)(/.*)?|health)?$`
   (the trailing `?` makes the bare `/` match). Keep a copy of the old file first, then `sudo systemctl restart cloudflared-archajon`.
5. Check: `curl -sI https://<domain>/` -> 200 `text/html`, `content-security-policy: default-src 'none'; script-src 'self'; ...`; `curl -s https://<domain>/?lang=ru | grep '<html lang'` -> `ru`; `curl -sI https://<domain>/l/og.jpg` -> 200 `image/jpeg`; `/app/` and `/health` still answer as before.

Careful: do not probe `/l/...` file URLs through the public domain BEFORE the tunnel rule is applied. Cloudflare caches the 404 of static-looking paths (`.jpg`, `.js`, ...) for 4 hours (this happened to `/l/og.jpg`; the page now links `/l/og.jpg?v=1`, bump `v` if it happens again). Test through `http://127.0.0.1:8030` first.

Rollback: restore the old tunnel file and restart `cloudflared-archajon` (the domain root answers 404 again), or unset `LANDING_DIST_DIR`.

## Limits and open items

- kk, tg, tr and ar texts are AI translations nobody has proofread (same status as the legal texts in those languages); the test only checks they are complete.
- The 3D scene is measured only in a desktop browser; on a real low-end phone its frame rate is unmeasured (it lowers its own quality after 90 slow frames and is off for reduced motion and data saver).
- Not done: a monitor check for `/`, click analytics beyond the `src_web` start source, a Russian/other-language Open Graph card (one language-free picture is used).
