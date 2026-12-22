import Link from 'next/link'

export const metadata = { title: 'Registering your work | MHC' }

const sections: { heading: string; body: string[] }[] = [
  {
    heading: 'The short version',
    body: [
      'Registering your songs with a performing rights organization (PRO) is your own business. MHC Streaming does not register songs for you, and we do not collect performance or mechanical royalties for you.',
      'What we do: stream your music, sell it, take tips and monthly support for you, and, if you opt a track in, pitch it for sync licensing.',
    ],
  },
  {
    heading: 'Why it matters here',
    body: [
      'MHC Streaming is a non-PRO platform. When you upload, you confirm the song is not registered with a PRO, and that you have the right to stream and license it.',
      'If a song is registered with a PRO, that organization may control who is allowed to publicly perform it. A platform like ours would then need its permission, so a PRO-registered song does not belong on MHC unless that is sorted out first.',
    ],
  },
  {
    heading: 'Before you upload',
    body: [
      'Check whether the song is registered anywhere, including with a publisher, distributor or label that may have registered it for you. If it is, leave it off MHC for now.',
      'If you are not sure, ask whoever handles your registrations before you upload.',
    ],
  },
  {
    heading: 'If you register a song later',
    body: [
      'Open Releases, find the track and press "This track is now registered with a PRO". That pauses streaming, sales and licensing for that one track.',
      'There is no penalty. Nothing is deleted, your other tracks keep streaming, and your earnings are untouched. If the track is later cleared to stream, we can turn it back on.',
    ],
  },
  {
    heading: 'Where to get help registering',
    body: [
      'In the United States the main organizations are ASCAP, BMI, SESAC and GMR. Other countries have their own. Each has its own rules, fees and sign-up process, so read them before you join.',
      'We are not a lawyer or a registration service and this page is not legal advice. For questions about your own rights, ask a music lawyer or the organization itself.',
    ],
  },
]

export default function RegisteringYourWorkPage() {
  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto' }}>
        <h1 style={{ fontSize: '30px', marginBottom: '8px' }}>Registering your work</h1>
        <p style={{ color: '#888', marginBottom: '28px' }}>Registration is yours to handle. Here is how it fits with MHC.</p>
        {sections.map((s) => (
          <section key={s.heading} style={{ marginBottom: '24px' }}>
            <h2 style={{ fontSize: '18px', color: '#c9a84c', marginBottom: '8px' }}>{s.heading}</h2>
            {s.body.map((p) => <p key={p} style={{ color: '#bbb', lineHeight: 1.7, marginBottom: '12px' }}>{p}</p>)}
          </section>
        ))}
        <p style={{ marginTop: '24px', fontSize: '13px' }}>
          <Link href="/releases" style={{ color: '#c9a84c' }}>Your releases</Link> · <Link href="/terms" style={{ color: '#888' }}>Terms</Link> · <Link href="/" style={{ color: '#888' }}>Home</Link>
        </p>
      </div>
    </main>
  )
}
