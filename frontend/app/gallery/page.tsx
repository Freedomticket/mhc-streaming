'use client'

import Link from 'next/link'
import { useState } from 'react'
import Image from 'next/image'

type Realm = 'all' | 'inferno' | 'purgatorio' | 'paradiso'

// 18 pieces, six per realm, interleaved so every row mixes dark and light. `dim` evens out how bright each piece looks on its card.
const galleryItems = [
  { id: 1, title: 'The Gate', realm: 'inferno', image: '/images/gallery/inferno-gate.webp', description: 'The threshold of the first circle', dim: 0.9 },
  { id: 2, title: 'The Gate of Purgatory', realm: 'purgatorio', image: '/images/gallery/purgatorio-door.webp', description: 'An angel keeps the door to the mountain', dim: 1.0 },
  { id: 3, title: 'Rising with Beatrice', realm: 'paradiso', image: '/images/gallery/paradiso-ascent.webp', description: 'Two figures lifted into the light', dim: 0.85 },
  { id: 4, title: 'Abandon All Hope', realm: 'inferno', image: '/images/gallery/inferno-abandon.webp', description: 'Where the descent begins', dim: 1.0 },
  { id: 5, title: 'The Stair', realm: 'purgatorio', image: '/images/gallery/purgatorio-stair.webp', description: 'A narrow climb toward the light', dim: 0.86 },
  { id: 6, title: 'The Circles of the Blessed', realm: 'paradiso', image: '/images/gallery/paradiso-circles.webp', description: 'Saints gathered around the light', dim: 0.85 },
  { id: 7, title: 'The Burning Soul', realm: 'inferno', image: '/images/gallery/inferno-flame.webp', description: 'A figure standing in the flames', dim: 1.0 },
  { id: 8, title: 'The Bowed', realm: 'purgatorio', image: '/images/gallery/purgatorio-bowed.webp', description: 'Souls lying humbled on the ground', dim: 0.83 },
  { id: 9, title: 'The Golden Ladder', realm: 'paradiso', image: '/images/gallery/paradiso-ladder.webp', description: 'A stair of angels into the light', dim: 0.92 },
  { id: 10, title: 'The Descent', realm: 'inferno', image: '/images/gallery/inferno-descent.webp', description: 'Two travelers pass through the dark circles', dim: 1.0 },
  { id: 11, title: 'Carrying the Weight', realm: 'purgatorio', image: '/images/gallery/purgatorio-weight.webp', description: 'Stones borne in humility', dim: 0.89 },
  { id: 12, title: 'The Cross of Light', realm: 'paradiso', image: '/images/gallery/paradiso-cross.webp', description: 'A shining cross held by angels', dim: 0.88 },
  { id: 13, title: 'The River of Mire', realm: 'inferno', image: '/images/gallery/inferno-mire.webp', description: 'Souls sunk in the marsh', dim: 1.0 },
  { id: 14, title: 'The Climb', realm: 'purgatorio', image: '/images/gallery/purgatorio-climb.webp', description: 'A helping hand on the mountain', dim: 0.75 },
  { id: 15, title: 'The River of Light', realm: 'paradiso', image: '/images/gallery/paradiso-river.webp', description: 'Gold light flowing between the flowers', dim: 0.85 },
  { id: 16, title: 'The Edge of the Pit', realm: 'inferno', image: '/images/gallery/inferno-edge.webp', description: 'Looking down on the damned', dim: 0.74 },
  { id: 17, title: 'The Penitents', realm: 'purgatorio', image: '/images/gallery/purgatorio-penitents.webp', description: 'Souls at prayer', dim: 1.0 },
  { id: 18, title: 'Reaching for the Star', realm: 'paradiso', image: '/images/gallery/paradiso-reach.webp', description: 'One hand toward the light', dim: 1.0 },
]

const filterFor = (realm: string, dim: number) => `brightness(${dim}) saturate(${realm === 'purgatorio' ? 0.8 : 1})`

