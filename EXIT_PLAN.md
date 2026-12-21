# Exit plan: if the host or the code home goes away

Goal: the site, its database and its music can be moved by you, within a day, without anyone's permission.
Nothing here runs by itself. You start every step.

## What you own and where it lives
| Thing | Where it lives now | Your copy |
|---|---|---|
| Code | GitHub (Freedomticket/mhc-streaming) | A second copy on your computer and a second remote (step 3) |
| Database (accounts, tracks, money records) | Render PostgreSQL (`mhc-postgres`) | `scripts/backup-database.sh` (step 1) |
| Music and uploads | Render disk on `mhc-media-service` (`/var/data`) | Download copy (step 2) |
| The domain | Namecheap (`mhcstreaming.com`) | You can point it anywhere in minutes |
| Payments | Stripe account | Stripe keeps working with any host |

## 1. Copy the database (do weekly, and before any big change)
1. In Render open `mhc-postgres` and copy the **External Database URL**. Treat it like a password.
2. On your computer, with the PostgreSQL client tools installed, run: `DATABASE_URL='...' bash scripts/backup-database.sh`
3. The file is saved in `~/mhc-backups`. Keep a second copy on a drive that is not your computer. Never email it or upload it to a service you do not control: it holds accounts and money records.
4. Once a month, test it: restore into a throwaway local database with `pg_restore --no-owner -d <local db> <file>`. A backup that was never restored is a guess.

## 2. Copy the music
Uploads sit on the media service's disk at `/var/data/uploads` (private ones are in `/var/data/quarantine`; leave the quarantine alone, it is for review).
1. Render, `mhc-media-service`, **Shell**.
2. Make one archive: `tar czf /var/data/uploads-backup.tgz -C /var/data uploads`
3. Download it with the method Render shows for the disk (or the Shell file download), then delete the archive from the disk so it does not fill it.
Ask me for help the first time and I will walk you through it.

## 3. Keep the code in a second place
1. On your computer: `git clone https://github.com/Freedomticket/mhc-streaming.git` (or `git pull` in an existing copy).
2. Add a second remote on any git host you control or trust (a self-hosted Gitea, or another host account in your name): `git remote add backup <url>` then `git push backup master`.
3. Repeat after any big push.

## 4. If Render goes away: moving to another host
The services are plain Node programs, so any host that can run Node and PostgreSQL works.
1. Create a PostgreSQL database on the new host. Restore your latest backup into it: `pg_restore --no-owner -d <new db> <file>`.
2. Create the services in this order: auth, media (with a disk and the same `UPLOAD_DIR`), payments, the rest, gateway, then the website. Settings are listed in `RENDER_CHECKLIST.md`; the names of the settings are the same on every host.
3. Put the same `JWT_SECRET` on every service, or everyone is logged out.
4. Copy your music archive back to the media disk.
5. In Stripe, change the webhook address to the new payment service address.
6. Point `mhcstreaming.com` at the new website in Namecheap (Advanced DNS).
7. Apply any waiting database updates: `npx prisma migrate deploy --schema=packages/database/prisma/schema.prisma`.

## 5. If GitHub goes away
Use your second remote (step 3) or your computer's copy. Connect the new host to that.

## 6. If you lose access to your accounts
- Turn on two-factor sign-in on Render, GitHub, Stripe, Namecheap and the alert email, and store the recovery codes offline.
- Keep a short note, on paper, of which email address owns each of those accounts.

## What this plan does not cover
- Stripe or a card network closing your payment account. Keep the option of a second payment provider in mind.
- Laws that apply to you wherever you host. Ask a lawyer.
