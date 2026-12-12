export function formatMoney(value) {
  if (value === null || value === undefined || value === '') return '-'
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(Number(value))
}

export function formatDate(value) {
  if (!value) return '-'
  const d = new Date(value.length === 10 ? `${value}T00:00:00` : value)
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
}

export function daysUntil(dateStr, today = new Date()) {
  if (!dateStr) return null
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  const end = new Date(`${dateStr}T00:00:00`)
  return Math.round((end - start) / 86400000)
}
