# Illegal-content safety: how it works and what to do

## Fair-process rules (no pile-ons, no cancel culture)
These are house rules. They apply to every decision and every future feature.
1. **Only written rules remove anything.** Illegal content, and the published house rule against hateful content. Nothing is removed because it is controversial, unpopular, or because people are angry about the artist.
2. **Outside pressure is not a reason.** Social media campaigns, mass reports, petitions, and demands from third parties never remove an artist or a track. The number of reports never counts as evidence; one report and a thousand get the same review.
3. **Judge the content on the platform, not the person.** We do not remove music because of an artist's off-platform opinions, past statements, associations, or politics. Only what is uploaded here is judged, against the written rules.
4. **No automatic punishment.** Software can flag and hold. Only a named person can remove content or end an account, and every action cites the specific rule and is written to the audit log.
5. **Reports never hide content on their own.** Hiding on report would let a mob silence an artist. Reports go to a person's queue. The only exception is the illegal-content hash match above, which freezes the account (not a ban) until a person reviews it.
6. **Always an appeal.** The creator is told which written rule was cited (except where saying so would help an offender), can reply, and a person reads it.
7. **Organized pile-ons are prohibited.** Cancel-culture campaigns are handled under the same house rule as hateful content and harassment. That means coordinated harassment of an artist, brigading, organized false mass-reporting, threats, and publishing someone's private details. The rule covers behavior, not opinions, and applies the same way to everyone whatever their views. Honest criticism, reviews and disagreement stay allowed. A person reviews every case, and the same appeal path applies.
8. **Legal limits.** We follow the law and our payment processor's rules, which can require action we do not control. A lawyer should confirm how these house rules fit with those duties.

## What the site does by itself
1. Every uploaded file is fingerprinted (SHA-256) before anything else happens to it.
2. If the fingerprint is on the blocklist of known-illegal files, the file is moved to a private quarantine folder (never served, never deleted), the account is **frozen** (not banned), an incident is opened, and you get an alert email.
3. Frozen accounts cannot upload and cannot be paid out until a person lifts the freeze.
4. The uploader sees only a neutral message. They are never told which file or rule.
5. Every step is written to the permanent audit log.

## What a person decides (you or an admin)
- Open the safety queue (`/admin/safety`). It shows details about the file, never the file itself. **Do not open quarantined files.**
- Decide: **reported** (you filed a report with the authorities, enter the reference) or **cleared** (a false positive, write why).
- Lifting a freeze is a separate step with its own note. It is refused while any incident is open, and refused after a reported incident until you have taken legal advice.
- The creator can send a message explaining themselves. A person reads it. Nothing is automatic and nothing is permanent without a person.

## Adding to the blocklist
Add a file's SHA-256 in the safety page with a reason. It also finds and takes down any copy already on the site, and freezes those accounts. Old uploads made before this existed are hashed in small batches with the "hash old uploads" button; repeat until none remain.

## What this does NOT catch (be honest about it)
- An exact fingerprint only catches a byte-for-byte copy of a file already known. A slightly changed copy gets a different fingerprint.
- It does not look at what is in a file. It cannot judge new material, and it cannot judge hateful content, which is a rule enforced by people (reports, review, appeals).
- Catching altered or new material needs a vetted detection service. For child sexual abuse material, the usual route is the National Center for Missing and Exploited Children (NCMEC) and approved vendors; access is by application and is limited to approved organizations. This is a separate, important step before opening the site to outside creators.

## Legal points to confirm with a lawyer (not legal advice)
- In the US, a platform that discovers child sexual abuse material has reporting and preservation duties (reporting to NCMEC's CyberTipline, keeping the material for a set period, and not copying or sharing it). That is why files are quarantined and preserved, not deleted.
- Confirm the exact steps, who must file, and the retention period for your situation.

## Reports about hateful content and harassment (built)
- Every track page has a "Report this track" link (sign-in required, 10 reports a day per person).
- All reports on a track become ONE case. A report never hides or removes anything. One report and a thousand get the same review, and the list is ordered by urgency and age, never by count.
- A burst of many reports within an hour shows a "possible pile-on" warning to the reviewer, and the reviewer can see if a reporter has past reports marked abusive. Neither is a reason to remove anything.
- Reviewers decide at `/admin/reports`: dismiss, dismiss as abusive reporting, or remove. Removal needs a written rule (hateful content, or harassment including organized pile-ons) and a written note.
- Creators see the rule cited at `/appeals` and can write to a reviewer. A reviewer can restore the track or uphold the removal, with a note.
- Reports marked "illegal" are urgent and email you, but still hide nothing by themselves.
- Every decision is in the audit log.

### What happens with a pile-on warning (no penalty for the creator)
- When 5 or more reports arrive on one track within an hour, you get an email right away ("pile-on suspected") and the case shows a warning. The track and the creator are never touched by this.
- The consequence falls on abuse of the report button: a person with 3 reports in the last 90 days that you marked "dismiss as abusive" cannot file new reports until the oldest of those is 90 days old. They are told why and can still reach you directly. Nobody is banned.
