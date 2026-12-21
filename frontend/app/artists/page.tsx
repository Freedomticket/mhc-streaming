'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'

interface PublicArtist { id: string; name: string; slug: string; bio: string | null; theme: string }

// Only artists an admin has made public and put on the front page are returned. No invented numbers.
export default function ArtistsPage() {
  const [artists, setArtists] = useState<PublicArtist[] | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    api.get('/api/media/artists').then(({ data }) => setArtists(data.artists || [])).catch(() => { setFailed(true); setArtists([]) })
  }, [])

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '64px 16px' }}>
      <div style={{ maxWidth: '960px', margin: '0 auto' }}>
        <h1 style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '32px', letterSpacing: '3px', color: '#fff', marginBottom: '8px' }}>Artists</h1>
        <p style={{ color: '#888', marginBottom: '32px' }}>Creators on MHC. Every track shows honestly how it was made.</p>
        {artists === null && <p style={{ color: '#666' }}>Loading...</p>}
        {failed && <p style={{ color: '#c9a84c' }}>Could not load artists right now. Please try again.</p>}
        {artists && artists.length === 0 && !failed && <p style={{ color: '#666' }}>Featured artists will appear here soon. You can listen to everything published so far on the <Link href="/browse" style={{ color: '#c9a84c' }}>Browse</Link> page.</p>}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))', gap: '12px' }}>
          {(artists || []).map((a) => (
            <Link key={a.id} href={`/artist/${a.slug}`} className="card-inferno" style={{ display: 'block', padding: '20px', textDecoration: 'none', color: 'inherit' }}>
              <div style={{ fontFamily: "'Cinzel Variable', serif", fontSize: '18px', color: '#fff' }}>{a.name}</div>
              <div style={{ fontSize: '10px', letterSpacing: '2px', color: '#c9a84c', textTransform: 'uppercase', margin: '6px 0 10px' }}>{a.theme.toLowerCase()}</div>
              {a.bio && <p style={{ fontSize: '13px', color: '#999', lineHeight: 1.6 }}>{a.bio}</p>}
            </Link>
          ))}
        </div>
      </div>
    </main>
  )
}
