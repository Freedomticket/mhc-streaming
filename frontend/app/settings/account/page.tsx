'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { api } from '@/src/lib/api'
import { apiErrorText } from '@/src/lib/apiError'

const box: React.CSSProperties = { width: '100%', padding: '12px', background: '#111', color: '#e8e0d0', border: '1px solid #333', borderRadius: 8, fontSize: 16 }
const label: React.CSSProperties = { display: 'block', fontSize: 14, color: '#bbb', margin: '18px 0 6px' }
const card: React.CSSProperties = { border: '1px solid #2a2a2a', borderRadius: 12, padding: 22, marginTop: 26, background: '#0a0a0a' }

function passwordProblem(p: string): string | null {
  if (p.length < 12) return 'The new password must be at least 12 characters.'
  if (p.length > 128) return 'The new password must be 128 characters or fewer.'
  if (!/[A-Z]/.test(p)) return 'The new password needs at least one capital letter.'
  if (!/[a-z]/.test(p)) return 'The new password needs at least one lowercase letter.'
  if (!/[0-9]/.test(p)) return 'The new password needs at least one number.'
  if (!/[^A-Za-z0-9]/.test(p)) return 'The new password needs at least one symbol, like ! or ?.'
  return null
}

export default function AccountSettingsPage() {
  const router = useRouter()
  const [ready, setReady] = useState(false)
  const [email, setEmail] = useState('')
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [pwMsg, setPwMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [mailBusy, setMailBusy] = useState(false)
  const [mailMsg, setMailMsg] = useState<{ ok: boolean; text: string } | null>(null)

  useEffect(() => {
    let live = true
    ;(async () => {
      try {
        const r = await api.get('/api/auth/me')
        if (!live) return
        setEmail(r.data.data.email || '')
        setReady(true)
      } catch {
        router.push('/login?redirect=/settings/account')
      }
    })()
    return () => { live = false }
  }, [router])

  const changePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (busy) return
    setPwMsg(null)
    if (!current) return setPwMsg({ ok: false, text: 'Enter your current password.' })
    const problem = passwordProblem(next)
    if (problem) return setPwMsg({ ok: false, text: problem })
    if (next !== again) return setPwMsg({ ok: false, text: 'The two new passwords do not match.' })
    setBusy(true)
    try {
      await api.post('/api/auth/change-password', { currentPassword: current, newPassword: next })
      setCurrent(''); setNext(''); setAgain('')
      setPwMsg({ ok: true, text: 'Your password is changed.' })
    } catch (err: any) {
      setPwMsg({ ok: false, text: apiErrorText(err, 'Could not change the password.') })
    } finally {
      setBusy(false)
    }
  }

  const sendVerify = async () => {
    if (mailBusy) return
    setMailMsg(null)
    setMailBusy(true)
    try {
      const { data } = await api.post('/api/auth/verify-email/send', {})
      setMailMsg({ ok: true, text: data?.alreadyVerified ? 'Your email is already confirmed.' : 'We sent a confirmation link to your email. It is good for 24 hours.' })
    } catch (err: any) {
      const code = err?.response?.data?.code
      setMailMsg({ ok: false, text: code === 'MAIL_NOT_CONFIGURED' ? 'Email sending is not turned on yet. Nothing is wrong with your account.' : apiErrorText(err, 'Could not send the email.') })
    } finally {
      setMailBusy(false)
    }
  }

  if (!ready) return <main style={{ minHeight: '100vh', background: '#000', color: '#777', padding: '80px 16px', textAlign: 'center' }}>Loading...</main>

  const note = (m: { ok: boolean; text: string } | null) => m && (
    <p role="status" style={{ marginTop: 16, padding: '10px 14px', borderRadius: 8, border: `1px solid ${m.ok ? '#2f7d4f' : '#a33'}`, background: m.ok ? '#0f2418' : '#2a1010', color: m.ok ? '#9fe0b4' : '#f0b0b0' }}>{m.text}</p>
  )
  const btn: React.CSSProperties = { marginTop: 20, padding: '12px 22px', background: '#c9a24a', color: '#000', border: 0, borderRadius: 8, fontWeight: 700, fontSize: 16, cursor: 'pointer' }

  return (
    <main style={{ minHeight: '100vh', background: '#000', color: '#e8e0d0', padding: '48px 16px' }}>
      <div style={{ maxWidth: 560, margin: '0 auto' }}>
        <p style={{ marginBottom: 20 }}><Link href="/settings" style={{ color: '#c9a24a' }}>&larr; Settings</Link></p>
        <h1 style={{ fontSize: 30, marginBottom: 6 }}>Account</h1>

        <section style={card}>
          <h2 style={{ fontSize: 20, marginBottom: 8 }}>Your email</h2>
          <p style={{ color: '#e8e0d0', marginBottom: 4 }}>{email}</p>
          <p style={{ color: '#999', fontSize: 14 }}>To change the email on your account, write to us from this address and we will help you.</p>
          <button type="button" onClick={sendVerify} disabled={mailBusy} style={btn}>{mailBusy ? 'Sending...' : 'Send me a confirmation email'}</button>
          {note(mailMsg)}
        </section>

        <section style={card}>
          <h2 style={{ fontSize: 20, marginBottom: 4 }}>Change your password</h2>
          <form onSubmit={changePassword}>
            <label htmlFor="cur" style={label}>Current password</label>
            <input id="cur" style={box} type={show ? 'text' : 'password'} value={current} onChange={(e) => setCurrent(e.target.value)} disabled={busy} autoComplete="current-password" />
            <label htmlFor="new" style={label}>New password</label>
            <input id="new" style={box} type={show ? 'text' : 'password'} value={next} onChange={(e) => setNext(e.target.value)} disabled={busy} autoComplete="new-password" />
            <p style={{ color: '#888', fontSize: 13, marginTop: 6 }}>At least 12 characters, with a capital letter, a lowercase letter, a number and a symbol.</p>
            <label htmlFor="again" style={label}>New password again</label>
            <input id="again" style={box} type={show ? 'text' : 'password'} value={again} onChange={(e) => setAgain(e.target.value)} disabled={busy} autoComplete="new-password" />
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, color: '#bbb', fontSize: 14 }}>
              <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} /> Show passwords
            </label>
            {note(pwMsg)}
            <button type="submit" disabled={busy} style={btn}>{busy ? 'Saving...' : 'Change password'}</button>
          </form>
        </section>
      </div>
    </main>
  )
}
