import Link from 'next/link'
import { FEES_FULL } from '@/src/lib/fees'

export const metadata = { title: 'How payments are split | MHC' }

export default function FeesPage() {
  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto' }}>
        <h1 style={{ fontSize: '30px', marginBottom: '20px' }}>How payments are split</h1>
        {FEES_FULL.map((p) => <p key={p} style={{ color: '#bbb', lineHeight: 1.7, marginBottom: '16px' }}>{p}</p>)}
        <p style={{ color: '#555', fontSize: '12px', marginTop: '28px' }}>This page describes how MHC works today and is not legal advice. The terms of your creator agreement apply.</p>
        <p style={{ marginTop: '24px', fontSize: '13px' }}><Link href="/apply" style={{ color: '#c9a84c' }}>Apply to bring your music</Link> · <Link href="/" style={{ color: '#888' }}>Home</Link></p>
      </div>
    </main>
  )
}
