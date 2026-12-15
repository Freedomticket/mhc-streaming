'use client'

import Link from 'next/link'
import { PageCard } from '../../components/PageCard'

export default function Page() {
  return (
    <PageCard title="Subscription started">
      <p className="text-gray-300 mb-6 text-center">Thank you. Your plan is being activated; it can take a few seconds to show up.</p>
      <div className="text-center"><Link href="/settings/subscription" className="btn-inferno inline-block">View my plan</Link></div>
    </PageCard>
  )
}
