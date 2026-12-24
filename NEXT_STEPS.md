# Next steps (notes for later sessions)

Kept in the repo because Claude has no memory between sessions. Add to this file; do not put secrets in it.

## Sovereign Sound Entertainment (sovereignsoundentertainment.com)
- It takes NO other indie artists until MHC Streaming is running with its first wave of artists.
- When it is updated, make it match MHC:
  - Publishing page: sync pitching only. We do not register songs with any PRO and we do not collect performance or mechanical royalties. Artists handle their own registrations.
  - Fee wording: 15% on the sync income we bring in for opted-in tracks; artists keep 85% and 100% of their masters and writer's share. State fees the same way on both sites.
  - Tagline: "Built by artists, for artists."
- Contact currently goes to a Gmail address; move to a mhcstreaming.com address once mail is set up.

## Decisions made (so they are not asked again)
- Payouts: a person (the owner) starts and approves every payout. Artists do not request them.
- Fans: a fresh Stripe checkout every time. No saved cards.
- Royalty audit rights begin at $50,000 lifetime platform sales (Charter, Article X).
- A track registered with a PRO is paused with one tap by the artist, no penalty, nothing deleted. Only an admin releases it.
- Licensing money is held 30 days after a month ends before it can be shared.
- Paid production-house licensing stays closed until the owner sets PRODUCTION_HOUSE_ENABLED.

## For the lawyer
- Governing law and arbitration are missing from the Terms.
- Monitoring and removal language in Terms, Privacy and Charter.
- How sync pitching works for an artist who is already in a PRO, and whether a non-PRO platform may stream a PRO-registered track with the artist's say-so.
- Warranty and indemnity wording for artists who register a track after uploading it.

## Still to do (owner)
- Namecheap domain verification; then add the domain to ALLOWED_ORIGINS / FRONTEND_URL on the gateway, media, auth and payment services.
- Two-factor sign-in on Render, GitHub, Stripe, Namecheap and the alert email.
- Stripe test-mode payments end to end; webhooks; JWT_SECRET 48+ characters.
- Vetted illegal-content scanning vendor (and NCMEC reporting) before real traffic.

## Gallery art (new pieces wanted)
- Current gallery: 18 pieces, 6 per realm, in `frontend/app/gallery/page.tsx`; images in `frontend/public/images/gallery/`.
- Wanted: 4 to 6 new high-contrast pieces, mostly Paradiso, in a different look from the sepia engravings (see prompts given in chat). To add one: save as WebP about 900x1200 (3:4 portrait), add a line to `galleryItems` with `dim: 0.8` and adjust.

## How the live setup is wired (learned the hard way, Dec 2026)
- There are TWO Render services running the auth code, both on the same database:
  - `mhc-streaming-service` (https://mhc-streaming-service.onrender.com) is the one the gateway sends sign-in and sign-up to. Check: https://mhc-api-gateway.onrender.com/health lists the `auth` address.
  - `mhc-auth-service` (https://mhc-auth-service.onrender.com) is the one the Shell tests ran on. It was deployed by hand ("Manual Deploy"), so it only updates when someone presses that button.
- The sign-up/sign-in outage: `mhc-streaming-service` had no `JWT_SECRET` / `JWT_REFRESH_SECRET`. The server saved the account, then crashed making tokens (500). Retrying said "already registered". Fixed by copying both secrets onto it. They must be IDENTICAL on every service that has them.
- Fixes shipped for it: sign-up checks the secrets BEFORE saving; a repeat sign-up with the same email and the right password signs the person in; wrong login details no longer trigger a page reload (the shared network code used to treat any 401 as "session expired"); errors show their type and status code on the page.
- Sign-up and Sign In buttons must always be visible in the top bar, on phones too (preflight checks this).

## Tools for stuck accounts (run in the auth service Shell: `cd ~/project/src`)
- `node scripts/diagnose-signup.js` runs the whole sign-up and login path against the real database (one throwaway account, removed after), then repeats the login over HTTP direct and through the gateway. The first `FAIL` line names the broken step.
- `NEWPW='a 12+ character password' node scripts/set-password.js the-email@example.com` sets a new password for one account without email. Type the real email, not a placeholder.
- When a push changes server code: press Manual Deploy on the auth service(s) that are not on auto-deploy, then wait for Live.

## Still to check (owner)
- Look-only: `JWT_SECRET` and `JWT_REFRESH_SECRET` exist on every service that checks sign-in tokens (media, payment, royalty, stream, analytics, moderation, chat, admin) and match the auth value.
- Turn on Auto-Deploy for both auth services (Render, service, Settings, Build and Deploy).
- Decide whether the second auth service should stay; do not delete or suspend either without a plan.
