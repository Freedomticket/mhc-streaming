import Link from 'next/link'
import type { ReactNode } from 'react'

export const metadata = { title: 'Terms of Service | MHC Streaming' }

function Section({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <section className="mb-10">
      <h2 className="text-2xl font-display text-paradiso-gold mb-4">{n}. {title}</h2>
      <div className="text-gray-300 leading-relaxed space-y-3">{children}</div>
    </section>
  )
}

function List({ items }: { items: ReactNode[] }) {
  return (
    <ul className="list-disc ml-8 space-y-1">
      {items.map((x, i) => <li key={i}>{x}</li>)}
    </ul>
  )
}

export default function TermsOfServicePage() {
  return (
    <main className="min-h-screen bg-gradient-to-b from-black to-inferno-charcoal text-white">
      <div className="container mx-auto px-4 py-12 max-w-4xl">
        <div className="text-center mb-12">
          <h1 className="text-5xl font-display font-bold mb-4">
            <span className="text-white">Terms of </span>
            <span className="text-paradiso-gold">Service</span>
          </h1>
          <p className="text-purgatorio-mist text-lg">Sovereign Sound Vault Publishing LLC / MHC Streaming</p>
          <div className="mt-4 text-sm text-gray-500">
            <p>Effective Date: December 24, 2025</p>
            <p>Last Updated: December 21, 2026</p>
          </div>
        </div>

        <div className="prose prose-invert prose-lg max-w-none">
          <Section n="1" title="ACCEPTANCE OF TERMS">
            <p>
              By using MHC Streaming (the &quot;Service&quot;), operated by Sovereign Sound Vault Publishing LLC, you agree to
              these Terms. If you do not agree, do not use the Service. Listening is free and does not require an account.
            </p>
          </Section>

          <Section n="2" title="ACCOUNTS AND CURATED ACCESS">
            <List items={[
              'MHC is curated. To upload music you apply, and applications are reviewed by a person. Being approved is not a promise of anything else.',
              'You must give true information. One person may not use several accounts to get around limits; accounts linked to the same person share the same limits.',
              'Keep your sign-in private. You are responsible for what happens under your account.',
            ]} />
          </Section>

          <Section n="3" title="WHAT YOU UPLOAD">
            <p><strong className="text-paradiso-gold">Ownership.</strong> By uploading, you state that you own or fully control every right in the
              recording, the song, the artwork and anything sampled, and that you have the permission of co-writers and featured performers.
              Your upload does not infringe anyone&apos;s copyright, trademark, privacy or other rights.</p>
            <p><strong className="text-paradiso-gold">Honest labels.</strong> Every track must say how it was made: human-made, hybrid,
              AI-assisted, or fully AI-generated. If the lead vocals are AI or a mix of human and AI, or a key instrumental is AI, or the track
              was built from a prompt, it is labeled AI-generated. Labels are shown to listeners and may be corrected by a reviewer. A false
              declaration can lead to removal of the track and review of the account.</p>
            <p><strong className="text-paradiso-gold">AI tools.</strong> If you used a generative tool, you state that you hold the plan that
              gives you full master and distribution rights for that audio. Fully AI-generated tracks are not offered for sync licensing.</p>
            <p><strong className="text-paradiso-gold">No imitation, no flooding.</strong> You may not imitate a real artist&apos;s voice or
              identity without their consent, and you may not mass-produce tracks without real human direction. Rolling upload limits apply to
              keep the catalog curated (currently 30 per 30 days for human-made, 20 for hybrid or AI-assisted, 12 for fully AI-generated, and
              40 in total, with a daily cap). The current numbers are shown on the upload page.</p>
          </Section>

          <Section n="4" title="ILLEGAL CONTENT">
            <p>Illegal content is never allowed. To keep it out:</p>
            <List items={[
              'Every uploaded file is fingerprinted (SHA-256) and checked against a list of known illegal files before anything else happens to it.',
              'On a match, the file is quarantined (not served and not deleted), the uploader\'s account is frozen, not banned, and a person is alerted. Frozen accounts cannot upload or be paid until a person reviews the case.',
              'We follow the law, including any duty to report to the authorities and to preserve material, and we may act as our payment processor\'s rules require.',
            ]} />
            <p>The uploader is shown a neutral message and is not told which rule or file triggered the check.</p>
          </Section>

          <Section n="5" title="HOUSE RULES">
            <p>The following are not allowed on MHC: hateful content, harassment, threats, publishing someone&apos;s private details, and
              <strong> organized pile-ons</strong> (coordinated harassment of an artist, brigading, and organized false mass-reporting).
              The rules cover behavior and what is uploaded here, not opinions.</p>
            <List items={[
              'Only written rules remove anything. Content is not removed because it is controversial or unpopular.',
              'We do not remove music because of an artist\'s off-platform views, past statements, associations or politics. Only what is uploaded here is judged.',
              'Pressure from outside the platform, such as campaigns, petitions or mass reports, is never a reason to remove an artist or a track.',
              'Honest criticism, reviews and disagreement stay allowed.',
            ]} />
          </Section>

          <Section n="6" title="REPORTS, REVIEW AND APPEALS">
            <List items={[
              'Anyone signed in can report a track. All reports on a track become one case. One report or a thousand receive the same human review; the number of reports is never evidence.',
              'A report never hides or removes anything by itself. Only a named reviewer can remove a track, and must cite the written rule and write a note, which goes in a permanent audit log.',
              'If your track is removed, you are told which rule was cited and can appeal on the Appeals page. A person reads it, and can restore the track or uphold the decision, with a note.',
              'No automatic punishment: software can flag and hold, but people decide. There are no automatic permanent bans.',
              'Abusing the report button has a consequence: a person with three reports in 90 days that reviewers marked as abusive cannot file new reports until the oldest of those is 90 days old. They are told why and can contact us.',
            ]} />
          </Section>

          <Section n="7" title="PAYMENTS AND PAYOUTS">
            <List items={[
              'Streaming is free. Fans can buy tracks and albums, tip artists (minimum $5), and support artists with a monthly subscription. Artists set their own prices, with a minimum of $2.49 per track and $5.99 per album. Prices are always read by our servers, never from your browser.',
              'On every payment, artists keep at least 70%, and 80% on most sales. Base shares are 80% on direct sales, 90% on tips and 85% on subscriptions. On small payments the platform share is higher, because card processors charge a fixed fee on every payment.',
              'Production-house licensing is not open yet. When it opens, 70% of each month\'s licensing fees is shared among the artists whose tracks were licensed that month, in proportion to how many of their tracks were licensed. The remaining 30% covers admin work and keeps the site independent, sovereign and running. Fully AI-generated tracks are not licensed.',
              'The platform share covers three things: the card fees, an operating reserve, and a modest operating profit. The reserve is set aside from every sale and exists to keep this site independent, sovereign and running, even on a day when nobody is watching it.',
              'Payments are processed by Stripe. Artists are paid through Stripe Connect and must complete Stripe\'s identity and tax steps. You are responsible for your own taxes.',
              'Sales are held for 14 days before they can be paid out, so refunds and disputes land first. A refunded purchase stops granting downloads.',
              'Nothing is paid out automatically. Every payout is proposed, then approved by a person. Payouts have a rolling 24-hour limit, and a single sale over $200 is flagged and not payable until a person clears it.',
              'An account under safety review cannot be paid out until a person lifts the hold.',
            ]} />
            <p>
              A plain-language version is on the <Link href="/fees" className="text-paradiso-gold hover:underline">fees page</Link>. If the two ever
              differ, the fees page describes what the system does today and these Terms describe your rights and duties.
            </p>
          </Section>

          <Section n="8" title="FANS">
            <List items={[
              'A purchase gives you a personal, non-transferable license to listen to and download what you bought. It does not give you any right to copy, resell or re-upload it.',
              'You can stop a subscription or tip support at any time on the My Support page.',
            ]} />
          </Section>

          <Section n="9" title="YOUR CONTENT AND OUR LICENSE">
            <List items={[
              'You keep ownership of your recordings and songs unless you sign a separate written agreement that says otherwise.',
              'You give MHC permission to store, stream, display, sell and deliver your content as the Service needs, for as long as it is on the Service.',
              'You may leave and take your works and data with you, subject only to legal duties and any payments still being processed.',
            ]} />
          </Section>

          <section className="mb-10 border border-paradiso-gold/30 rounded-lg p-8 bg-black/40">
            <h2 className="text-2xl font-display text-paradiso-gold mb-4">10. SOVEREIGN SOUND VAULT PUBLISHING LLC</h2>
            <div className="text-gray-300 leading-relaxed space-y-3">
              <p>Artists may opt individual tracks into Sovereign Sound Vault Publishing LLC&apos;s publishing administration program. By opting in, you agree to:</p>
              <List items={[
                <span key="a">A <strong className="text-paradiso-gold">15% administration fee</strong> on sync licensing income we bring in for your opted-in tracks</span>,
                'Your own registrations stay yours: we do not register tracks with any PRO (ASCAP, BMI, or SESAC) on your behalf',
                'Sovereign Sound Vault Publishing LLC pitching your music for sync licensing opportunities',
              ]} />
              <div className="bg-black/60 rounded-lg p-4 flex items-center justify-between">
                <span className="text-gray-400">You keep</span>
                <span className="text-3xl font-display font-bold text-paradiso-gold">85%</span>
                <span className="text-gray-400">of that sync licensing income</span>
              </div>
              <p className="text-gray-400 text-sm">
                You retain <strong className="text-white">100% ownership</strong> of your masters and writer&apos;s share at all times. Opt-in is
                per track, not a blanket deal, and you may withdraw any track at any time. Fully AI-generated tracks are not eligible.
                Sovereign Sound Vault Publishing LLC earns only when you earn.
              </p>
              <p className="text-gray-400 text-sm">
                MHC Streaming is a non-PRO platform. If you register a track with a PRO on your own, press &quot;This track is now registered with a PRO&quot; on that track&apos;s page in Releases. More on this is on the Registering your work page.
                That pauses streaming and sales for that one track. Nothing is deleted, nothing is held against you, and your earnings are untouched. Licensing money is held for 30 days after each month ends, so a late rights claim can be settled.
              </p>
            </div>
          </section>

          <Section n="11" title="OUR ROLE AND YOUR RESPONSIBILITY">
            <List items={[
              'MHC is a platform. We run the checks described above, but we do not verify every rights claim before a track is published, and you remain responsible for what you upload.',
              'You agree to indemnify and hold harmless Sovereign Sound Vault Publishing LLC, its owners, officers and contractors from claims, losses and reasonable legal costs that arise from your content or your breach of these Terms.',
              'The Service is provided as it is, without a promise that it will always be available. To the extent the law allows, our liability to you is limited to the amounts you paid us or were owed in the previous 12 months.',
            ]} />
          </Section>

          <Section n="12" title="REMOVAL AND ENDING AN ACCOUNT">
            <List items={[
              'Illegal material is removed immediately and the account frozen until a person reviews it.',
              'For anything else, content is held back, not deleted, until a person decides, citing a written rule.',
              'Serious or repeated violations can lead a person to end an account. You will be told the rule and have a way to appeal, except where telling you would help an offender or the law forbids it.',
              'Payouts for an account under review can be paused until a decision is made.',
              'We may change these Terms. When we do, the "Last Updated" date changes, and continued use after that means you accept the change.',
            ]} />
          </Section>

          <section className="mb-12 bg-inferno-charcoal/50 rounded-lg p-8">
            <h2 className="text-3xl font-display text-paradiso-gold mb-4">Contact Information</h2>
            <div className="text-gray-300 space-y-2">
              <p><strong>Sovereign Sound Vault Publishing LLC</strong></p>
              <p>1812 W Burbank Blvd #433<br />Burbank, CA 91506</p>
              <p className="mt-4">
                <strong className="text-white">Email:</strong> <a href="mailto:info@mhclicensing.com" className="text-paradiso-gold hover:underline">info@mhclicensing.com</a><br />
                <strong className="text-white">DMCA:</strong> <a href="mailto:dmca@mhclicensing.com" className="text-paradiso-gold hover:underline">dmca@mhclicensing.com</a><br />
                <strong className="text-white">Support:</strong> <a href="mailto:support@mhclicensing.com" className="text-paradiso-gold hover:underline">support@mhclicensing.com</a>
              </p>
            </div>
          </section>

          <section className="border-4 border-paradiso-gold rounded-lg p-8 bg-gradient-to-r from-inferno-charcoal to-black">
            <h2 className="text-2xl font-display text-paradiso-gold mb-4 text-center">ACCEPTANCE CLAUSE</h2>
            <p className="text-white text-center text-lg font-semibold leading-relaxed">
              By clicking &quot;Upload,&quot; &quot;Register,&quot; &quot;I Agree,&quot; or by using the Service, you acknowledge that you have read,
              understood, and agree to be bound by these Terms of Service.
            </p>
          </section>

          <div className="mt-12 text-center">
            <Link href="/" className="btn-inferno inline-block px-8 py-3">Back to Home</Link>
          </div>
        </div>
      </div>
    </main>
  )
}
