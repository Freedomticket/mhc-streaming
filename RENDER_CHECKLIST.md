# Render checklist (do in order, tick as you go)

Rule: never paste secrets (database URL, Stripe keys, SMTP password) into chat or into any file in the repo. Type them only into Render's Environment page.

Where things are in Render: open the service, then click **Environment** in the left menu. After changing a variable, click **Save, rebuild, and deploy** (or Save Changes) and wait for **Live**.

## 0. Before anything: wait for green
- [ ] Open each backend service and confirm the newest deploy says **Live** (the latest push adds password reset, public catalog, and payment fixes).
- [ ] The auth service applies 3 database updates by itself during its build. If auth fails, open its Logs and send me the last 20 lines.

## 0a. What your Render account really has (checked 2026-12-16)
Names from an earlier setup do not match this repo. Do not rename or delete these; they are all green.
- `mhc-streaming-service`: not yet confirmed (suspected auth or gateway; check its /health).
- `mhc-streaming`: a stream service (its /health says stream-service). Not the website.
- `mhc-stream-service`: a stream service, the one the repo and gateway expect.
- `mhc-auth-service`: auth, last updated 4 days ago (check it shows the newest deploy).
- `mhc-payment-services` (extra s): payments.
- Not created yet: the gateway (`mhc-api-gateway`), the media service (`mhc-media-service`), the website. Nothing is live until these three exist.
- Two databases exist (`mhc-database`, `mhc-postgres`): confirm which one the services use before touching either.
- Create in this order: gateway, media service (with its disk), then the website (`mhc-web`). Then add `https://mhc-web-2i0x.onrender.com` to `ALLOWED_ORIGINS` on the gateway, auth and payment services, and set `FRONTEND_URL` on auth and payment to the same address.

## 0b. Database updates (nothing applies them automatically)
- [ ] Whenever a push adds a folder under `packages/database/prisma/migrations`, apply it by hand: open the real auth service (`mhc-streaming-service`), click **Shell**, run `npx prisma migrate status --schema=packages/database/prisma/schema.prisma` (read only). If it lists updates "not yet applied", run `npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma` and wait for "All migrations have been successfully applied".
- [ ] Applied so far (2026-12-21): all 18, through `20261217120000_report_cases`, on `mhc-postgres` (database name `mhc_streaming`). That is the database your services use. The `mhc-database` name in render.yaml is not the live one.
- [ ] Symptom of a missing update: a page shows an error and the service log says "table ... does not exist".
- [ ] `NEXT_PUBLIC_API_URL` on the website must be the gateway address (`https://mhc-api-gateway.onrender.com`), never a service address. It is baked in at build time: after changing it use Manual Deploy, Clear build cache and deploy.

## 1. Frontend (the website itself): create once
- [ ] New + then Web Service, pick the mhc-streaming GitHub repo, branch master.
- [ ] Name: `mhc-web`. Do NOT use `mhc-streaming`: that name is already taken by a running stream service (see section 0a). Render may add letters to the name if it is taken: read the real address from the log line "Available at your primary URL" (ours is `https://mhc-web-2i0x.onrender.com`) and use that everywhere below instead of `mhc-web.onrender.com`.
- [ ] Root Directory: `frontend`
- [ ] Build Command: `npm install --include=dev && npm run build`
- [ ] Start Command: `npm start`
- [ ] Instance type: Starter.
- [ ] Environment: `NEXT_PUBLIC_API_URL` = the gateway address (looks like `https://mhc-api-gateway.onrender.com`, no slash at the end, no `/api`).
- [ ] Create it, wait for Live, open the link, see the home page.

## 2. Gateway (mhc-api-gateway)
- [ ] `ALLOWED_ORIGINS` includes your frontend address (`https://mhc-streaming.onrender.com`). When the .com goes live, add it too, separated by a comma, no spaces: `https://mhc-streaming.onrender.com,https://yourname.com`
- [ ] The six `*_SERVICE_URL` values point at the real addresses of auth, media, payment, stream, analytics, admin. Open each address plus `/health`; it should say ok.
- [ ] Open `GATEWAY-ADDRESS/health`; it should say ok.

