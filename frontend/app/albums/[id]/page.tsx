'use client'

import { useCallback, useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { FEES_SHORT } from '@/src/lib/fees'
import { TrackRow, TrackItem } from '../../components/TrackRow'
import { BuyButton } from '../../components/BuyButton'
import { downloadTrack } from '@/src/lib/download'

interface AlbumDetail { id: string; title: string; description: string | null; status: string; priceCents: number | null; creator: string | null; tracks: TrackItem[] }

export default function AlbumPage() {
  const { id } = useParams<{ id: string }>()
  const [album, setAlbum] = useState<AlbumDetail | null>(null)
  const [isOwner, setIsOwner] = useState(false)
  const [owned, setOwned] = useState(false)
  const [error, setError] = useState('')
  const [dlMsg, setDlMsg] = useState('')

  const loadOwned = useCallback(() => {
    if (!api.isAuthenticated()) return
    api.get('/api/payments/purchases/mine').then(({ data }) => setOwned((data.data?.purchases || []).some((p: any) => p.albumId === id))).catch(() => {})
  }, [id])

  useEffect(() => {
    api.get(`/api/media/albums/${id}`).then(({ data }) => { setAlbum(data.album); setIsOwner(!!data.isOwner) }).catch(() => setError('Album not found.'))
    loadOwned()
  }, [id, loadOwned])

  const downloadAll = async () => {
    if (!album) return
    setDlMsg('')
    try { for (const t of album.tracks) await downloadTrack(t.id, t.title) } catch { setDlMsg('A download failed. Please try again.') }
  }

  if (error) return <div className="min-h-screen bg-black flex items-center justify-center text-gray-300"><div>{error} <Link href="/albums" className="text-paradiso-gold">All albums</Link></div></div>
  if (!album) return <div className="min-h-screen bg-black flex items-center justify-center text-purgatorio-mist animate-pulse">Loading…</div>

  return (
    <div className="min-h-screen bg-gradient-to-b from-black to-inferno-charcoal">
      <div className="container mx-auto px-4 py-8 max-w-2xl">
        <Link href="/albums" className="text-sm text-gray-400 hover:text-white">← Albums</Link>
        <h1 className="text-3xl font-display font-bold text-white mt-6">{album.title}</h1>
        <p className="text-gray-500 text-sm mb-4">{album.creator ?? 'Unknown artist'}{album.status !== 'active' ? ' · Draft (only you can see this)' : ''}</p>
        {album.description && <p className="text-gray-300 mb-6 whitespace-pre-wrap">{album.description}</p>}

        {isOwner && <p className="mb-6"><Link href="/releases" className="text-paradiso-gold text-sm">Manage releases</Link></p>}
        {!isOwner && album.priceCents != null && album.status === 'active' && (
          <section className="card-inferno mb-8">
            {owned ? (
              <div>
                <p className="text-gray-300 text-sm mb-3">You own this album.</p>
                <button type="button" onClick={downloadAll} className="btn-inferno">Download all tracks</button>
                {dlMsg && <p className="text-red-400 text-sm mt-2">{dlMsg}</p>}
              </div>
            ) : (
              <div>
                <p className="text-gray-300 text-sm mb-3">Streaming is free. Buy the album to download every track. {FEES_SHORT}</p>
                <BuyButton albumId={album.id} priceCents={album.priceCents} label="Buy album" onBought={loadOwned} />
              </div>
            )}
          </section>
        )}

        {album.tracks.length === 0 ? <p className="text-gray-400">No tracks yet.</p> : album.tracks.map((t) => (
          <TrackRow key={t.id} track={t}>
            <Link href={`/watch/${t.id}`} className="text-xs text-paradiso-gold tracking-widest uppercase">Details</Link>
          </TrackRow>
        ))}
      </div>
    </div>
  )
}
