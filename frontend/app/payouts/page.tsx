'use client'

import { Suspense, useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { dollars } from '../components/BuyButton'

interface Status {
  configured: boolean
  account: { detailsSubmitted: boolean; payoutsEnabled: boolean } | null
  availableCents: number
  heldCents: number
  flaggedCents: number
  awaitingApprovalCents: number
  paidOutCents: number
  holdDays: number
  minCents: number
}
interface PayoutRow { id: string; amountCents: number; status: string; createdAt: string; paidAt: string | null }

const box = { padding: '16px', border: '1px solid #1a1a1a', background: '#080808', marginBottom: '8px' } as const

function PayoutsInner() {
  const [st, setSt] = useState<Status | null>(null)
  const [rows, setRows] = useState<PayoutRow[]>([])
  const [error, setError] = useState('')
  const [needsLogin, setNeedsLogin] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const [s, h] = await Promise.all([api.get('/api/payments/payouts/status'), api.get('/api/payments/payouts/history')])
      setSt(s.data.data)
      setRows(h.data.data.payouts)
      setError('')
    } catch (err: any) {
      if (err.response?.status === 401) setNeedsLogin(true)
      else setError('Could not load your payout details.')
    }
  }, [])
  useEffect(() => { load() }, [load])

  const setup = async () => {
    setBusy(true)
    setError('')
    try {
      const { data } = await api.post('/api/payments/payouts/onboarding', {})
      window.location.href = data.data.url
    } catch (err: any) {
      setError(err.response?.status === 503 ? 'Payouts are not switched on yet.' : 'Could not start payout setup. Please try again.')
      setBusy(false)
    }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0' }}>
      <div style={{ maxWidth: '720px', margin: '0 auto', padding: '48px 24px' }}>
        <h1 style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '28px', letterSpacing: '3px', color: '#fff' }}>Payouts</h1>
        {needsLogin && <p style={{ color: '#888', marginTop: '20px' }}>Please <Link href="/login" style={{ color: '#c9a84c' }}>sign in</Link>.</p>}
        {error && <div style={{ background: '#1a0500', border: '1px solid #c0392b44', color: '#c0392b', padding: '12px 16px', fontSize: '12px', marginTop: '20px' }}>{error}</div>}

        {st && (
          <>
            <div style={{ ...box, marginTop: '24px' }}>
              {st.account?.payoutsEnabled ? (
                <p style={{ margin: 0 }}>Payouts are set up. Once you have at least {dollars(st.minCents)} that is {st.holdDays} days old, we prepare a payout and a person on our team approves it before it is sent. Nothing is sent automatically.</p>
              ) : (
                <>
                  <p style={{ marginTop: 0 }}>
                    {st.account?.detailsSubmitted
                      ? 'Stripe is still checking your details. Check back soon, or continue the form if it asked for more.'
                      : 'To get paid you finish a short secure form hosted by Stripe: your identity, bank account and tax form (W-9 in the US). We never see or store your tax ID or bank details.'}
                  </p>
                  <button type="button" disabled={busy || !st.configured} onClick={setup} className="btn-inferno">{busy ? 'Opening Stripe…' : st.account ? 'Continue payout setup' : 'Set up payouts'}</button>
                  {!st.configured && <p style={{ color: '#666', fontSize: '12px' }}>Payouts are not switched on yet.</p>}
                </>
              )}
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '8px' }}>
              <div style={box}><div style={{ fontSize: '11px', color: '#666', letterSpacing: '2px' }}>READY TO PAY</div><div style={{ fontSize: '22px' }}>{dollars(st.availableCents)}</div></div>
              <div style={box}><div style={{ fontSize: '11px', color: '#666', letterSpacing: '2px' }}>HELD ({st.holdDays} DAYS)</div><div style={{ fontSize: '22px' }}>{dollars(st.heldCents)}</div></div>
              <div style={box}><div style={{ fontSize: '11px', color: '#666', letterSpacing: '2px' }}>AWAITING APPROVAL</div><div style={{ fontSize: '22px' }}>{dollars(st.awaitingApprovalCents)}</div></div>
              <div style={box}><div style={{ fontSize: '11px', color: '#666', letterSpacing: '2px' }}>UNDER REVIEW</div><div style={{ fontSize: '22px' }}>{dollars(st.flaggedCents)}</div></div>
              <div style={box}><div style={{ fontSize: '11px', color: '#666', letterSpacing: '2px' }}>PAID TO YOU</div><div style={{ fontSize: '22px' }}>{dollars(st.paidOutCents)}</div></div>
            </div>
            <p style={{ color: '#555', fontSize: '12px' }}>New sales are held {st.holdDays} days so refunds can settle first. Any single sale over $200 is reviewed by hand before it can be paid out. If a sale is refunded after it was paid out, the platform may reclaim it.</p>

            <div style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '9px', letterSpacing: '4px', textTransform: 'uppercase', color: '#c9a84c', margin: '32px 0 14px' }}>History</div>
            {rows.length === 0 ? <p style={{ color: '#555', fontSize: '13px' }}>No payouts yet.</p> : rows.map((r) => (
              <div key={r.id} style={{ ...box, display: 'flex', justifyContent: 'space-between' }}>
                <span>{dollars(r.amountCents)}</span>
                <span style={{ color: '#666', fontSize: '12px' }}>{r.status} · {new Date(r.paidAt || r.createdAt).toLocaleDateString()}</span>
              </div>
            ))}
          </>
        )}
        <p style={{ marginTop: '32px', fontSize: '12px' }}><Link href="/releases" style={{ color: '#c9a84c' }}>← Releases and prices</Link></p>
      </div>
    </main>
  )
}

export default function PayoutsPage() {
  return <Suspense fallback={null}><PayoutsInner /></Suspense>
}
