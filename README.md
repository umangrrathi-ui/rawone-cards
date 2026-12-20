# RAWONE Cards

Digital visiting cards (NFC + QR) for doctors, jewellers, real estate and sales teams.
Users sign up, build their own one-screen card, customise it and share it at `card.rawone.co.in/<username>`.

Rules for this repo: **read `ENGINEERING.md` first** (RAWONE Engineering & Security Playbook v1.1).
Full product plan: the "RAWONE Cards — SaaS plan" doc in Claude.

## Status

Phase 1 (MVP) code complete. Next: run it on the VPS behind the existing Traefik, then go live.

- [x] Corporate one-screen card design system (6 designs), custom colours, logo, once-only photo effects
- [x] Showroom (`/showroom`) and colour playground (`/showroom/try`)
- [x] Security base: CSP + headers, CSRF proxy, bounded rate limiter, input validation, vCard builder
- [x] CI (lint, audit, build, gitleaks), Dependabot, Dockerfile
- [x] Signup / login with email OTP, sessions with token version
- [x] Card builder + dashboard (stats, leads, CSV)
- [x] Public card page, Save contact, NFC/QR links, tracking
- [x] Super admin panel (users, cards, block, manual Pro on/off)
- [x] Tags: register your own NFC tags, NFC cards and QR codes in Admin > Tags (see below)
- [ ] 29 more designs (35 total)
- [x] VPS setup script, docker-compose (Traefik labels), backups, deploy pipeline, e2e in CI (~85 checks)
- [ ] Run it on the VPS, DNS record for `card`, Resend/Turnstile/R2 keys

## Tags (Admin > Tags)

For the admin's own use. Each tag (NFC sticker, NFC card or printed QR) gets one permanent link, `/t/<code>`.
Write that link to the tag once; what it does can be changed any time from the admin screen.

| Tag does | What happens on tap / scan |
| --- | --- |
| Open a link | 302 to any web address (site, catalogue PDF, review link) |
| Open a digital card | 302 to the card, counted as an NFC or QR visit |
| Take a UPI payment | A pay page with a "Pay with a UPI app" button and a UPI QR (browsers don't follow a redirect straight into an app) |
| Save a contact | Downloads a vCard |
| Run an automation | The `/tag/<code>` page POSTs `{ tag, code, kind, at }` to a webhook (for example n8n) |

- **Writing NFC tags** uses Web NFC, which only exists in Chrome on Android over HTTPS. Use NTAG213/215/216 tags. QR download works everywhere.
- **Automation tags** are off until `TAG_HOOK_HOSTS` lists the hostnames a tag may call (for example `n8n.example.com`). Only https links on those hosts are accepted, redirects are not followed, the link is encrypted in the database, and a tag fires at most once every 3 seconds. The n8n Webhook node must accept **POST**. Anyone who can tap the tag can run it, so don't put a door lock behind one.
- Taps are counted per tag (bots and link previews are skipped). Admin only, 2FA required, every change is in the audit log.

## Run locally

```bash
docker run -d --name cards-db -p 127.0.0.1:3306:3306 -e MYSQL_DATABASE=cards -e MYSQL_USER=cards \
  -e MYSQL_PASSWORD=localpass -e MYSQL_ROOT_PASSWORD=rootlocal mysql:8.4
docker run -d --name cards-redis -p 127.0.0.1:6379:6379 redis:7-alpine redis-server --requirepass localredis
# .env.local: BASE_URL, SESSION_SECRET, DATA_KEY, DATABASE_URL, REDIS_URL, ADMIN_EMAILS
npm ci
npm run dev > /tmp/dev.log     # OTP mails are printed to this log in dev
node scripts/dev/e2e.mjs /tmp/dev.log
```

## Checks before every deploy

```bash
npm run lint      # eslint is installed with --no-save, never in package.json
npm audit         # must be 0, dev deps included
npm run build
```

## Infra

| What | Where |
| --- | --- |
| App, MySQL, Redis | Hostinger KVM 1 VPS (Docker, isolated from n8n) |
| Reverse proxy + SSL | the VPS's existing Traefik (Let's Encrypt via its `mytlschallenge` resolver) |
| DNS | `card` A record on the current DNS host (Cloudflare proxy optional later) |
| Photos, backups | Cloudflare R2 |
| Email (OTP) | Resend |
| Payments | Manual in Phase 1, Razorpay in Phase 2 |

## Production layout (`/opt/cards` on the VPS)

| File | Purpose |
| --- | --- |
| `docker-compose.yml` | app (read-only, joins Traefik's network, rate-limit + body-limit middlewares) + MySQL 8.4 + Redis on a private network, ~830 MB cap |
| `.env` (600) | secrets; created by `scripts/bootstrap-vps.sh` with random values |
| `deploy.sh` | the only command the CI deploy key can run; health-checks and rolls back |
| `backup.sh` + `maintenance.sql` | nightly encrypted dump → R2, 14 days local, data-retention cleanup |

Deploy flow: merge to `main` → image pushed to GHCR → approve the `production` environment → VPS pulls and restarts the app.
