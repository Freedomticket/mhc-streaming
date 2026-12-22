// Sign-up checks that mirror the server's rules, so people are told exactly what to fix instead of "Validation failed".
export interface SignupFields { username: string; email: string; password: string; confirmPassword: string }

/** Phones add spaces and capitals. Clean the text fields the way the server expects them. */
export function cleanSignup<T extends { username: string; email: string }>(f: T): T {
  return { ...f, username: f.username.trim(), email: f.email.trim().toLowerCase() }
}

/** The first thing wrong with the form, in plain words, or null when it is fine. */
export function signupProblem(f: SignupFields): string | null {
  const c = cleanSignup(f)
  if (c.username.length < 3) return 'Username must be at least 3 characters.'
  if (c.username.length > 20) return 'Username must be 20 characters or fewer.'
  if (!/^[a-zA-Z0-9_-]+$/.test(c.username)) return 'Username can only use letters, numbers, underscores and hyphens, with no spaces.'
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) return 'Enter a valid email address.'
  const p = f.password
  if (p.length < 12) return 'Password must be at least 12 characters.'
  if (p.length > 128) return 'Password must be 128 characters or fewer.'
  if (!/[A-Z]/.test(p)) return 'Password needs at least one capital letter.'
  if (!/[a-z]/.test(p)) return 'Password needs at least one lowercase letter.'
  if (!/[0-9]/.test(p)) return 'Password needs at least one number.'
  if (!/[^A-Za-z0-9]/.test(p)) return 'Password needs at least one symbol, like ! or ?.'
  if (f.password !== f.confirmPassword) return 'The two passwords do not match.'
  return null
}

/** Turn a server error body into something a person can act on. Lists every rule that failed when the server says which. */
export function serverProblem(data: any): string | null {
  const err = data?.error ?? data
  const details = err?.details
  if (Array.isArray(details) && details.length > 0) {
    const msgs = details.map((d: any) => d?.message).filter(Boolean)
    if (msgs.length > 0) return [...new Set(msgs)].join(' ')
  }
  return err?.message || data?.message || null
}
