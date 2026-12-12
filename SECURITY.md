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

## Required environment variables
`JWT_SECRET` (all services, shared from auth), `AUDIT_IP_SALT` (production requires it; no public default),
`ALLOWED_ORIGINS`, `RESERVED_HANDLE_ALLOWED_EMAILS`, `LICENSE_GOVERNING_LAW`, Stripe keys, optional SMTP vars
(`SMTP_HOST`, `SMTP_PORT`, `NOTIFY_EMAIL_USER`, `NOTIFY_EMAIL_PASS`, `FOUNDERS_NOTIFY_TO`).

## Known gaps (tracked)
- Hash/AI illegal-content scanning is not yet wired into uploads (Supreme Law requirement).
- Login lockout and chat limits are per instance; add a shared store before scaling out.
- Services remain individually reachable on Render; consider private networking behind the gateway.
