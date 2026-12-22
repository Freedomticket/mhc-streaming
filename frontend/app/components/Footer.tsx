import Link from 'next/link'

export default function Footer() {
  const year = new Date().getFullYear()

  return (
    <footer className="border-t border-inferno-border bg-black mt-auto">
      <div className="container mx-auto px-4 py-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 mb-8">
          {/* Brand */}
          <div>
            <div className="text-xl font-display font-bold mb-3">
              <span className="text-white">MHC</span>
              <span className="text-paradiso-gold">•</span>
              <span className="text-purgatorio-mist">STREAMING</span>
            </div>
            <p className="text-xs text-gray-600 leading-relaxed">
              Human-sparked. Sovereign-protected.<br />
              Built by artists, for artists.
            </p>
          </div>

          {/* Links */}
          <div>
            <h4 className="text-xs font-display uppercase tracking-widest text-gray-500 mb-3">Platform</h4>
            <div className="space-y-2">
              <Link href="/browse" className="block text-sm text-gray-500 hover:text-white transition-colors">Browse</Link>
              <Link href="/charter" className="block text-sm text-gray-500 hover:text-white transition-colors">Charter</Link>
              <Link href="/supervisors" className="block text-sm text-gray-500 hover:text-white transition-colors">Supervisors</Link>
              <Link href="/registering-your-work" className="block text-sm text-gray-500 hover:text-white transition-colors">Registering your work</Link>
            </div>
          </div>

          {/* Legal */}
          <div>
            <h4 className="text-xs font-display uppercase tracking-widest text-gray-500 mb-3">Legal</h4>
            <div className="space-y-2">
              <Link href="/terms" className="block text-sm text-gray-500 hover:text-white transition-colors">Terms of Service</Link>
              <Link href="/privacy" className="block text-sm text-gray-500 hover:text-white transition-colors">Privacy Policy</Link>
              <a href="mailto:dmca@mhclicensing.com" className="block text-sm text-gray-500 hover:text-white transition-colors">DMCA</a>
              <a href="mailto:support@mhclicensing.com" className="block text-sm text-gray-500 hover:text-white transition-colors">Support</a>
            </div>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="border-t border-inferno-border pt-6 flex flex-col md:flex-row items-center justify-between gap-3">
          <p className="text-xs text-gray-600 text-center md:text-left">
            © {year} <span className="text-gray-500">MHC Streaming</span> · <span className="text-gray-500">Sovereign Sound Vault Publishing LLC</span> · All Rights Reserved
          </p>
          <p className="text-xs text-gray-700 text-center md:text-right">
            1812 W Burbank Blvd #433, Burbank, CA 91506 ·{' '}
            <a href="mailto:info@mhclicensing.com" className="hover:text-gray-500 transition-colors">info@mhclicensing.com</a>
          </p>
        </div>
      </div>
    </footer>
  )
}
