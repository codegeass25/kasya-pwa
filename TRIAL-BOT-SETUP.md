# KASYA trial code bot — Page auto-reply setup

Goal: anyone who messages the **What If Pinoy Stories** Page gets the
7-day KASYA trial code automatically. No code = app stays locked
(trial gate in the PWA). Code expiry: **7 days from first activation**
on the user's phone.

## The code (current campaign)

```
KAHOY7-37QJ74
```

Deep link (auto-unlocks, no typing):
`https://kasya.mdmsportal.uk/?code=KAHOY7-37QJ74`

## Exact auto-reply text (paste as-is)

```
Kumusta, Pare! 🌿 Mao ni imong KASYA 7-day FREE trial code:

KAHOY7-37QJ74

I-open ni nga link, ma-unlock dayon:
https://kasya.mdmsportal.uk/?code=KAHOY7-37QJ74

O adto sa kasya.mdmsportal.uk ug i-type ang code.
Isulat lang imong kwarta sama sa chat — si KASYA AI na mo-sort sa Cash In / Cash Out. Libre 7 ka adlaw, walay card kinahanglan. Enjoy, Pare! 😭🤣
```

## Setup in Meta Business Suite (desktop — keyword automations are desktop-only)

There is **no facebook-cli/connector command for inbox automations**;
this must be clicked in Meta Business Suite (browser task for parent).

1. business.facebook.com → select the correct Page (What If Pinoy Stories).
2. **Inbox → Automations → Create automation.**
3. **Primary (instant):** choose **Auto reply / Instant reply** →
   channel **Messenger** (add Instagram if wanted) → paste the exact
   text above → Save → toggle **Status ON**.
   - Instant reply fires on a person's *first* message to the Page.
   - It does not send while Page messaging status is Away, and
     turning on Meta Business Agent pauses automations.
4. **Keyword (returning users):** Create automation → **Custom keywords**
   → keywords (max 5, **case-sensitive, exact match**):
   `KASYA TRIAL`, `KASYA`, `TRIAL`, `CODE`, `KAHOY`
   → same reply text → Save → Status ON.
   - ⚠️ Meta sends keyword replies **after 15 minutes** unless you
     reply manually first — that's why Instant reply (step 3) is the
     primary path; keywords are the fallback for repeat messagers.
5. Optional: **Comment to message** automation with keyword `KASYA`
   so commenters on episodes get the code by Messenger.
6. Test: message the Page from another account → code should arrive;
   open the deep link → trial unlocks, Settings shows days left.

## Pro payment reply (after trial expires)

App blocks all use + install prompt after the 7-day trial until a
**Pro code** (30 days, ₱49/month) is entered. Paywall shows the GCash
QR image slot (`docs/assets/gcash-qr.png` — **pending owner upload**;
placeholder shows until the file is pushed) and **never a complete
GCash number**.

Keyword automation `KASYA PRO` / `PRO` reply text (attach the QR image
to the automation message if Business Suite offers image attachment;
otherwise send the QR image manually when they message):

```
⭐ KASYA Pro ₱49/month, Pare!

1) Scan ang GCash QR nga naa sa app (kasya.mdmsportal.uk) o sa ubos nga picture. QR only — walay number nga i-share, ayaw pag-send sa laing number.
2) Bayad ₱49.
3) I-send dinhi ang resibo/screenshot.
4) Hatagan ka namo og Pro code (30 ka adlaw) — ibutang sa app para ma-unlock balik.

Salamat sa support, Pare! 🌿
```

After verifying the receipt, give a Pro code: bootstrap code
(owner-held, rotate via tools/generate-trial-codes.mjs + PRO_CODE_HASHES)
or a signed one-off: `POST /api/trial/generate {"plan":"pro","days":30}`
(owner key) → `KP.…` code. Never post the Pro code publicly.

## Rotating / revoking the code

- **New campaign code:** `node tools/generate-trial-codes.mjs 1 KAHOY7`
  → add its hash to `TRIAL_CODE_HASHES` in `docs/logic.js`, bump
  `docs/sw.js` cache, push, update the bot reply text.
- **Revoke instantly (Worker KV):** bind `KASYA_KV` to kasya-ai, then
  `POST /api/trial/revoke {"code":"KAHOY7-37QJ74"}` with
  `Authorization: Bearer <OWNER_API_KEY>` — app checks Worker first,
  so revoked beats the offline bootstrap list when online.
- **Signed one-off codes (no KV):** set Worker secret `TRIAL_SECRET`,
  then `POST /api/trial/generate {"days":7}` with the owner key →
  returns a `K7.…` code that self-expires in 7 days. Good for giving
  individual codes manually.
- Seed KV with a fixed expiry instead of per-device:
  `wrangler kv key put --binding KASYA_KV "trial:KAHOY7-37QJ74" '{"expiresAt":<ms>}'`

## Worker deploy needed for server validation

Redeploy `worker/src/index.js` to the **kasya-ai** Worker (keep AI
binding + AI_MODEL var), set secrets `TRIAL_SECRET` (new) and
`OWNER_API_KEY` if not set, optionally bind KV as `KASYA_KV`.
Verify: `GET /health` → `"trial":true`;
`POST /api/trial/validate {"code":"KAHOY7-37QJ74"}` → ok (KV-seeded)
or `reason:"unknown"` (app then uses bootstrap list — still unlocks).
Until redeploy, the gate works via the bootstrap hash list + localStorage.
