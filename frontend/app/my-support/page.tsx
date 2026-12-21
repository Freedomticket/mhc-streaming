'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'

interface Sub { id: string; artistId: string; artistName: string; tierCents: number; status: string; currentPeriodEnd: string | null }
interface Earn { supporters: number; monthlySupportCents: number; last30DaysTipsCents: number; last30DaysSubscriptionsCents: number; last30DaysSiteCents: number }
const usd = (c: number) => `$${(c / 100).toFixed(2)}`

// Fans manage the support they give; artists see what they receive. Supporters' names are never shown to artists.
export default function MySupport() {
  const [subs, setSubs] = useState<Sub[] | null>(null)
  const [earn, setEarn] = useState<Earn | null>(null)
  const [login, setLogin] = useState(false)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [msg, setMsg] = useState('')

  const load = () => {
    api.get('/api/payments/support/mine').then((r) => setSubs(r.data.data.subscriptions)).catch((e) => { if (e.response?.status === 401) setLogin(true); else setSubs([]) })
    api.get('/api/payments/support/earnings').then((r) => setEarn(r.data.data)).catch(() => setEarn(null))
  }
  useEffect(load, [])

  const cancel = async (id: string) => {
    setMsg('')
    try { const r = await api.post(`/api/payments/support/subscriptions/${id}/cancel`); setMsg(r.data.data.message); setConfirming(null); load() }
    catch (err: any) { setMsg(err.response?.data?.error?.message || 'Could not cancel. Try again.') }
  }

  const box = { padding: '16px', border: '1px solid #1a1a1a', background: '#080808', marginBottom: '10px' } as const
  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto' }}>
        <h1 style={{ fontSize: '28px', marginBottom: '20px' }}>My support</h1>
        {login && <p>Please <Link href="/login" style={{ color: '#c9a84c' }}>sign in</Link>.</p>}
        {msg && <p style={{ color: '#c9a84c' }}>{msg}</p>}

        {earn && (earn.supporters > 0 || earn.last30DaysTipsCents > 0 || earn.last30DaysSubscriptionsCents > 0) && (
          <section style={{ marginBottom: '32px' }}>
            <h2 style={{ fontSize: '18px', marginBottom: '10px' }}>Support you receive</h2>
            <div style={box}>
              <div>{earn.supporters} monthly supporter{earn.supporters === 1 ? '' : 's'}, about {usd(earn.monthlySupportCents)} a month to you</div>
              <div style={{ color: '#999', fontSize: '13px', marginTop: '6px' }}>Last 30 days: {usd(earn.last30DaysTipsCents)} in tips, {usd(earn.last30DaysSubscriptionsCents)} from subscriptions (your share). The site kept {usd(earn.last30DaysSiteCents)}, which covers card fees and keeps the site independent, sovereign and running.</div>
              <div style={{ color: '#666', fontSize: '12px', marginTop: '6px' }}>Supporters stay private. Payouts follow the usual review on the payouts page.</div>
            </div>
          </section>
        )}

        <h2 style={{ fontSize: '18px', marginBottom: '10px' }}>Artists I support</h2>
        {subs && subs.length === 0 && !login && <p style={{ color: '#666' }}>You are not supporting anyone monthly yet. You can support an artist from any of their track pages.</p>}
        {subs?.map((s) => (
          <div key={s.id} style={box}>
            <div>{s.artistName} · {usd(s.tierCents)} a month</div>
            <div style={{ color: '#888', fontSize: '12px', margin: '4px 0 10px' }}>
              {s.status === 'active' && s.currentPeriodEnd && `Renews ${new Date(s.currentPeriodEnd).toLocaleDateString()}`}
              {s.status === 'cancelling' && `Ends ${s.currentPeriodEnd ? new Date(s.currentPeriodEnd).toLocaleDateString() : 'at the end of the paid month'}. No further charges.`}
              {s.status === 'cancelled' && 'Ended'}
            </div>
            {s.status === 'active' && (confirming === s.id ? (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <span style={{ fontSize: '13px' }}>Stop after the month you already paid for?</span>
                <button type="button" className="btn-inferno" onClick={() => cancel(s.id)}>Yes, stop</button>
                <button type="button" onClick={() => setConfirming(null)} style={{ background: 'transparent', border: '1px solid #1a1a1a', color: '#bbb', padding: '8px 14px', cursor: 'pointer' }}>Keep it</button>
              </div>
            ) : (
              <button type="button" onClick={() => setConfirming(s.id)} style={{ background: 'transparent', border: '1px solid #1a1a1a', color: '#bbb', padding: '8px 14px', cursor: 'pointer' }}>Stop my support</button>
            ))}
          </div>
        ))}
      </div>
    </main>
  )
}
