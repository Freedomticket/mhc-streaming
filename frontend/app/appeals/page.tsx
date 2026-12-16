'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'

interface Removed { id: string; trackTitle: string | null; rule: string | null; appealed: boolean; appealDecision: string | null; appealNote: string | null }
const RULES: Record<string, string> = { hate_content: 'the rule against hateful content', harassment: 'the rule against harassment' }

// A creator sees which written rule was cited for a removal and can reply. A person reads it.
export default function Appeals() {
  const [items, setItems] = useState<Removed[] | null>(null)
  const [login, setLogin] = useState(false)
  const [text, setText] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')

  const load = () => api.get('/api/media/reports/mine').then((r) => setItems(r.data.data.removed)).catch((e) => { if (e.response?.status === 401) setLogin(true); else setItems([]) })
  useEffect(() => { load() }, [])

  const send = async (id: string) => {
    setMsg('')
    try { const r = await api.post(`/api/media/reports/mine/${id}/appeal`, { message: text[id] || '' }); setMsg(r.data.data.message); await load() }
    catch (err: any) { setMsg(err.response?.data?.error?.message || 'Could not send. Try again.') }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '640px', margin: '0 auto' }}>
        <h1 style={{ fontSize: '28px', marginBottom: '12px' }}>Removed tracks and appeals</h1>
        <p style={{ color: '#999', lineHeight: 1.6, marginBottom: '20px' }}>A track is only removed by a person, under a written rule, never because of the number of reports or outside pressure. If you think a decision is wrong, tell the reviewer. A person will read it.</p>
        {login && <p>Please <Link href="/login" style={{ color: '#c9a84c' }}>sign in</Link>.</p>}
        {msg && <p style={{ color: '#c9a84c' }}>{msg}</p>}
        {items && items.length === 0 && <p style={{ color: '#666' }}>None of your tracks have been removed.</p>}
        {items?.map((i) => (
          <div key={i.id} style={{ padding: '16px', border: '1px solid #1a1a1a', background: '#080808', marginBottom: '10px' }}>
            <div>{i.trackTitle || 'Untitled'}</div>
            <div style={{ color: '#888', fontSize: '12px', margin: '4px 0 10px' }}>Removed under {i.rule ? RULES[i.rule] || i.rule : 'a written rule'}.</div>
            {i.appealDecision === 'uphold' && <p style={{ color: '#999', fontSize: '13px' }}>Your appeal was reviewed and the decision stands.{i.appealNote ? ` Reviewer's note: ${i.appealNote}` : ''}</p>}
            {i.appealed && !i.appealDecision && <p style={{ color: '#999', fontSize: '13px' }}>Your appeal is waiting for a person to read it.</p>}
            {!i.appealed && (
              <>
                <textarea aria-label="Your appeal" placeholder="What should the reviewer know?" maxLength={2000} value={text[i.id] || ''} onChange={(e) => setText({ ...text, [i.id]: e.target.value })} style={{ width: '100%', minHeight: '100px', padding: '10px', background: '#000', border: '1px solid #1a1a1a', color: '#e8e0d0', marginBottom: '8px' }} />
                <button type="button" className="btn-inferno" onClick={() => send(i.id)}>Send my appeal</button>
              </>
            )}
          </div>
        ))}
      </div>
    </main>
  )
}
