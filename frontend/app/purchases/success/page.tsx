'use client'

import Link from 'next/link'
import { PageCard } from '../../components/PageCard'

export default function Page() {
  return (
    <PageCard title="Thank you">
      <p className="text-gray-300 mb-6 text-center">Your purchase is being confirmed. It appears in your library within a few seconds, ready to download.</p>
      <div className="text-center"><Link href="/library" className="btn-inferno inline-block">Open my library</Link></div>
    </PageCard>
  )
}
