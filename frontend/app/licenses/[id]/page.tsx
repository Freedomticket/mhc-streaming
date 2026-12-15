'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { PageCard } from '../../components/PageCard'

export default function LicensePage() {
  const { id } = useParams<{ id: string }>()
  const [url, setUrl] = useState('')
  const [state, setState] = useState<'loading' | 'ready' | 'wait'>('loading')

  useEffect(() => {
    let revoked = ''
    let tries = 0
    const load = () => {
      api.get(`/api/payments/sync/${id}/certificate`, { responseType: 'blob' })
        .then(({ data }) => { revoked = URL.createObjectURL(data as Blob); setUrl(revoked); setState('ready') })
        .catch(() => { if (++tries < 6) setTimeout(load, 3000); else setState('wait') })
    }
    load()
    return () => { if (revoked) URL.revokeObjectURL(revoked) }
  }, [id])

  return (
    <PageCard title="Your sync license">
      {state === 'loading' && <p className="text-gray-300 text-center">Waiting for payment confirmation…</p>}
      {state === 'ready' && <div className="text-center"><a href={url} download={`license-${id}.pdf`} className="btn-inferno inline-block">Download certificate (PDF)</a></div>}
      {state === 'wait' && <p className="text-gray-300 text-center">Payment is still being confirmed. Refresh in a minute, or find it later in <Link href="/library" className="text-paradiso-gold">your library</Link>.</p>}
    </PageCard>
  )
}
