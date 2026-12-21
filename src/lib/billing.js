import { daysUntil } from './format'

export const INVOICE_STATUS = {
  pending: { label: 'Not yet sent to Accounts', note: 'Waiting for the due date, then approval by the AVP' },
  sent_to_accounts: { label: 'With Accounts', note: 'Accounts is making the accounting entry' },
  invoiced: { label: 'Invoice generated', note: 'The AVP submits it to the department' },
  submitted: { label: 'Submitted to department', note: 'Waiting for the payment' },
  received: { label: 'Received', note: 'Payment received' },
}

// Flags worked out from the dates, as in the design: for a billing that is due and not yet sent, overdue by
// 15 days is red; for a submitted invoice, 30 days without receipt is amber and 90 days is red.
export function invoiceFlag(inv, today = new Date()) {
  if (inv.status === 'pending') {
    if (!inv.due_date) return { level: 'wait', text: `Waiting for the ${inv.milestone?.toLowerCase() ?? 'milestone'}` }
    const left = daysUntil(inv.due_date, today)
    if (left > 0) return { level: 'wait', text: left <= 7 ? `Due in ${left} day${left === 1 ? '' : 's'}` : null }
    const over = -left
    return { level: over >= 15 ? 'red' : 'amber', text: over === 0 ? 'Due today' : `Overdue by ${over} day${over === 1 ? '' : 's'}` }
  }
  if (inv.status === 'submitted' && inv.invoice_date) {
    const age = -daysUntil(inv.invoice_date, today)
    if (age >= 90) return { level: 'red', text: `Payment not received for ${age} days` }
    if (age >= 30) return { level: 'amber', text: `Payment not received for ${age} days` }
  }
  return null
}

export const isDue = (inv, today = new Date()) => inv.status === 'pending' && inv.due_date && daysUntil(inv.due_date, today) <= 0

export function billingPermissions(roles) {
  const owner = roles.includes('ZONE_COMMANDER')
  return { approve: owner, submit: owner, invoice: roles.includes('ACCOUNTS'), receive: roles.includes('ACCOUNTS') }
}

// What is waiting for the signed-in role.
export function billingActions(roles, invoices) {
  const out = []
  const owner = roles.includes('ZONE_COMMANDER')
  for (const i of invoices) {
    if (owner && isDue(i) && i.amount !== null) out.push({ id: i.id, text: 'Billing due - approve and send to Accounts', level: invoiceFlag(i).level })
    if (owner && i.status === 'invoiced') out.push({ id: i.id, text: 'Invoice ready - submit it to the department', level: 'amber' })
    if (roles.includes('ACCOUNTS') && i.status === 'sent_to_accounts') out.push({ id: i.id, text: 'Make the accounting entry - the invoice is generated from it', level: 'amber' })
    if (roles.includes('ACCOUNTS') && i.status === 'submitted') {
      const f = invoiceFlag(i)
      if (f) out.push({ id: i.id, text: `Record the receipt - ${f.text}`, level: f.level })
    }
  }
  return out
}
