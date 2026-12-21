'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'

interface Row { id: string; name: string; slug: string; isPublic: boolean; spotlightMode: string }

const box = { padding: '16px', border: '1px solid #1a1a1a', background: '#080808', marginBottom: '8px' } as const
const btn = { background: 'transparent', border: '1px solid #1a1a1a', color: '#bbb', padding: '8px 14px', fontSize: '10px', letterSpacing: '2px', cursor: 'pointer' } as const

// The server checks admin rights on every call. "On the front page" means public AND manual spotlight, the same rule the public site uses.
export default function AdminPage() {
  const [rows, setRows] = useState<Row[] | null>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { const r = await api.get('/api/admin/spotlight'); setRows(r.data.data) }
    catch (err: any) { setRows([]); setMsg(err.response?.status === 401 || err.response?.status === 403 ? 'Admin sign-in required.' : 'Could not load artists.') }
  }, [])
  useEffect(() => { load() }, [load])

  const set = async (a: Row, show: boolean) => {
    setBusy(true); setMsg('')
    try {
      await api.put(`/api/admin/spotlight/${a.id}`, show ? { isPublic: true, spotlightMode: 'manual' } : { isPublic: false, spotlightMode: 'off' })
      setMsg(show ? `${a.name} is now public and on the front page.` : `${a.name} is hidden.`)
      await load()
    } catch (err: any) { setMsg(err.response?.data?.error?.message || 'That did not work.') }
    finally { setBusy(false) }
  }

  const live = (a: Row) => a.isPublic && a.spotlightMode === 'manual'
  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: '760px', margin: '0 auto' }}>
        <h1 style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '26px', letterSpacing: '3px', color: '#fff', marginBottom: '16px' }}>Admin</h1>
        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '28px' }}>
          <Link href="/admin/payouts" style={{ ...btn, textDecoration: 'none' }}>PAYOUTS</Link>
          <Link href="/admin/licensing" style={{ ...btn, textDecoration: 'none' }}>LICENSING POOL</Link>
          <Link href="/admin/reports" style={{ ...btn, textDecoration: 'none' }}>REPORTS</Link>
          <Link href="/admin/safety" style={{ ...btn, textDecoration: 'none' }}>SAFETY</Link>
        </div>
        <h2 style={{ fontSize: '18px', marginBottom: '6px' }}>Who is public</h2>
        <p style={{ color: '#777', fontSize: '12px', marginBottom: '14px' }}>Hidden artists, and their songs, cannot be reached by the public at all. Their page looks exactly like a page that does not exist.</p>
        {msg && <div style={{ ...box, color: '#c9a84c' }}>{msg}</div>}
        {rows && rows.length === 0 && !msg && <p style={{ color: '#666' }}>No artist profiles exist yet.</p>}
        {rows?.map((a) => (
          <div key={a.id} style={{ ...box, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
            <div>
              <div>{a.name}</div>
              <div style={{ fontSize: '11px', color: live(a) ? '#c9a84c' : '#666' }}>{live(a) ? 'Public, on the front page' : 'Hidden'}</div>
            </div>
            {live(a)
              ? <button type="button" disabled={busy} style={btn} onClick={() => set(a, false)}>HIDE</button>
              : <button type="button" disabled={busy} style={{ ...btn, color: '#c9a84c', borderColor: '#c9a84c44' }} onClick={() => set(a, true)}>MAKE PUBLIC</button>}
          </div>
        ))}
      </div>
    </main>
  )
}
