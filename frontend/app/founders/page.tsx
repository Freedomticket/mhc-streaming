'use client'

/**
 * Founding Artist Program — Application Page
 * Route: /founders
 *
 * 30 spots. Permanent 50% discount. Inferno or Paradiso.
 * POSTs to /api/v1/founders/apply on the auth-service.
 */

import { useState, useEffect } from 'react'
import Link from 'next/link'

type Realm = 'inferno' | 'paradiso'
type FormState = 'idle' | 'submitting' | 'success' | 'full' | 'duplicate' | 'error'

const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'https://mhc-auth-service.onrender.com'

export default function FoundersPage() {
  const [spots, setSpots] = useState<number | null>(null)
  const [realm, setRealm] = useState<Realm | null>(null)
  const [formState, setFormState] = useState<FormState>('idle')
  const [errorMsg, setErrorMsg] = useState('')
  const [applicationId, setApplicationId] = useState('')

  const [form, setForm] = useState({
    firstName: '',
    lastName: '',
    artistName: '',
    email: '',
    genre: '',
    links: '',
    why: '',
  })

  // Check spots on load
  useEffect(() => {
    fetch(`${API_BASE}/api/v1/founders/status`)
      .then(r => r.json())
      .then(d => {
        if (d.success) {
          setSpots(d.spotsRemaining)
          if (d.isFull) setFormState('full')
        }
      })
      .catch(() => setSpots(null))
  }, [])

  const field = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [key]: e.target.value }))

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!realm) return

    setFormState('submitting')
    setErrorMsg('')

    try {
      const res = await fetch(`${API_BASE}/api/v1/founders/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, realm }),
      })
      const data = await res.json()

      if (res.status === 201) {
        setApplicationId(data.applicationId)
        setFormState('success')
      } else if (data.code === 'SPOTS_FULL') {
        setFormState('full')
      } else if (data.code === 'DUPLICATE_EMAIL') {
        setFormState('duplicate')
        setErrorMsg(data.message || 'An application already exists for this email.')
      } else {
        setFormState('error')
        setErrorMsg(data.error || 'Something went wrong. Please try again.')
      }
    } catch {
      setFormState('error')
      setErrorMsg('Network error. Please check your connection and try again.')
    }
  }

  const realmColor = realm === 'inferno' ? '#c0392b' : realm === 'paradiso' ? '#c9a84c' : '#555'

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0' }}>
      <style jsx global>{`
        @import url('https://fonts.googleapis.com/css2?family=Cinzel:wght@400;600;700&family=EB+Garamond:ital,wght@0,400;0,500;1,400&display=swap');
        .fo-cinzel { font-family: 'Cinzel', serif; }
        .fo-garamond { font-family: 'EB Garamond', serif; }
        .fo-input {
          width: 100%; padding: 12px 16px;
          background: #080808; border: 1px solid #1a1a1a;
          color: #e8e0d0; font-size: 14px; font-family: 'EB Garamond', serif;
          outline: none; box-sizing: border-box; transition: border-color .2s;
        }
        .fo-input:focus { border-color: #c9a84c44; }
        .fo-input::placeholder { color: #2a2a2a; }
        .fo-label {
          font-family: 'Cinzel', serif; font-size: 9px;
          letter-spacing: 3px; text-transform: uppercase;
          color: #444; display: block; margin-bottom: 8px;
        }
        .fo-section {
          background: #080808; border: 1px solid #1a1a1a;
          padding: 28px; margin-bottom: 2px;
        }
        .fo-section-title {
          font-family: 'Cinzel', serif; font-size: 9px;
          letter-spacing: 4px; text-transform: uppercase;
          color: #c9a84c; margin-bottom: 20px;
        }
        .fo-realm-card {
          border: 1px solid #1a1a1a; padding: 24px 20px;
          cursor: pointer; transition: all .25s; flex: 1;
          background: #050505; text-align: center;
        }
        .fo-realm-card:hover { background: #0a0a0a; }
        .fo-btn {
          padding: 14px 32px; border: none;
          font-family: 'Cinzel', serif; font-size: 11px;
          letter-spacing: 3px; text-transform: uppercase;
          font-weight: 700; cursor: pointer; transition: opacity .2s;
        }
        .fo-btn:disabled { opacity: .4; cursor: not-allowed; }
        .fo-spot-bar {
          height: 2px; background: #111; overflow: hidden; margin-bottom: 8px;
        }
        .fo-spot-fill {
          height: 100%; transition: width .6s ease;
        }
      `}</style>

      <div style={{ maxWidth: '680px', margin: '0 auto', padding: '48px 24px' }}>

        {/* Header */}
        <div style={{ marginBottom: '48px', textAlign: 'center' }}>
          <Link href="/" style={{ fontFamily: 'Cinzel,serif', fontSize: '9px', letterSpacing: '3px', textTransform: 'uppercase', color: '#333', textDecoration: 'none', display: 'inline-block', marginBottom: '32px' }}>
            ← MHC Streaming
          </Link>

          {/* Logo mark */}
          <div style={{ marginBottom: '24px' }}>
            <div style={{ width: '1px', height: '48px', background: 'linear-gradient(to bottom,transparent,#c9a84c)', margin: '0 auto 16px' }} />
            <div style={{ width: '48px', height: '48px', border: '1px solid #c9a84c33', borderRadius: '50%', margin: '0 auto', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <span style={{ fontFamily: 'Cinzel,serif', fontSize: '18px', color: '#c9a84c' }}>∞</span>
            </div>
          </div>

          <h1 className="fo-cinzel" style={{ fontSize: 'clamp(24px,4vw,38px)', color: '#fff', letterSpacing: '4px', marginBottom: '12px', fontWeight: 400 }}>
            Founding Artists
          </h1>
          <div style={{ width: '48px', height: '1px', background: 'linear-gradient(to right,transparent,#c9a84c,transparent)', margin: '0 auto 16px' }} />
          <p className="fo-garamond" style={{ fontSize: '17px', color: '#888', maxWidth: '480px', margin: '0 auto', lineHeight: 1.7 }}>
            Thirty spots. Permanent 50% off every plan. Yours for life —{' '}
            <em>no matter what the platform becomes.</em>
          </p>
        </div>

        {/* Spots counter */}
        {spots !== null && (
          <div className="fo-section" style={{ marginBottom: '24px', textAlign: 'center' }}>
            <div className="fo-spot-bar">
              <div
                className="fo-spot-fill"
                style={{
                  width: `${((30 - spots) / 30) * 100}%`,
                  background: spots < 5 ? '#c0392b' : '#c9a84c',
                }}
              />
            </div>
            <div className="fo-cinzel" style={{ fontSize: '11px', letterSpacing: '3px', color: spots < 5 ? '#c0392b' : '#c9a84c' }}>
              {spots} of 30 spots remaining
            </div>
          </div>
        )}

        {/* SUCCESS */}
        {formState === 'success' && (
          <div className="fo-section" style={{ textAlign: 'center', borderColor: '#c9a84c33' }}>
            <div style={{ fontSize: '32px', marginBottom: '16px' }}>
              {realm === 'inferno' ? '🔥' : '✨'}
            </div>
            <div className="fo-cinzel" style={{ fontSize: '11px', letterSpacing: '3px', color: '#c9a84c', marginBottom: '12px' }}>
              Application Received
            </div>
            <p className="fo-garamond" style={{ fontSize: '16px', color: '#888', lineHeight: 1.7, marginBottom: '20px' }}>
              We'll review your application and be in touch within 3 business days.
              Keep making music — the realm is waiting.
            </p>
            {applicationId && (
              <div style={{ fontFamily: 'monospace', fontSize: '11px', color: '#333', marginBottom: '20px' }}>
                Application ID: {applicationId}
              </div>
            )}
            <Link href="/" style={{ fontFamily: 'Cinzel,serif', fontSize: '10px', letterSpacing: '2px', textTransform: 'uppercase', color: '#c9a84c', textDecoration: 'none' }}>
              Return Home →
            </Link>
          </div>
        )}

        {/* FULL */}
        {formState === 'full' && (
          <div className="fo-section" style={{ textAlign: 'center', borderColor: '#c0392b33' }}>
            <div className="fo-cinzel" style={{ fontSize: '11px', letterSpacing: '3px', color: '#c0392b', marginBottom: '12px' }}>
              Founding Cohort Complete
            </div>
            <p className="fo-garamond" style={{ fontSize: '16px', color: '#888', lineHeight: 1.7 }}>
              All 30 founding spots have been filled. Follow MHC Streaming for future opportunities —
              this is only the beginning.
            </p>
          </div>
        )}

        {/* DUPLICATE */}
        {formState === 'duplicate' && (
          <div className="fo-section" style={{ borderColor: '#c9a84c33' }}>
            <div className="fo-cinzel" style={{ fontSize: '11px', letterSpacing: '3px', color: '#c9a84c', marginBottom: '8px' }}>
              Application Found
            </div>
            <p className="fo-garamond" style={{ fontSize: '15px', color: '#888', lineHeight: 1.6 }}>{errorMsg}</p>
          </div>
        )}

        {/* FORM */}
        {(formState === 'idle' || formState === 'submitting' || formState === 'error') && (
          <form onSubmit={handleSubmit}>

            {formState === 'error' && (
              <div style={{ background: '#1a0500', border: '1px solid #c0392b44', color: '#c0392b', padding: '12px 16px', fontSize: '13px', marginBottom: '16px', fontFamily: 'EB Garamond, serif' }}>
                {errorMsg}
              </div>
            )}

            {/* Realm choice */}
            <div className="fo-section">
              <div className="fo-section-title">Choose Your Realm</div>
              <div style={{ display: 'flex', gap: '2px' }}>

                <div
                  className="fo-realm-card"
                  onClick={() => setRealm('inferno')}
                  style={{ borderColor: realm === 'inferno' ? '#c0392b88' : '#1a1a1a', background: realm === 'inferno' ? '#0d0303' : '#050505' }}
                >
                  <div style={{ fontSize: '28px', marginBottom: '12px' }}>🔥</div>
                  <div className="fo-cinzel" style={{ fontSize: '11px', letterSpacing: '3px', color: '#c0392b', marginBottom: '8px' }}>Inferno</div>
                  <p className="fo-garamond" style={{ fontSize: '13px', color: '#555', lineHeight: 1.6 }}>
                    Raw. Unfiltered. The realm of intensity, darkness, and unstoppable creative fire.
                  </p>
                </div>

                <div
                  className="fo-realm-card"
                  onClick={() => setRealm('paradiso')}
                  style={{ borderColor: realm === 'paradiso' ? '#c9a84c88' : '#1a1a1a', background: realm === 'paradiso' ? '#0d0a03' : '#050505' }}
                >
                  <div style={{ fontSize: '28px', marginBottom: '12px' }}>✨</div>
                  <div className="fo-cinzel" style={{ fontSize: '11px', letterSpacing: '3px', color: '#c9a84c', marginBottom: '8px' }}>Paradiso</div>
                  <p className="fo-garamond" style={{ fontSize: '13px', color: '#555', lineHeight: 1.6 }}>
                    Elevated. Transcendent. The realm of light, divine craft, and radiant vision.
                  </p>
                </div>

              </div>
              {!realm && (
                <p style={{ fontFamily: 'EB Garamond, serif', fontSize: '12px', color: '#c0392b', marginTop: '10px', fontStyle: 'italic' }}>
                  ⚠ Choose your realm to continue
                </p>
              )}
            </div>

            {/* Personal info */}
            <div className="fo-section">
              <div className="fo-section-title">About You</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '2px', marginBottom: '12px' }}>
                <div>
                  <label className="fo-label">First Name *</label>
                  <input className="fo-input" required value={form.firstName} onChange={field('firstName')} placeholder="First" disabled={formState === 'submitting'} />
                </div>
                <div>
                  <label className="fo-label">Last Name *</label>
                  <input className="fo-input" required value={form.lastName} onChange={field('lastName')} placeholder="Last" disabled={formState === 'submitting'} />
                </div>
              </div>
              <div style={{ marginBottom: '12px' }}>
                <label className="fo-label">Artist / Stage Name *</label>
                <input className="fo-input" required value={form.artistName} onChange={field('artistName')} placeholder="The name you perform under" disabled={formState === 'submitting'} />
              </div>
              <div style={{ marginBottom: '12px' }}>
                <label className="fo-label">Email *</label>
                <input className="fo-input" type="email" required value={form.email} onChange={field('email')} placeholder="yourname@domain.com" disabled={formState === 'submitting'} />
              </div>
              <div style={{ marginBottom: '12px' }}>
                <label className="fo-label">Primary Genre *</label>
                <input className="fo-input" required value={form.genre} onChange={field('genre')} placeholder="e.g. Dark Ambient, Hip-Hop, Jazz Fusion" disabled={formState === 'submitting'} />
              </div>
              <div>
                <label className="fo-label">Links (optional)</label>
                <input className="fo-input" value={form.links} onChange={field('links')} placeholder="Spotify, SoundCloud, YouTube, website..." disabled={formState === 'submitting'} />
              </div>
            </div>

            {/* Why */}
            <div className="fo-section">
              <div className="fo-section-title">Why MHC?</div>
              <label className="fo-label">Tell us what brought you here *</label>
              <textarea
                className="fo-input"
                required
                rows={5}
                value={form.why}
                onChange={field('why')}
                placeholder="What does building on a platform that takes the music industry back mean to you? What do you want to create here?"
                disabled={formState === 'submitting'}
                style={{ resize: 'vertical', minHeight: '120px' }}
              />
              <div style={{ fontFamily: 'Cinzel,serif', fontSize: '9px', letterSpacing: '1px', color: '#2a2a2a', marginTop: '4px' }}>{form.why.length} characters</div>
            </div>

            {/* Benefits reminder */}
            <div className="fo-section" style={{ borderColor: `${realmColor}22` }}>
              <div className="fo-section-title" style={{ color: realmColor }}>Founding Artist Benefits</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
                {[
                  ['50% off', 'Every plan, forever — not just a promo'],
                  ['Realm lock', 'Your chosen realm, yours permanently'],
                  ['Early access', 'Every feature before anyone else'],
                  ['Founder badge', 'Visible on your profile permanently'],
                  ['Direct line', 'Feedback channel to the founding team'],
                  ['Revenue share', 'First priority in artist payouts'],
                ].map(([title, desc]) => (
                  <div key={title} style={{ padding: '12px', border: `1px solid ${realmColor}22`, background: '#050505' }}>
                    <div className="fo-cinzel" style={{ fontSize: '9px', letterSpacing: '2px', color: realmColor, marginBottom: '4px' }}>{title}</div>
                    <div className="fo-garamond" style={{ fontSize: '12px', color: '#555' }}>{desc}</div>
                  </div>
                ))}
              </div>
            </div>

            {/* Submit */}
            <div style={{ display: 'flex', gap: '12px', marginTop: '4px' }}>
              <button
                type="submit"
                className="fo-btn"
                disabled={!realm || formState === 'submitting'}
                style={{
                  background: realm ? realmColor : '#1a1a1a',
                  color: realm === 'paradiso' ? '#000' : '#fff',
                }}
              >
                {formState === 'submitting'
                  ? 'Submitting...'
                  : realm
                  ? `Apply to ${realm === 'inferno' ? '🔥 Inferno' : '✨ Paradiso'}`
                  : 'Choose a Realm First'}
              </button>
              <Link
                href="/"
                style={{ fontFamily: 'Cinzel,serif', fontSize: '10px', letterSpacing: '2px', textTransform: 'uppercase', padding: '14px 24px', border: '1px solid #1a1a1a', color: '#444', textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
              >
                Cancel
              </Link>
            </div>

            <p className="fo-garamond" style={{ fontSize: '12px', color: '#2a2a2a', marginTop: '16px', lineHeight: 1.6 }}>
              Applications are reviewed within 3 business days. We'll reply to your email directly.
              Submitting does not guarantee a spot — approval is at our discretion.
            </p>

          </form>
        )}

      </div>
    </main>
  )
}
