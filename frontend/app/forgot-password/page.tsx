'use client'

import { useState } from 'react'
import Link from 'next/link'
import { api } from '@/src/lib/api'
import { PageCard } from '../components/PageCard'

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await api.post('/api/auth/forgot-password', { email })
      setSubmitted(true)
    } catch (err: any) {
      setError(err?.response?.status === 429 ? 'Too many requests. Try again in an hour.' : 'Something went wrong. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  if (submitted) {
    return (
      <PageCard title="Check Your Email">
        <p className="text-gray-300 mb-6 text-center">
          If an account exists for <span className="text-paradiso-gold">{email}</span>, a reset link is on its way. It works once and expires in 1 hour.
        </p>
        <div className="text-center"><Link href="/login" className="btn-inferno inline-block">Back to Sign In</Link></div>
      </PageCard>
    )
  }

  return (
    <PageCard title="Reset your password">
      <form onSubmit={handleSubmit} className="space-y-6">
        <p className="text-gray-300 text-sm">Enter your email address and we will send you a link to reset your password.</p>
        <div>
          <label htmlFor="email" className="block text-sm font-medium text-gray-300 mb-2">Email Address</label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="input-inferno" placeholder="you@example.com" />
        </div>
        {error && <p className="text-red-400 text-sm">{error}</p>}
        <button type="submit" disabled={busy} className="w-full btn-inferno">{busy ? 'Sending…' : 'Send Reset Link'}</button>
        <div className="text-center"><Link href="/login" className="text-sm text-gray-400 hover:text-white">Remember your password? Sign in</Link></div>
      </form>
    </PageCard>
  )
}
