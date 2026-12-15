'use client'

import Link from 'next/link'
import { PageCard } from '../../components/PageCard'

export default function Page() {
  return (
    <PageCard title="Welcome aboard">
      <p className="text-gray-300 mb-6 text-center">Your production house subscription is being activated. This takes a few seconds after payment.</p>
      <div className="text-center"><Link href="/library" className="btn-inferno inline-block">Open the library</Link></div>
    </PageCard>
  )
}
