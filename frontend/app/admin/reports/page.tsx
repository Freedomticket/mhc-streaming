'use client'

import { useCallback, useEffect, useState } from 'react'
import { api } from '@/src/lib/api'

interface Reason { reason: string; detail: string | null; reporterPastAbusive: number }
interface Case { id: string; trackId: string; trackTitle: string | null; trackStatus: string | null; creatorId: string; urgent: boolean; possiblePileOn: boolean; reasons: Reason[]; appealText: string | null; createdAt: string }

const box = { padding: '16px', border: '1px solid #1a1a1a', background: '#080808', marginBottom: '8px' } as const
const small = { background: 'transparent', border: '1px solid #1a1a1a', color: '#bbb', padding: '6px 12px', fontSize: '10px', letterSpacing: '2px', cursor: 'pointer' } as const
const field = { padding: '8px', background: '#000', border: '1px solid #1a1a1a', color: '#e8e0d0', width: '100%', marginBottom: '8px' } as const

// The server enforces admin rights on every call. Reports are information, never votes: this list is ordered by urgency and age, not by how many people reported.
export default function AdminReports() {
  const [view, setView] = useState<'open' | 'appeals'>('open')
  const [cases, setCases] = useState<Case[]>([])
  const [note, setNote] = useState<Record<string, string>>({})
  const [rule, setRule] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try { const r = await api.get(`/api/media/admin/reports/cases?view=${view}`); setCases(r.data.data.cases) }
    catch (err: any) { setMsg(err.response?.status === 403 || err.response?.status === 401 ? 'Admin sign-in required.' : 'Could not load.') }
  }, [view])
  useEffect(() => { load() }, [load])

  const act = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true); setMsg('')
    try { await fn(); setMsg(ok); await load() }
    catch (err: any) { setMsg(err.response?.data?.error?.message || 'That did not work.') }
    finally { setBusy(false) }
  }
  const decide = (c: Case, decision: string, ok: string) => act(() => api.post(`/api/media/admin/reports/cases/${c.id}/decide`, { decision, rule: rule[c.id] || undefined, note: note[c.id] || '' }), ok)
  const appeal = (c: Case, decision: string, ok: string) => act(() => api.post(`/api/media/admin/reports/cases/${c.id}/appeal-decision`, { decision, note: note[c.id] || '' }), ok)

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0' }}>
      <div style={{ maxWidth: '820px', margin: '0 auto', padding: '48px 24px' }}>
        <h1 style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '26px', letterSpacing: '3px', color: '#fff' }}>Reports</h1>
        <p style={{ color: '#666', fontSize: '12px' }}>Remove only for a written rule, and write why. How many people reported is not evidence. Outside pressure is not a reason. Judge the track, not the person.</p>
        {msg && <div style={{ ...box, color: '#c9a84c' }}>{msg}</div>}
        <div style={{ display: 'flex', gap: '8px', margin: '16px 0' }}>
          <button type="button" style={{ ...small, color: view === 'open' ? '#c9a84c' : '#bbb' }} onClick={() => setView('open')}>OPEN REPORTS</button>
          <button type="button" style={{ ...small, color: view === 'appeals' ? '#c9a84c' : '#bbb' }} onClick={() => setView('appeals')}>APPEALS</button>
        </div>
        {cases.length === 0 && <p style={{ color: '#555', fontSize: '13px' }}>Nothing here.</p>}
        {cases.map((c) => (
          <div key={c.id} style={box}>
            <div style={{ fontSize: '14px' }}>{c.trackTitle || 'Untitled'} {c.urgent && <span style={{ color: '#e57373', fontSize: '11px', letterSpacing: '2px' }}>URGENT</span>}</div>
            <div style={{ color: '#666', fontSize: '11px', margin: '4px 0 8px' }}>creator {c.creatorId.slice(0, 8)}… · track {c.trackStatus} · opened {new Date(c.createdAt).toLocaleString()}</div>
            {c.possiblePileOn && <div style={{ padding: '8px', border: '1px solid #c9a84c44', color: '#c9a84c', fontSize: '12px', marginBottom: '8px' }}>Many reports arrived within an hour. This can be a pile-on. You were also emailed. Nothing happens to the creator because of it. If you mark these reports as abusive, a reporter with 3 such decisions in 90 days is paused from reporting.</div>}
            {c.reasons.map((r, i) => (
              <div key={i} style={{ fontSize: '12px', color: '#bbb', padding: '4px 0', borderTop: '1px solid #111' }}>
                {r.reason}{r.detail ? `: ${r.detail}` : ''}{r.reporterPastAbusive > 0 && <span style={{ color: '#c9a84c' }}> (this reporter has {r.reporterPastAbusive} past report(s) marked abusive)</span>}
              </div>
            ))}
            {view === 'appeals' && c.appealText && <div style={{ marginTop: '10px', padding: '10px', border: '1px solid #1a1a1a', fontSize: '13px', color: '#bbb' }}><div style={{ fontSize: '10px', color: '#666', letterSpacing: '2px' }}>THE CREATOR WROTE</div>{c.appealText}</div>}
            <textarea aria-label="Decision note" placeholder="Your note (required): what you decided and why" style={{ ...field, marginTop: '10px', minHeight: '60px' }} value={note[c.id] || ''} onChange={(e) => setNote({ ...note, [c.id]: e.target.value })} />
            {view === 'open' ? (
              <>
                <select aria-label="Written rule" style={field} value={rule[c.id] || ''} onChange={(e) => setRule({ ...rule, [c.id]: e.target.value })}>
                  <option value="">Written rule (needed only to remove)</option>
                  <option value="hate_content">Hateful content</option>
                  <option value="harassment">Harassment, including organized pile-ons</option>
                </select>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button type="button" disabled={busy} style={small} onClick={() => decide(c, 'dismiss', 'Dismissed. The track was not touched.')}>DISMISS</button>
                  <button type="button" disabled={busy} style={small} onClick={() => decide(c, 'dismiss_abusive', 'Dismissed as abusive reporting.')}>DISMISS AS ABUSIVE REPORTING</button>
                  <button type="button" disabled={busy} style={{ ...small, color: '#e57373', borderColor: '#e5737344' }} onClick={() => decide(c, 'remove', 'Removed under the written rule.')}>REMOVE UNDER THE RULE</button>
                </div>
              </>
            ) : (
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" disabled={busy} style={{ ...small, color: '#c9a84c', borderColor: '#c9a84c44' }} onClick={() => appeal(c, 'restore', 'Restored.')}>RESTORE THE TRACK</button>
                <button type="button" disabled={busy} style={small} onClick={() => appeal(c, 'uphold', 'Decision upheld.')}>UPHOLD THE REMOVAL</button>
              </div>
            )}
          </div>
        ))}
      </div>
    </main>
  )
}
