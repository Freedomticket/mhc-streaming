'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { apiErrorText } from '@/src/lib/apiError'
import { TrackRow, TrackItem } from '@/app/components/TrackRow'

interface PlaylistInfo { id: string; name: string; description: string | null; isPublic: boolean; owner: string | null; isOwner: boolean; saved: boolean }

export default function PlaylistPage() {
  const params = useParams<{ id: string }>()
  const router = useRouter()
  const id = params.id
  const [info, setInfo] = useState<PlaylistInfo | null>(null)
  const [tracks, setTracks] = useState<TrackItem[]>([])
  const [name, setName] = useState('')
  const [notFound, setNotFound] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    try {
      const { data } = await api.get(`/api/media/playlists/${id}`)
      setInfo(data.playlist)
      setTracks(data.tracks)
      setName(data.playlist.name)
      setError('')
    } catch (err: any) {
      if (err.response?.status === 404 || err.response?.status === 400) setNotFound(true)
      else setError(apiErrorText(err, 'Could not load this playlist.'))
    }
  }, [id])

  useEffect(() => { load() }, [load])

  const run = async (fn: () => Promise<unknown>, after?: () => void) => {
    try { await fn(); if (after) after(); else await load() }
    catch (err: any) {
      setError(err.response?.status === 401 ? 'Please sign in first.' : apiErrorText(err, 'That did not work.'))
    }
  }

  const move = (index: number, dir: -1 | 1) => {
    const next = [...tracks]
    const j = index + dir
    if (j < 0 || j >= next.length) return
    ;[next[index], next[j]] = [next[j], next[index]]
    setTracks(next)
    run(() => api.put(`/api/media/playlists/${id}/order`, { trackIds: next.map(t => t.id) }))
  }

  const btn = { background: 'transparent', border: '1px solid #1a1a1a', color: '#888', padding: '6px 12px', fontSize: '10px', letterSpacing: '2px', cursor: 'pointer' } as const

  if (notFound) {
    return (
      <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '64px 24px', textAlign: 'center' }}>
        <p>This playlist does not exist or is private.</p>
        <Link href="/library" style={{ color: '#c9a84c' }}>Back to your library</Link>
      </main>
    )
  }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0' }}>
      <div style={{ maxWidth: '720px', margin: '0 auto', padding: '48px 24px' }}>
        <Link href="/library" style={{ color: '#444', fontSize: '10px', letterSpacing: '3px', textDecoration: 'none' }}>← LIBRARY</Link>
        {info && (
          <>
            <h1 style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '26px', letterSpacing: '3px', color: '#fff', margin: '20px 0 6px' }}>{info.name}</h1>
            <div style={{ fontSize: '12px', color: '#555', marginBottom: '8px' }}>
              {info.owner ? `by ${info.owner} · ` : ''}{tracks.length} tracks · {info.isPublic ? 'Public' : 'Private'}
            </div>
            {info.description && <p style={{ fontSize: '13px', color: '#888', lineHeight: 1.6 }}>{info.description}</p>}

            {error && <div style={{ background: '#1a0500', border: '1px solid #c0392b44', color: '#c0392b', padding: '12px 16px', fontSize: '12px', margin: '16px 0' }}>{error}</div>}

            {info.isOwner ? (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', margin: '20px 0' }}>
                <input value={name} onChange={e => setName(e.target.value)} maxLength={100}
                  style={{ flex: 1, minWidth: '160px', padding: '10px 14px', background: '#080808', border: '1px solid #1a1a1a', color: '#e8e0d0' }} />
                <button type="button" style={btn} onClick={() => run(() => api.patch(`/api/media/playlists/${id}`, { name }))}>RENAME</button>
                <button type="button" style={btn} onClick={() => run(() => api.patch(`/api/media/playlists/${id}`, { isPublic: !info.isPublic }))}>
                  {info.isPublic ? 'MAKE PRIVATE' : 'MAKE PUBLIC'}
                </button>
                <button type="button" style={{ ...btn, color: '#c0392b', borderColor: '#c0392b44' }}
                  onClick={() => { if (window.confirm('Delete this playlist?')) run(() => api.delete(`/api/media/playlists/${id}`), () => router.push('/library')) }}>
                  DELETE
                </button>
              </div>
            ) : (
              <div style={{ margin: '20px 0' }}>
                <button type="button" style={btn}
                  onClick={() => run(() => (info.saved ? api.delete(`/api/media/playlists/${id}/save`) : api.post(`/api/media/playlists/${id}/save`)))}>
                  {info.saved ? 'REMOVE FROM LIBRARY' : 'SAVE TO LIBRARY'}
                </button>
              </div>
            )}

            {tracks.length === 0 && <p style={{ color: '#555', fontSize: '13px' }}>No tracks yet.</p>}
            {tracks.map((t, i) => (
              <TrackRow key={t.id} track={t}>
                <button type="button" style={btn} onClick={() => run(() => api.post(`/api/media/library/tracks/${t.id}`), () => undefined)}>LIKE</button>
                {info.isOwner && (
                  <>
                    <button type="button" style={btn} onClick={() => move(i, -1)} disabled={i === 0} aria-label="Move up">↑</button>
                    <button type="button" style={btn} onClick={() => move(i, 1)} disabled={i === tracks.length - 1} aria-label="Move down">↓</button>
                    <button type="button" style={{ ...btn, color: '#c0392b', borderColor: '#c0392b44' }} onClick={() => run(() => api.delete(`/api/media/playlists/${id}/tracks/${t.id}`))}>REMOVE</button>
                  </>
                )}
              </TrackRow>
            ))}
          </>
        )}
      </div>
    </main>
  )
}
