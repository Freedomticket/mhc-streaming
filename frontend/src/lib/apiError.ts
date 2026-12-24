/** The plain-words reason from a failed API call. Some endpoints answer { error: "text" }, others { error: { message } }. */
export function apiErrorText(err: any, fallback = 'Something went wrong. Please try again.'): string {
  if (!err?.response) return 'Cannot reach the server. Please check your connection and try again.'
  const d = err.response.data
  if (typeof d?.error === 'string') return d.error
  if (d?.error?.message) return d.error.message
  if (d?.message) return d.message
  return fallback
}
