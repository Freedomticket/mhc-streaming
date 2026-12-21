// Money helpers. People type dollars; the server only ever deals in whole cents.
export const dollarsText = (cents: number) => `$${(cents / 100).toFixed(2)}`

/** "123.45" or "$1,234.5" -> cents. Returns null for anything that is not a plain amount of money. */
export function parseDollarsToCents(input: string): number | null {
  let t = input.trim().replace(/^\$/, '')
  if (t.includes(',')) { if (!/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(t)) return null; t = t.replace(/,/g, '') }
  if (!/^\d{1,8}(\.\d{1,2})?$/.test(t)) return null
  const [whole, frac = ''] = t.split('.')
  return parseInt(whole, 10) * 100 + parseInt((frac + '00').slice(0, 2), 10)
}

/** The last `count` finished months as YYYY-MM, newest first. */
export function finishedMonths(count = 12, now = new Date()): string[] {
  const out: string[] = []
  for (let i = 1; i <= count; i++) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    out.push(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`)
  }
  return out
}

/** Finished months whose licensing money has been held long enough to share (month end + holdDays), newest first. */
export function shareableMonths(count = 12, now = new Date(), holdDays = 30): string[] {
  return finishedMonths(count + 2, now).filter((m) => {
    const [y, mo] = m.split('-').map(Number)
    const end = Date.UTC(y, mo, 1)
    return now.getTime() >= end + holdDays * 24 * 60 * 60 * 1000
  }).slice(0, count)
}
