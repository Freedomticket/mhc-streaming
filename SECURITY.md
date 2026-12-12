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

## Required environment variables
`JWT_SECRET` (all services, shared from auth), `AUDIT_IP_SALT` (production requires it; no public default),
`ALLOWED_ORIGINS`, `RESERVED_HANDLE_ALLOWED_EMAILS`, `LICENSE_GOVERNING_LAW`, Stripe keys, optional SMTP vars
(`SMTP_HOST`, `SMTP_PORT`, `NOTIFY_EMAIL_USER`, `NOTIFY_EMAIL_PASS`, `FOUNDERS_NOTIFY_TO`).

## Known gaps (tracked)
- Hash/AI illegal-content scanning is not yet wired into uploads (Supreme Law requirement).
- Login lockout and chat limits are per instance; add a shared store before scaling out.
- Services remain individually reachable on Render; consider private networking behind the gateway.
