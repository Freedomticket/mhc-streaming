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
- A "Registering your work" page (artists register their own work; we point them to the PROs).

## Gallery art (new pieces wanted)
- Current gallery: 18 pieces, 6 per realm, in `frontend/app/gallery/page.tsx`; images in `frontend/public/images/gallery/`.
- Wanted: 4 to 6 new high-contrast pieces, mostly Paradiso, in a different look from the sepia engravings (see prompts given in chat). To add one: save as WebP about 900x1200 (3:4 portrait), add a line to `galleryItems` with `dim: 0.8` and adjust.
