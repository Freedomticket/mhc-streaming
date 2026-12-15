# MHC Streaming - Security Notes

## Identity rules (enforced in code)
- The caller's identity always comes from the verified JWT, never from a request body, query or URL.
- Artist profiles (ISM, NO FM, Bezalel Collective, ...) can only be acted on by `Artist.ownerUserId` or an admin
  (`canActForArtist` in `@mhc/database`). An artist with no owner is admin-only. Assign owners with
  `PUT /api/admin/artists/:id/owner {"userId": "<id>"}`.
- Admin-only: moderation actions/queue, royalty reports (incl. DDEX delivery), royalty admin stats, platform analytics,
  viewer-count writes, founders list/approve/reject, intake review, spotlight, sync quotes, owner assignment.
- Chat WebSocket requires a JWT in `socket.handshake.auth.token`; the username shown is the account's own.
- Reserved handles (ISM, NO FM, Bezalel, MHC, admin/support/staff look-alikes) can only be registered by emails
  listed in `RESERVED_HANDLE_ALLOWED_EMAILS`.
- Media files are served only for approved tracks (pending/rejected/removed are visible only to uploader + admins).

## Automated / AI-driven abuse defences
- Per-IP rate limits on every service (`trust proxy` set so limits key on the real client IP behind Render).
- Per-account login lockout (5 failures / 15 min) and constant-time responses for unknown accounts.
- Payload caps (256 KB JSON), bounded strings and list sizes, https-only URLs, control characters stripped from chat.
- Chat: 1 message / second / connection, 500 characters, must join the room first.
- Curated onboarding: nobody can upload until approved (`User.uploadApproved`).
- Applicant text is HTML-escaped before it reaches the owner's inbox.

## Upload limits (anti-flood)
Rolling windows, enforced in media-service (`/upload`) and shared across all accounts of one person
(canonical email key, or an admin-set `personGroup`):
- Per 30 days: human 30, hybrid / AI-assisted 20, 100% AI 12 (tighter than hybrid), 40 in total across methods.
- Per 24 hours: 5 tracks per person, 15 per network (account-farm ceiling), 40 attempts/hour/IP before any file is read.
- Parallel bursts are serialized with a database advisory lock and re-checked inside the transaction.
- Rejected uploads do not count. Admins are exempt. Over the limit: HTTP 429, `code: UPLOAD_LIMIT`, `resetsAt`, `Retry-After`.
- Per-person override (admin): `PUT /api/admin/upload-limits/:userId {monthlyUploadOverride, dailyUploadOverride, personGroup}`;
  `GET` shows linked accounts and 30-day usage. Artists see their own usage at `GET /upload/quota`.
- Signup: max 3 accounts per person key, disposable-email domains refused.

## Anti-farm intake (no admin time for obvious abuse)
Every application is triaged automatically (`services/auth-service/src/lib/intakeRisk.ts`):
- **Auto-reject** (applicant sees a neutral "in review" message, never the reason): honeypot field filled, disposable email,
  reserved/impersonating artist name, payout destination or sample link already tied to a rejected application,
  3+ live applications (or 8+ in 30 days) from one network.
- **Auto-hold** (waitlist, out of your queue): risk score 5+ from shared payout / sample / links, same network,
  near-identical artist name, copy-pasted description, instant application after signup.
- **Auto-merge**: accounts that share a payout destination, sample link or profile link become one person
  (`User.personGroup`), so they share a single upload quota.
- A rejection or hold cannot be washed away by resubmitting.
- `GET /api/intake/admin/list` shows only clean applications, cleanest first. `?status=waitlist|rejected` shows the
  automatic ones; `POST /api/intake/admin/approve-clean` approves every fully clean pending application in one call.
- A payout email is required to apply. Email verification (`/api/auth/verify-email/send|confirm`) is required to apply
  as soon as SMTP is configured.

## Required environment variables
`JWT_SECRET` (all services, shared from auth), `AUDIT_IP_SALT` (generated once on auth, shared to media/royalty; production requires it),
`ALLOWED_ORIGINS`, `RESERVED_HANDLE_ALLOWED_EMAILS`, `LICENSE_GOVERNING_LAW`, Stripe keys, optional SMTP vars
(`SMTP_HOST`, `SMTP_PORT`, `NOTIFY_EMAIL_USER`, `NOTIFY_EMAIL_PASS`, `FOUNDERS_NOTIFY_TO`).

## Known gaps (tracked)
- Hash/AI illegal-content scanning is not yet wired into uploads (Supreme Law requirement).
- Login lockout and chat limits are per instance; add a shared store before scaling out.
- Services remain individually reachable on Render; consider private networking behind the gateway.
- **Dependency vulnerabilities (open, scheduled cleanup).** `npm audit` reported 60 known issues on 2026-12-12
  (1 low, 30 moderate, 25 high, 4 critical). Many are in build tooling rather than running code, so this is not an
  emergency, but it must be cleaned up in a dedicated pass. Rules for that pass: update in small batches, never use
  `npm audit fix --force` blindly, run `npm run preflight` after EVERY batch, and re-run `npm audit` to confirm the
  count went down. Re-check this item before any public launch.
