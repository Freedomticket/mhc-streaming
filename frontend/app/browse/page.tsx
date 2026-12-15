'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { TrackRow, TrackItem } from '../components/TrackRow'

export default function BrowsePage() {
  const [tracks, setTracks] = useState<TrackItem[]>([])
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError('')
    api.get('/api/media/tracks', { params: { q: query, page } })
      .then(({ data }) => { if (!cancelled) { setTracks(data.tracks || []); setHasMore(!!data.hasMore) } })
      .catch(() => { if (!cancelled) { setTracks([]); setHasMore(false); setError('Could not load music right now. Please try again.') } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [query, page])

  const submit = (e: React.FormEvent) => { e.preventDefault(); setPage(1); setQuery(search.trim()) }

  return (
    <div className="min-h-screen bg-gradient-to-b from-black to-inferno-charcoal">
      <div className="container mx-auto px-4 py-8 max-w-3xl">
        <h1 className="text-4xl font-display font-bold text-white mb-6">Browse Music</h1>
        <form onSubmit={submit} className="mb-8 flex gap-3">
          <input type="text" placeholder="Search by title…" value={search} onChange={(e) => setSearch(e.target.value)} className="input-inferno flex-1" />
          <button type="submit" className="btn-inferno">Search</button>
        </form>

        {loading && <p className="text-purgatorio-mist animate-pulse">Loading…</p>}
        {error && <p className="text-red-400">{error}</p>}
        {!loading && !error && tracks.length === 0 && (
          <p className="text-gray-400">{query ? 'No tracks match that search.' : 'No music has been published yet. Check back soon.'}</p>
        )}

        {tracks.map((t) => (
          <TrackRow key={t.id} track={t}>
            <Link href={`/watch/${t.id}`} className="text-xs text-paradiso-gold tracking-widest uppercase">Details</Link>
          </TrackRow>
        ))}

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
