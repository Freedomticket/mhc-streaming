'use client'

import { Suspense, useEffect, useState } from 'react'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { api } from '@/src/lib/api'
import { PageCard } from '../components/PageCard'

function Confirm() {
  const token = useSearchParams().get('token') || ''
  const [state, setState] = useState<'working' | 'ok' | 'bad'>(token ? 'working' : 'bad')

  useEffect(() => {
    if (!token) return
    api.post('/api/auth/verify-email/confirm', { token }).then(() => setState('ok')).catch(() => setState('bad'))
  }, [token])

  if (state === 'working') return <PageCard title="Confirming…"><p className="text-gray-300 text-center">One moment.</p></PageCard>
  if (state === 'ok') return <PageCard title="Email confirmed"><div className="text-center"><Link href="/dashboard" className="btn-inferno inline-block">Go to dashboard</Link></div></PageCard>
  return <PageCard title="Link invalid or expired"><p className="text-gray-300 text-center">Sign in and request a new confirmation email from your settings.</p></PageCard>
}

export default function VerifyEmailPage() {
  return <Suspense fallback={null}><Confirm /></Suspense>
}
