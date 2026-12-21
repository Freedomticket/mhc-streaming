'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { api } from '@/src/lib/api'

interface Me { id: string; username?: string; email?: string; role?: string }
interface Bucket { used: number; limit: number }
interface Quota { total: Bucket; daily: Bucket; classes: { human: Bucket; hybrid: Bucket; ai: Bucket }; resetsAt?: string; message?: string }

const card = { background: '#0a0a0a', border: '1px solid #1a1a1a', padding: '20px 22px', display: 'block', textDecoration: 'none', color: '#e8e0d0' } as const
const small = { fontSize: '13px', color: '#777', lineHeight: 1.6 } as const

export default function DashboardPage() {
  const router = useRouter()
  const [me, setMe] = useState<Me | null>(null)
  const [quota, setQuota] = useState<Quota | null>(null)
  const [canUpload, setCanUpload] = useState<boolean | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const r = await api.get('/api/auth/me')
        if (!live) return
        setMe(r.data.data)
      } catch {
        router.push('/login?redirect=/dashboard')
        return
      }
      try {
        const q = await api.get('/api/media/upload/quota')
        if (live) { setQuota(q.data.usage); setCanUpload(true) }
      } catch (e: any) {
        if (live) setCanUpload(e?.response?.status === 403 ? false : null)
      }
      if (live) setLoading(false)
    })()
    return () => { live = false }
  }, [router])

  if (loading || !me) {
    return <main style={{ minHeight: '100vh', background: '#000', color: '#777', padding: '80px 16px', textAlign: 'center' }}>Loading...</main>
  }

  const links: { href: string; title: string; text: string }[] = [
    { href: '/upload', title: 'Upload music', text: 'Add a track or album. Every track is labeled for how it was made.' },
    { href: '/releases', title: 'My releases', text: 'Your tracks and albums, prices, and what is for sale.' },
    { href: '/payouts', title: 'Payouts', text: 'What you have earned, what is on hold, and what has been paid.' },
    { href: '/my-support', title: 'My Support', text: 'Artists you support, and what supporters send you.' },
    { href: '/library', title: 'My library', text: 'Everything you bought.' },
    { href: '/appeals', title: 'Appeals', text: 'If a track of yours was removed, you can answer here.' },
    { href: '/settings', title: 'Settings', text: 'Email, password and security.' },
  ]
  if (me.role === 'ADMIN') links.unshift({ href: '/admin', title: 'Admin', text: 'Payouts, reports, safety and who is public.' })

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '900px', margin: '0 auto' }}>
        <h1 style={{ fontSize: '30px', marginBottom: '6px' }}>Welcome{me.username ? `, ${me.username}` : ''}</h1>
        <p style={{ ...small, marginBottom: '28px' }}>{me.email}</p>

        {canUpload === false && (
          <div style={{ ...card, marginBottom: '20px' }}>
            <strong>Uploading is not open on your account yet.</strong>
            <p style={small}>MHC is curated. Apply to bring your music and a person will review it.</p>
            <Link href="/apply" style={{ color: '#c9a84c', fontSize: '14px' }}>Apply to upload</Link>
          </div>
        )}

        {quota && (
          <div style={{ ...card, marginBottom: '20px' }}>
            <strong>Your upload room</strong>
            <p style={small}>
              {quota.total.used} of {quota.total.limit} uploads used in the last 30 days, {quota.daily.used} of {quota.daily.limit} today.
              Human-made {quota.classes.human.used}/{quota.classes.human.limit}, hybrid or AI-assisted {quota.classes.hybrid.used}/{quota.classes.hybrid.limit}, fully AI-generated {quota.classes.ai.used}/{quota.classes.ai.limit}.
            </p>
            {quota.message && <p style={{ ...small, color: '#c9a84c' }}>{quota.message}</p>}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '12px' }}>
          {links.map((l) => (
            <Link key={l.href} href={l.href} style={card}>
              <div style={{ fontSize: '16px', marginBottom: '6px' }}>{l.title}</div>
              <div style={small}>{l.text}</div>
            </Link>
          ))}
        </div>
      </div>
    </main>
  )
}
