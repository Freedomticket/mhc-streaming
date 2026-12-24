'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { api } from '@/src/lib/api'

const card = { background: '#0a0a0a', border: '1px solid #1a1a1a', padding: '20px 22px', display: 'block', textDecoration: 'none', color: '#e8e0d0' } as const
const small = { fontSize: '13px', color: '#777', lineHeight: 1.6 } as const

const links: { href: string; title: string; text: string }[] = [
  { href: '/settings/profile', title: 'Profile', text: 'Your display name, a short bio and a picture link.' },
  { href: '/settings/account', title: 'Account', text: 'Your email, confirm your email, and change your password.' },
  { href: '/settings/subscription', title: 'Support and payments', text: 'Streaming is free. See what you support and how payments work.' },
  { href: '/privacy', title: 'Privacy policy', text: 'How we handle your information.' },
]

export default function SettingsPage() {
  const router = useRouter()
  const [ready, setReady] = useState(false)
  const [email, setEmail] = useState('')

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const r = await api.get('/api/auth/me')
        if (!live) return
        setEmail(r.data.data.email || '')
        setReady(true)
      } catch {
        router.push('/login?redirect=/settings')
      }
    })()
    return () => { live = false }
  }, [router])

  if (!ready) {
    return <main style={{ minHeight: '100vh', background: '#000', color: '#777', padding: '80px 16px', textAlign: 'center' }}>Loading...</main>
  }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '900px', margin: '0 auto' }}>
        <h1 style={{ fontSize: '30px', marginBottom: '6px' }}>Settings</h1>
        <p style={{ ...small, marginBottom: '28px' }}>{email}</p>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
          {links.map((l) => (
            <Link key={l.href} href={l.href} style={card}>
              <div style={{ fontSize: '16px', marginBottom: '6px' }}>{l.title}</div>
              <div style={small}>{l.text}</div>
            </Link>
          ))}
        </div>

        <div style={{ ...card, marginTop: '28px' }}>
          <div style={{ fontSize: '16px', marginBottom: '6px' }}>Sign out</div>
          <div style={{ ...small, marginBottom: '12px' }}>Sign out of this browser.</div>
          <Link href="/logout" style={{ color: '#c9a84c', fontSize: '14px' }}>Sign out</Link>
        </div>

        <div style={{ ...card, marginTop: '12px', borderColor: '#4a1a1a' }}>
          <div style={{ fontSize: '16px', marginBottom: '6px' }}>Delete your account</div>
          <div style={{ ...small, marginBottom: '12px' }}>
            Write to us from the email on your account and we will delete it. This cannot be undone.
          </div>
          <a href="mailto:support@mhclicensing.com?subject=Delete%20my%20account" style={{ color: '#d86a6a', fontSize: '14px' }}>Ask us to delete it</a>
        </div>
      </div>
    </main>
  )
}
