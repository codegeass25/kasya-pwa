# KASYA PWA
Just write it. KASYA sorts it. Mobile-first money notes for Filipinos.
Live: https://kasya.mdmsportal.uk (GitHub Pages: https://codegeass25.github.io/kasya-pwa/)
Local-first IndexedDB, offline, installable. Same code = account key
on up to 3 devices with encrypted record sync via the Cloudflare
Worker/KV in worker/.
Pro ₱49/mo manual GCash via Page message — no auto-charge.

Dark mode is the default (toggle in header/Settings, persists).
Access is a 7-day trial: code from the What If Pinoy Stories Page bot
(see TRIAL-BOT-SETUP.md), validated by the Worker
(POST /api/trial/validate — KV or HMAC-signed codes) with an offline
bootstrap hash list in docs/logic.js. Deep link: /?code=<CODE>
GCash QR slot: docs/assets/gcash-qr.png (pending owner upload; placeholder
shows in paywall until pushed via assets-src base64). No complete GCash
number is shown anywhere. After trial expiry the app + install prompt are
blocked until a Pro code (30 days, ₱49) is redeemed. The same code
can be entered on another device (max 3 registered devices) and the
user's records appear there after sync; a 4th device gets
`device-limit` until the owner resets the device registry
(`POST /api/code/reset-device`, OWNER_API_KEY). Re-messaging
`KASYA TRIAL` returns the same active trial code/expiry — it never
revokes the code other devices are using and never extends the trial.

## Plano A rewards (referral + suki, automatic crediting)

GCash QR payment cannot be verified automatically: the owner still
checks the receipt sent to the Page, then approves with
`POST /api/pro/approve` (OWNER_API_KEY, `{psid, referralCode?}`), which
issues a paid Pro code tied to the buyer's Messenger PSID and returns
the code/message to send. `POST /api/code/issue` also accepts
`{plan:'pro', psid, paid:true, referralCode}`. Free/pool Pro codes
(`paid` not set) never trigger referral rewards. Everything after the
paid code activates is automatic and idempotent.

Referral:
- Every activated entitlement gets a unique `KREF-XXXXXXXX` code and
  link `https://kasya.mdmsportal.uk/?ref=<code>` (Settings card,
  Messenger `KASYA REFER` / `KASYA REWARDS`).
- Attribution is captured before first payment via Messenger
  `KASYA TRIAL KREF-...` / `KASYA PRO KREF-...`, the app `?ref=` deep
  link, or the optional referral field on the trial gate. The earliest
  valid attribution locks; later changes are ignored. Self-referral
  (same PSID, device, or entitlement) and unknown codes never lock.
- On the friend's FIRST paid Pro activation (tracked by PSID + device;
  renewals never re-trigger): friend +7 days (37-day first month),
  referrer +15 days added from `max(now, current expiry)`.
- Referrer caps: max 30 referral days credited per rolling 30 days and
  max 60 banked (unexpired) referral days. Excess waits in a pending
  ledger and is credited deterministically on later profile/activity/
  activation checks when the caps allow. Rewards are non-transferable
  and cannot be converted to cash.

Suki (genuine app usage):
- Saving a real money entry pings `POST /api/rewards/activity`
  `{code, deviceId}`; the Worker verifies the code is activated and
  registered to that account (any of its up-to-3 devices) and records
  the distinct Asia/Manila server
  date, so backdating entries cannot farm days. App opens, edits,
  demo, and tour samples never ping. Offline saves queue locally and
  sync later — the sync day is the counted day.
- Trial: 5 distinct active days => +3 days once. Pro: 20 distinct
  active days in a 30-day cycle anchored at activation => +7 days
  once per cycle.
- `POST /api/rewards/profile` `{code, deviceId}` returns plan, expiry,
  referral code/link, referred/paid counts, referral days
  earned/pending, and suki progress. Existing users whose saved state
  has no raw code re-redeem the same code in Settings to restore the
  rewards profile (idempotent, no extension).

## Account sync (same code, up to 3 devices, encrypted)

- Account identity is PSID-scoped when the code was issued for a
  Messenger PSID, so trial -> Pro (owner approve with `psid`) keeps
  the same synced records, referral ledger, and device registry.
  Codes without a PSID are scoped to that code's lineage.
- Devices register on code activation (`acct:<accountKey>` in KV,
  hashed device ids only). Legacy single-`deviceHash` records migrate
  into the registry. Rewards profile/activity and sync accept any
  registered device; unregistered devices are rejected. Suki active
  days are account-wide: two devices on the same Asia/Manila day
  count once.
- Encryption is client-side envelope encryption: a random
  AES-GCM-256 data key encrypts the whole state payload; the data key
  is wrapped with a key derived from the user's code via
  PBKDF2-HMAC-SHA-256 (210,000 iterations, random 16-byte salt per
  wrap, 12-byte IVs). `POST /api/sync/pull|push|wrap {code, deviceId}`
  stores/returns ciphertext, IVs, salts, and wrapped keys only —
  plaintext entries, names, and balances never reach the Worker/KV.
  Ciphertext is capped at 512 KB; pushes are version-checked
  (`baseVersion`, conflicts return the current blob for client merge).
- Redeeming a Pro code on a device that knows the old trial code
  rewraps the data key for the new code automatically. On a brand-new
  device with only the Pro code, Settings -> Account sync can unlock
  with the previous code once. If WebCrypto is unavailable, the app
  stays local-only and never uploads plaintext.
- Merge is local and deterministic: entries/bills/goals union by
  stable id (legacy rows get deterministic ids), bill paid state by
  latest update, scalar setup fields last-write-wins, and clear-all
  writes a `resetAt` tombstone so cleared records cannot resurrect
  from another device (records created after the reset survive).
- Sync runs after redeem, on app load, after saves (debounced), on
  reconnect, and via Settings -> Account sync -> Sync now. Offline
  changes stay dirty and retry. Demo mode and tour samples never
  sync or overwrite account records. Expired codes cannot pull;
  renewing Pro for the same PSID restores the same records.
