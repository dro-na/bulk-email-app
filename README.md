# Relay — Bulk Email Dashboard

A small, production-ready dashboard for sending bulk email campaigns through
a real transactional email API (SendGrid by default), with login, send
history, per-recipient delivery status, unsubscribe handling, and rate
limiting.

## Stack

- **Backend:** Node.js + Express
- **Database:** SQLite (via `better-sqlite3`) — a single file, no server to run
- **Views:** EJS (server-rendered, no build step)
- **Email provider:** SendGrid (`@sendgrid/mail`) — swappable, see below
- **Auth:** email + password, sessions stored in SQLite, passwords hashed with bcrypt

No Gmail SMTP is used anywhere — bulk sending goes through SendGrid's API,
which is built for this and won't get your domain blacklisted.

## Project layout

```
bulk-email-app/
├── server.js                 # app entry point
├── .env.example               # copy to .env and fill in
├── src/
│   ├── db.js                  # SQLite connection + schema (auto-created)
│   ├── seed.js                # creates the first login user
│   ├── middleware/auth.js
│   ├── services/
│   │   ├── emailService.js    # SendGrid wrapper, batching, unsubscribe links
│   │   └── validator.js       # email parsing/validation
│   ├── routes/
│   │   ├── auth.js            # /login, /logout
│   │   ├── dashboard.js       # /dashboard
│   │   ├── sendMail.js        # /send-mail
│   │   ├── history.js         # /history, /history/:id
│   │   └── unsubscribe.js     # /unsubscribe
│   └── views/                 # EJS templates
├── public/                    # CSS/JS served as static assets
└── data/                      # app.db + sessions.db (created on first run)
```

## Setup

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment**

   ```bash
   cp .env.example .env
   ```

   Then edit `.env`:

   - `SENDGRID_API_KEY` — create one at https://app.sendgrid.com/settings/api_keys
   - `VERIFIED_SENDER_EMAILS` — comma-separated list of addresses you have
     verified in SendGrid (Single Sender Verification, or any address on a
     domain you've verified). **The app refuses to send from any address not
     in this list** — this is what "verified sender only" enforcement means
     in practice.
   - `SESSION_SECRET` — any long random string
   - `BASE_URL` — the public URL of your deployment (used to build unsubscribe links)
   - `ADMIN_EMAIL` / `ADMIN_PASSWORD` — used once by the seed script below

3. **Create your login user**

   ```bash
   npm run seed
   ```

   This reads `ADMIN_EMAIL` / `ADMIN_PASSWORD` / `ADMIN_NAME` from `.env` and
   creates the row in the `users` table. Run it again later with different
   values in `.env` to add more users.

4. **Run it**

   ```bash
   npm start
   ```

   Visit `http://localhost:3000`, log in, and go to **Send mail**.

   For local development with auto-restart on file changes:

   ```bash
   npm run dev
   ```

## How sending works

1. You submit the form on `/send-mail`. The textarea is split one-address-per-line
   (commas are also accepted), deduplicated, and each address is validated.
2. A row is created in `email_campaigns`, plus one row per address in
   `email_recipients` (status `pending`, or `failed` immediately if the
   address didn't pass validation).
3. You're redirected straight to the campaign's detail page
   (`/history/:id`), which polls `/history/:id/status.json` every 2 seconds.
4. In the background, the server sends in batches (`BATCH_SIZE` at a time,
   waiting `BATCH_DELAY_MS` between batches) so you don't blow past your
   SendGrid rate/plan limits or look like a spam blast. Each result updates
   the recipient's row to `sent` or `failed` with the provider's error
   message, and is also written to `send_logs`.
5. Every email includes a footer with a working unsubscribe link. Clicking
   it hits the public `/unsubscribe` route, which records the address in the
   `unsubscribes` table. Future campaigns automatically skip (status
   `skipped`) any address on that list — they're never sent to, even if
   pasted into the recipients box again.

## Rate limiting, layered

- **Per-user campaign quota** — `MAX_CAMPAIGNS_PER_HOUR` (default 5) checked
  against `email_campaigns.created_at` before a new campaign is accepted.
- **Per-campaign recipient cap** — `MAX_RECIPIENTS_PER_CAMPAIGN` (default 2000).
- **Batched dispatch** — `BATCH_SIZE` / `BATCH_DELAY_MS` throttle the actual
  calls to the email API.
- **Request-level throttling** — `express-rate-limit` on `/send-mail`,
  `/login`, and globally on all routes, to blunt scripted abuse independent
  of the business-logic limits above.

## Database tables

| Table              | Purpose                                                          |
|---------------------|-------------------------------------------------------------------|
| `users`             | Login accounts                                                   |
| `email_campaigns`   | One row per "send" — subject, sender, message, aggregate counts  |
| `email_recipients`  | One row per recipient per campaign — status: pending/sent/failed/skipped |
| `send_logs`         | Append-only event log (campaign started, each send result, campaign completed) |
| `unsubscribes`      | Suppression list, checked before every send                      |

## Switching email providers

All provider-specific code lives in `src/services/emailService.js`. To swap
SendGrid for Mailgun, Amazon SES, Brevo, or MailerSend, replace `sendOne()`'s
body with that provider's SDK/API call and keep the same `{ ok, error }`
return shape — nothing else in the app needs to change.

## Notes on production hardening

This is a complete, working starting point, not a black box. A few things
worth doing before you rely on it for real sending volume:

- Put it behind HTTPS (a reverse proxy like Caddy/Nginx, or your host's TLS).
- Move `SESSION_SECRET` and `SENDGRID_API_KEY` into your host's secret
  manager rather than a plain `.env` in production.
- If you expect very large recipient lists, move the background send from
  an in-process `setTimeout`-based loop to a real job queue (BullMQ + Redis)
  so sends survive a server restart.
- Add a `role` column to `users` if you need more than one class of user.
