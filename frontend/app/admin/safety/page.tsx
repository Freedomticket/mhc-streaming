'use client'

import { useCallback, useEffect, useState } from 'react'
import { api } from '@/src/lib/api'

interface Incident { id: string; kind: string; userId: string; trackId: string | null; sha256: string; originalName: string | null; mimeType: string | null; sizeBytes: number | null; quarantined: boolean; appealText: string | null; appealAt: string | null; createdAt: string }

const box = { padding: '16px', border: '1px solid #1a1a1a', background: '#080808', marginBottom: '8px' } as const
const heading = { fontFamily: "'Cinzel Variable', serif", fontSize: '9px', letterSpacing: '4px', textTransform: 'uppercase', color: '#c9a84c', margin: '32px 0 14px' } as const
const small = { background: 'transparent', border: '1px solid #1a1a1a', color: '#bbb', padding: '6px 12px', fontSize: '10px', letterSpacing: '2px', cursor: 'pointer' } as const
const field = { padding: '8px', background: '#000', border: '1px solid #1a1a1a', color: '#e8e0d0', width: '100%', marginBottom: '8px' } as const

// The server enforces admin rights on every call. This page shows details about files, never the files.
export default function AdminSafety() {
  const [items, setItems] = useState<Incident[]>([])
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<Record<string, string>>({})
  const [ref, setRef] = useState<Record<string, string>>({})
  const [hash, setHash] = useState('')
  const [reason, setReason] = useState('')

  const load = useCallback(async () => {
    try { const r = await api.get('/api/media/admin/safety/incidents'); setItems(r.data.data.incidents) }
    catch (err: any) { setMsg(err.response?.status === 403 || err.response?.status === 401 ? 'Admin sign-in required.' : 'Could not load.') }
  }, [])
  useEffect(() => { load() }, [load])

  const act = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true); setMsg('')
    try { const r = await fn(); setMsg(typeof ok === 'string' ? ok : ''); await load(); return r }
    catch (err: any) { setMsg(err.response?.data?.error?.message || 'That did not work.') }
    finally { setBusy(false) }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0' }}>
      <div style={{ maxWidth: '820px', margin: '0 auto', padding: '48px 24px' }}>
        <h1 style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '26px', letterSpacing: '3px', color: '#fff' }}>Safety queue</h1>
        <p style={{ color: '#666', fontSize: '12px' }}>Only a person decides here. Never open a quarantined file. Removal needs a written rule; outside pressure and report counts are not reasons.</p>
        {msg && <div style={{ ...box, color: '#c9a84c' }}>{msg}</div>}

        <div style={heading}>Open incidents</div>
        {items.length === 0 && <p style={{ color: '#555', fontSize: '13px' }}>Nothing open.</p>}
        {items.map((i) => (
          <div key={i.id} style={box}>
            <div style={{ fontSize: '13px' }}>{i.kind === 'hash_match' ? 'Upload matched a known-illegal file' : 'Existing upload matched a newly listed file'} · account {i.userId.slice(0, 8)}…</div>
            <div style={{ color: '#666', fontSize: '11px', marginTop: '4px', wordBreak: 'break-all' }}>{i.originalName || 'no name'} · {i.mimeType || 'unknown type'} · {i.sizeBytes ?? '?'} bytes · {i.quarantined ? 'quarantined' : 'NOT quarantined, check the server'} · {new Date(i.createdAt).toLocaleString()}<br />fingerprint {i.sha256}</div>
            {i.appealText && <div style={{ marginTop: '10px', padding: '10px', border: '1px solid #1a1a1a', fontSize: '13px', color: '#bbb' }}><div style={{ fontSize: '10px', color: '#666', letterSpacing: '2px' }}>THE CREATOR WROTE</div>{i.appealText}</div>}
            <textarea placeholder="Your note (required): what you decided and why" aria-label="Decision note" style={{ ...field, marginTop: '10px', minHeight: '60px' }} value={note[i.id] || ''} onChange={(e) => setNote({ ...note, [i.id]: e.target.value })} />
            <input placeholder="Reference of the report you filed (needed for Reported)" aria-label="Report reference" style={field} value={ref[i.id] || ''} onChange={(e) => setRef({ ...ref, [i.id]: e.target.value })} />
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <button type="button" disabled={busy} style={{ ...small, color: '#c9a84c', borderColor: '#c9a84c44' }} onClick={() => act(() => api.post(`/api/media/admin/safety/incidents/${i.id}/resolve`, { action: 'reported', note: note[i.id] || '', reportRef: ref[i.id] || '' }), 'Recorded as reported.')}>REPORTED</button>
              <button type="button" disabled={busy} style={small} onClick={() => act(() => api.post(`/api/media/admin/safety/incidents/${i.id}/resolve`, { action: 'cleared', note: note[i.id] || '' }), 'Cleared as a false positive.')}>CLEARED (FALSE POSITIVE)</button>
              <button type="button" disabled={busy} style={small} onClick={() => act(() => api.post(`/api/media/admin/safety/users/${i.userId}/release`, { note: note[i.id] || '' }), 'Account released.')}>LIFT THE FREEZE</button>
            </div>
          </div>
        ))}

        <div style={heading}>Add a known-illegal file fingerprint</div>
        <p style={{ color: '#555', fontSize: '12px' }}>Adding one also takes down any copy already on the site and freezes those accounts for review.</p>
        <input placeholder="64-character SHA-256 fingerprint" aria-label="Fingerprint" style={field} value={hash} onChange={(e) => setHash(e.target.value)} />
        <input placeholder="Why it is being blocked (required)" aria-label="Reason" style={field} value={reason} onChange={(e) => setReason(e.target.value)} />
        <button type="button" disabled={busy} style={small} onClick={async () => { const r = await act(() => api.post('/api/media/admin/safety/blocklist', { sha256: hash, reason }), ''); if (r) { setMsg(`Added. ${r.data.data.tracksTakenDown} existing upload(s) taken down for review.`); setHash(''); setReason('') } }}>ADD TO BLOCKLIST</button>

        <div style={heading}>Hash older uploads</div>
        <p style={{ color: '#555', fontSize: '12px' }}>Checks uploads made before this system existed, 25 at a time. Repeat until none remain.</p>
        <button type="button" disabled={busy} style={small} onClick={async () => { const r = await act(() => api.post('/api/media/admin/safety/backfill', {}), ''); if (r) setMsg(`Checked ${r.data.data.hashed}. ${r.data.data.remaining} left to check.`) }}>HASH THE NEXT 25</button>
      </div>
    </main>
  )
}
