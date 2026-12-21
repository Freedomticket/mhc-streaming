'use client'

import { useEffect, useState } from 'react'
import { api } from '@/src/lib/api'
import { dollarsText } from '@/src/lib/money'

interface Split { amountCents: number; artistCents: number; siteCents: number }

// Reads the split from the server, which uses the same rules as checkout. What you see here is what happens.
export function useSplit(kind: 'sale' | 'tip' | 'subscription', amountCents: number): Split | null {
  const [split, setSplit] = useState<Split | null>(null)
  useEffect(() => {
    let live = true
    api.get('/api/payments/split', { params: { kind, amountCents } })
      .then(({ data }) => { if (live) setSplit(data.data) })
      .catch(() => { if (live) setSplit(null) })
    return () => { live = false }
  }, [kind, amountCents])
  return split
}

/** One plain line under a pay button: who gets what. Shows nothing if the server cannot be reached. */
export function PaySummary({ kind, amountCents, why }: { kind: 'sale' | 'tip' | 'subscription'; amountCents: number; why?: boolean }) {
  const s = useSplit(kind, amountCents)
  if (!s) return null
  return (
    <p className="text-xs text-gray-400 mt-2" data-testid="pay-summary">
      Artist gets <strong className="text-white">{dollarsText(s.artistCents)}</strong> · site keeps {dollarsText(s.siteCents)}
      {why ? ', which covers card fees and keeps the site independent, sovereign and running.' : '.'}
    </p>
  )
}
