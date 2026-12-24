'use client'

import { useState, useEffect } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { api } from '@/src/lib/api'

export default function SettingsPage() {
  const router = useRouter()
  const [user, setUser] = useState<any>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const cachedUser = localStorage.getItem('user')
    if (cachedUser) {
      setUser(JSON.parse(cachedUser))
    }
    setLoading(false)
  }, [])

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-b from-black to-inferno-charcoal flex items-center justify-center">
        <div className="animate-pulse text-purgatorio-mist text-xl">Loading...</div>
      </div>
    )
  }

  if (!user) {
    router.push('/login')
    return null
  }

  return (
    <div className="min-h-screen bg-gradient-to-b from-black to-inferno-charcoal">
      {/* Navigation */}
      <nav className="border-b border-inferno-border">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between">
            <Link href="/" className="text-2xl font-display font-bold">
              <span className="text-white">MHC</span>{' '}
              <span className="text-red-600">STREAMING</span>
            </Link>
            <div className="flex items-center gap-4">
              <Link href="/dashboard" className="text-purgatorio-mist hover:text-white">
                Dashboard
              </Link>
              <Link href="/logout" className="text-red-600 hover:text-red-500">
                Logout
              </Link>
            </div>
          </div>
        </div>
      </nav>

      {/* Content */}
      <div className="container mx-auto px-4 py-8">
        <div className="max-w-4xl mx-auto">
          <h1 className="text-4xl font-display font-bold text-white mb-8">Settings</h1>

          {/* Settings Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Profile Settings */}
            <Link
              href="/settings/profile"
              className="card-inferno hover:scale-105 transition-all cursor-pointer"
            >
              <div className="text-4xl mb-4">👤</div>
              <h3 className="text-xl font-display font-bold text-white mb-2">Profile</h3>
              <p className="text-sm text-purgatorio-mist">
                Update your profile information and avatar
              </p>
            </Link>

            {/* Account Settings */}
            <Link
              href="/settings/account"
              className="card-inferno hover:scale-105 transition-all cursor-pointer"
            >
              <div className="text-4xl mb-4">🔐</div>
              <h3 className="text-xl font-display font-bold text-white mb-2">Account</h3>
              <p className="text-sm text-purgatorio-mist">
                Manage your email, password, and security
              </p>
            </Link>

            {/* Subscription Settings */}
            <Link
              href="/settings/subscription"
              className="card-inferno hover:scale-105 transition-all cursor-pointer"
            >
              <div className="text-4xl mb-4">💎</div>
              <h3 className="text-xl font-display font-bold text-white mb-2">Support and payments</h3>
              <p className="text-sm text-purgatorio-mist">
                Streaming is free. See what you support and how payments work.
              </p>
            </Link>

            {/* Privacy */}
            <Link
              href="/privacy"
              className="card-inferno hover:scale-105 transition-all cursor-pointer"
            >
              <div className="text-4xl mb-4">🔒</div>
              <h3 className="text-xl font-display font-bold text-white mb-2">Privacy policy</h3>
              <p className="text-sm text-purgatorio-mist">
                How we handle your information
              </p>
            </Link>

          </div>

          {/* Danger Zone */}
          <div className="mt-12 card-inferno border-2 border-red-600">
            <h3 className="text-xl font-display font-bold text-red-400 mb-4">Danger Zone</h3>
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-white font-semibold">Delete Account</p>
                  <p className="text-sm text-purgatorio-mist">
                    Write to us from the email on your account and we will delete it. This cannot be undone.
                  </p>
                </div>
                <a href="mailto:support@mhclicensing.com?subject=Delete%20my%20account" className="px-4 py-2 bg-red-600 text-white rounded hover:bg-red-700 transition-colors">Ask us to delete it</a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
