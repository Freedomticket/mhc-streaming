'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { apiErrorText } from '@/src/lib/apiError'
import { FEES_SHORT } from '@/src/lib/fees'

const METHODS = [
  { id: 'human', label: 'Human-made' },
  { id: 'hybrid', label: 'Hybrid (human and AI together)' },
  { id: 'ai_assisted', label: 'AI-assisted (AI tools, human direction)' },
  { id: 'ai_generated', label: 'Fully AI-generated' },
]

const input = { width: '100%', padding: '12px 16px', background: '#080808', border: '1px solid #1a1a1a', color: '#e8e0d0', marginBottom: '12px' } as const
const label = { display: 'block', fontSize: '11px', color: '#666', letterSpacing: '2px', marginBottom: '6px' } as const

export default function ApplyPage() {
  const [status, setStatus] = useState<string | null>(null)
  const [needsLogin, setNeedsLogin] = useState(false)
  const [notes, setNotes] = useState<string[]>([])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [f, setF] = useState({ artistName: '', genre: '', whatYouMake: '', creationMethod: 'ai_assisted', toolUsed: '', links: '', sampleUrl: '', payoutEmail: '', rightsConfirmed: false, noImitation: false })
  const set = (k: string, v: string | boolean) => setF((p) => ({ ...p, [k]: v }))

  useEffect(() => {
    api.get('/api/intake/me')
      .then((r) => { if (r.data.intake) setStatus(r.data.intake.status); if (r.data.uploadApproved) setStatus('approved') })
      .catch((e) => { if (e.response?.status === 401) setNeedsLogin(true) })
  }, [])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const r = await api.post('/api/intake', f)
      setStatus(r.data.status); setNotes(r.data.notes || [])
    } catch (err: any) {
      if (err.response?.status === 401) setNeedsLogin(true)
      setError(apiErrorText(err, 'Could not send your application. Try again.'))
    } finally { setBusy(false) }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto' }}>
        <h1 style={{ fontSize: '30px', marginBottom: '12px' }}>Bring your music home</h1>
        <p style={{ color: '#999', lineHeight: 1.6 }}>
          MHC is a curated home for AI-made and AI-assisted music, labeled honestly. You own your fans, and free streaming brings them to you. {FEES_SHORT} <Link href="/fees" style={{ color: '#c9a84c' }}>How payments are split</Link>.
        </p>
        <ul style={{ color: '#999', lineHeight: 1.8, fontSize: '14px', margin: '16px 0 28px' }}>
          <li>Set your own prices. Fans buy tracks and albums directly.</li>
          <li>Paid through Stripe. Nothing is sent without human approval.</li>
          <li>Every track is clearly labeled for how it was made.</li>
          <li>Applications are reviewed by hand. We keep out mass-produced and copied music.</li>
        </ul>

        {needsLogin && <p style={{ marginBottom: '16px' }}>Please <Link href="/login" style={{ color: '#c9a84c' }}>sign in</Link> or <Link href="/register" style={{ color: '#c9a84c' }}>create an account</Link> to apply.</p>}

        {status === 'approved' && <p style={{ padding: '16px', border: '1px solid #1a1a1a' }}>You are approved. <Link href="/upload" style={{ color: '#c9a84c' }}>Upload your music</Link>.</p>}
        {status === 'pending' && <p style={{ padding: '16px', border: '1px solid #1a1a1a' }}>Your application is in. Applications are reviewed in batches, and we will email you when there is a decision.</p>}
        {(status === 'waitlist' || status === 'rejected') && <p style={{ padding: '16px', border: '1px solid #1a1a1a' }}>Applications are reviewed in batches. We will email you when there is a decision.</p>}
        {notes.map((n) => <p key={n} style={{ color: '#999', fontSize: '13px' }}>{n}</p>)}

        {!status && (
          <form onSubmit={submit}>
            <label style={label} htmlFor="artistName">ARTIST OR GROUP NAME</label>
            <input id="artistName" style={input} required maxLength={120} value={f.artistName} onChange={(e) => set('artistName', e.target.value)} />
            <label style={label} htmlFor="genre">GENRE</label>
            <input id="genre" style={input} required maxLength={80} value={f.genre} onChange={(e) => set('genre', e.target.value)} />
            <label style={label} htmlFor="whatYouMake">WHAT YOU MAKE AND WHO IT IS FOR</label>
            <textarea id="whatYouMake" style={{ ...input, minHeight: '120px' }} required minLength={20} maxLength={2000} value={f.whatYouMake} onChange={(e) => set('whatYouMake', e.target.value)} />
            <label style={label} htmlFor="creationMethod">HOW IS YOUR MUSIC MADE?</label>
            <select id="creationMethod" style={input} value={f.creationMethod} onChange={(e) => set('creationMethod', e.target.value)}>
              {METHODS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
            </select>
            {f.creationMethod !== 'human' && (<>
              <label style={label} htmlFor="toolUsed">WHICH AI TOOLS DO YOU USE?</label>
              <input id="toolUsed" style={input} required maxLength={200} value={f.toolUsed} onChange={(e) => set('toolUsed', e.target.value)} />
            </>)}
            <label style={label} htmlFor="sampleUrl">A LINK TO SAMPLE WORK (HTTPS)</label>
            <input id="sampleUrl" style={input} type="url" maxLength={500} value={f.sampleUrl} onChange={(e) => set('sampleUrl', e.target.value)} />
            <label style={label} htmlFor="links">YOUR CHANNELS OR OTHER LINKS</label>
            <input id="links" style={input} maxLength={1000} value={f.links} onChange={(e) => set('links', e.target.value)} />
            <label style={label} htmlFor="payoutEmail">CONTACT EMAIL FOR PAYMENTS</label>
            <input id="payoutEmail" style={input} type="email" required maxLength={254} value={f.payoutEmail} onChange={(e) => set('payoutEmail', e.target.value)} />

            {/* Honeypot: real people never see or fill this */}
            <input aria-hidden="true" tabIndex={-1} autoComplete="off" style={{ position: 'absolute', left: '-9999px' }} name="company" onChange={() => undefined} />

            <label style={{ display: 'flex', gap: '10px', fontSize: '13px', color: '#bbb', margin: '12px 0' }}>
              <input type="checkbox" checked={f.rightsConfirmed} onChange={(e) => set('rightsConfirmed', e.target.checked)} />
              <span>I own or have the right to sell all of this music, including the right to use it commercially under my AI tools&apos; terms.</span>
            </label>
            <label style={{ display: 'flex', gap: '10px', fontSize: '13px', color: '#bbb', marginBottom: '20px' }}>
              <input type="checkbox" checked={f.noImitation} onChange={(e) => set('noImitation', e.target.checked)} />
              <span>My music does not copy or imitate the voice or likeness of a real artist.</span>
            </label>

            {error && <p role="alert" style={{ color: '#e57373', fontSize: '13px' }}>{error}</p>}
            <button type="submit" className="btn-inferno" disabled={busy || !f.rightsConfirmed || !f.noImitation}>{busy ? 'Sending…' : 'Send my application'}</button>
          </form>
        )}
        <p style={{ marginTop: '32px', fontSize: '12px', color: '#555' }}>Nothing here is legal advice. Fully AI-generated music is labeled as such and is not offered for sync licensing.</p>
      </div>
    </main>
  )
}
