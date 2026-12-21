'use client'

import { useEffect, useState } from 'react'
import { useParams } from 'next/navigation'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { TrackRow, TrackItem } from '../../components/TrackRow'
import { BuyButton } from '../../components/BuyButton'
import { SupportPanel } from '../../components/SupportPanel'
import { ReportButton } from '../../components/ReportButton'
import { FEES_SHORT } from '@/src/lib/fees'
import { downloadTrack, licensedDownloadTrack } from '@/src/lib/download'

interface TrackDetail extends TrackItem { syncLicensing: boolean; priceCents: number | null; creatorId?: string }
interface Scope { label: string; price: number }

export default function TrackPage() {
  const { id } = useParams<{ id: string }>()
  const [track, setTrack] = useState<TrackDetail | null>(null)
  const [error, setError] = useState('')
  const [scopes, setScopes] = useState<Record<string, Scope>>({})
  const [account, setAccount] = useState(false)
  const [scope, setScope] = useState('web_social')
  const [project, setProject] = useState('')
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [owned, setOwned] = useState(false)
  const [dlMsg, setDlMsg] = useState('')
  const [planMsg, setPlanMsg] = useState('')
  const [usage, setUsage] = useState<{ remainingThisMonth: number | null; monthlyAllowance: number | null; tracksThisMonth: number } | null>(null)

  useEffect(() => {
    api.get(`/api/media/tracks/${id}`).then(({ data }) => setTrack(data.track)).catch(() => setError('Track not found or unavailable.'))
  }, [id])

  const checkOwned = () => { api.get(`/api/media/tracks/${id}/access`).then(({ data }) => setOwned(!!data.owned)).catch(() => {}) }
  useEffect(() => { if (api.isAuthenticated()) checkOwned() }, [id])

  const download = async () => {
    setDlMsg('')
    try { await downloadTrack(id, track?.title || 'track') } catch { setDlMsg('Download failed. Please try again.') }
  }

  useEffect(() => {
    if (!track?.syncLicensing || !api.isAuthenticated()) return
    api.get('/api/payments/production-house/tiers').then(({ data }) => setScopes(data.data?.syncScopes || {})).catch(() => {})
    api.get('/api/payments/production-house/status').then(({ data }) => setAccount(data.data?.status === 'active')).catch(() => {})
    api.get('/api/media/licensed-download/usage').then(({ data }) => setUsage(data)).catch(() => {})
  }, [track])

  const planDownload = async () => {
    setPlanMsg('')
    try {
      await licensedDownloadTrack(id, track?.title || 'track')
      api.get('/api/media/licensed-download/usage').then(({ data }) => setUsage(data)).catch(() => {})
    } catch (err: any) {
      // The file comes back as a blob, so read the server's reason from it.
      let text = 'Download failed. Please try again.'
      try { const b = err?.response?.data; if (b instanceof Blob) text = JSON.parse(await b.text()).error || text } catch {}
      setPlanMsg(text)
    }
  }

  const license = async () => {
    setMsg('')
    if (!project.trim()) { setMsg('Enter the project title first.'); return }
    setBusy(true)
    try {
      const { data } = await api.post('/api/payments/sync/checkout', { trackId: id, scope, projectTitle: project })
      const url = data.data?.url
      if (url) window.location.href = url
      else if (data.data?.license?.id) window.location.href = `/licenses/${data.data.license.id}`
      else setMsg('Could not start checkout.')
    } catch (err: any) {
      setMsg(err?.response?.data?.error?.message || 'Could not start checkout.')
    } finally { setBusy(false) }
  }

  if (error) return <div className="min-h-screen bg-black flex items-center justify-center text-gray-300"><div>{error} <Link href="/browse" className="text-paradiso-gold">Browse music</Link></div></div>
  if (!track) return <div className="min-h-screen bg-black flex items-center justify-center text-purgatorio-mist animate-pulse">Loading…</div>

  return (
    <div className="min-h-screen bg-gradient-to-b from-black to-inferno-charcoal">
      <div className="container mx-auto px-4 py-8 max-w-2xl">
        <Link href="/browse" className="text-sm text-gray-400 hover:text-white">← Browse</Link>
        <h1 className="text-3xl font-display font-bold text-white my-6">{track.title}</h1>
        <TrackRow track={track} />

        {(owned || track.priceCents != null) && (
          <section className="card-inferno mt-8">
            {owned ? (
              <div>
                <p className="text-gray-300 text-sm mb-3">You own this track.</p>
                <button type="button" onClick={download} className="btn-inferno">Download</button>
                {dlMsg && <p className="text-red-400 text-sm mt-2">{dlMsg}</p>}
              </div>
            ) : (
              <div>
                <p className="text-gray-300 text-sm mb-3">Streaming is free. Buy the track to download it and support the artist. {FEES_SHORT}</p>
                <BuyButton trackId={id} priceCents={track.priceCents as number} label="Buy to download" onBought={checkOwned} />
              </div>
            )}
          </section>
        )}

        {track.creatorId && <SupportPanel artistId={track.creatorId} artistName={track.creator} />}

        <ReportButton trackId={track.id} />

        {track.syncLicensing && (
          <section className="card-inferno mt-10">
            <h2 className="text-xl font-display text-white mb-3">License this track for a project</h2>
            {!api.isAuthenticated() ? (
              <p className="text-gray-300 text-sm"><Link href="/login" className="text-paradiso-gold">Sign in</Link> with a production house account to license music.</p>
            ) : !account ? (
              <p className="text-gray-300 text-sm">Licensing needs an active production house plan. <Link href="/#pricing" className="text-paradiso-gold">See plans</Link>.</p>
            ) : (
              <div className="space-y-4">
                <div className="text-sm text-gray-300">
                  <button type="button" onClick={planDownload} className="btn-inferno">Download with my plan</button>
                  {usage && <p className="mt-2 text-gray-400">{usage.monthlyAllowance === null ? `${usage.tracksThisMonth} tracks licensed this month. Your plan has no monthly limit.` : `${usage.tracksThisMonth} of ${usage.monthlyAllowance} tracks used this month.`} Downloading a track again this month costs nothing extra.</p>}
                  {planMsg && <p className="mt-2 text-red-400">{planMsg}</p>}
                </div>
                <select value={scope} onChange={(e) => setScope(e.target.value)} className="input-inferno">
                  {Object.entries(scopes).map(([k, v]) => <option key={k} value={k}>{v.label} - ${(v.price / 100).toFixed(2)}</option>)}
                </select>
                <input value={project} onChange={(e) => setProject(e.target.value)} maxLength={200} placeholder="Project title" className="input-inferno" />
                {msg && <p className="text-red-400 text-sm">{msg}</p>}
                <button type="button" disabled={busy} onClick={license} className="btn-inferno">{busy ? 'Starting…' : 'License this track'}</button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
