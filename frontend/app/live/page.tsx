import Link from 'next/link'

export const metadata = { title: 'Live | MHC Streaming' }

export default function LivePage() {
  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '80px 16px' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto', textAlign: 'center' }}>
        <h1 style={{ fontSize: '30px', marginBottom: '16px' }}>Live shows are not open yet</h1>
        <p style={{ color: '#999', lineHeight: 1.7, marginBottom: '28px' }}>
          Nothing is scheduled and nothing is streaming live right now. When live shows open, the
          ones that are on will be listed here. Until then, every track is free to stream.
        </p>
        <Link href="/browse" style={{ color: '#c9a84c' }}>Browse music</Link>
      </div>
    </main>
  )
}
