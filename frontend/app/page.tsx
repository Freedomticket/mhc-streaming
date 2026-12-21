'use client'

import Link from 'next/link'
import Image from 'next/image'
import { useState, useEffect } from 'react'
import LicensingPricing from '../components/LicensingPricing'
import { api } from '@/src/lib/api'

type Realm = 'INFERNO' | 'PURGATORIO' | 'PARADISO'
interface FeaturedArtist { id: string; name: string; slug: string; bio: string | null; theme: string }

export default function HomePage() {
  const [selectedRealm, setSelectedRealm] = useState<Realm | null>(null)
  const [showQuote, setShowQuote] = useState(true)
  const [showVideo, setShowVideo] = useState(false)
  const [artists, setArtists] = useState<FeaturedArtist[] | null>(null)

  // Real artists only: the ones an admin has made public and put on the front page.
  useEffect(() => {
    api.get('/api/media/artists').then(({ data }) => setArtists(data.artists || [])).catch(() => setArtists([]))
  }, [])

  useEffect(() => {
    const quoteTimer = setTimeout(() => setShowQuote(false), 10000)
    const videoTimer = setTimeout(() => setShowVideo(true), 2000)
    return () => {
      clearTimeout(quoteTimer)
      clearTimeout(videoTimer)
    }
  }, [])




  return (
    <main className="min-h-screen" style={{ background: '#000', color: '#e8e0d0' }}>

      <style jsx global>{`

        .mhc-font-display { font-family: 'Cinzel Variable', 'Georgia', serif; }

        @keyframes mhc-flicker {
          0%,100%{opacity:1} 45%{opacity:.88} 55%{opacity:.95}
        }
        @keyframes mhc-pulse-gold {
          0%,100%{opacity:.5} 50%{opacity:1}
        }
        @keyframes mhc-cardReveal {
          0%{opacity:0; transform:translateY(16px)}
          100%{opacity:1; transform:translateY(0)}
        }

        .mhc-flicker { animation: mhc-flicker 5s ease-in-out infinite; }

        /* Realm cards */
        .mhc-realm-card {
          position:relative; overflow:hidden; cursor:pointer;
          transition:transform .4s ease, box-shadow .4s ease;
        }
        .mhc-realm-card:hover { transform:scale(1.03); }
        .mhc-realm-card-selected {
          transform:scale(1.05);
          box-shadow: 0 0 40px rgba(201,168,76,0.3);
        }
        .mhc-realm-overlay {
          position:absolute; inset:0;
          background:linear-gradient(to top, #000 0%, rgba(0,0,0,0.4) 50%, transparent 100%);
        }
        .mhc-realm-label {
          font-family:'Cinzel Variable',serif;
          font-size:9px; letter-spacing:4px;
          text-transform:uppercase;
          display:inline-block;
          padding:3px 10px;
          border:1px solid currentColor;
          margin-right:6px;
        }

        /* Feature pillars */
        .mhc-pillar {
          border:1px solid #1a1a1a;
          background:#060606;
          padding:28px 24px;
          text-align:center;
          transition:border-color .3s;
        }
        .mhc-pillar:hover { border-color:#2a2a2a; }
        .mhc-pillar-eyebrow {
          font-size:9px; letter-spacing:4px; text-transform:uppercase;
          color:#c9a84c; margin-bottom:10px;
          font-family:'Cinzel Variable',serif;
        }
        .mhc-pillar-title {
          font-family:'Cinzel Variable',serif;
          font-size:14px; color:#e8e0d0;
          margin-bottom:10px; letter-spacing:1px;
        }
        .mhc-pillar-text { font-size:12px; color:#444; line-height:1.8; }

        /* Artist cards */
        .mhc-artist-card {
          background:#0a0a0a;
          padding:22px 20px 20px;
          border-bottom:2px solid transparent;
          transition:background .3s, border-color .3s;
          cursor:pointer;
        }
        .mhc-card-inferno { border-bottom-color:#c0392b44; }
        .mhc-card-inferno:hover { background:#110800; border-bottom-color:#c0392b; }
        .mhc-card-purgatorio { border-bottom-color:#5554; }
        .mhc-card-purgatorio:hover { background:#0c0c10; border-bottom-color:#888; }
        .mhc-card-paradiso { border-bottom-color:#c9a84c44; }
        .mhc-card-paradiso:hover { background:#0c0a00; border-bottom-color:#c9a84c; }

        .mhc-artist-name {
          font-family:'Cinzel Variable',serif;
          font-size:14px; font-weight:700;
          color:#e8e0d0; letter-spacing:1px;
          margin-bottom:3px;
        }
        .mhc-artist-role { font-size:11px; color:#555; margin-bottom:8px; letter-spacing:.5px; }

        .mhc-badge {
          display:inline-block; font-size:9px;
          letter-spacing:2px; text-transform:uppercase;
          padding:2px 8px; border:1px solid currentColor;
        }
        .mhc-badge-inferno { color:#c0392b; border-color:#c0392b44; }
        .mhc-badge-purgatorio { color:#888; border-color:#8884; }
        .mhc-badge-paradiso { color:#c9a84c; border-color:#c9a84c44; }

        .mhc-stat-val {
          font-size:16px; font-weight:700;
          color:#e8e0d0; display:block;
        }
        .mhc-stat-lbl { font-size:10px; color:#444; letter-spacing:1px; text-transform:uppercase; }

        .mhc-btn-follow {
          padding:9px; border:none;
          font-size:11px; letter-spacing:2px;
          text-transform:uppercase; cursor:pointer;
          font-weight:600; transition:all .2s;
          width:100%;
        }
        .mhc-btn-follow-inferno { background:#c0392b; color:#fff; }
        .mhc-btn-follow-inferno:hover { background:#e74c3c; }
        .mhc-btn-follow-purgatorio { background:#333; color:#ccc; }
        .mhc-btn-follow-purgatorio:hover { background:#555; }
        .mhc-btn-follow-paradiso { background:#c9a84c; color:#000; }
        .mhc-btn-follow-paradiso:hover { background:#d4b85c; }

        .mhc-btn-message {
          padding:9px; background:transparent;
          border:1px solid #1e1e1e; color:#444;
          font-size:11px; letter-spacing:2px;
          text-transform:uppercase; cursor:pointer;
          transition:all .2s; width:100%;
        }
        .mhc-btn-message:hover { border-color:#444; color:#888; }

        /* Subscription cards */
        .mhc-sub-card {
          background:#080808;
          border:1px solid #1a1a1a;
          padding:28px 22px;
          transition:all .3s;
        }
        .mhc-sub-card:hover { border-color:#2a2a2a; transform:translateY(-2px); }
        .mhc-sub-card-featured {
          border-color:#c9a84c44;
          background:#0a0900;
        }
        .mhc-sub-card-featured:hover { border-color:#c9a84c; }

        .mhc-sub-tier {
          font-family:'Cinzel Variable',serif;
          font-size:12px; letter-spacing:3px;
          text-transform:uppercase; margin-bottom:12px;
        }
        .mhc-sub-price {
          font-size:32px; font-weight:700;
          color:#fff; margin-bottom:4px;
        }
        .mhc-sub-period { font-size:12px; color:#444; }
        .mhc-sub-feature {
          font-size:12px; color:#555;
          display:flex; align-items:flex-start;
          gap:8px; padding:5px 0;
          border-bottom:1px solid #0f0f0f;
        }
        .mhc-sub-check { color:#c9a84c; flex-shrink:0; margin-top:1px; }

        /* Divider */
        .mhc-divider {
          width:48px; height:1px;
          background:linear-gradient(to right,transparent,#c9a84c,transparent);
          margin:0 auto;
        }

        /* Hero btn */
        .mhc-hero-btn-primary {
          padding:12px 32px;
          background:#c9a84c; color:#000;
          font-size:11px; letter-spacing:3px;
          text-transform:uppercase; font-weight:700;
          border:none; cursor:pointer;
          transition:background .2s;
          text-decoration:none; display:inline-block;
          font-family:'Cinzel Variable',serif;
        }
        .mhc-hero-btn-primary:hover { background:#d4b85c; }
        .mhc-hero-btn-secondary {
          padding:12px 32px;
          background:transparent; color:#e8e0d0;
          font-size:11px; letter-spacing:3px;
          text-transform:uppercase; font-weight:400;
          border:1px solid #2a2a2a; cursor:pointer;
          transition:all .2s;
          text-decoration:none; display:inline-block;
          font-family:'Cinzel Variable',serif;
        }
        .mhc-hero-btn-secondary:hover { border-color:#555; color:#fff; }

        .mhc-section-eyebrow {
          font-family:'Cinzel Variable',serif;
          font-size:9px; letter-spacing:5px;
          color:#c9a84c; text-transform:uppercase;
          text-align:center; margin-bottom:10px;
        }
        .mhc-section-title {
          font-family:'Cinzel Variable',serif;
          font-size:clamp(18px,3vw,26px);
          color:#fff; text-align:center;
          margin-bottom:6px; letter-spacing:2px;
        }
        .mhc-section-sub {
          font-size:13px; color:#3a3a3a;
          text-align:center; margin-bottom:48px;
          letter-spacing:1px;
        }
      `}</style>

      {/* ── HERO ── */}
      <section
        className="relative flex flex-col justify-center items-center text-center px-4 py-24"
        style={{
          minHeight: '600px',
          backgroundImage: `linear-gradient(135deg,rgba(0,0,0,.8) 0%,rgba(0,0,0,.85) 100%),url('/images/new-hero-img1.webp')`,
          backgroundSize:'cover', backgroundPosition:'center 40%',
          borderBottom:'1px solid #111',
        }}
      >
        {showQuote && (
          <div
            className="mhc-font-display text-3xl md:text-4xl font-bold italic text-white mb-8 max-w-3xl transition-opacity duration-[2000ms]"
            style={{ letterSpacing:'1px', textShadow:'2px 2px 16px rgba(0,0,0,.9)', opacity: showQuote ? 1 : 0 }}
          >
            &quot;For God so loved the world...&quot; — John 3:16
          </div>
        )}

        <div
          className="relative w-full max-w-4xl mb-8 transition-opacity duration-[2000ms] flex items-center justify-center bg-black"
          style={{ height:'400px', opacity: showVideo ? 1 : 0 }}
        >
          <video
            className="w-full h-full object-contain object-center bg-black"
            style={{ border:'1px solid #1a1a1a' }}
            autoPlay muted loop playsInline
          >
            <source src="/images/hero.mp4" type="video/mp4" />
          </video>
        </div>

        <div className="mhc-divider mb-8" />
        <h1
          className="mhc-font-display font-black mb-4"
          style={{ fontSize:'clamp(28px,5vw,56px)', color:'#fff', letterSpacing:'3px', lineHeight:1.1 }}
        >
          YOUR MUSIC.{' '}
          <span className="mhc-flicker" style={{ color:'#c9a84c' }}>YOUR PLATFORM.</span>{' '}
          YOUR FUTURE.
        </h1>
        <p className="mb-3 max-w-2xl" style={{ fontSize:'14px', color:'#555', letterSpacing:'1px', lineHeight:1.8 }}>
          The independent artist ecosystem where you own everything,<br/>earn everything, and never answer to gatekeepers
        </p>
        <p
          className="mhc-font-display mb-8"
          style={{ fontSize:'11px', color:'#c9a84c', letterSpacing:'3px', textTransform:'uppercase' }}
        >
          For Indie Artists — A Platform for Connectivity, not Just Streams
        </p>
        <div className="flex flex-col sm:flex-row gap-4 justify-center">
          <Link href="/register" className="mhc-hero-btn-primary">Start Uploading Now</Link>
          <Link href="/browse" className="mhc-hero-btn-secondary">Discover More</Link>
        </div>
      </section>

      {/* ── BRAND STATEMENT ── */}
      <section style={{ padding:'80px 32px 40px', textAlign:'center', borderBottom:'1px solid #0f0f0f' }}>
        <h2
          className="mhc-font-display font-black mb-3"
          style={{ fontSize:'clamp(32px,5vw,60px)', letterSpacing:'4px' }}
        >
          <span style={{ color:'#fff' }}>MOST HIGH </span>
          <span style={{ color:'#c9a84c' }}>CREATION</span>
        </h2>
        <p style={{ fontSize:'13px', color:'#444', letterSpacing:'3px', textTransform:'uppercase' }}>
          Independent Streaming Platform
        </p>
        <div className="mhc-divider mt-6" />
        <p style={{ fontSize:'11px', color:'#2a2a2a', letterSpacing:'2px', marginTop:'12px' }}>
          Artist-first &nbsp;•&nbsp; Honestly labeled &nbsp;•&nbsp; Dante-inspired realms
        </p>
      </section>

      {/* ── PILLARS ── */}
      <section style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:'1px', background:'#111' }}>
        <div className="mhc-pillar">
          <div className="mhc-pillar-eyebrow">Artist-First</div>
          <div className="mhc-pillar-title">Plain, Fair Payments</div>
          <p className="mhc-pillar-text">Streaming is free. Artists keep at least 70% of every payment, and every payout is approved by a person.</p>
        </div>
        <div className="mhc-pillar">
          <div className="mhc-pillar-eyebrow">Independent</div>
          <div className="mhc-pillar-title">Built to Stay Up</div>
          <p className="mhc-pillar-text">No ad networks and no outside login. A reserve from every sale keeps the site running on its own.</p>
        </div>
        <div className="mhc-pillar">
          <div className="mhc-pillar-eyebrow">Honest</div>
          <div className="mhc-pillar-title">Labeled and Reviewed</div>
          <p className="mhc-pillar-text">Every track says how it was made. Illegal content is blocked, and people make the final calls.</p>
        </div>
      </section>

      <div className="container mx-auto px-4">

        {/* ── CHOOSE YOUR REALM ── */}
        <section style={{ padding:'80px 0' }}>
          <div className="mhc-section-eyebrow">The Three Realms</div>
          <div className="mhc-section-title">Choose Your Realm</div>
          <div className="mhc-divider" style={{ marginBottom:'8px' }} />
          <div className="mhc-section-sub">Explore Dante&apos;s three realms and find your creative home</div>

          <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:'2px', background:'#111', animation:'mhc-fadeInOut 7s ease-in-out infinite', maxWidth:'1100px', margin:'0 auto' }}>
            {[
              { name:'INFERNO', img:'/images/img1.webp', desc:'Realm of passion and raw creation', tags:['Dark Mode','Fire FX'], realm:'INFERNO' as Realm },
              { name:'PURGATORIO', img:'/images/img10.webp', desc:'Realm of transformation and growth', tags:['Gradient','Mist FX'], realm:'PURGATORIO' as Realm },
              { name:'PARADISO', img:'/images/img17.webp', desc:'Realm of divine light and harmony', tags:['Light Mode','Ray FX'], realm:'PARADISO' as Realm },
            ].map((r) => (
              <Link
                key={r.name}
                href="/gallery"
                onClick={() => setSelectedRealm(r.realm)}
                className={`mhc-realm-card ${selectedRealm === r.realm ? 'mhc-realm-card-selected' : ''}`}
              >
                <div style={{ aspectRatio:'3/4', position:'relative' }}>
                  <Image
                    src={r.img}
                    alt={r.name}
                    fill
                    className="object-cover"
                    style={{ filter:'brightness(0.35)', transition:'filter .4s' }}
                    sizes="(max-width:768px) 100vw, 33vw"
                  />
                  <div className="mhc-realm-overlay" />
                  <div style={{ position:'absolute', bottom:0, left:0, right:0, padding:'24px 20px' }}>
                    <h3
                      className="mhc-font-display"
                      style={{ fontSize:'22px', color:'#fff', marginBottom:'6px', letterSpacing:'3px' }}
                    >
                      {r.name}
                    </h3>
                    <p style={{ fontSize:'11px', color:'#666', marginBottom:'12px', lineHeight:1.6 }}>{r.desc}</p>
                    <div style={{ display:'flex', gap:'6px', flexWrap:'wrap' }}>
                      {r.tags.map(tag => (
                        <span key={tag} className="mhc-realm-label" style={{ color:'#c9a84c' }}>{tag}</span>
                      ))}
                    </div>
                  </div>
                </div>
              </Link>
            ))}
          </div>

          {/* CTA row */}
          <div style={{ display:'flex', gap:'16px', justifyContent:'center', flexWrap:'wrap', marginTop:'40px' }}>
            <Link href="/register" className="mhc-hero-btn-primary">Start Creating</Link>
            <Link href="/login" className="mhc-hero-btn-secondary">Sign In</Link>
            <Link href="/browse" style={{ fontSize:'11px', color:'#444', letterSpacing:'2px', textTransform:'uppercase', textDecoration:'none', padding:'12px 0', transition:'color .2s', fontFamily:'Cinzel,serif' }}
              onMouseOver={e=>(e.currentTarget.style.color='#888')}
              onMouseOut={e=>(e.currentTarget.style.color='#444')}
            >Browse Content</Link>
          </div>
        </section>

        {/* ── FEATURED ARTISTS ── */}
        <section style={{ padding:'20px 0 80px', position:'relative' }}>
          <div
            style={{
              position:'absolute', inset:0, pointerEvents:'none',
              backgroundImage:"url('/images/img7.webp')",
              backgroundSize:'cover', backgroundPosition:'center',
              opacity:.12
            }}
          />
          <div style={{ position:'relative', zIndex:1 }}>
            <div className="mhc-section-eyebrow">Discovery</div>
            <div className="mhc-section-title">Featured Artists</div>
            <div className="mhc-divider" style={{ marginBottom:'8px' }} />
            <div className="mhc-section-sub">Discover creators across the three realms</div>

            <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:'2px', background:'#111', animation:'mhc-fadeInOut 7s ease-in-out infinite' }}>
              {(artists || []).map((artist) => {
                const realmType = (artist.theme || 'INFERNO').toLowerCase() as 'inferno' | 'purgatorio' | 'paradiso'
                return (
                  <div key={artist.id} className={`mhc-artist-card mhc-card-${realmType}`}>
                    <div style={{ marginBottom:'16px' }}>
                      <div className="mhc-artist-name">{artist.name}</div>
                      <span className={`mhc-badge mhc-badge-${realmType}`}>{realmType}</span>
                    </div>
                    {artist.bio && <p style={{ fontSize:'13px', color:'#888', lineHeight:1.6, marginBottom:'16px' }}>{artist.bio}</p>}
                    <Link href={`/artist/${artist.slug}`} className={`mhc-btn-follow mhc-btn-follow-${realmType}`} style={{ display:'block', textAlign:'center', textDecoration:'none' }}>View profile</Link>
                  </div>
                )
              })}
              {artists && artists.length === 0 && (
                <div style={{ gridColumn:'1 / -1', padding:'40px 20px', textAlign:'center', color:'#666', background:'#000' }}>
                  Featured artists will appear here soon.
                </div>
              )}
            </div>

            <div style={{ textAlign:'center', marginTop:'32px' }}>
              <Link href="/artists" style={{ fontSize:'11px', color:'#c9a84c', letterSpacing:'3px', textTransform:'uppercase', textDecoration:'none', fontFamily:'Cinzel,serif' }}>
                Discover More Artists →
              </Link>
            </div>
          </div>
        </section>

        {/* ── WHY ARTISTS ARE MOVING HERE ── */}
        <section style={{ padding:'20px 0 60px' }}>
          <div className="mhc-section-eyebrow">Built By Artists, For Artists</div>
          <div className="mhc-section-title">Why Artists Are Moving Here</div>
          <div className="mhc-divider" style={{ marginBottom:'24px' }} />
          <p style={{ textAlign:'center', color:'#888', maxWidth:'640px', margin:'0 auto 40px', lineHeight:1.7, fontSize:'15px' }}>
            Demonetized, buried, or paid in pennies somewhere else? Here is what is different, in plain words.
          </p>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(260px, 1fr))', gap:'2px', background:'#111', maxWidth:'1000px', margin:'0 auto' }}>
            {[
              { title:'You keep most of it', body:'Artists keep at least 70% of every payment: 80% on most sales, 90% on most tips, 85% on most monthly support. The split is shown on every button before anyone pays.' },
              { title:'AI music, honestly labeled', body:'Human, hybrid and AI-assisted work all have a home when it is labeled for how it was made. Fully AI tracks have monthly limits and stay out of licensing.' },
              { title:'A person approves every payout', body:'Nothing is paid out automatically. Earnings are held 14 days, a person approves each payout, and bigger amounts get a second look.' },
              { title:'No automatic bans', body:'Reports are read by a person. A pile of reports never removes a track by itself, and every decision has a reason on record and a way to appeal.' },
              { title:'Your music stays yours', body:'You keep 100% of your masters and your writer\u2019s share. Your own registrations stay your business.' },
              { title:'Independent and built to last', body:'No ads and no paywall for listeners. The site is run so it stays up and independent, whatever happens elsewhere.' },
            ].map((c) => (
              <div key={c.title} className="mhc-sub-card" style={{ textAlign:'left' }}>
                <div className="mhc-sub-tier" style={{ color:'#c9a84c' }}>{c.title}</div>
                <p style={{ marginTop:'12px', color:'#999', fontSize:'14px', lineHeight:1.7 }}>{c.body}</p>
              </div>
            ))}
          </div>
          <p style={{ textAlign:'center', marginTop:'28px', fontSize:'13px' }}>
            <Link href="/apply" style={{ color:'#c9a84c' }}>Apply to join</Link>
            <span style={{ color:'#555' }}> · </span>
            <Link href="/charter" style={{ color:'#888' }}>Read the Charter</Link>
          </p>
        </section>

        {/* ── WAYS TO SUPPORT ── */}
        <section style={{ padding:'20px 0 80px' }}>
          <div className="mhc-section-eyebrow">No Paywall</div>
          <div className="mhc-section-title">Ways to Support Artists</div>
          <div className="mhc-divider" style={{ marginBottom:'48px' }} />

          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit, minmax(220px, 1fr))', gap:'2px', background:'#111', maxWidth:'900px', margin:'0 auto' }}>
            {[
              { tier:'Stream', color:'#888', price:'Free', note:'Every track, for everyone', features:['No plan to buy','No ads','Labeled for how it was made'] },
              { tier:'Buy', color:'#c0392b', price:'From $2.49', note:'Tracks and albums', features:['Artists set their own prices','Download what you buy','Artists keep 80% on most sales'] },
              { tier:'Tip', color:'#c9a84c', price:'From $5', note:'One time', features:['Straight to the artist','Artists keep 90% on most tips'] },
              { tier:'Support', color:'#c9a84c', price:'$5 · $10 · $20', note:'Monthly, stop any time', features:['Back an artist you love','Artists keep 85% on most plans','Cancel on My Support'] },
            ].map((s) => (
              <div key={s.tier} className="mhc-sub-card">
                <div className="mhc-sub-tier" style={{ color: s.color }}>{s.tier}</div>
                <div className="mhc-sub-price" style={{ fontSize:'22px' }}>{s.price}</div>
                <div className="mhc-sub-period">{s.note}</div>
                <div style={{ marginTop:'16px' }}>
                  {s.features.map(f => (
                    <div key={f} className="mhc-sub-feature">
                      <span className="mhc-sub-check">✓</span>
                      <span>{f}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
          <p style={{ textAlign:'center', marginTop:'24px', fontSize:'12px', color:'#555' }}>
            <Link href="/fees" style={{ color:'#c9a84c' }}>How payments are split</Link>
          </p>
        </section>

        {/* ── LICENSING ── */}
        <LicensingPricing />
      </div>
    </main>
  )
}
