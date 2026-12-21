'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { dollars } from '../../components/BuyButton'
import { parseDollarsToCents } from '@/src/lib/money'

interface Pending { id: string; userId: string; artistName: string; artistEmail: string; amountCents: number; itemCount: number; createdAt: string; needsTypedAmount: boolean }
interface Flagged { kind: 'purchase' | 'sync'; id: string; artistName: string; artistEmail: string; amountCents: number; creatorShareCents: number; paidAt: string }
interface Claw { kind: string; id: string; creatorShareCents: number; payoutId: string }

const box = { padding: '16px', border: '1px solid #1a1a1a', background: '#080808', marginBottom: '8px' } as const
const heading = { fontFamily: "'Cinzel Variable', serif", fontSize: '9px', letterSpacing: '4px', textTransform: 'uppercase', color: '#c9a84c', margin: '32px 0 14px' } as const
const small = { background: 'transparent', border: '1px solid #1a1a1a', color: '#bbb', padding: '6px 12px', fontSize: '10px', letterSpacing: '2px', cursor: 'pointer' } as const

// The server enforces admin rights on every call. This page only makes the steps easy.
export default function AdminPayouts() {
  const [pending, setPending] = useState<Pending[]>([])
  const [flagged, setFlagged] = useState<Flagged[]>([])
  const [claw, setClaw] = useState<Claw[]>([])
  const [typed, setTyped] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [dailyLeft, setDailyLeft] = useState<number | null>(null)

  const load = useCallback(async () => {
    try {
      const [p, f, c] = await Promise.all([api.get('/api/payments/payouts/pending'), api.get('/api/payments/payouts/flagged'), api.get('/api/payments/payouts/clawbacks')])
      setPending(p.data.data.payouts); setDailyLeft(p.data.data.dailyLeftCents ?? null); setFlagged(f.data.data.items); setClaw(c.data.data.items)
    } catch (err: any) {
      setMsg(err.response?.status === 403 || err.response?.status === 401 ? 'Admin sign-in required.' : 'Could not load.')
    }
  }, [])
  useEffect(() => { load() }, [load])

  const act = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true); setMsg('')
    try { await fn(); setMsg(ok); await load() }
    catch (err: any) { setMsg(err.response?.data?.error?.message || 'That did not work.') }
    finally { setBusy(false) }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0' }}>
      <div style={{ maxWidth: '820px', margin: '0 auto', padding: '48px 24px' }}>
        <h1 style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '26px', letterSpacing: '3px', color: '#fff' }}>Payout approvals</h1>
        <p style={{ color: '#666', fontSize: '12px' }}>Nothing is sent until you approve it here. Check each amount against Stripe first.</p>
        {msg && <div style={{ ...box, color: '#c9a84c' }}>{msg}</div>}
        <button type="button" disabled={busy} style={small} onClick={() => act(() => api.post('/api/payments/payouts/run', {}), 'Proposals created. Nothing has been sent.')}>PREPARE PAYOUTS (SENDS NOTHING)</button>

        <div style={heading}>Waiting for approval</div>
        {pending.length === 0 && <p style={{ color: '#555', fontSize: '13px' }}>Nothing waiting.</p>}
        {dailyLeft !== null && pending.length > 0 && <p style={{ color: '#888', fontSize: '12px' }}>Room left under the 24-hour payout limit: {dollars(dailyLeft)}</p>}
        {pending.map((p) => {
          const typedCents = parseDollarsToCents(typed[p.id] || '')
          const matches = !p.needsTypedAmount || typedCents === p.amountCents
          return (
            <div key={p.id} style={box}>
              <div style={{ fontSize: '20px', color: '#fff' }}>{dollars(p.amountCents)} to {p.artistName}</div>
              <div style={{ color: '#999', fontSize: '13px', marginTop: '4px' }}>{p.artistEmail} · {p.itemCount} sale{p.itemCount === 1 ? '' : 's'} · proposed {new Date(p.createdAt).toLocaleDateString()}</div>
              <div style={{ display: 'flex', gap: '8px', marginTop: '10px', flexWrap: 'wrap', alignItems: 'center' }}>
                {p.needsTypedAmount && (
                  <input placeholder={`Type ${dollars(p.amountCents)} to confirm`} value={typed[p.id] || ''} onChange={(e) => setTyped({ ...typed, [p.id]: e.target.value })} inputMode="decimal"
                    style={{ padding: '6px 8px', background: '#000', border: '1px solid #1a1a1a', color: '#e8e0d0', width: '220px' }} aria-label={`Type the amount in dollars to confirm, ${dollars(p.amountCents)}`} />
                )}
                <button type="button" disabled={busy || !matches} style={{ ...small, color: '#c9a84c', borderColor: '#c9a84c44', opacity: matches ? 1 : 0.4 }}
                  onClick={() => act(() => api.post(`/api/payments/payouts/${p.id}/approve`, p.needsTypedAmount ? { confirmAmountCents: typedCents } : {}), `Approved and sent ${dollars(p.amountCents)} to ${p.artistName}.`)}>APPROVE AND SEND {dollars(p.amountCents)}</button>
                <button type="button" disabled={busy} style={small} onClick={() => act(() => api.post(`/api/payments/payouts/${p.id}/cancel`, {}), 'Cancelled.')}>CANCEL</button>
              </div>
            </div>
          )
        })}

        <div style={heading}>Large sales to review (over $200)</div>
        {flagged.length === 0 && <p style={{ color: '#555', fontSize: '13px' }}>None.</p>}
        {flagged.map((f) => (
          <div key={f.id} style={{ ...box, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <span>{dollars(f.amountCents)} {f.kind} sale · {f.artistName} ({f.artistEmail}) gets {dollars(f.creatorShareCents)}</span>
            <button type="button" disabled={busy} style={small} onClick={() => act(() => api.post('/api/payments/payouts/flagged/clear', { kind: f.kind, id: f.id }), 'Cleared. It can now be paid out.')}>I CHECKED IT IN STRIPE: CLEAR</button>
          </div>
        ))}

        <div style={heading}>Refunded after the artist was paid</div>
        {claw.length === 0 && <p style={{ color: '#555', fontSize: '13px' }}>None.</p>}
        {claw.map((c) => <div key={c.id} style={box}>{c.kind} {c.id.slice(0, 8)}… · {dollars(c.creatorShareCents)} was paid out in payout {c.payoutId.slice(0, 8)}…</div>)}

        <p style={{ marginTop: '32px', fontSize: '12px' }}><Link href="/releases" style={{ color: '#c9a84c' }}>← Back</Link></p>
      </div>
    </main>
  )
}