export default function GalleryPage() {
  const [selectedRealm, setSelectedRealm] = useState<Realm>('all')
  const [selected, setSelected] = useState<typeof galleryItems[0] | null>(null)

  const filtered = galleryItems.filter(
    item => selectedRealm === 'all' || item.realm === selectedRealm
  )

  const realmBadgeStyle = (realm: string) => {
    if (realm === 'inferno') return { color: '#c0392b', border: '1px solid #c0392b44' }
    if (realm === 'purgatorio') return { color: '#888', border: '1px solid #8884' }
    return { color: '#c9a84c', border: '1px solid #c9a84c44' }
  }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0' }}>
      <style jsx global>{`
        .gallery-cinzel { font-family: 'Cinzel Variable', serif; }
        .gallery-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 2px; background: #111; }
        @media (max-width: 900px) { .gallery-grid { grid-template-columns: repeat(2, 1fr); } }
        @media (max-width: 520px) { .gallery-grid { grid-template-columns: 1fr; } }
        .gallery-card { background: #0a0a0a; border: 1px solid #1a1a1a; transition: all .3s; cursor: pointer; }
        .gallery-card:hover { border-color: #333; transform: translateY(-2px); }
        .gallery-realm-btn { font-family: 'Cinzel Variable', serif; font-size: 10px; letter-spacing: 3px; text-transform: uppercase; padding: 8px 20px; border: 1px solid #1e1e1e; background: transparent; color: #444; cursor: pointer; transition: all .2s; }
        .gallery-realm-btn.active-inferno { border-color: #c0392b; color: #c0392b; }
        .gallery-realm-btn.active-purgatorio { border-color: #888; color: #888; }
        .gallery-realm-btn.active-paradiso { border-color: #c9a84c; color: #c9a84c; }
        .gallery-realm-btn.active-all { border-color: #555; color: #e8e0d0; }
        .gallery-realm-btn:hover { border-color: #555; color: #e8e0d0; }
        .modal-overlay { position: fixed; inset: 0; background: rgba(0,0,0,0.9); z-index: 50; display: flex; align-items: center; justify-content: center; padding: 24px; }
        .modal-inner { background: #0a0a0a; border: 1px solid #1e1e1e; max-width: 900px; width: 100%; display: grid; grid-template-columns: 1fr 1fr; }
        @media (max-width: 600px) { .modal-inner { grid-template-columns: 1fr; } }
      `}</style>

      {/* Hero */}
      <section style={{ padding: '80px 32px 40px', textAlign: 'center', borderBottom: '1px solid #0f0f0f' }}>
        <div className="gallery-cinzel" style={{ fontSize: '9px', letterSpacing: '5px', color: '#c9a84c', textTransform: 'uppercase', marginBottom: '12px' }}>
          The Three Realms
        </div>
        <h1 className="gallery-cinzel" style={{ fontSize: 'clamp(24px,4vw,40px)', color: '#fff', letterSpacing: '3px', marginBottom: '8px' }}>
          GALLERY
        </h1>
        <div style={{ width: '48px', height: '1px', background: 'linear-gradient(to right,transparent,#c9a84c,transparent)', margin: '0 auto 16px' }} />
        <p style={{ fontSize: '13px', color: '#3a3a3a', letterSpacing: '2px' }}>
          Artwork inspired by Inferno · Purgatorio · Paradiso
        </p>
      </section>

      {/* Realm filter */}
      <section style={{ padding: '32px', display: 'flex', justifyContent: 'center', gap: '8px', flexWrap: 'wrap', borderBottom: '1px solid #0f0f0f' }}>
        {(['all', 'inferno', 'purgatorio', 'paradiso'] as Realm[]).map(realm => (
          <button
            key={realm}
            className={`gallery-realm-btn ${selectedRealm === realm ? `active-${realm}` : ''}`}
            onClick={() => setSelectedRealm(realm)}
          >
            {realm === 'all' ? 'All Realms' : realm}
          </button>
        ))}
      </section>

      {/* Grid */}
      <section style={{ padding: '48px 32px', maxWidth: '1200px', margin: '0 auto' }}>
        <div className="gallery-grid">
          {filtered.map(item => (
            <div key={item.id} className="gallery-card" onClick={() => setSelected(item)}>
              <div style={{ aspectRatio: '3/4', position: 'relative', overflow: 'hidden' }}>
                <Image
                  src={item.image}
                  alt={item.title}
                  fill
                  className="object-cover"
                  style={{ filter: filterFor(item.realm, item.dim), transition: 'filter .4s' }}
                  sizes="(max-width: 600px) 100vw, 300px"
                  onMouseOver={e => (e.currentTarget.style.filter = filterFor(item.realm, Math.min(1.2, item.dim + 0.2)))}
                  onMouseOut={e => (e.currentTarget.style.filter = filterFor(item.realm, item.dim))}
                />
                <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(to top, #000 0%, transparent 60%)' }} />
                <div style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: '20px 16px' }}>
                  <h3 className="gallery-cinzel" style={{ fontSize: '16px', color: '#fff', marginBottom: '4px', letterSpacing: '2px' }}>
                    {item.title}
                  </h3>
                  <span className="gallery-cinzel" style={{ fontSize: '8px', letterSpacing: '2px', padding: '2px 8px', ...realmBadgeStyle(item.realm) }}>
                    {item.realm}
                  </span>
                </div>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Artwork modal */}
      {selected && (
        <div className="modal-overlay" onClick={() => setSelected(null)}>
          <div className="modal-inner" onClick={e => e.stopPropagation()}>
            <div style={{ position: 'relative', minHeight: '400px' }}>
              <Image src={selected.image} alt={selected.title} fill className="object-cover" style={{ filter: 'grayscale(30%) contrast(120%)' }} />
            </div>
            <div style={{ padding: '32px' }}>
              <h2 className="gallery-cinzel" style={{ fontSize: '22px', color: '#fff', marginBottom: '8px', letterSpacing: '2px' }}>
                {selected.title}
              </h2>
              <span className="gallery-cinzel" style={{ fontSize: '8px', letterSpacing: '2px', padding: '2px 8px', marginBottom: '20px', display: 'inline-block', ...realmBadgeStyle(selected.realm) }}>
                {selected.realm}
              </span>
              <p style={{ fontSize: '13px', color: '#666', lineHeight: 1.8, marginTop: '16px', marginBottom: '32px' }}>{selected.description}</p>
              <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
                <Link href="/register" style={{ fontFamily: 'Cinzel,serif', fontSize: '10px', letterSpacing: '2px', textTransform: 'uppercase', padding: '10px 20px', background: '#c9a84c', color: '#000', textDecoration: 'none', fontWeight: 700 }}>
                  Add to Collection
                </Link>
                <button onClick={() => setSelected(null)} style={{ fontFamily: 'Cinzel,serif', fontSize: '10px', letterSpacing: '2px', textTransform: 'uppercase', padding: '10px 20px', background: 'transparent', border: '1px solid #1e1e1e', color: '#444', cursor: 'pointer' }}>
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
