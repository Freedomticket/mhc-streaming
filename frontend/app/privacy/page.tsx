import Link from 'next/link'
import type { ReactNode } from 'react'

export const metadata = { title: 'Privacy Policy | MHC Streaming' }

function Section({ n, title, children }: { n: string; title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-2xl font-display font-bold text-white mb-4">{n}. {title}</h2>
      <div className="text-gray-300 space-y-3">{children}</div>
    </section>
  )
}

function List({ items }: { items: string[] }) {
  return <ul className="list-disc list-inside space-y-2 ml-4">{items.map((x) => <li key={x}>{x}</li>)}</ul>
}

export default function PrivacyPage() {
  return (
    <main className="min-h-screen bg-gradient-to-b from-black to-inferno-charcoal">
      <div className="container mx-auto px-4 py-12">
        <div className="max-w-4xl mx-auto">
          <div className="text-center mb-12">
            <h1 className="text-4xl font-display font-bold text-white mb-4">Privacy Policy</h1>
            <p className="text-purgatorio-mist">Sovereign Sound Vault Publishing LLC / MHC Streaming</p>
            <p className="text-purgatorio-mist">Last updated: December 21, 2026</p>
          </div>

          <div className="card-inferno space-y-8">
            <Section n="1" title="What we collect">
              <p>Listening is free and needs no account. If you make an account or use paid features, we collect:</p>
              <List items={[
                'Account details: username, email address, and your password (stored only as a one-way scrambled value, never readable).',
                'If you apply to upload: your artist name, genre, a description, links and sample, how your music is made, the AI tools you use, and the email you want payouts sent to.',
                'Your uploads and their details, including the declarations you make about ownership and how each track was made.',
                'Reports and appeals you send, and what we write when we review them.',
                'Payment records: what was bought, tipped or supported, and what is owed to whom. Card numbers go straight to Stripe and never reach us.',
                'A scrambled (hashed) form of your network address, used to enforce upload limits and to spot abuse. We do not keep a readable copy for that purpose.',
              ]} />
            </Section>

            <Section n="2" title="How we use it">
              <List items={[
                'To run the Service: sign you in, play and sell music, and pay artists.',
                'To keep it safe and lawful: every uploaded file is fingerprinted and checked against known illegal files, and a permanent audit log records who did what and why.',
                'To enforce the house rules fairly: a person reviews every case, and you can appeal.',
                'To send service messages, such as application decisions, receipts and account notices.',
                'To keep the site running and detect fraud, abuse and fake accounts.',
              ]} />
              <p>We do not sell your personal information, and we do not run advertising networks or ad tracking on MHC.</p>
            </Section>

            <Section n="3" title="Who else handles your data">
              <List items={[
                'Stripe processes payments and pays artists. It also collects the identity and tax details it requires. Stripe\'s own privacy policy applies to that data.',
                'Our hosting and database providers store the data for us and may only use it to run the Service.',
                'Authorities, when the law requires it, for example to report illegal content or answer a valid legal request.',
              ]} />
            </Section>

            <Section n="4" title="Sign-in storage">
              <p>When you sign in, your browser keeps your sign-in tokens in its own storage so you stay signed in. We use that only to run your session. Signing out removes them.</p>
            </Section>

            <Section n="5" title="How long we keep it">
              <List items={[
                'Account and payment records are kept while your account exists and as long after as taxes, payments and the law require.',
                'The audit log is permanent by design, because it is how decisions are checked and appealed.',
                'Material quarantined as possibly illegal is kept, not deleted, as the law requires, and is never shown or served.',
              ]} />
            </Section>

            <Section n="6" title="Your choices">
              <p>
                You can ask us to show you the information we hold about you, correct it, or delete your account. We will do it, except where
                the law, an open safety case, or a payment or tax record means we must keep some of it. Write to the address below.
              </p>
            </Section>

            <Section n="7" title="Changes">
              <p>If we change this policy, the date at the top changes. Continued use after that means you accept the update.</p>
            </Section>

            <Section n="8" title="Contact us">
              <p>For privacy questions, contact:</p>
              <p className="text-paradiso-gold">
                <a href="mailto:privacy@mhclicensing.com" className="hover:text-white transition-colors">privacy@mhclicensing.com</a>
              </p>
            </Section>
          </div>

          <div className="mt-8 text-center">
            <Link href="/" className="text-purgatorio-mist hover:text-white transition-colors">← Back to home</Link>
          </div>
        </div>
      </div>
    </main>
  )
}
