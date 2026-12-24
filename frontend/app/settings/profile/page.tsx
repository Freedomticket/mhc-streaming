'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { api } from '@/src/lib/api'
import { apiErrorText } from '@/src/lib/apiError'

const box: React.CSSProperties = { width: '100%', padding: '12px', background: '#111', color: '#e8e0d0', border: '1px solid #333', borderRadius: 8, fontSize: 16 }
const label: React.CSSProperties = { display: 'block', fontSize: 14, color: '#bbb', margin: '18px 0 6px' }

export default function ProfileSettingsPage() {
  const router = useRouter()
  const [ready, setReady] = useState(false)
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [bio, setBio] = useState('')
  const [avatar, setAvatar] = useState('')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const r = await api.get('/api/auth/me')
        if (!live) return
        const u = r.data.data
        setUsername(u.username || '')
        setDisplayName(u.displayName || '')
        setBio(u.bio || '')
        setAvatar(u.avatar || '')
        setReady(true)
      } catch {
        router.push('/login?redirect=/settings/profile')
      }
    })()
    return () => { live = false }
  }, [router])

  const save = async (e: React.FormEvent) => {
    e.preventDefault()
    if (saving) return
    setMsg(null)
    setSaving(true)
    try {
      const { data } = await api.patch('/api/auth/profile', { displayName, bio, avatar: avatar.trim() })
      try {
        const old = JSON.parse(localStorage.getItem('user') || '{}')
        localStorage.setItem('user', JSON.stringify({ ...old, ...data.data }))
      } catch {}
      setMsg({ ok: true, text: 'Saved.' })
    } catch (err: any) {
      setMsg({ ok: false, text: apiErrorText(err, 'Could not save your profile.') })
    } finally {
      setSaving(false)
    }
  }

  if (!ready) return <main style={{ minHeight: '100vh', background: '#000', color: '#777', padding: '80px 16px', textAlign: 'center' }}>Loading...</main>

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: 560, margin: '0 auto' }}>
        <p style={{ marginBottom: 20 }}><Link href="/settings" style={{ color: '#c9a24a' }}>&larr; Settings</Link></p>
        <h1 style={{ fontSize: 30, marginBottom: 6 }}>Profile</h1>
        <p style={{ color: '#999', marginBottom: 8 }}>Username: <strong style={{ color: '#e8e0d0' }}>{username}</strong> (usernames cannot be changed)</p>
        <form onSubmit={save}>
          <label htmlFor="dn" style={label}>Display name</label>
          <input id="dn" style={box} value={displayName} maxLength={50} onChange={(e) => setDisplayName(e.target.value)} disabled={saving} />
          <label htmlFor="bio" style={label}>About you (up to 500 characters)</label>
          <textarea id="bio" style={{ ...box, minHeight: 110 }} value={bio} maxLength={500} onChange={(e) => setBio(e.target.value)} disabled={saving} />
          <label htmlFor="av" style={label}>Picture link (a web address starting with https://)</label>
          <input id="av" style={box} value={avatar} placeholder="https://" onChange={(e) => setAvatar(e.target.value)} disabled={saving} />
          {msg && (
            <p role="status" style={{ marginTop: 16, padding: '10px 14px', borderRadius: 8, border: `1px solid ${msg.ok ? '#2f7d4f' : '#a33'}`, background: msg.ok ? '#0f2418' : '#2a1010', color: msg.ok ? '#9fe0b4' : '#f0b0b0' }}>{msg.text}</p>
          )}
          <button type="submit" disabled={saving} style={{ marginTop: 22, padding: '12px 22px', background: '#c9a24a', color: '#000', border: 0, borderRadius: 8, fontWeight: 700, fontSize: 16, cursor: 'pointer' }}>
            {saving ? 'Saving...' : 'Save profile'}
          </button>
        </form>
      </div>
    </main>
  )
}
