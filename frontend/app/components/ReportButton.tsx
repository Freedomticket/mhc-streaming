'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { api } from '@/src/lib/api'

const REASONS = [
  { id: 'hate', label: 'Hateful content' },
  { id: 'harassment', label: 'Harassment or a targeted attack' },
  { id: 'illegal', label: 'Illegal content' },
  { id: 'other', label: 'Something else' },
]

// A report goes to a person. It never hides or removes anything, and how many people report makes no difference.
export function ReportButton({ trackId }: { trackId: string }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('hate')
  const [detail, setDetail] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const start = () => {
    if (!api.isAuthenticated()) { router.push(`/login?redirect=${encodeURIComponent(window.location.pathname)}`); return }
    setOpen(true)
  }
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg('')
    try { const r = await api.post('/api/media/reports', { trackId, reason, detail }); setMsg(r.data.data.message); setOpen(false) }
    catch (err: any) { setMsg(err.response?.data?.error?.message || 'Could not send your report. Try again.') }
    finally { setBusy(false) }
  }

  return (
    <div className="mt-8">
      {!open && <button type="button" onClick={start} className="text-xs text-gray-500 underline">Report this track</button>}
      {msg && <p className="text-sm text-gray-400 mt-2" role="status">{msg}</p>}
      {open && (
        <form onSubmit={send} className="card-inferno mt-2">
          <p className="text-gray-400 text-sm mb-3">A person will read this. Nothing is removed automatically, and the number of reports makes no difference. Reporting only to attack an artist is itself against our rules.</p>
          {REASONS.map((r) => (
            <label key={r.id} className="block text-sm text-gray-300 mb-1"><input type="radio" name="reason" checked={reason === r.id} onChange={() => setReason(r.id)} /> {r.label}</label>
          ))}
          <textarea aria-label="Details" placeholder="What should the reviewer know? (required for Something else)" maxLength={1000} value={detail} onChange={(e) => setDetail(e.target.value)} style={{ width: '100%', minHeight: '80px', margin: '10px 0', padding: '8px', background: '#080808', border: '1px solid #1a1a1a', color: '#e8e0d0' }} />
          <button type="submit" className="btn-inferno" disabled={busy}>{busy ? 'Sending…' : 'Send report'}</button>{' '}
          <button type="button" className="text-sm text-gray-500" onClick={() => setOpen(false)}>Cancel</button>
        </form>
      )}
    </div>
  )
}
