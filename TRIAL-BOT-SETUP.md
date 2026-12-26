# KASYA unique codes — one code, one device (anti-share)

Shared campaign code is DEAD after migration: once the Worker has KV
bound (`/health` → `"uniqueCodes":true`), the app rejects the old
shared bootstrap code. Every user gets a UNIQUE code, bound to the
first device that activates it. Same device re-activates fine (same
expiry); another device gets "Nagamit na kana nga code sa laing device".
Trial 7 days / Pro 30 days from FIRST activation. One free trial per
Messenger user (PSID).

## Bot workflow (unique code per message)

Meta Business Suite instant/keyword auto-reply can only send ONE
shared text — it CANNOT generate unique codes. Use the Worker webhook:

1. Bind KV `KASYA_KV` to kasya-ai Worker, redeploy `worker/src/index.js`.
2. Secrets: `META_VERIFY_TOKEN` (invent), `META_APP_SECRET` (Meta app),
   `PAGE_ACCESS_TOKEN` (Page token with pages_messaging), `OWNER_API_KEY`.
3. Meta app → Messenger → Webhooks: callback
   `https://kasya-ai.akashiangelroy.workers.dev/webhook/messenger`,
   verify token = META_VERIFY_TOKEN, subscribe Page to `messages`.
4. Turn OFF the old instant-reply shared-code automation.
5. User messages "KASYA TRIAL" → bot issues unique `KAHOY7-XXXXXXXX`
   for that PSID (repeat message returns same code; after trial used,
   bot upsells Pro). "KASYA PRO" → bot sends GCash QR image + steps.
   Other messages → FAQ reply.
6. Pro: after verifying ₱49 receipt, issue unique Pro code:
   `POST /api/code/issue {"plan":"pro","psid":"<psid>"}` (owner key)
   and send it to the user. Never post codes publicly.

## Code pool fallback (no webhook yet)

`POST /api/code/pool {"count":50,"plan":"trial"}` (owner key) returns
50 unique unbound codes — paste ONE per user manually in Messenger.
Each still binds to first device. Do NOT put a pool code in an
auto-reply (first user binds it, everyone else gets "bound").

## Owner ops

- Issue: `POST /api/code/issue {"plan":"trial|pro","psid":"..."}`
- Activate (app): `POST /api/code/activate {"code","deviceId"}`
- Lost/new phone: `POST /api/code/reset-device {"code"}` (owner key) —
  next activation rebinds, expiry unchanged.
- Revoke: `POST /api/trial/revoke {"code"}` (owner key).
- Device id = random UUID in app localStorage (hashed in KV; PSID also
  hashed). Clearing app storage = new device → needs owner reset.
