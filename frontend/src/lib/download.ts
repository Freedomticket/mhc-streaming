import { api } from './api'

/** Download a purchased (or own) track. The file needs the login token, so it is fetched as a blob. */
export async function downloadTrack(trackId: string, title: string): Promise<void> {
  const res = await api.get(`/api/media/download/${trackId}`, { responseType: 'blob' })
  const blob = res.data as Blob
  const type = blob.type || 'audio/mpeg'
  const ext = type.includes('wav') ? '.wav' : type.includes('flac') ? '.flac' : type.includes('mp4') || type.includes('m4a') ? '.m4a' : '.mp3'
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = title.replace(/[^A-Za-z0-9 ._-]/g, '').trim().slice(0, 80) + ext
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

/** Production-house plan download. The server checks the plan, the monthly allowance and the daily limit. */
export async function licensedDownloadTrack(trackId: string, title: string): Promise<void> {
  const res = await api.get(`/api/media/licensed-download/${trackId}`, { responseType: 'blob' })
  const blob = res.data as Blob
  const type = blob.type || 'audio/mpeg'
  const ext = type.includes('wav') ? '.wav' : type.includes('flac') ? '.flac' : type.includes('mp4') || type.includes('m4a') ? '.m4a' : '.mp3'
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = title.replace(/[^A-Za-z0-9 ._-]/g, '').trim().slice(0, 80) + ext
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}
