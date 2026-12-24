'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { apiErrorText } from '@/src/lib/apiError'

// Shown to a creator whose account is under review. It says nothing about files or rules; a person reads what they write.
export default function AccountReview() {
  const [state, setState] = useState<'loading' | 'review' | 'clear' | 'login'>('loading')
  const [message, setMessage] = useState('')
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api.get('/api/media/safety/status')
      .then((r) => setState(r.data.data.underReview ? 'review' : 'clear'))
      .catch((e) => setState(e.response?.status === 401 ? 'login' : 'clear'))
  }, [])

  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('')
    try { const r = await api.post('/api/media/safety/appeal', { message }); setDone(r.data.data.message) }
    catch (err: any) { setError(apiErrorText(err, 'Could not send. Try again.')) }
    finally { setBusy(false) }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '560px', margin: '0 auto' }}>
        <h1 style={{ fontSize: '28px', marginBottom: '16px' }}>Your account is under review</h1>
        {state === 'loading' && <p style={{ color: '#666' }}>Loading...</p>}
        {state === 'login' && <p>Please <Link href="/login" style={{ color: '#c9a84c' }}>sign in</Link>.</p>}
        {state === 'clear' && <p style={{ color: '#999' }}>Your account is not under review. <Link href="/library" style={{ color: '#c9a84c' }}>Back to my library</Link></p>}
        {state === 'review' && (
          <>
            <p style={{ color: '#999', lineHeight: 1.7 }}>While a person looks at your account, uploads and payouts are paused. Nothing has been deleted from your account. You are not banned, and a person makes every decision.</p>
            {done ? <p style={{ color: '#c9a84c', marginTop: '16px' }}>{done}</p> : (
              <form onSubmit={send} style={{ marginTop: '20px' }}>
                <label htmlFor="msg" style={{ display: 'block', fontSize: '11px', color: '#666', letterSpacing: '2px', marginBottom: '6px' }}>ANYTHING YOU WANT THE REVIEWER TO KNOW</label>
                <textarea id="msg" required minLength={10} maxLength={2000} value={message} onChange={(e) => setMessage(e.target.value)} style={{ width: '100%', minHeight: '140px', padding: '12px', background: '#080808', border: '1px solid #1a1a1a', color: '#e8e0d0' }} />
                {error && <p role="alert" style={{ color: '#e57373', fontSize: '13px' }}>{error}</p>}
                <button type="submit" className="btn-inferno" disabled={busy} style={{ marginTop: '12px' }}>{busy ? 'Sending…' : 'Send to the reviewer'}</button>
              </form>
            )}
          </>
        )}
      </div>
    </main>
  )
}
