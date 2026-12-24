'use client'

import { Suspense, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { api } from '@/src/lib/api'
import { apiErrorText } from '@/src/lib/apiError'
import { PageCard } from '../components/PageCard'

function ResetForm() {
  const token = useSearchParams().get('token') || ''
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  if (!token) {
    return <PageCard title="Link missing"><p className="text-gray-300 text-center">Open the link from your email, or <Link href="/forgot-password" className="text-paradiso-gold">ask for a new one</Link>.</p></PageCard>
  }
  if (done) {
    return <PageCard title="Password changed"><p className="text-gray-300 mb-6 text-center">You can sign in with your new password now.</p><div className="text-center"><Link href="/login" className="btn-inferno inline-block">Sign In</Link></div></PageCard>
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError('')
    if (password !== confirm) { setError('The two passwords do not match.'); return }
    setBusy(true)
    try {
      await api.post('/api/auth/reset-password', { token, password })
      setDone(true)
    } catch (err: any) {
      setError(apiErrorText(err, 'Could not reset the password.'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <PageCard title="Choose a new password">
      <form onSubmit={submit} className="space-y-5">
        <div>
          <label htmlFor="pw" className="block text-sm text-gray-300 mb-2">New password</label>
          <input id="pw" type="password" required minLength={12} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="input-inferno" />
          <p className="text-xs text-gray-500 mt-1">At least 12 characters with upper and lower case letters and a number.</p>
        </div>
        <div>
          <label htmlFor="pw2" className="block text-sm text-gray-300 mb-2">Confirm password</label>
          <input id="pw2" type="password" required autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="input-inferno" />
        </div>
        {error && <p className="text-red-400 text-sm">{error}</p>}
        <button type="submit" disabled={busy} className="w-full btn-inferno">{busy ? 'Saving…' : 'Change Password'}</button>
      </form>
    </PageCard>
  )
}

export default function ResetPasswordPage() {
  return <Suspense fallback={null}><ResetForm /></Suspense>
}
