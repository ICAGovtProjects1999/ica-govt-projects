// Daily operations of a running batch: attendance, live-camera photos and video, assessment, certification.
export const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
export const MEDIA_KINDS = [
  { kind: 'entry', label: 'Entry photo', video: false },
  { kind: 'first_half', label: 'First half photo', video: false },
  { kind: 'second_half', label: 'Second half photo', video: false },
  { kind: 'exit', label: 'Exit photo', video: false },
  { kind: 'video', label: 'Training video', video: true },
]
export const MAX_VIDEO_SECONDS = 180
export const OUTSIDE_NOTE = 'More than 200 m from the centre'

// every date from start to min(today, end), newest first
export function batchDays(start, end) {
  const out = []
  const last = end < todayIST() ? end : todayIST()
  for (let d = new Date(`${start}T00:00:00Z`); d.toISOString().slice(0, 10) <= last; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10))
  return out.reverse()
}
export const safeName = (n) => n.replace(/[^\w.\- ]+/g, '_')
export async function openBatchFile(db, path) {
  const { data, error } = await db.storage.from('batch-media').createSignedUrl(path, 120)
  if (error) throw error
  window.open(data.signedUrl, '_blank', 'noopener')
}
