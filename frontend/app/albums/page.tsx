'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { dollars } from '../components/BuyButton'

interface AlbumCard { id: string; title: string; creator: string | null; priceCents: number | null; trackCount: number }

export default function AlbumsPage() {
  const [albums, setAlbums] = useState<AlbumCard[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    setLoading(true)
    api.get('/api/media/albums', { params: { page } })
      .then(({ data }) => { setAlbums(data.albums || []); setHasMore(!!data.hasMore); setError('') })
      .catch(() => setError('Could not load albums right now.'))
      .finally(() => setLoading(false))
  }, [page])

  return (
    <div className="min-h-screen bg-gradient-to-b from-black to-inferno-charcoal">
      <div className="container mx-auto px-4 py-8 max-w-3xl">
        <h1 className="text-4xl font-display font-bold text-white mb-8">Albums</h1>
        {loading && <p className="text-purgatorio-mist animate-pulse">Loading…</p>}
        {error && <p className="text-red-400">{error}</p>}
        {!loading && !error && albums.length === 0 && <p className="text-gray-400">No albums have been published yet.</p>}
        <div className="grid gap-3">
          {albums.map((a) => (
            <Link key={a.id} href={`/albums/${a.id}`} className="card-inferno block">
              <div className="text-white text-lg">{a.title}</div>
              <div className="text-xs text-gray-500 mt-1">{a.creator ?? 'Unknown artist'} · {a.trackCount} tracks{a.priceCents != null ? ` · ${dollars(a.priceCents)}` : ''}</div>
            </Link>
          ))}
        </div>
        {(page > 1 || hasMore) && (
          <div className="flex justify-between mt-8">
            <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className="btn-inferno disabled:opacity-40">← Newer</button>
            <button type="button" disabled={!hasMore} onClick={() => setPage(page + 1)} className="btn-inferno disabled:opacity-40">Older →</button>
          </div>
        )}
      </div>
    </div>
  )
}
