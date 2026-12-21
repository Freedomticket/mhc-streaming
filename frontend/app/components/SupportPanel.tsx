'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { api } from '@/src/lib/api'
import { dollars } from './BuyButton'
import { PaySummary } from './PaySummary'
import { FEES_SHORT } from '@/src/lib/fees'

interface Terms { canReceive: boolean; minTipCents: number; tiersCents: number[]; supporters: number }

// Tips and monthly support for an artist. Amounts are checked again on the server; Stripe is the only thing that confirms payment.
export function SupportPanel({ artistId, artistName }: { artistId: string; artistName?: string | null }) {
  const router = useRouter()
  const [terms, setTerms] = useState<Terms | null>(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  useEffect(() => {
    api.get(`/api/payments/support/artist/${artistId}`).then(({ data }) => setTerms(data.data)).catch(() => setTerms(null))
  }, [artistId])

  if (!terms || !terms.canReceive) return null

  const go = async (path: string, body: Record<string, unknown>) => {
    setMsg('')
    if (!api.isAuthenticated()) { router.push(`/login?redirect=${encodeURIComponent(window.location.pathname)}`); return }
    setBusy(true)
    try {
      const { data } = await api.post(path, body)
      if (data.data?.url) { window.location.href = data.data.url; return }
      setMsg('Could not start checkout.')
    } catch (err: any) {
      setMsg(err?.response?.data?.error?.message || 'Could not start checkout.')
    } finally { setBusy(false) }
  }

  const tips = [terms.minTipCents, terms.minTipCents * 2, terms.minTipCents * 5]
  return (
    <section className="card-inferno mt-10">
      <h2 className="text-xl font-display text-white mb-2">Support {artistName || 'this artist'}</h2>
      <p className="text-gray-300 text-sm mb-4">
        Streaming is free. Your support goes straight to the artist. {FEES_SHORT}
        {terms.supporters > 0 ? ` ${terms.supporters} ${terms.supporters === 1 ? 'person supports' : 'people support'} them monthly.` : ''}
      </p>
      <p className="text-xs text-gray-500 tracking-widest mb-2">GIVE A TIP</p>
      <div className="flex flex-wrap gap-2 mb-5">
        {tips.map((c) => <div key={c}><button type="button" disabled={busy} className="btn-inferno" onClick={() => go('/api/payments/support/tip', { artistId, amountCents: c })}>{dollars(c)}</button><PaySummary kind="tip" amountCents={c} /></div>)}
      </div>
      <p className="text-xs text-gray-500 tracking-widest mb-2">SUPPORT EVERY MONTH (CANCEL ANYTIME)</p>
      <div className="flex flex-wrap gap-2">
        {terms.tiersCents.map((c) => <div key={c}><button type="button" disabled={busy} className="btn-inferno" onClick={() => go('/api/payments/support/subscribe', { artistId, tierCents: c })}>{dollars(c)} / month</button><PaySummary kind="subscription" amountCents={c} /></div>)}
      </div>
      {msg && <p className="text-red-400 text-sm mt-3">{msg}</p>}
    </section>
  )
}
