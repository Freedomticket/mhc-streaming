import Link from 'next/link'

export const metadata = { title: 'Support and payments | MHC Streaming' }

export default function SubscriptionPage() {
  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto' }}>
        <h1 style={{ fontSize: '30px', marginBottom: '20px' }}>No paywall. Support the artists you love.</h1>
        <p style={{ color: '#bbb', lineHeight: 1.7, marginBottom: '16px' }}>
          Streaming on MHC is free for everyone, with no plan to buy. To back an artist you can buy their
          tracks and albums, send a tip (from $5), or support them monthly at $5, $10 or $20.
        </p>
        <p style={{ color: '#bbb', lineHeight: 1.7, marginBottom: '16px' }}>
          You can see and stop anything you support at any time on My Support.
        </p>
        <p style={{ marginTop: '24px', fontSize: '14px' }}>
          <Link href="/my-support" style={{ color: '#c9a84c' }}>My Support</Link> · <Link href="/fees" style={{ color: '#c9a84c' }}>How payments are split</Link> · <Link href="/settings" style={{ color: '#888' }}>Settings</Link>
        </p>
      </div>
    </main>
  )
}
