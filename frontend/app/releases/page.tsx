'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { apiErrorText } from '@/src/lib/apiError'
import { FEES_SHORT } from '@/src/lib/fees'
import { dollars } from '../components/BuyButton'

interface MyTrack { id: string; title: string; status: string; priceCents: number | null }
interface MyAlbum { id: string; title: string; status: string; priceCents: number | null; tracks: { id: string; title: string }[] }

const toCents = (v: string): number | null | 'bad' => {
  if (!v.trim()) return null
  const n = Math.round(parseFloat(v) * 100)
  return Number.isFinite(n) ? n : 'bad'
}

const box = { padding: '16px', border: '1px solid #1a1a1a', background: '#080808', marginBottom: '8px' } as const
const heading = { fontFamily: "'Cinzel Variable', serif", fontSize: '9px', letterSpacing: '4px', textTransform: 'uppercase', color: '#c9a84c', margin: '32px 0 14px' } as const
const small = { background: 'transparent', border: '1px solid #1a1a1a', color: '#888', padding: '6px 12px', fontSize: '10px', letterSpacing: '2px', cursor: 'pointer' } as const

function PriceEditor({ initial, onSave, placeholder }: { initial: number | null; onSave: (c: number | null) => Promise<void>; placeholder: string }) {
  const [v, setV] = useState(initial == null ? '' : (initial / 100).toFixed(2))
  const [busy, setBusy] = useState(false)
  return (
    <span style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
      <span style={{ color: '#666' }}>$</span>
      <input value={v} onChange={(e) => setV(e.target.value)} inputMode="decimal" placeholder={placeholder} aria-label="Price in dollars"
        style={{ width: '90px', padding: '6px 8px', background: '#000', border: '1px solid #1a1a1a', color: '#e8e0d0' }} />
      <button type="button" disabled={busy} style={small} onClick={async () => {
        const c = toCents(v); if (c === 'bad') return
        setBusy(true); try { await onSave(c) } finally { setBusy(false) }
      }}>SAVE</button>
    </span>
  )
}

