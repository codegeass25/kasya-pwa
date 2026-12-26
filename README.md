# KASYA PWA
Just write it. KASYA sorts it. Mobile-first money notes for Filipinos.
Live: https://kasya.mdmsportal.uk (GitHub Pages: https://codegeass25.github.io/kasya-pwa/)
Local-first IndexedDB, offline, installable. Optional Cloudflare Worker sync in worker/ (KV + OWNER_API_KEY secret).
Pro ₱49/mo manual GCash via Page message — no auto-charge.

Dark mode is the default (toggle in header/Settings, persists).
Access is a 7-day trial: code from the What If Pinoy Stories Page bot
(see TRIAL-BOT-SETUP.md), validated by the Worker
(POST /api/trial/validate — KV or HMAC-signed codes) with an offline
bootstrap hash list in docs/logic.js. Deep link: /?code=<CODE>
GCash QR slot: docs/assets/gcash-qr.png (pending owner upload; placeholder
shows in paywall until pushed via assets-src base64). No complete GCash
number is shown anywhere. After trial expiry the app + install prompt are
blocked until a Pro code (30 days, ₱49) is redeemed.
