# Browser play (`/play/<tree>`, guest tokens): server setup

Feature: a guest plays a tree in the browser with no sign-up; the result is claimed later by a connected person (idea 31).
Code: `services/api/src/routes/guest.ts`, `play-page.ts`, `guest-token.ts`; migration 0096 (`core.guest_tokens_used`).

## 1. Cloudflare tunnel ingress (server only, not in the repo)

The tunnel file `/etc/cloudflared/archajon.yml` routes only some paths to the API. `play` must be in that list, or `https://<domain>/play/<tree>` answers 404 from the tunnel and never reaches the API.

Route list (after the change): `app|admin|v1|privacy|terms|l|health|play`.

Steps (in this order):
1. Keep a backup next to the file (`sudo cp /etc/cloudflared/archajon.yml /etc/cloudflared/archajon.yml.bak-<date>`).
2. Edit the path rule to add `play`.
3. `sudo cloudflared tunnel ingress validate` must say OK.
4. `sudo systemctl restart cloudflared-archajon`.
5. Check: `curl -s -o /dev/null -w "%{http_code}\n" https://<domain>/play/00000000-0000-4000-8000-000000000000` answers 404 from the API (a JSON 404 body, not the tunnel's own page).

Rollback: copy the backup back, validate, restart `cloudflared-archajon`.

## 2. `GUEST_TOKEN_KEY` (secret, server only)

- Name: `GUEST_TOKEN_KEY`, base64, at least 40 characters (the API decodes it and needs 32 bytes or more).
- Read by `archajon-api` only, from `/home/ubuntu/apps/archajon/env/api.env` (the unit's `EnvironmentFile`).
- Never write the value into the repo, a log or a chat. Keep a backup of `api.env` next to itself before editing.
- Set it: add the line to `api.env`, then restart `archajon-api` under the deploy lock (`flock /home/ubuntu/deploy.lock ...`).
- Off switch: remove the line from `api.env`, restart `archajon-api`. `/play/*` and `/v1/guest/*` then answer 404. Tokens already issued stop working.
- Rotation: changing the key invalidates tokens issued in the last 24 hours.

## 3. Deploy check

After a deploy that touches the guest code, confirm on the server (127.0.0.1 port of the API): `/play/<uuid>` answers 404 when the key is off, and 200 when it is on. The public check in step 1.5 covers the tunnel.
