'use client'

import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { apiErrorText } from '@/src/lib/apiError'
import { TrackRow, TrackItem } from '@/app/components/TrackRow'
import { downloadTrack } from '@/src/lib/download'

interface Bought { id: string; trackId: string | null; albumId: string | null; title: string }

interface PlaylistSummary { id: string; name: string; description: string | null; isPublic: boolean; trackCount: number }

export default function LibraryPage() {
  const [mine, setMine] = useState<PlaylistSummary[]>([])
  const [saved, setSaved] = useState<PlaylistSummary[]>([])
  const [liked, setLiked] = useState<TrackItem[]>([])
  const [bought, setBought] = useState<Bought[]>([])
  const [name, setName] = useState('')
  const [loading, setLoading] = useState(true)
  const [needsLogin, setNeedsLogin] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/api/media/library')
      setMine(data.playlists)
      setSaved(data.saved)
      setLiked(data.likedTracks)
      setError('')
      api.get('/api/payments/purchases/mine').then(({ data }) => setBought(data.data?.purchases || [])).catch(() => {})
    } catch (err: any) {
      if (err.response?.status === 401) setNeedsLogin(true)
      else setError(apiErrorText(err, 'Could not load your library.'))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])

  const create = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    try {
      await api.post('/api/media/playlists', { name })
      setName('')
      await load()
    } catch (err: any) {
      setError(apiErrorText(err, 'Could not create the playlist.'))
    }
  }

  const unlike = async (id: string) => {
    try { await api.delete(`/api/media/library/tracks/${id}`); await load() }
    catch (err: any) { setError(apiErrorText(err, 'Could not update your library.')) }
  }

  const card = { display: 'block', padding: '16px', border: '1px solid #1a1a1a', background: '#080808', textDecoration: 'none', color: '#e8e0d0' } as const
  const heading = { fontFamily: "'Cinzel Variable', serif", fontSize: '9px', letterSpacing: '4px', textTransform: 'uppercase', color: '#c9a84c', margin: '32px 0 14px' } as const

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0' }}>
      <div style={{ maxWidth: '720px', margin: '0 auto', padding: '48px 24px' }}>
        <h1 style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '28px', letterSpacing: '3px', color: '#fff' }}>Your Library</h1>
        {loading && <p style={{ color: '#555', marginTop: '20px' }}>Loading...</p>}
        {needsLogin && (
          <p style={{ color: '#888', marginTop: '20px' }}>
            Please <Link href="/login" style={{ color: '#c9a84c' }}>sign in</Link> to see your playlists.
          </p>
        )}
        {error && <div style={{ background: '#1a0500', border: '1px solid #c0392b44', color: '#c0392b', padding: '12px 16px', fontSize: '12px', marginTop: '20px' }}>{error}</div>}

        {!loading && !needsLogin && (
          <>
            <div style={heading}>Purchased</div>
            {bought.length === 0 ? <p style={{ color: '#555', fontSize: '13px' }}>Tracks and albums you buy appear here, ready to download.</p> : (
              <div style={{ display: 'grid', gap: '2px' }}>
                {bought.map(b => (
                  <div key={b.id} style={{ ...card, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
                    <span style={{ fontSize: '14px' }}>{b.title}{b.albumId ? ' (album)' : ''}</span>
                    {b.trackId ? (
                      <button type="button" onClick={() => downloadTrack(b.trackId as string, b.title).catch(() => setError('Download failed. Please try again.'))} style={{ background: 'transparent', border: '1px solid #c9a84c44', color: '#c9a84c', padding: '6px 12px', fontSize: '10px', letterSpacing: '2px', cursor: 'pointer' }}>DOWNLOAD</button>
                    ) : (
                      <Link href={`/albums/${b.albumId}`} style={{ color: '#c9a84c', fontSize: '10px', letterSpacing: '2px' }}>OPEN</Link>
                    )}
                  </div>
                ))}
              </div>
            )}
            <p style={{ marginTop: '24px', fontSize: '12px' }}><Link href="/releases" style={{ color: '#c9a84c' }}>Artist? Manage your releases and prices</Link></p>

            <div style={heading}>New playlist</div>
            <form onSubmit={create} style={{ display: 'flex', gap: '8px' }}>
              <input value={name} onChange={e => setName(e.target.value)} maxLength={100} placeholder="Playlist name"
                style={{ flex: 1, padding: '12px 16px', background: '#080808', border: '1px solid #1a1a1a', color: '#e8e0d0', outline: 'none' }} />
              <button type="submit" disabled={!name.trim()}
                style={{ padding: '0 24px', background: '#c9a84c', color: '#000', border: 'none', fontWeight: 700, letterSpacing: '2px', fontSize: '11px', cursor: 'pointer', opacity: name.trim() ? 1 : 0.5 }}>
                CREATE
              </button>
            </form>

            <div style={heading}>My playlists</div>
            {mine.length === 0 ? <p style={{ color: '#555', fontSize: '13px' }}>No playlists yet.</p> : (
              <div style={{ display: 'grid', gap: '2px' }}>
                {mine.map(p => (
                  <Link key={p.id} href={`/playlists/${p.id}`} style={card}>
                    <div style={{ fontSize: '14px' }}>{p.name}</div>
                    <div style={{ fontSize: '11px', color: '#555', marginTop: '4px' }}>{p.trackCount} tracks · {p.isPublic ? 'Public' : 'Private'}</div>
                  </Link>
                ))}
              </div>
            )}

            <div style={heading}>Saved playlists</div>
            {saved.length === 0 ? <p style={{ color: '#555', fontSize: '13px' }}>Playlists you save from other listeners appear here.</p> : (
              <div style={{ display: 'grid', gap: '2px' }}>
                {saved.map(p => (
                  <Link key={p.id} href={`/playlists/${p.id}`} style={card}>
                    <div style={{ fontSize: '14px' }}>{p.name}</div>
                    <div style={{ fontSize: '11px', color: '#555', marginTop: '4px' }}>{p.trackCount} tracks</div>
                  </Link>
                ))}
              </div>
            )}

            <div style={heading}>Liked tracks</div>
            {liked.length === 0 ? <p style={{ color: '#555', fontSize: '13px' }}>Tracks you like appear here.</p> : (
              liked.map(t => (
                <TrackRow key={t.id} track={t}>
                  <button type="button" onClick={() => unlike(t.id)} style={{ background: 'transparent', border: '1px solid #1a1a1a', color: '#666', padding: '6px 12px', fontSize: '10px', letterSpacing: '2px', cursor: 'pointer' }}>UNLIKE</button>
                </TrackRow>
              ))
            )}
          </>
        )}
      </div>
    </main>
  )
}
