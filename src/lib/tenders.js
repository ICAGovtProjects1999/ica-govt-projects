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
  tender_summary: 'Tender summary',
  corrigendum: 'Corrigendum',
  bid_document: 'Bid document',
  submission_ack: 'Tender submission acknowledgement letter',
  emd: 'EMD document',
  tender_fee: 'Tender fee document',
  pbg: 'PBG document',
  other: 'Other',
}

// Document types where the uploader should give a name (for example the EMD instrument or PBG number).
export const NAMED_DOC_TYPES = ['emd', 'tender_fee', 'pbg', 'other']
export const DOC_TYPE_FOR_KIND = { tender_fee: 'tender_fee', emd: 'emd', pbg: 'pbg' }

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

// Live or closed is decided by the date alone: a tender is live until its last date
// (the extended date when there is one) has passed.
export function isLive(t, today = new Date()) {
  const days = daysUntil(effectiveLastDate(t), today)
  return days === null || days >= 0
}

// Live tenders first, nearest closing date on top; closed tenders below, most recently closed first.
export function compareTenders(a, b, today = new Date()) {
  const la = isLive(a, today)
  const lb = isLive(b, today)
  if (la !== lb) return la ? -1 : 1
  const da = effectiveLastDate(a) ?? ''
  const db = effectiveLastDate(b) ?? ''
  if (da === db) return 0
  if (!da) return 1
  if (!db) return -1
  return la ? (da < db ? -1 : 1) : (da < db ? 1 : -1)
}

// What each role may do on a tender, mirroring the database rules (the database is the real gate).
export function tenderPermissions(roles) {
  const has = (r) => roles.includes(r)
  const bd = has('BD')
  const avp = has('ZONE_COMMANDER')
  return {
    // Head - Govt Projects, Management and Audit-type roles can only view. BD enters and edits tenders.
    create: bd,
    edit: bd,
    decide: avp,
    submit: avp,
    outcome: bd || avp,
    requestFunds: avp,
    recordEntry: has('ACCOUNTS'),
    recordPayment: has('PAYMENT'),
    upload: bd || avp || has('ACCOUNTS') || has('PAYMENT'),
  }
}
