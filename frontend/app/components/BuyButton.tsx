'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { api } from '@/src/lib/api'
import { PaySummary } from './PaySummary'

export const dollars = (cents: number) => `$${(cents / 100).toFixed(2)}`

export function BuyButton({ trackId, albumId, priceCents, label, onBought }: { trackId?: string; albumId?: string; priceCents: number; label?: string; onBought?: () => void }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')

  const buy = async () => {
    setMsg('')
    if (!api.isAuthenticated()) { router.push(`/login?redirect=${encodeURIComponent(window.location.pathname)}`); return }
    setBusy(true)
    try {
      const { data } = await api.post('/api/payments/purchase/checkout', trackId ? { trackId } : { albumId })
      if (data.data?.url) { window.location.href = data.data.url; return }
      if (data.data?.purchase) { onBought?.(); return }
      setMsg('Could not start checkout.')
    } catch (err: any) {
      setMsg(err?.response?.data?.error?.message || 'Could not start checkout.')
    } finally { setBusy(false) }
  }

  return (
    <div>
      <button type="button" disabled={busy} onClick={buy} className="btn-inferno">{busy ? 'Starting…' : `${label ?? 'Buy'} ${dollars(priceCents)}`}</button>
      <PaySummary kind="sale" amountCents={priceCents} why />
      {msg && <p className="text-red-400 text-sm mt-2">{msg}</p>}
    </div>
  )
}
