import { daysUntil } from './format'

export const TENDER_STATUS = {
  identified: { label: 'Identified', note: 'Waiting for the AVP go / no-bid decision' },
  go: { label: 'Go', note: 'Bid being prepared' },
  no_go: { label: 'No bid', note: 'AVP decided not to bid' },
  submitted: { label: 'Submitted', note: 'Waiting for the result' },
  won: { label: 'Won', note: 'Ready for project creation' },
  lost: { label: 'Lost', note: '' },
  cancelled: { label: 'Cancelled', note: '' },
}

export const REQUEST_STATUS = {
  requested: 'Requested',
  entered: 'Entered by Accounts',
  paid: 'Paid',
  not_required: 'Not required',
}

export const REQUEST_KIND = { tender_fee: 'Tender fee', emd: 'EMD', pbg: 'PBG' }

export const INSTRUMENTS = ['Online payment', 'Demand draft (DD)', 'Bank guarantee', 'NEFT / RTGS', 'Other']

export const DOC_TYPES = {
  tender_notice: 'Tender notice',
  corrigendum: 'Corrigendum',
  bid_document: 'Bid document',
  other: 'Other',
}

// The date that counts is the extended date when there is one.
export function effectiveLastDate(t) {
  return t.extended_date || t.last_date
}

// Deadline flag for tenders still waiting to be bid: red when the date has passed,
// amber within 3 days. (The tender-specific thresholds are configurable later with the flag rules.)
export function deadlineFlag(t, today = new Date()) {
  if (!['identified', 'go'].includes(t.status)) return null
  const days = daysUntil(effectiveLastDate(t), today)
  if (days === null) return null
  if (days < 0) return { level: 'red', text: `Closed ${-days} day${days === -1 ? '' : 's'} ago` }
  if (days <= 3) return { level: 'amber', text: days === 0 ? 'Closes today' : `Closes in ${days} day${days === 1 ? '' : 's'}` }
  return null
}

// What each role may do on a tender, mirroring the database rules (the database is the real gate).
export function tenderPermissions(roles) {
  const has = (r) => roles.includes(r)
  const admin = has('HO_ADMIN')
  const bd = has('BD')
  const avp = has('ZONE_COMMANDER')
  return {
    // Only the BD team enters a new tender; BD and HO Admin can edit an existing one.
    create: bd,
    edit: bd || admin,
    decide: admin || avp,
    submit: admin || avp,
    outcome: admin || bd || avp,
    requestFunds: admin || avp,
    recordEntry: admin || has('ACCOUNTS'),
    recordPayment: admin || has('PAYMENT'),
    upload: admin || bd || avp || has('ACCOUNTS') || has('PAYMENT'),
  }
}
