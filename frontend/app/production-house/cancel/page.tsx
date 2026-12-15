'use client'

import Link from 'next/link'
import { PageCard } from '../../components/PageCard'

export default function Page() {
  return (
    <PageCard title="Checkout cancelled">
      <p className="text-gray-300 mb-6 text-center">No charge was made. You can pick a plan again any time.</p>
      <div className="text-center"><Link href="/" className="btn-inferno inline-block">Back to plans</Link></div>
    </PageCard>
  )
}
