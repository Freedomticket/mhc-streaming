'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { api } from '@/src/lib/api'

interface Artist { id: string; name: string; slug: string; bio: string | null; theme: string }
interface Track { id: string; title: string; industryLabel: string | null }

// The address piece is the artist's slug (for example /artist/bezalel-collective). A hidden or unknown artist shows the same message.
export default function ArtistPage() {
  const params = useParams<{ id: string }>()
  const slug = String(params?.id || '')
  const [artist, setArtist] = useState<Artist | null>(null)
  const [tracks, setTracks] = useState<Track[]>([])
  const [state, setState] = useState<'loading' | 'ok' | 'missing' | 'error'>('loading')

  useEffect(() => {
    if (!slug) return
    api.get(`/api/media/artists/${encodeURIComponent(slug)}`)
      .then(({ data }) => { setArtist(data.artist); setTracks(data.tracks || []); setState('ok') })
      .catch((e) => setState(e.response?.status === 404 ? 'missing' : 'error'))
  }, [slug])

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '64px 16px' }}>
      <div style={{ maxWidth: '720px', margin: '0 auto' }}>
        {state === 'loading' && <p style={{ color: '#666' }}>Loading...</p>}
        {state === 'missing' && (<><h1 style={{ fontSize: '24px', color: '#fff' }}>Artist not found</h1><p style={{ color: '#888', margin: '12px 0' }}>This profile does not exist or is not public yet.</p><Link href="/artists" style={{ color: '#c9a84c' }}>See all artists</Link></>)}
        {state === 'error' && <p style={{ color: '#c9a84c' }}>Could not load this artist right now. Please try again.</p>}
        {state === 'ok' && artist && (
          <>
            <div style={{ fontSize: '10px', letterSpacing: '3px', color: '#c9a84c', textTransform: 'uppercase' }}>{artist.theme.toLowerCase()}</div>
            <h1 style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '34px', letterSpacing: '3px', color: '#fff', margin: '6px 0 12px' }}>{artist.name}</h1>
            {artist.bio && <p style={{ color: '#aaa', lineHeight: 1.7, marginBottom: '28px' }}>{artist.bio}</p>}
            <h2 style={{ fontSize: '16px', color: '#fff', marginBottom: '10px' }}>Music</h2>
            {tracks.length === 0 && <p style={{ color: '#666' }}>No tracks published yet.</p>}
            {tracks.map((t) => (
              <Link key={t.id} href={`/watch/${t.id}`} style={{ display: 'flex', justifyContent: 'space-between', gap: '12px', padding: '14px', border: '1px solid #1a1a1a', background: '#080808', marginBottom: '6px', textDecoration: 'none', color: 'inherit' }}>
                <span>{t.title}</span>
                {t.industryLabel && <span style={{ fontSize: '11px', color: '#c9a84c' }}>{t.industryLabel}</span>}
              </Link>
            ))}
          </>
        )}
      </div>
    </main>
  )
}
