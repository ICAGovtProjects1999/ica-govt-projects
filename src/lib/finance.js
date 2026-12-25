// Retainership agreements, rent agreements, payment requests and the centre security deposit (migration 028).
import { db } from './supabase'

export const MAX_MB = 10
export const PAY_KIND = { trainer_retainer: 'Trainer retainer', rent: 'Rent', landlord_deposit: 'Landlord security deposit', landlord_advance: 'Landlord advance rent' }
export const PAY_STATUS = {
  requested: { label: 'Waiting for AVP approval', cls: 'requested' },
  approved: { label: 'Waiting for Accounts', cls: 'amber' },
  verified: { label: 'Waiting for Payment team', cls: 'amber' },
  paid: { label: 'Paid', cls: 'paid' },
  rejected: { label: 'Rejected', cls: 'red' },
  cancelled: { label: 'Cancelled', cls: 'cancelled' },
}
export const AGR_STATUS = {
  draft: { label: 'Amount to be entered', cls: 'draft' },
  submitted: { label: 'Waiting for AVP approval', cls: 'requested' },
  approved: { label: 'Approved - signing pending', cls: 'amber' },
  signed: { label: 'Signed', cls: 'verified' },
  terminated: { label: 'Closed (trainer changed)', cls: 'cancelled' },
}
export const RENT_STATUS = { draft: { label: 'Draft - signing pending', cls: 'amber' }, signed: { label: 'Signed', cls: 'verified' }, terminated: { label: 'Closed', cls: 'cancelled' } }
export const DEPOSIT_STATUS = { recorded: { label: 'Waiting for Accounts', cls: 'requested' }, confirmed: { label: 'Confirmed', cls: 'verified' }, rejected: { label: 'Rejected', cls: 'red' } }
export const PAY_MODES = ['NEFT', 'RTGS', 'IMPS', 'UPI', 'Cheque', 'Cash', 'Other']

export const safeName = (n) => n.replace(/[^\w.\- ]+/g, '_')
export const num = (v) => (v === '' || v === null || v === undefined ? 0 : Number(v))

export function tdsSplit(gross, pct) {
  const g = num(gross)
  const tds = Math.round(g * num(pct)) / 100
  return { tds, net: Math.round((g - tds) * 100) / 100 }
}

// Balance of a centre: deposited (confirmed) - paid. "Available" also subtracts requests still on their way.
export function balanceOf(b) {
  const deposited = num(b?.deposited), paid = num(b?.paid), committed = num(b?.committed)
  return { deposited, paid, committed, balance: deposited - paid, available: deposited - paid - committed }
}

// Rent of the month the request is for: the monthly rent grows by the escalation percent after every 12 months of the agreement.
export function rentForMonth(a, monthIso) {
  if (!a || !monthIso) return 0
  const s = new Date(`${a.start_date}T00:00:00`), m = new Date(`${monthIso.slice(0, 7)}-01T00:00:00`)
  const months = (m.getFullYear() - s.getFullYear()) * 12 + (m.getMonth() - s.getMonth())
  const years = Math.max(0, Math.floor(months / 12))
  return Math.round(num(a.monthly_rent) * (1 + num(a.escalation_percent) / 100) ** years)
}

export function monthsOf(a) {
  const out = []
  const s = new Date(`${a.start_date}T00:00:00`), e = new Date(`${a.end_date}T00:00:00`)
  for (let d = new Date(s.getFullYear(), s.getMonth(), 1); d <= e; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`)
  }
  return out
}

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen']
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety']
function below1000(n) {
  const h = Math.floor(n / 100), r = n % 100
  const t = r < 20 ? ONES[r] : `${TENS[Math.floor(r / 10)]}${r % 10 ? ` ${ONES[r % 10]}` : ''}`
  return [h ? `${ONES[h]} Hundred` : '', t].filter(Boolean).join(' ')
}
export function rupeesInWords(value) {
  let n = Math.floor(num(value))
  if (n === 0) return 'Zero Rupees Only'
  const parts = []
  for (const [div, name] of [[10000000, 'Crore'], [100000, 'Lakh'], [1000, 'Thousand']]) {
    const q = Math.floor(n / div)
    if (q) parts.push(`${below1000(q)} ${name}`)
    n %= div
  }
  if (n) parts.push(below1000(n))
  return `Rupees ${parts.join(' ')} Only`
}

export async function uploadFinanceFile(tcId, folder, file) {
  if (file.size > MAX_MB * 1024 * 1024) return { error: `File is larger than ${MAX_MB} MB` }
  const path = `${tcId}/${folder}/${Date.now()}-${safeName(file.name)}`
  const { error } = await db.storage.from('finance-docs').upload(path, file, { upsert: false })
  return error ? { error: error.message } : { path }
}
export async function openFinanceFile(path) {
  const { data, error } = await db.storage.from('finance-docs').createSignedUrl(path, 60)
  if (error) return error.message
  window.open(data.signedUrl, '_blank', 'noopener')
  return null
}

export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url; a.download = fileName
  document.body.appendChild(a); a.click(); a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 2000)
}
