'use client'

export interface TrackItem {
  id: string
  title: string
  creator: string | null
  industryLabel: 'AI-Generated' | 'AI-Assisted' | null
}

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3000'

export function TrackRow({ track, children }: { track: TrackItem; children?: React.ReactNode }) {
  return (
    <div style={{ padding: '14px 0', borderBottom: '1px solid #111' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        <div style={{ flex: 1, minWidth: '180px' }}>
          <div style={{ fontSize: '14px', color: '#e8e0d0' }}>{track.title}</div>
          <div style={{ fontSize: '11px', color: '#555', letterSpacing: '1px' }}>
            {track.creator ?? 'Unknown artist'}
            {track.industryLabel && (
              <span style={{ marginLeft: '10px', padding: '2px 8px', border: '1px solid #c9a84c44', color: '#c9a84c', fontSize: '9px', letterSpacing: '2px', textTransform: 'uppercase' }}>
                {track.industryLabel}
              </span>
            )}
          </div>
        </div>
        {children}
      </div>
      <audio controls preload="none" src={`${API_BASE}/api/media/stream/${track.id}`} style={{ width: '100%', marginTop: '10px', height: '32px' }} />
    </div>
  )
}
