import Link from 'next/link'

export const metadata = { title: 'Go Live | MHC Streaming' }

export default function GoLivePage() {
  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '80px 16px' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto', textAlign: 'center' }}>
        <h1 style={{ fontSize: '30px', marginBottom: '16px' }}>Live broadcasting is not open yet</h1>
        <p style={{ color: '#999', lineHeight: 1.7, marginBottom: '28px' }}>
          Artists cannot broadcast live on MHC yet, and there is nothing to buy or upgrade for it.
          Uploading and selling your music works today.
        </p>
        <p style={{ fontSize: '13px' }}>
          <Link href="/upload" style={{ color: '#c9a84c' }}>Upload music</Link> · <Link href="/dashboard" style={{ color: '#888' }}>Dashboard</Link>
        </p>
      </div>
    </main>
  )
}
