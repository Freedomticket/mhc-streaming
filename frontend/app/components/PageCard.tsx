'use client'

import Link from 'next/link'

// Small shared shell for single-message pages (success, cancel, errors, forms).
export function PageCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-gradient-to-b from-black to-inferno-charcoal flex items-center justify-center px-4">
      <div className="max-w-md w-full card-inferno">
        <h1 className="text-2xl font-display font-bold text-white mb-4 text-center">{title}</h1>
        {children}
        <div className="mt-6 text-center">
          <Link href="/" className="text-purgatorio-mist hover:text-white transition-colors text-sm">← Back to home</Link>
        </div>
      </div>
    </div>
  )
}