## 3. Auth service
- [ ] `JWT_SECRET` and `JWT_REFRESH_SECRET` are set (long random text) and `JWT_SECRET` is the SAME value on every service that has one.
- [ ] `FRONTEND_URL` = your frontend address (used inside email links).
- [ ] `RESERVED_HANDLE_ALLOWED_EMAILS` = your email(s), comma separated. This is how you register ISM and NO FM; nobody else can.
- [ ] Email (needed for password reset and email confirmation): `SMTP_HOST`, `SMTP_PORT` (587), `NOTIFY_EMAIL_USER`, `NOTIFY_EMAIL_PASS`, `FOUNDERS_NOTIFY_TO`. Use any normal email sender (not Google). Without these, reset emails are silently not sent.
- [ ] `ALLOWED_ORIGINS` includes the frontend address.

## 4. Payment service (money)
- [ ] `STRIPE_SECRET_KEY` (starts `sk_live_`; use `sk_test_` first to practice).
- [ ] `FRONTEND_URL` = frontend address (Stripe sends buyers back here).
- [ ] `LICENSE_GOVERNING_LAW` = the state/country named in license contracts.
- [ ] In Stripe: Developers, Webhooks, Add endpoint. URL = `GATEWAY-ADDRESS/api/payments/webhook`. Events to tick: `checkout.session.completed`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `charge.refunded` (refunds take away a buyer's download).
- [ ] Copy the endpoint's signing secret (`whsec_...`) into Render as `STRIPE_WEBHOOK_SECRET`.
- [ ] Safety: if the Stripe key is missing in production, the site now refuses checkout instead of handing out free plans.
- [ ] Practice run in Stripe test mode: card `4242 4242 4242 4242`, any future date, any CVC. Buy Basic on the home page and see Live in the Stripe dashboard and "Welcome aboard" on the site.

### 4b. Paying artists (Stripe Connect), do after section 4
- [ ] Stripe dashboard, Connect, Get started. Choose **Platform** and **Express** accounts. Fill in the platform profile.
- [ ] Connect settings, Express dashboard branding: add the site name and logo.
- [ ] Connect settings, **Tax reporting**: switch on 1099 reporting so Stripe files tax forms for artists you pay. This is what makes the W-9 collection count; ask your accountant which forms you owe and by when.
- [ ] Your Stripe account must have funds available to transfer (card sales settle after a couple of days).
- [ ] Webhook (optional, it also refreshes live): add event `account.updated` to the same endpoint.
- [ ] Test mode run: log in as an artist, go to /payouts, press Set up payouts, use Stripe's test details (the form offers a "skip / use test data" option in test mode), come back and see "Payouts are set up".
- [ ] Paying out: new sales wait 14 days. To pay everyone who is ready, an ADMIN account calls `POST /api/payments/payouts/run`. To make it automatic, create a Render Cron Job (daily) that runs that call with an admin token; ask me and I will build the script.
- [ ] If a sale is refunded after it was paid out, `GET /api/payments/payouts/clawbacks` (admin) lists it so you can decide whether to reverse the transfer in Stripe.

## 4c. Alerts (so you hear about trouble)
- [ ] On the **auth, payment and media** services add `ALERT_EMAIL_TO` = `sovereignsoundpublishing@gmail.com` (a Gmail inbox is fine as the place alerts LAND). The email SENDER is the same SMTP settings from section 3, so use a non-Google sender. When your mhcstreaming.com mailbox exists, set the sender to something like alerts@mhcstreaming.com.
- [ ] Test: in the payment service logs, any line starting with `[ALERT]` also arrives by email, at most once an hour per kind of problem.
- [ ] Render: Account Settings, Notifications, switch on email for failed deploys and services going down. Install the Render phone app and sign in for push alerts.
- [ ] Free uptime monitor (UptimeRobot or Better Stack): check `GATEWAY-ADDRESS/health` every 1 minute, alert to the same inbox and your phone.
- [ ] You will be emailed for: failed payout, payment amount mismatch, Stripe webhook failure, refund after an artist was paid, Stripe not configured when someone tries to pay, locked accounts, signup spikes, uncaught crashes, and uploads going to temporary storage.

## 5. Media service (uploads): important
- [ ] FIRST, before setting `UPLOAD_DIR`: open the service, **Disks**, Add Disk: name `uploads`, mount path `/var/data`, size 10 GB to start (can grow, cannot shrink). If `UPLOAD_DIR` is set before the disk exists, the service stops at start with a message saying so.
- [ ] Environment: `UPLOAD_DIR` = `/var/data/uploads`.
- [ ] Without this, every uploaded song is deleted at the next deploy (the logs print a WARNING when this is wrong).
- [ ] A disk means this service runs as one copy only. That is fine for now.

## 6. Royalty service
- [ ] Environment: `DDEX_PARTY_ID` (leave empty until you have a real one from DDEX), `REPORTS_DIR` = `/var/data/reports`, and add a small Disk (1 GB) mounted at `/var/data`.

## 7. All other services (stream, analytics, moderation, chat, ai, pod, premium-gen, admin)
- [ ] Each says Live and `/health` says ok.
- [ ] `JWT_SECRET` matches the auth service.

## 8. After everything is Live: test like a user
- [ ] Register with your email, sign in.
- [ ] Forgot password: you get an email, the link works once, the old link then fails.
- [ ] Upload one track. Open Browse: it shows up and plays. Add it to a playlist in Library.
- [ ] Releases page: set the track's price to $2.49, create an album, tick the track, set $5.99, Publish.
- [ ] With a second account in Stripe test mode, buy the track (card 4242...). It appears under Purchased in Library and Download works. Refund it in Stripe: Download stops working.
- [ ] Register ISM and NO FM using the emails in `RESERVED_HANDLE_ALLOWED_EMAILS`, then give each their artist profile (admin: `PUT /api/admin/artists/:id/owner`).
- [ ] Home page pricing: type a company name, press Get Basic, finish a Stripe test payment.
- [ ] Speed check on the .com address (send me the link).

## 9. Later (not blocking launch)
- [ ] Custom domain: frontend service, Settings, Custom Domains, add the .com, then copy Render's DNS records to where you bought the name.
- [ ] Switch Stripe from test keys to live keys (keys, webhook secret) in one sitting.
- [ ] Have a lawyer read the AI labels, warranties, and license text.
- [ ] Check with your distributor/PRO about AI policies before registering Bezalel.

## 10. Security lock-down before going live
- [ ] `JWT_SECRET` is a random string of 48+ characters, the same on every service (a weak one sends you an alert email).
- [ ] `ALERT_EMAIL_TO` is your alert address and the SMTP settings work (trigger a test by failing a login 5 times).
- [ ] Payouts: open `/admin/payouts` as admin. Prepare, then approve with the typed amount. Nothing is ever sent without you.
- [ ] Any sale over $200 shows under "Under review" until you clear it. Check the alert email arrives.
- [ ] Optional: `PAYOUT_REQUIRE_SECOND_ADMIN` = `true` once you have two admins.
- [ ] Turn on two-factor sign-in on Render, GitHub, Stripe and the alert email account.
- [ ] GitHub, Settings, Branches: protect `master`, require the `preflight` check, block force pushes.
- [ ] Stripe: use restricted keys; never paste keys into chat.

## Paid production-house licensing is closed on purpose
Do NOT set `PRODUCTION_HOUSE_ENABLED` on the payment service until you say go. While it is unset, paid licensing sign-up is refused by the server and the pricing buttons say "Opening soon".

The licensing machinery is built and checked: licensed downloads (Basic 10 tracks a month, Pro unlimited, 200 new tracks a day for anyone, fully AI tracks excluded), usage records, and the monthly pool (70% to artists in proportion to licensed tracks, 30% to the site).

One step by hand before it can work: apply the new database table. In a Render Shell on the payment service run:
`npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma`
(this adds migration `20261221120000_license_downloads`).

Monthly routine once open: `/admin/licensing`, pick the finished month, Preview, then type the exact pool amount to share. Artists are credited; payouts still need your approval at `/admin/payouts`.
