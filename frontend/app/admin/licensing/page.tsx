'use client'

import { useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { dollars } from '../../components/BuyButton'
import { parseDollarsToCents, shareableMonths } from '@/src/lib/money'

interface Preview {
  month: string; finished: boolean; alreadyShared: boolean
  totalPaidCents: number; poolCents: number; platformCents: number; revenuePayments: number; licensedTracks: number
  artists: { artistId: string; artistName: string; artistEmail: string; tracks: number; cents: number }[]
}

const box = { padding: '16px', border: '1px solid #1a1a1a', background: '#080808', marginBottom: '8px' } as const
const btn = { background: 'transparent', border: '1px solid #1a1a1a', color: '#bbb', padding: '8px 14px', fontSize: '10px', letterSpacing: '2px', cursor: 'pointer' } as const
const input = { padding: '8px 12px', background: '#000', border: '1px solid #1a1a1a', color: '#e8e0d0', marginRight: '8px' } as const

// The server checks admin rights on every call. Nothing here runs by itself: you preview a finished month,
// type the exact pool amount, and only then are the artists' shares credited. Paying them out is still approved separately.
export default function AdminLicensing() {
  const [month, setMonth] = useState(shareableMonths(1)[0] || '')
  const [pv, setPv] = useState<Preview | null>(null)
  const [typed, setTyped] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const preview = async () => {
    setBusy(true); setMsg(''); setPv(null); setTyped('')
    try { const r = await api.get('/api/payments/licensing/preview', { params: { month } }); setPv(r.data.data) }
    catch (err: any) { setMsg(err.response?.status === 401 || err.response?.status === 403 ? 'Admin sign-in required.' : err.response?.data?.error?.message || 'Could not load.') }
    finally { setBusy(false) }
  }

  const share = async () => {
    if (!pv) return
    setBusy(true); setMsg('')
    try {
      const r = await api.post('/api/payments/licensing/distribute', { month: pv.month, confirmPoolCents: parseDollarsToCents(typed) })
      const d = r.data.data
      setMsg(d.distributed ? `Shared ${dollars(d.poolCents)} among ${d.artists} artist(s). Approve payouts as usual.` : d.reason)
      await preview()
    } catch (err: any) { setMsg(err.response?.data?.error?.message || 'That did not work.') }
    finally { setBusy(false) }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '760px', margin: '0 auto' }}>
        <h1 style={{ fontSize: '28px', marginBottom: '12px' }}>Licensing pool</h1>
        <p style={{ color: '#999', lineHeight: 1.7, marginBottom: '20px' }}>
          70% of what production houses paid goes to the artists whose tracks were licensed, shared by how many of each artist&apos;s tracks were used that month.
          30% is the platform&apos;s share. A month can be shared once, 30 days after it ends. The wait is a safety margin in case a rights claim arrives. Unused money carries forward.
        </p>
        <select style={input} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">
          {shareableMonths(12).map((m) => <option key={m} value={m}>{m}</option>)}
        </select>
        <button type="button" style={btn} disabled={busy} onClick={preview}>PREVIEW</button>
        {msg && <p style={{ color: '#c9a84c', margin: '16px 0' }}>{msg}</p>}

        {pv && (
          <div style={{ marginTop: '24px' }}>
            <div style={box}>
              <div>Paid by production houses (unshared): {dollars(pv.totalPaidCents)} in {pv.revenuePayments} payment(s)</div>
              <div>Artists&apos; 70%: <strong>{dollars(pv.poolCents)}</strong> · Platform 30%: {dollars(pv.platformCents)}</div>
              <div>Tracks licensed in {pv.month}: {pv.licensedTracks}</div>
              {!pv.finished && <div style={{ color: '#c9a84c' }}>This month cannot be shared yet.</div>}
              {pv.alreadyShared && <div style={{ color: '#c9a84c' }}>This month has already been shared.</div>}
            </div>
            {pv.artists.map((a) => (
              <div key={a.artistId} style={box}>{a.artistName} ({a.artistEmail}): {a.tracks} track(s) licensed, {dollars(a.cents)}</div>
            ))}
            {pv.finished && !pv.alreadyShared && pv.artists.length > 0 && (
              <div style={{ marginTop: '16px' }}>
                <p style={{ color: '#999', fontSize: '13px' }}>To confirm, type the pool amount in dollars ({dollars(pv.poolCents)}).</p>
                <input style={input} value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="decimal" aria-label="Pool amount in dollars" />
                <button type="button" style={btn} disabled={busy || parseDollarsToCents(typed) !== pv.poolCents} onClick={share}>SHARE WITH ARTISTS</button>
              </div>
            )}
          </div>
        )}
        <p style={{ marginTop: '32px', fontSize: '13px' }}><Link href="/admin" style={{ color: '#888' }}>Admin home</Link> · <Link href="/admin/payouts" style={{ color: '#c9a84c' }}>Payouts</Link></p>
      </div>
    </main>
  )
}
