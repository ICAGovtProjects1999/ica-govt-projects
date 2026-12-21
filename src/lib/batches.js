// Batch status is worked out from the dates, never typed in. The only manual switch is Hold.
// Order of precedence: Hold, Placed, Certified, Assessed, Completed, Running, Not started.
export const BATCH_STATUS_STYLE = { Hold: 'red', Placed: 'ok', Certified: 'ok', Assessed: 'ok', Completed: '', Running: 'amber', 'Not started': '' }

export function batchStatus(b, today = new Date()) {
  const t = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  if (b.on_hold) return 'Hold'
  if (b.placement_submission_date && b.placement_submission_date <= t) return 'Placed'
  if (b.certification_date && b.certification_date <= t) return 'Certified'
  if (b.assessment_date && b.assessment_date <= t) return 'Assessed'
  if (b.end_date && b.end_date < t) return 'Completed'
  if (b.start_date && b.start_date <= t) return 'Running'
  return 'Not started'
}

// "Billed - Tranche 1", "Payment received - Tranche 2" from the batch's bills (a bill is billed once the invoice exists).
export function billingStatus(invoices) {
  const rows = [...invoices].sort((a, b) => b.bill_no - a.bill_no)
  const out = []
  const received = rows.find((i) => i.status === 'received')
  const billed = rows.find((i) => ['invoiced', 'submitted'].includes(i.status))
  if (billed) out.push({ text: `Billed - Tranche ${billed.bill_no}`, level: 'amber' })
  if (received) out.push({ text: `Payment received - Tranche ${received.bill_no}`, level: 'ok' })
  return out
}