export default function ReleasesPage() {
  const [tracks, setTracks] = useState<MyTrack[]>([])
  const [albums, setAlbums] = useState<MyAlbum[]>([])
  const [earn, setEarn] = useState<{ sales: number; totalCreatorCents: number } | null>(null)
  const [title, setTitle] = useState('')
  const [albumPrice, setAlbumPrice] = useState('')
  const [picked, setPicked] = useState<Record<string, string[]>>({})
  const [error, setError] = useState('')
  const [needsLogin, setNeedsLogin] = useState(false)
  const [loading, setLoading] = useState(true)

  const load = useCallback(async () => {
    try {
      const [t, a, e] = await Promise.all([
        api.get('/api/media/tracks/mine'),
        api.get('/api/media/albums/mine'),
        api.get('/api/payments/purchases/earnings').catch(() => null),
      ])
      setTracks(t.data.tracks)
      setAlbums(a.data.albums)
      setPicked(Object.fromEntries(a.data.albums.map((x: MyAlbum) => [x.id, x.tracks.map((y) => y.id)])))
      setEarn(e?.data?.data ?? null)
      setError('')
    } catch (err: any) {
      if (err.response?.status === 401) setNeedsLogin(true)
      else setError('Could not load your releases.')
    } finally { setLoading(false) }
  }, [])
  useEffect(() => { load() }, [load])

  const run = async (fn: () => Promise<unknown>) => {
    try { await fn(); await load() } catch (err: any) { setError(apiErrorText(err, 'That did not work.')) }
  }

  const createAlbum = (e: React.FormEvent) => {
    e.preventDefault()
    const c = toCents(albumPrice)
    if (c === 'bad') { setError('Enter the price as a number, like 9.99.'); return }
    run(async () => { await api.post('/api/media/albums', { title, ...(c != null ? { priceCents: c } : {}) }); setTitle(''); setAlbumPrice('') })
  }

  const toggle = (albumId: string, trackId: string) =>
    setPicked((p) => { const cur = p[albumId] || []; return { ...p, [albumId]: cur.includes(trackId) ? cur.filter((x) => x !== trackId) : [...cur, trackId] } })

  const active = tracks.filter((t) => t.status === 'active')

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0' }}>
      <div style={{ maxWidth: '760px', margin: '0 auto', padding: '48px 24px' }}>
        <h1 style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '28px', letterSpacing: '3px', color: '#fff' }}>Your Releases</h1>
        <p style={{ color: '#666', fontSize: '12px', marginTop: '8px' }}>Streaming is always free. Set a price to let fans buy and download. {FEES_SHORT} See <Link href="/fees" style={{ color: '#c9a84c' }}>how payments are split</Link>.</p>
        {loading && <p style={{ color: '#555', marginTop: '20px' }}>Loading...</p>}
        {needsLogin && <p style={{ color: '#888', marginTop: '20px' }}>Please <Link href="/login" style={{ color: '#c9a84c' }}>sign in</Link>.</p>}
        {error && <div style={{ background: '#1a0500', border: '1px solid #c0392b44', color: '#c0392b', padding: '12px 16px', fontSize: '12px', marginTop: '20px' }}>{error}</div>}

        {!loading && !needsLogin && (
          <>
            {earn && <div style={{ ...box, marginTop: '24px' }}>Sales: <b>{earn.sales}</b> · Your earnings: <b>{dollars(earn.totalCreatorCents)}</b> <span style={{ color: '#555', fontSize: '11px' }}>(Stripe fees come from the platform share)</span> · <Link href="/payouts" style={{ color: '#c9a84c' }}>Get paid</Link></div>}

            <div style={heading}>Tracks</div>
            {tracks.length === 0 && <p style={{ color: '#555', fontSize: '13px' }}>Upload a track first, then set its price here.</p>}
            {tracks.map((t) => (
              <div key={t.id} style={box}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <div><div style={{ fontSize: '14px' }}>{t.title}</div><div style={{ fontSize: '10px', color: '#555', letterSpacing: '2px', textTransform: 'uppercase' }}>{t.status}</div></div>
                  {t.status === 'active' ? (
                    <PriceEditor initial={t.priceCents} placeholder="2.49 min" onSave={(c) => run(() => api.patch(`/api/media/tracks/${t.id}/price`, { priceCents: c }))} />
                  ) : t.status === 'rights_paused' ? <span style={{ color: '#c9a84c', fontSize: '11px' }}>Paused: registered with a PRO. Contact us when it is cleared to stream.</span>
                  : <span style={{ color: '#555', fontSize: '11px' }}>Can be priced once it is published</span>}
                </div>
                {(t.status === 'active' || t.status === 'pending') && (
                  <div style={{ marginTop: '8px', fontSize: '11px', color: '#666' }}>
                    Did this track get registered with a PRO (ASCAP, BMI, SESAC)?{' '}
                    <button type="button" style={small} onClick={() => { if (window.confirm('Pause this track? Streaming and sales stop for it, nothing is deleted, and your earnings are untouched.')) run(() => api.post(`/api/media/tracks/${t.id}/pro-registered`, {})) }}>
                      This track is now registered with a PRO
                    </button>
                    {' '}No penalty. It just pauses this one track until we confirm it is cleared.
                  </div>
                )}
              </div>
            ))}

            <div style={heading}>New album</div>
            <form onSubmit={createAlbum} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={150} placeholder="Album title" aria-label="Album title"
                style={{ flex: 1, minWidth: '200px', padding: '12px 16px', background: '#080808', border: '1px solid #1a1a1a', color: '#e8e0d0' }} />
              <input value={albumPrice} onChange={(e) => setAlbumPrice(e.target.value)} inputMode="decimal" placeholder="Price (5.99 min)" aria-label="Album price in dollars"
                style={{ width: '150px', padding: '12px 16px', background: '#080808', border: '1px solid #1a1a1a', color: '#e8e0d0' }} />
              <button type="submit" disabled={!title.trim()} style={{ padding: '0 24px', background: '#c9a84c', color: '#000', border: 'none', fontWeight: 700, letterSpacing: '2px', fontSize: '11px', cursor: 'pointer', opacity: title.trim() ? 1 : 0.5 }}>CREATE</button>
            </form>

            <div style={heading}>Albums</div>
            {albums.length === 0 && <p style={{ color: '#555', fontSize: '13px' }}>No albums yet.</p>}
            {albums.map((a) => (
              <div key={a.id} style={box}>
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
                  <div>
                    <Link href={`/albums/${a.id}`} style={{ color: '#e8e0d0', fontSize: '15px' }}>{a.title}</Link>
                    <div style={{ fontSize: '10px', color: '#555', letterSpacing: '2px', textTransform: 'uppercase' }}>{a.status} · {a.tracks.length} tracks</div>
                  </div>
                  <PriceEditor initial={a.priceCents} placeholder="5.99 min" onSave={(c) => run(() => api.patch(`/api/media/albums/${a.id}`, { priceCents: c }))} />
                </div>
                <div style={{ marginTop: '12px', fontSize: '12px', color: '#888' }}>Tracks (tick in the order you want):</div>
                {active.length === 0 && <div style={{ color: '#555', fontSize: '12px' }}>Publish some tracks first.</div>}
                {active.map((t) => {
                  const idx = (picked[a.id] || []).indexOf(t.id)
                  return (
                    <label key={t.id} style={{ display: 'block', fontSize: '13px', padding: '4px 0' }}>
                      <input type="checkbox" checked={idx >= 0} onChange={() => toggle(a.id, t.id)} /> {idx >= 0 ? `${idx + 1}. ` : ''}{t.title}
                    </label>
                  )
                })}
                <div style={{ display: 'flex', gap: '8px', marginTop: '12px', flexWrap: 'wrap' }}>
                  <button type="button" style={small} onClick={() => run(() => api.put(`/api/media/albums/${a.id}/tracks`, { trackIds: picked[a.id] || [] }))}>SAVE TRACKS</button>
                  <button type="button" style={small} onClick={() => run(() => api.patch(`/api/media/albums/${a.id}`, { status: a.status === 'active' ? 'draft' : 'active' }))}>{a.status === 'active' ? 'UNPUBLISH' : 'PUBLISH'}</button>
                  <button type="button" style={{ ...small, color: '#c0392b' }} onClick={() => { if (window.confirm('Remove this album? People who bought it keep their downloads.')) run(() => api.delete(`/api/media/albums/${a.id}`)) }}>REMOVE</button>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
    </main>
  )
}
