'use client'

import Link from 'next/link'
import { PageCard } from '../../components/PageCard'

export default function Page() {
  return (
    <PageCard title="Thank you">
      <p className="text-gray-300 mb-6 text-center">Your support is being confirmed. It goes to the artist, and you can stop monthly support at any time from your library.</p>
      <div className="text-center"><Link href="/library" className="btn-inferno inline-block">Back to my library</Link></div>
    </PageCard>
  )
}
