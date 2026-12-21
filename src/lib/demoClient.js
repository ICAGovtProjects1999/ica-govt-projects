import { costPerCandidate, missingItems, payableHours, totalHours, trainingDays } from './projects'

// A tiny in-memory stand-in for the Supabase client, used only in the dev server with the
// dev identity switched on and no Supabase keys. It lets every screen be tried without a
// database. Data lives in the browser tab and resets on reload. It copies the main business
// rules of the real database (see database/006_tenders.sql) but is NOT a security check.

let demoRole = null
let demoZone = null // 'Z1' | 'Z2' | 'Z3' for an AVP; null for everyone else
export function setDemoRole(role, zone = null) {
  demoRole = role
  demoZone = role === 'ZONE_COMMANDER' ? zone ?? 'Z1' : null
}

const today = new Date()
const iso = (offset) => {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
let counter = 100
const newId = (prefix) => `${prefix}-${++counter}`

const ZONES = [
  { id: 'z1', code: 'Z1', name: 'Zone 1 - West, South and Delhi' },
  { id: 'z2', code: 'Z2', name: 'Zone 2 - North' },
  { id: 'z3', code: 'Z3', name: 'Zone 3 - East and North-East' },
]
const STATE_ROWS = [
  ['Z1', 'GJ', 'Gujarat', true], ['Z1', 'MH', 'Maharashtra'], ['Z1', 'GA', 'Goa'], ['Z1', 'DD', 'Dadra and Nagar Haveli and Daman and Diu'],
  ['Z1', 'MP', 'Madhya Pradesh', true], ['Z1', 'KA', 'Karnataka', true], ['Z1', 'AP', 'Andhra Pradesh', true], ['Z1', 'TS', 'Telangana'],
  ['Z1', 'TN', 'Tamil Nadu'], ['Z1', 'KL', 'Kerala'], ['Z1', 'PY', 'Puducherry'], ['Z1', 'LD', 'Lakshadweep'], ['Z1', 'DL', 'Delhi'],
  ['Z2', 'RJ', 'Rajasthan', true], ['Z2', 'HR', 'Haryana', true], ['Z2', 'PB', 'Punjab'], ['Z2', 'HP', 'Himachal Pradesh'],
  ['Z2', 'UK', 'Uttarakhand'], ['Z2', 'UP', 'Uttar Pradesh'], ['Z2', 'JK', 'Jammu and Kashmir'], ['Z2', 'CH', 'Chandigarh'], ['Z2', 'LA', 'Ladakh'],
  ['Z3', 'WB', 'West Bengal', true], ['Z3', 'OD', 'Odisha'], ['Z3', 'BR', 'Bihar'], ['Z3', 'JH', 'Jharkhand'], ['Z3', 'CG', 'Chhattisgarh'],
  ['Z3', 'AN', 'Andaman and Nicobar Islands'], ['Z3', 'AS', 'Assam'], ['Z3', 'AR', 'Arunachal Pradesh'], ['Z3', 'MN', 'Manipur'],
  ['Z3', 'ML', 'Meghalaya'], ['Z3', 'MZ', 'Mizoram'], ['Z3', 'NL', 'Nagaland'], ['Z3', 'TR', 'Tripura'], ['Z3', 'SK', 'Sikkim'],
]
const stateId = (code) => `st-${code}`

const tender = (n, extra) => ({
  id: `t-${n}`, tender_ref: '', title: '', department: '', state_id: null, scheme_id: 'sc-PMV', published_date: iso(-20),
  last_date: iso(10), extended_date: null, submission_time: '3:00 PM', project_value: null, emd_amount: null, tender_fee: null,
  pbg_percent: null, pbg_amount: null, payment_mode: 'Online', submission_mode: 'online', payment_terms: null, corrigendum: null, source_url: null,
  notes: null, assigned_to: null, status: 'identified', decision_note: null, decided_by: null, decided_at: null, submitted_at: null,
  outcome_note: null, entered_by: 'demo-bd', created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...extra,
})

const tables = {
  zones: ZONES,
  states: STATE_ROWS.map(([z, code, name, pilot]) => ({ id: stateId(code), code, name, is_pilot: Boolean(pilot), zone_id: `z${z.slice(1)}` })),
  schemes: [
    { id: 'sc-PMV', code: 'PMV', name: 'PM Vishwakarma', is_active: true },
    { id: 'sc-DDUGKY', code: 'DDUGKY', name: 'DDU-GKY', is_active: true },
    { id: 'sc-PMKVY', code: 'PMKVY', name: 'PMKVY', is_active: true },
    { id: 'sc-SANKALP', code: 'SANKALP', name: 'SANKALP', is_active: true },
    { id: 'sc-BOCW', code: 'BOCW', name: 'BOCW', is_active: true },
  ],
  profiles: [
    { id: 'demo-admin', full_name: 'Demo Head - Govt Projects', email: 'admin@demo', is_active: true },
    { id: 'avp-1', full_name: 'GS (West, South, Delhi)', email: 'gs@demo', is_active: true },
    { id: 'avp-2', full_name: 'AS (North)', email: 'as@demo', is_active: true },
    { id: 'avp-3', full_name: 'SP (East, North-East)', email: 'sp@demo', is_active: true },
  ],
  user_scopes: [
    { user_id: 'demo-admin', role_code: 'HO_ADMIN', scope_type: 'global' },
    { user_id: 'avp-1', role_code: 'ZONE_COMMANDER', scope_type: 'zone' },
    { user_id: 'avp-2', role_code: 'ZONE_COMMANDER', scope_type: 'zone' },
    { user_id: 'avp-3', role_code: 'ZONE_COMMANDER', scope_type: 'zone' },
  ],
  tenders: [
    tender(1, { tender_ref: 'GSDM/PMV/2026/014', title: 'PM Vishwakarma training in Gujarat districts', department: 'Gujarat Skill Development Mission', state_id: stateId('GJ'), last_date: iso(2), project_value: 48000000, emd_amount: 960000, tender_fee: 11800, pbg_amount: 2400000 }),
    tender(2, { tender_ref: 'KSDC/2026/221', title: 'Skill training for artisans, Karnataka', department: 'Karnataka Skill Development Corporation', state_id: stateId('KA'), status: 'go', last_date: iso(6), project_value: 32000000, emd_amount: 640000, tender_fee: 5900, decided_by: 'avp-1', decided_at: new Date().toISOString(), decision_note: 'Good fit, we have two centres in Bengaluru.' }),
    tender(3, { tender_ref: 'NSDC/EMP/2026/07', title: 'Empanelment of training partners, pan-India', department: 'NSDC', state_id: null, status: 'submitted', last_date: iso(-5), project_value: null, emd_amount: 500000, decided_by: 'avp-1', decided_at: new Date().toISOString(), submitted_at: new Date().toISOString(), decision_note: 'Strategic' }),
    tender(4, { tender_ref: 'RSLDC/2026/88', title: 'Rajasthan artisan upskilling', department: 'RSLDC', state_id: stateId('RJ'), status: 'no_go', last_date: iso(-12), decision_note: 'Payment terms too long.', decided_by: 'avp-2', decided_at: new Date().toISOString() }),
    tender(5, { tender_ref: 'WBSCVT/2026/31', title: 'West Bengal weaver training', department: 'WB State Council for Vocational Training', state_id: stateId('WB'), status: 'won', last_date: iso(-40), project_value: 21000000, decided_by: 'avp-3', decided_at: new Date().toISOString(), submitted_at: new Date().toISOString() }),
    tender(6, { tender_ref: 'MPSSDS/2026/09', title: 'Madhya Pradesh handicraft training', department: 'MP State Skill Development Society', state_id: stateId('MP'), status: 'lost', last_date: iso(-25), project_value: 15000000, decided_by: 'avp-1', decided_at: new Date().toISOString(), submitted_at: new Date().toISOString() }),
  ],
  tender_payment_requests: [
    { id: 'r-1', tender_id: 't-2', kind: 'emd', amount: 640000, needed_by: iso(4), instrument: 'Demand draft (DD)', payee_name: 'Commissioner, KSDC', payee_department: 'Karnataka Skill Development Corporation', payment_link: null, request_note: 'Please arrange before the weekend', status: 'requested', entry_ref: null, entered_on: null, paid_on: null, reference_no: null, proof_path: null, account_note: null, requested_by: 'avp-1', created_at: new Date().toISOString() },
    { id: 'r-2', tender_id: 't-2', kind: 'tender_fee', amount: 5900, needed_by: iso(4), instrument: 'Online payment', payee_name: null, payee_department: 'Karnataka Skill Development Corporation', payment_link: 'https://eproc.karnataka.gov.in/pay', request_note: null, status: 'paid', entry_ref: 'ACC/2026/0412', entered_on: iso(-2), account_note: null, paid_on: iso(-1), reference_no: 'UTR2026120100123', proof_path: 'demo/fee-proof.pdf', requested_by: 'avp-1', created_at: new Date().toISOString() },
    { id: 'r-3', tender_id: 't-2', kind: 'pbg', amount: 300000, needed_by: iso(5), instrument: 'Bank guarantee', payee_name: 'KSDC', payee_department: 'Karnataka Skill Development Corporation', payment_link: null, request_note: null, status: 'entered', entry_ref: 'ACC/2026/0419', entered_on: iso(0), account_note: 'Approved by Finance, please release', paid_on: null, reference_no: null, proof_path: null, requested_by: 'avp-1', created_at: new Date().toISOString() },
  ],
  notifications: [
    { id: 'n-1', user_id: 'ZONE_COMMANDER', tender_id: 't-1', kind: 'decision_needed', message: 'New tender GSDM/PMV/2026/014 - PM Vishwakarma training in Gujarat districts needs your go / no-bid decision.', created_at: new Date().toISOString(), read_at: null },
    { id: 'n-2', user_id: 'ACCOUNTS', tender_id: 't-2', kind: 'accounts_action', message: 'EMD of Rs 640000 for KSDC/2026/221 - Skill training for artisans, Karnataka needs your entry.', created_at: new Date().toISOString(), read_at: null },
    { id: 'n-3', user_id: 'PAYMENT', tender_id: 't-2', kind: 'payment_action', message: 'Please pay PBG of Rs 300000 for KSDC/2026/221 - Skill training for artisans, Karnataka. Accounts entry: ACC/2026/0419.', created_at: new Date().toISOString(), read_at: null },
  ],
  training_partners: [
    { id: 'tp-1', name: 'ICA Edu Skills Pvt. Ltd.', short_code: 'ICAES', legal_name: 'ICA Edu Skills Private Limited', authorised_signatory: 'Authorised Signatory', address: 'ICA House, Navrangpura', city: 'Ahmedabad', state_name: 'Gujarat', pincode: '380009', email: 'accounts@icaedu.example', phone: '079-40000000', pan: 'AABCI1234F', gst: '24AABCI1234F1Z5', tan: 'AHMI01234A', cin: 'U80904GJ1990PTC013456', bank_account_holder: 'ICA Edu Skills Pvt. Ltd.', bank_name: 'State Bank of India', bank_branch: 'Navrangpura', bank_address: 'Navrangpura, Ahmedabad', bank_account_no: '30012345678', bank_account_type: 'current', bank_ifsc: 'SBIN0001234', bank_micr: '380002011', bank_swift: null, bank_upi: null, is_active: true },
    { id: 'tp-2', name: 'ICA Foundation', short_code: 'ICAF', legal_name: 'ICA Foundation', authorised_signatory: 'Authorised Signatory', address: 'ICA House, Navrangpura', city: 'Ahmedabad', state_name: 'Gujarat', pincode: '380009', email: 'foundation@icaedu.example', phone: '079-40000001', pan: 'AAATI5678K', gst: '24AAATI5678K1Z2', tan: null, cin: null, bank_account_holder: 'ICA Foundation', bank_name: 'HDFC Bank', bank_branch: 'Ashram Road', bank_address: 'Ashram Road, Ahmedabad', bank_account_no: '50200012345678', bank_account_type: 'current', bank_ifsc: 'HDFC0000123', bank_micr: null, bank_swift: null, bank_upi: null, is_active: true },
    { id: 'tp-3', name: 'Rojgar Vikas', short_code: 'RVS', legal_name: 'Rojgar Vikas Society', authorised_signatory: 'Authorised Signatory', address: 'ICA House, Navrangpura', city: 'Ahmedabad', state_name: 'Gujarat', pincode: '380009', email: 'rojgar@icaedu.example', phone: '079-40000002', pan: 'AAAAR9012M', gst: null, tan: null, cin: null, bank_account_holder: 'Rojgar Vikas Society', bank_name: 'Bank of Baroda', bank_branch: 'Ellisbridge', bank_address: 'Ellisbridge, Ahmedabad', bank_account_no: '22110033445566', bank_account_type: 'savings', bank_ifsc: 'BARB0ELLISB', bank_micr: null, bank_swift: null, bank_upi: null, is_active: true },
  ],
  training_centres: [],
  projects: [],
  batches: [],
  batch_invoices: [],
  project_states: [],
  project_allocations: [],
  project_job_roles: [],
  project_tranches: [],
  project_residential_rates: [],
  trades: [
    { id: 'tr-1', code: 'CARP', name: 'Carpenter' },
    { id: 'tr-2', code: 'TAIL', name: 'Tailor' },
    { id: 'tr-3', code: 'POTT', name: 'Potter' },
    { id: 'tr-4', code: 'BLKS', name: 'Blacksmith' },
    { id: 'tr-5', code: 'MASN', name: 'Mason' },
    { id: 'tr-6', code: 'GLDS', name: 'Goldsmith' },
  ],
  districts: [
    { id: 'di-1', state_id: stateId('GJ'), code: 'AHMEDABAD', name: 'Ahmedabad' },
    { id: 'di-2', state_id: stateId('GJ'), code: 'SURAT', name: 'Surat' },
    { id: 'di-3', state_id: stateId('GJ'), code: 'RAJKOT', name: 'Rajkot' },
    { id: 'di-4', state_id: stateId('WB'), code: 'HOOGHLY', name: 'Hooghly' },
    { id: 'di-5', state_id: stateId('WB'), code: 'MURSHIDABAD', name: 'Murshidabad' },
    { id: 'di-6', state_id: stateId('KA'), code: 'TUMAKURU', name: 'Tumakuru' },
  ],
  tc_projects: [],
  tc_job_roles: [],
  tc_documents: [],
  project_documents: [],
  tender_documents: [
    { id: 'd-1', tender_id: 't-2', doc_type: 'tender_notice', doc_name: null, file_name: 'KSDC tender notice.pdf', storage_path: 'demo/notice.pdf', uploaded_by: 'demo-bd', uploaded_at: new Date().toISOString() },
  ],
}

const RELATIONS = {
  tenders: { states: { fk: 'state_id', table: 'states' }, schemes: { fk: 'scheme_id', table: 'schemes' } },
  states: { zones: { fk: 'zone_id', table: 'zones' } },
  tender_payment_requests: { tenders: { fk: 'tender_id', table: 'tenders' } },
  training_centres: { training_partners: { fk: 'tp_id', table: 'training_partners' }, states: { fk: 'state_id', table: 'states' } },
  batches: { projects: { fk: 'project_id', table: 'projects' }, training_centres: { fk: 'tc_id', table: 'training_centres' }, project_job_roles: { fk: 'job_role_id', table: 'project_job_roles' } },
  batch_invoices: { batches: { fk: 'batch_id', table: 'batches' }, projects: { fk: 'project_id', table: 'projects' } },
  project_job_roles: { trades: { fk: 'trade_id', table: 'trades' } },
  project_allocations: { districts: { fk: 'district_id', table: 'districts' } },
  districts: { states: { fk: 'state_id', table: 'states' } },
  projects: { training_partners: { fk: 'tp_id', table: 'training_partners' }, schemes: { fk: 'scheme_id', table: 'schemes' }, tenders: { fk: 'tender_id', table: 'tenders' } },
  project_states: { states: { fk: 'state_id', table: 'states' } },
  tc_projects: { projects: { fk: 'project_id', table: 'projects' } },
  tc_job_roles: { project_job_roles: { fk: 'job_role_id', table: 'project_job_roles' } },
  tc_documents: { training_centres: { fk: 'tc_id', table: 'training_centres' } },
}

const files = new Map()

function splitTop(str) {
  const out = []
  let depth = 0
  let cur = ''
  for (const ch of str) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) { out.push(cur.trim()); cur = '' } else cur += ch
  }
  if (cur.trim()) out.push(cur.trim())
  return out
}

function project(table, row, selectStr) {
  if (!selectStr || selectStr.trim() === '*') return { ...row }
  const out = {}
  for (const part of splitTop(selectStr)) {
    const rel = part.match(/^(\w+)\((.*)\)$/)
    if (part === '*') Object.assign(out, row)
    else if (rel) {
      const def = RELATIONS[table]?.[rel[1]]
      const target = def ? tables[def.table].find((r) => r.id === row[def.fk]) : null
      out[rel[1]] = target ? project(def.table, target, rel[2]) : null
    } else out[part] = row[part]
  }
  return out
}

const has = (r) => demoRole === r
const isAdmin = () => has('HO_ADMIN')
const isAvp = () => has('ZONE_COMMANDER')

const zoneOfState = (stId) => tables.states.find((x) => x.id === stId)?.zone_id
const inMyZone = (stId) => !demoZone || zoneOfState(stId) === demoZone.toLowerCase()
const tcById = (id) => tables.training_centres.find((x) => x.id === id)
// The centre one TC-level user works at in the demo
const DEMO_TC = 'tc-1'
const TC_LEVEL = ['TC_CM', 'TC_ADMIN_MIS', 'TC_PLACEMENT', 'TC_TRAINER']
function tcVisible(tcId) {
  if (isAvp()) return inMyZone(tcById(tcId)?.state_id)
  if (TC_LEVEL.some(has)) return tcId === DEMO_TC
  return true
}

function visibleRows(table) {
  const rows = tables[table]
  if (table === 'notifications') return rows.filter((n) => n.user_id === demoRole && (!n.zone || !demoZone || n.zone === demoZone))
  if (table === 'training_centres') return rows.filter((r) => tcVisible(r.id))
  if (table === 'tc_projects' || table === 'tc_job_roles' || table === 'tc_documents') return rows.filter((r) => tcVisible(r.tc_id))
  if (table === 'batches') return rows.filter((r) => tcVisible(r.tc_id))
  if (table === 'batch_invoices') {
    if (!['ZONE_COMMANDER', 'ACCOUNTS', 'MANAGEMENT', 'HO_ADMIN'].some(has)) return []
    return rows.filter((r) => tcVisible(tables.batches.find((b) => b.id === r.batch_id)?.tc_id))
  }
  if (table === 'tenders' && has('AUDIT')) return []
  if ((table === 'tender_payment_requests' || table === 'tender_documents') && has('AUDIT')) return []
  return rows
}

// Demo version of the database notification triggers (see database/009_notifications.sql).
// Recipients are roles here; in the real system each person with that role gets a row.
function notify(roles, tenderId, kind, message) {
  for (const role of roles) {
    tables.notifications.unshift({ id: newId('n'), user_id: role, tender_id: tenderId, kind, message, created_at: new Date().toISOString(), read_at: null })
  }
}
const labelOf = (t) => `${t.tender_ref} - ${t.title}`
const KIND_NAME = { tender_fee: 'Tender fee', emd: 'EMD', pbg: 'PBG' }

const fail = (message, code) => ({ data: null, error: { message, code } })

function guardTenderUpdate(row, patch) {
  if (['won', 'lost', 'cancelled'].includes(row.status)) return `Tender is closed (${row.status}) and cannot be changed`
  const decisionCols = ['status', 'decision_note', 'decided_by', 'decided_at', 'submitted_at', 'outcome_note', 'assigned_to', 'updated_at']
  if (!has('BD') && Object.keys(patch).some((k) => !decisionCols.includes(k) && patch[k] !== row[k])) return 'Only the BD team edits tender details'
  if (patch.status && patch.status !== row.status) {
    if (['go', 'no_go'].includes(patch.status)) {
      if (!isAvp()) return 'Only the AVP takes the go / no-bid decision'
      if (row.status === 'submitted') patch.submitted_at = null
    } else if (patch.status === 'submitted') {
      if (row.status !== 'go') return 'Only a tender marked go can be submitted'
      if (!isAvp()) return 'Only the AVP submits the bid'
      if (tables.tender_payment_requests.some((r) => r.tender_id === row.id && ['requested', 'entered'].includes(r.status))) return 'Bid cannot be submitted while a tender fee, EMD or PBG request is still open'
    } else if (['won', 'lost'].includes(patch.status)) {
      if (row.status !== 'submitted') return 'Only a submitted bid can be won or lost'
      if (!(isAvp() || has('BD'))) return 'Not allowed'
    } else if (patch.status === 'cancelled') {
      if (!(isAvp() || has('BD'))) return 'Not allowed'
    }
  }
  return null
}

// ---- Project rules (demo copy of database/010_projects.sql) ----
const PROJECT_CHILDREN = ['project_residential_rates', 'project_states', 'project_allocations', 'project_job_roles', 'project_tranches']
const projectById = (id) => tables.projects.find((p) => p.id === id)
const projectLabel = (p) => `${p.code} - ${p.name}`

export function projectMissing(projectId) {
  const rows = (t) => tables[t].filter((r) => r.project_id === projectId)
  return missingItems(projectById(projectId), {
    states: rows('project_states'), jobRoles: rows('project_job_roles'), allocations: rows('project_allocations'),
    tranches: rows('project_tranches'), rates: rows('project_residential_rates'),
  })
}

function notifyProject(roles, projectId, kind, message) {
  for (const role of roles) {
    tables.notifications.unshift({ id: newId('n'), user_id: role, tender_id: null, project_id: projectId, kind, message, created_at: new Date().toISOString(), read_at: null })
  }
}

function insertProject(row) {
  if (!isAvp()) return fail('new row violates row-level security policy for table "projects"')
  if (row.tender_id) {
    const t = tables.tenders.find((x) => x.id === row.tender_id)
    if (!t || t.status !== 'won') return fail('new row violates row-level security policy for table "projects"')
    if (tables.projects.some((x) => x.tender_id === row.tender_id)) return fail('duplicate key value violates unique constraint "projects_tender_id_key"', '23505')
  }
  const scheme = tables.schemes.find((x) => x.id === row.scheme_id)
  const n = String(tables.projects.length + 1).padStart(4, '0')
  Object.assign(row, {
    id: newId('p'), code: `PRJ-${scheme?.code ?? 'X'}-${new Date().getFullYear()}-${n}`, status: 'draft', created_by: demoRole,
    approved_by: null, approved_at: null, approval_note: null, submitted_at: null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  })
  return null
}

function guardProjectUpdate(row, patch) {
  const detail = Object.keys(patch).filter((k) => !['status', 'approval_note', 'updated_at'].includes(k) && patch[k] !== row[k])
  if (detail.length) {
    if (row.status === 'pending_approval') return 'The project is on hold, waiting for approval. It can be edited again once it is returned or approved'
    if (['active', 'closed'].includes(row.status)) return 'Choose Edit project first. Changes to an approved project go to Head - Govt Projects for approval and the project is on hold until then'
    if (isAdmin() && !isAvp() && ['draft', 'revising'].includes(row.status)) return 'Head - Govt Projects does not edit a project that is being prepared'
  }
  if (!patch.status || patch.status === row.status) return isAvp() || isAdmin() ? null : 'Not allowed'
  const to = patch.status
  if (['active', 'closed'].includes(row.status) && to === 'revising') {
    if (!isAvp()) return 'Only an AVP can start changes to an approved project'
    patch.resume_status = row.status
    patch.approval_note = null
  } else if ((row.status === 'draft' || row.status === 'revising') && to === 'pending_approval') {
    if (!isAvp()) return 'Only the AVP who created the project can submit it'
    const missing = projectMissing(row.id)
    if (missing.length) return `Project is not complete. Missing: ${missing.join('; ')}`
    patch.submitted_at = new Date().toISOString()
    patch.approval_note = null
  } else if (row.status === 'pending_approval' && to === (row.resume_status ?? 'active')) {
    if (!isAdmin()) return 'Only Head - Govt Projects can approve a project'
    if (!row.resume_status && row.created_by === demoRole) return 'A project cannot be approved by the person who created it'
    patch.approved_by = demoRole
    patch.approved_at = new Date().toISOString()
    patch.resume_status = null
  } else if (row.status === 'pending_approval' && to === (row.resume_status ? 'revising' : 'draft')) {
    if (!isAdmin()) return 'Only Head - Govt Projects can return a project'
    if (!patch.approval_note) return 'Give a reason when returning a project'
  } else if (row.status === 'active' && to === 'closed') {
    if (!isAdmin()) return 'Only Head - Govt Projects can close a project'
  } else return `Invalid status change: ${row.status} to ${to}`
  return null
}

function afterProjectStatus(row, before) {
  if (row.status === before) return
  const lab = projectLabel(row)
  if (row.status === 'pending_approval') notifyProject(['HO_ADMIN'], row.id, 'approval_needed', row.resume_status ? `Changes to project ${lab} need your approval. The project is on hold until then; training continues.` : `Project ${lab} is waiting for your approval.`)
  if (['active', 'closed'].includes(row.status) && before === 'pending_approval') {
    notifyProject(['ZONE_COMMANDER'], row.id, 'info', `Project approved: ${lab}.`)
    notifyProject(['ACCOUNTS', 'BD'], row.id, 'info', `Project approved: ${lab}. Billing milestones are now set.`)
  }
  if (['draft', 'revising'].includes(row.status) && before === 'pending_approval') notifyProject(['ZONE_COMMANDER'], row.id, 'action', `Project returned: ${lab}. Reason: ${row.approval_note ?? '-'}`)
  if (row.status === 'closed' && before === 'active') notifyProject(['ACCOUNTS'], row.id, 'info', `Project closed: ${lab}.`)
}

// Parts of a project (states, split, job roles, tranches, partners) can be changed by the AVP in draft,
// active and closed, and by Head - Govt Projects when active or closed; never while waiting for approval.
function childAllowed(table, projectId) {
  const p = projectById(projectId)
  if (!p) return false
  return isAvp() && ['draft', 'revising'].includes(p.status)
}

// ---- Batches and billing (demo copy of database/012_batches.sql and 013_billing.sql) ----
const addDays = (dateStr, n) => {
  const d = new Date(`${dateStr}T00:00:00`)
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const MILESTONE_FIELD = {
  'Batch start date': 'start_date', 'Batch end date': 'end_date', 'Certification date': 'certification_date',
  'Placement submission date': 'placement_submission_date', 'Handholding submission date': 'handholding_submission_date',
}
const BILLING_OWNERS = ['ZONE_COMMANDER']
const rupees = (n) => (n === null || n === undefined ? '-' : String(n))
const invLabel = (i) => {
  const b = tables.batches.find((x) => x.id === i.batch_id)
  return `${b.code} / ${i.tranche_name} (Rs ${rupees(i.amount)}) of ${projectById(i.project_id).code}`
}
function notifyInvoice(roles, inv, kind, message) {
  const b = tables.batches.find((x) => x.id === inv.batch_id)
  const zone = zoneOfState(tcById(b.tc_id)?.state_id)?.toUpperCase() ?? null
  for (const role of roles) {
    // bills are flagged only to the AVP of the centre's zone
    tables.notifications.unshift({ id: newId('n'), user_id: role, zone: role === 'ZONE_COMMANDER' ? zone : null, tender_id: null, project_id: inv.project_id, invoice_id: inv.id, kind, message, created_at: new Date().toISOString(), read_at: null })
  }
}

// One bill per (milestone, days after it): the training and residential tranches that share them are billed together.
function refreshBatchInvoices(b) {
  const p = projectById(b.project_id)
  const jr = tables.project_job_roles.find((x) => x.id === b.job_role_id)
  const tc = tcById(b.tc_id)
  const train = b.candidates * costPerCandidate(jr)
  const days = trainingDays(jr, p.hours_per_day)
  const rate = tables.project_residential_rates.find((r) => r.project_id === p.id && r.location.trim().toLowerCase() === (tc.location ?? '').trim().toLowerCase())
  const res = rate ? b.residential_candidates * days * Number(rate.rate_per_day) : null
  const groups = new Map()
  for (const t of [...tables.project_tranches.filter((x) => x.project_id === p.id)].sort((a, c) => a.seq - c.seq)) {
    const key = `${t.milestone ?? ''}|${Number(t.offset_days || 0)}`
    if (!groups.has(key)) groups.set(key, { key, milestone: t.milestone ?? null, offset: Number(t.offset_days || 0), tpct: 0, rpct: 0, tnames: [], rnames: [] })
    const g = groups.get(key)
    if ((t.component ?? 'training') === 'training') { g.tpct += Number(t.percent); g.tnames.push(t.name) } else { g.rpct += Number(t.percent); g.rnames.push(t.name) }
  }
  let n = 0
  for (const g of groups.values()) {
    n += 1
    const rp = b.residential_candidates === 0 ? 0 : g.rpct
    const existing = tables.batch_invoices.find((i) => i.batch_id === b.id && i.bill_key === g.key)
    if (g.tpct === 0 && rp === 0) {
      if (existing?.status === 'pending') tables.batch_invoices = tables.batch_invoices.filter((i) => i !== existing)
      continue
    }
    const trainingAmount = Math.round(train * g.tpct) / 100
    const residentialAmount = rp === 0 ? 0 : res === null ? null : Math.round(res * rp) / 100
    const field = MILESTONE_FIELD[g.milestone]
    const event = field ? b[field] ?? null : null
    const fields = {
      bill_no: n, tranche_name: [...g.tnames, ...(rp > 0 ? g.rnames : [])].join(' + '), milestone: g.milestone, offset_days: g.offset,
      training_percent: g.tpct, training_amount: trainingAmount, residential_percent: rp, residential_amount: residentialAmount,
      amount: residentialAmount === null ? null : trainingAmount + residentialAmount, event_date: event, due_date: event ? addDays(event, g.offset) : null,
    }
    if (!existing) {
      tables.batch_invoices.push({
        id: newId('inv'), batch_id: b.id, project_id: p.id, bill_key: g.key, status: 'pending', due_notified_at: null,
        approved_by: null, approved_at: null, bill_dept_name: null, bill_account_no: null, bill_pan: null, bill_tan: null, bill_gst: null, send_note: null,
        entry_ref: null, entry_date: null, gst_applicable: null, gst_rate: null, taxable_value: null, cgst: null, sgst: null, igst: null, total_amount: null,
        invoice_no: null, invoice_date: null, supplier: null, invoiced_at: null, submitted_on: null, received_on: null, received_amount: null,
        created_at: new Date().toISOString(), ...fields,
      })
    } else if (existing.status === 'pending') Object.assign(existing, fields)
  }
  // flag what has fallen due, once
  for (const i of tables.batch_invoices.filter((x) => x.batch_id === b.id)) {
    if (i.status === 'pending' && i.due_date && i.due_date <= iso(0) && !i.due_notified_at && i.amount !== null) {
      notifyInvoice(BILLING_OWNERS, i, 'billing_due', `Billing due: ${invLabel(i)}. Please approve and send it to Accounts.`)
      i.due_notified_at = new Date().toISOString()
    }
  }
}

// Demo copy of app.tc_payout_guard (database/017): the payout starts at the project's cost per candidate; the AVP can edit it.
function guardPayoutUpdate(row, patch) {
  if (patch.payout_per_candidate !== undefined && !(Number(patch.payout_per_candidate) > 0)) return 'The payout per candidate must be more than zero'
  if (patch.payout_per_candidate !== undefined) patch.payout_per_candidate = Number(patch.payout_per_candidate)
  delete patch.payout_default
  return null
}

function tcWashroomProblem(row) {
  if (!(Number(row.washroom_boys) >= 1 && Number(row.washroom_girls) >= 1)) return 'Washrooms for boys and for girls are mandatory: each must be at least 1'
  return null
}

function tcCapacity(row) {
  if (!row.offers_residential) { row.cap_boys_residential = 0; row.cap_girls_residential = 0 }
  for (const k of ['cap_boys_non_residential', 'cap_girls_non_residential', 'cap_boys_residential', 'cap_girls_residential']) row[k] = Number(row[k] || 0)
  row.capacity = row.cap_boys_non_residential + row.cap_girls_non_residential + row.cap_boys_residential + row.cap_girls_residential
}

function tcLinkProblem(t, row) {
  const tc = tables.training_centres.find((x) => x.id === row.tc_id)
  if (!isAvp() || !tc || !inMyZone(tc.state_id)) return `new row violates row-level security policy for table "${t}"`
  if (t === 'tc_projects') {
    const p = projectById(row.project_id)
    if (!tables.project_states.some((x) => x.project_id === row.project_id && x.state_id === tc.state_id)) return 'The project does not run in the state of this centre'
    if (!p || !(p.status === 'active' || (['revising', 'pending_approval'].includes(p.status) && p.resume_status === 'active'))) return 'A centre can be mapped only to an approved (active) project'
    if (p.tp_id !== tc.tp_id) return 'The centre belongs to a different training partner (ICA entity) than the project'
    if (tables.tc_projects.some((x) => x.tc_id === row.tc_id && x.project_id === row.project_id)) return 'duplicate key value violates unique constraint "tc_projects_tc_id_project_id_key"'
  } else {
    const jr = tables.project_job_roles.find((j) => j.id === row.job_role_id)
    if (!jr || !tables.tc_projects.some((x) => x.tc_id === row.tc_id && x.project_id === jr.project_id)) return 'Map the centre to the project first; a job role must belong to a project the centre is mapped to'
    if (tables.tc_job_roles.some((x) => x.tc_id === row.tc_id && x.job_role_id === row.job_role_id)) return 'duplicate key value violates unique constraint "tc_job_roles_tc_id_job_role_id_key"'
  }
  return null
}

function validateBatch(row, old) {
  if (old && (row.project_id !== old.project_id || row.tc_id !== old.tc_id || row.job_role_id !== old.job_role_id)) return 'The project, centre and job role of a batch cannot be changed'
  const p = projectById(row.project_id)
  const tc = tables.training_centres.find((x) => x.id === row.tc_id)
  if (!p || !tc) return 'Choose a project and a centre'
  if (!old && !tc.is_active) return 'This training centre is closed. New batches cannot be created at a closed centre'
  if (!old && !(p.status === 'active' || (['revising', 'pending_approval'].includes(p.status) && p.resume_status === 'active'))) return 'Batches can be created only for an approved (active) project'
  if (!tables.project_job_roles.some((j) => j.id === row.job_role_id && j.project_id === p.id)) return 'The job role does not belong to this project'
  if (!tables.tc_projects.some((x) => x.tc_id === tc.id && x.project_id === p.id)) return 'This centre is not mapped to the project'
  if (!tables.tc_job_roles.some((x) => x.tc_id === tc.id && x.job_role_id === row.job_role_id)) return 'This centre is not set up to run this job role. The AVP adds the job role to the centre first'
  if (!(Number(row.candidates) > 0)) return 'new row for relation "batches" violates check constraint "batches_candidates_check"'
  if (row.end_date < row.start_date) return 'End date cannot be before the start date'
  if (Number(row.residential_candidates) > Number(row.candidates)) return 'Residential candidates cannot be more than the candidates in the batch'
  if (Number(row.residential_candidates) > 0 && !(tc.offers_residential && p.stay_type !== 'non_residential')) return 'Residential candidates need a residential project and a centre that offers the residential facility'
  if (p.stay_type === 'residential' && Number(row.residential_candidates) !== Number(row.candidates)) return 'In a residential project every candidate of the batch is residential'
  return null
}

const BATCH_ROLES = ['TC_CM', 'TC_ADMIN_MIS', 'ZONE_COMMANDER']

const GST_STEP_COLS = ['status', 'approved_by', 'approved_at', 'bill_dept_name', 'bill_account_no', 'bill_pan', 'bill_tan', 'bill_gst', 'send_note', 'entry_ref', 'entry_date', 'gst_applicable', 'gst_rate', 'taxable_value', 'cgst', 'sgst', 'igst', 'total_amount', 'invoice_no', 'invoice_date', 'supplier', 'invoiced_by', 'invoiced_at', 'submitted_on', 'submitted_by', 'received_on', 'received_amount', 'updated_at']
const r2 = (n) => Math.round(n * 100) / 100
const fyOf = (d) => { const y = d.getFullYear(); const a = d.getMonth() >= 3 ? y : y - 1; return `${a}-${String((a + 1) % 100).padStart(2, '0')}` }
const invoiceCounters = {}

function guardInvoiceUpdate(row, patch) {
  if (Object.keys(patch).some((k) => !GST_STEP_COLS.includes(k) && patch[k] !== row[k])) return 'Only the billing steps can be changed on an invoice'
  const to = patch.status
  if (!to || to === row.status) return null
  const owner = BILLING_OWNERS.some(has)
  const p = projectById(row.project_id)
  const e = tables.training_partners.find((x) => x.id === p.tp_id)
  if (row.status === 'pending' && to === 'sent_to_accounts') {
    if (!owner) return 'Only the AVP can approve a billing'
    if (!row.due_date || row.due_date > iso(0)) return 'This billing is not due yet'
    if (row.amount === null) return 'The amount is not known: the residential rate for this centre location is missing in the project'
    if (!(p.billing_dept_name && p.billing_account_no && p.billing_pan && p.billing_tan && p.billing_gst)) return 'Fill the department name, account number, PAN, TAN and GST in the project billing details first'
    if (!e) return 'The project has no training partner (ICA entity) to issue the invoice'
    if (!((e.legal_name || e.name) && e.address && e.pan && e.bank_account_no && e.bank_ifsc && e.bank_name)) return 'The training partner details are incomplete (name, address, PAN, bank name, account number and IFSC are needed on the invoice)'
    Object.assign(patch, { approved_by: demoRole, approved_at: new Date().toISOString(), bill_dept_name: p.billing_dept_name, bill_account_no: p.billing_account_no, bill_pan: p.billing_pan, bill_tan: p.billing_tan, bill_gst: p.billing_gst })
  } else if (row.status === 'sent_to_accounts' && to === 'invoiced') {
    if (!has('ACCOUNTS')) return 'Only Accounts makes the entry'
    if (!(patch.entry_ref && patch.entry_date) || patch.gst_applicable === undefined || patch.gst_applicable === null) return 'Accounting entry reference, entry date and whether GST applies are required'
    let rate = 0
    if (patch.gst_applicable) {
      if (!e.gst) return 'GST is applicable but the training partner has no GST number'
      rate = patch.gst_rate ?? 18
    }
    const tax = row.amount
    const intra = (e.gst ?? '').slice(0, 2) === (row.bill_gst ?? '').slice(0, 2)
    const half = r2(tax * rate / 200)
    const cgst = patch.gst_applicable && intra ? half : 0
    const igst = patch.gst_applicable && !intra ? r2(tax * rate / 100) : 0
    const now = new Date()
    const fy = fyOf(now)
    const ckey = `${p.tp_id}|${fy}`
    invoiceCounters[ckey] = (invoiceCounters[ckey] ?? 0) + 1
    Object.assign(patch, {
      gst_rate: rate, taxable_value: tax, cgst, sgst: cgst, igst, total_amount: r2(tax + cgst + cgst + igst),
      invoice_no: `${e.short_code ?? e.name.slice(0, 5).toUpperCase()}/${fy}/${String(invoiceCounters[ckey]).padStart(5, '0')}`, invoice_date: iso(0), invoiced_by: demoRole, invoiced_at: now.toISOString(),
      supplier: { name: e.legal_name ?? e.name, address: e.address, city: e.city, state: e.state_name, pincode: e.pincode, pan: e.pan, gst: e.gst, cin: e.cin, email: e.email, phone: e.phone, signatory: e.authorised_signatory,
        bank_account_holder: e.bank_account_holder ?? e.legal_name ?? e.name, bank_name: e.bank_name, bank_branch: e.bank_branch, bank_account_no: e.bank_account_no, bank_ifsc: e.bank_ifsc },
    })
  } else if (row.status === 'invoiced' && to === 'submitted') {
    if (!owner) return 'Only the AVP submits the invoice to the department'
    if (!patch.submitted_on) return 'Give the date the invoice was submitted'
  } else if (row.status === 'submitted' && to === 'received') {
    if (!has('ACCOUNTS')) return 'Only Accounts records the receipt'
    if (!patch.received_on || patch.received_amount === undefined) return 'Receipt date and amount are required'
  } else return `Invalid billing step: ${row.status} to ${to}`
  return null
}

function afterInvoiceStatus(i, before) {
  if (i.status === before) return
  const lab = invLabel(i)
  if (i.status === 'sent_to_accounts') {
    notifyInvoice(['ACCOUNTS'], i, 'accounts_action', `Please make the accounting entry so the invoice can be generated: ${lab}. Department: ${i.bill_dept_name}.`)
    notifyInvoice(BILLING_OWNERS, i, 'info', `Sent to Accounts: ${lab}.`)
  }
  if (i.status === 'invoiced') notifyInvoice(BILLING_OWNERS, i, 'action', `Invoice ${i.invoice_no} is ready: ${lab}. Please submit it to the department.`)
  if (i.status === 'submitted') notifyInvoice(['ACCOUNTS'], i, 'info', `Invoice submitted to the department: ${lab}. Please record the receipt when the payment arrives.`)
  if (i.status === 'received') notifyInvoice(BILLING_OWNERS, i, 'info', `Payment received: ${lab}.`)
}

class Query {
  constructor(table) {
    this.table = table
    this.op = 'select'
    this.filters = []
    this.sel = '*'
    this.mode = null
    this.order_ = null
  }

  select(str = '*') { this.sel = str; this._selected = true; return this }
  insert(payload) { this.op = 'insert'; this.payload = payload; return this }
  update(payload) { this.op = 'update'; this.payload = payload; return this }
  delete() { this.op = 'delete'; return this }
  eq(col, val) { this.filters.push([col, val]); return this }
  is(col, val) { this.filters.push([col, val === null ? null : val]); return this }
  order(col, opts = {}) { this.order_ = { col, asc: opts.ascending !== false, nullsFirst: opts.nullsFirst }; return this }
  maybeSingle() { this.mode = 'maybe'; return this }
  // single() errors when no row matches, like the real client.
  single() { this.mode = 'one'; return this }
  then(resolve, reject) { return new Promise((r) => setTimeout(r, 120)).then(() => this.run()).then(resolve, reject) }

  run() {
    const t = this.table
    if (!tables[t]) return fail(`Unknown table ${t}`)
    const match = (r) => this.filters.every(([c, v]) => (v === null ? r[c] == null : r[c] === v))
    let rows

    if (this.op === 'insert') {
      const added = []
      for (const item of Array.isArray(this.payload) ? this.payload : [this.payload]) {
        const row = { ...item }
        if (t === 'tenders') {
          if (!has('BD')) return fail('new row violates row-level security policy for table "tenders"')
          if (tables.tenders.some((x) => x.tender_ref === row.tender_ref && x.department === row.department)) return fail('duplicate key value violates unique constraint "tender_ref_unique"', '23505')
          Object.assign(row, tender(0, row), { id: newId('t') })
          notify(['ZONE_COMMANDER'], row.id, 'decision_needed', `New tender ${labelOf(row)} needs your go / no-bid decision.`)
        } else if (t === 'tender_payment_requests') {
          if (!isAvp() || !['go', 'submitted', 'won'].includes(tables.tenders.find((x) => x.id === row.tender_id)?.status)) return fail('new row violates row-level security policy for table "tender_payment_requests"')
          if (tables.tender_payment_requests.some((x) => x.tender_id === row.tender_id && x.kind === row.kind)) return fail('duplicate key value violates unique constraint "one_request_per_kind"', '23505')
          Object.assign(row, { id: newId('r'), status: 'requested', requested_by: demoRole, created_at: new Date().toISOString() })
          notify(['ACCOUNTS'], row.tender_id, 'accounts_action', `${KIND_NAME[row.kind]} of Rs ${row.amount} for ${labelOf(tables.tenders.find((x) => x.id === row.tender_id))} needs your entry.`)
        } else if (t === 'projects') {
          const problem = insertProject(row)
          if (problem) return problem
        } else if (PROJECT_CHILDREN.includes(t)) {
          if (!childAllowed(t, row.project_id)) return fail(`new row violates row-level security policy for table "${t}"`)
          if (['project_states', 'project_job_roles', 'project_allocations'].includes(t)) {
            const master = Number(projectById(row.project_id).master_target || 0)
            if (!master) return fail('Enter the master target before allocating it')
            const same = tables[t].filter((x) => x.project_id === row.project_id && (t !== 'project_allocations' || x.dimension === row.dimension))
            const total = same.reduce((a, x) => a + Number(x.target || 0), 0) + Number(row.target || 0)
            if (total > master) return fail(`Total (${total}) cannot be more than the master target (${master})`)
          }
          if (t === 'project_tranches') {
            row.component = row.component ?? 'training'
            const total = tables.project_tranches.filter((x) => x.project_id === row.project_id && x.component === row.component).reduce((a, x) => a + Number(x.percent || 0), 0) + Number(row.percent || 0)
            if (total > 100) return fail(`${row.component} payment tranches add up to ${total} percent; they cannot be more than 100`)
          }
          if (t === 'project_tranches' && !(Number(row.percent) > 0 && Number(row.percent) <= 100)) return fail('new row violates check constraint "project_tranches_percent_check"')
          if (t === 'project_job_roles') Object.assign(row, { payable_hours: payableHours(row), cost_per_candidate: costPerCandidate(row), total_hours: totalHours(row) })
          row.id = newId(t)
        } else if (t === 'training_partners') {
          if (!isAdmin()) return fail('new row violates row-level security policy for table "training_partners"')
          row.id = newId('tp'); row.is_active = true
        } else if (t === 'training_centres') {
          if (!isAvp() || !inMyZone(row.state_id)) return fail('new row violates row-level security policy for table "training_centres"')
          const wp = tcWashroomProblem(row)
          if (wp) return fail(wp)
          if (tables.training_centres.some((x) => x.code === row.code)) return fail('duplicate key value violates unique constraint "training_centres_code_key"', '23505')
          row.id = newId('tc'); row.is_active = true
          tcCapacity(row)
        } else if (t === 'tc_projects' || t === 'tc_job_roles') {
          const problem = tcLinkProblem(t, row)
          if (problem) return fail(problem)
          if (t === 'tc_job_roles') {
            const cost = tables.project_job_roles.find((x) => x.id === row.job_role_id)?.cost_per_candidate ?? null
            row.payout_default = cost
            row.payout_per_candidate = Number(row.payout_per_candidate) > 0 ? Number(row.payout_per_candidate) : cost
            if (!(Number(row.payout_per_candidate) > 0)) return fail('The payout per candidate must be more than zero')
          }
          row.id = newId(t)
        } else if (t === 'tc_documents') {
          const tc = tcById(row.tc_id)
          if (!isAvp() || !tc || !inMyZone(tc.state_id)) return fail('new row violates row-level security policy for table "tc_documents"')
          Object.assign(row, { id: newId('d'), uploaded_by: demoRole, uploaded_at: new Date().toISOString() })
        } else if (t === 'batches') {
          if (!BATCH_ROLES.some(has)) return fail('new row violates row-level security policy for table "batches"')
          const problem = validateBatch(row, null)
          if (problem) return fail(problem)
          Object.assign(row, { id: newId('b'), code: `B-${new Date().getFullYear()}-${String(tables.batches.length + 1).padStart(5, '0')}`, residential_candidates: Number(row.residential_candidates || 0), candidates: Number(row.candidates), certification_date: null, placement_submission_date: null, handholding_submission_date: null, assessment_date: row.assessment_date ?? null, on_hold: false, created_by: demoRole })
        } else if (t === 'project_documents') {
          if (!(isAvp() || has('ACCOUNTS'))) return fail('new row violates row-level security policy for table "project_documents"')
          Object.assign(row, { id: newId('d'), uploaded_by: demoRole, uploaded_at: new Date().toISOString() })
        } else if (t === 'tender_documents') {
          Object.assign(row, { id: newId('d'), uploaded_by: demoRole, uploaded_at: new Date().toISOString() })
        } else if (t === 'trades' || t === 'districts') {
          if (!isAdmin()) return fail(`new row violates row-level security policy for table "${t}"`)
          if (tables[t].some((x) => x.code === row.code && (t === 'trades' || x.state_id === row.state_id))) return fail(`duplicate key value violates unique constraint "${t}_code_key"`, '23505')
          row.id = newId(t)
        } else if (t === 'schemes') {
          if (!isAdmin()) return fail('new row violates row-level security policy for table "schemes"')
          if (tables.schemes.some((x) => x.code === row.code)) return fail('duplicate key value violates unique constraint "schemes_code_key"', '23505')
          row.id = `sc-${row.code}`
        } else row.id = row.id ?? newId(t)
        tables[t].push(row)
        if (t === 'batches') refreshBatchInvoices(row)
        added.push(row)
      }
      rows = added
    } else if (this.op === 'update') {
      rows = visibleRows(t).filter(match)
      for (const row of rows) {
        let problem = null
        if (t === 'tenders') {
          if (!(has('BD') || isAvp())) return fail('Not allowed')
          problem = guardTenderUpdate(row, this.payload)
          if (!problem && this.payload.status && (this.payload.status !== row.status || this.payload.decision_note !== undefined)) {
            if (['go', 'no_go'].includes(this.payload.status)) Object.assign(this.payload, { decided_by: demoRole, decided_at: new Date().toISOString() })
            if (this.payload.status === 'submitted') this.payload.submitted_at = new Date().toISOString()
          }
        } else if (t === 'projects') {
          problem = guardProjectUpdate(row, this.payload)
        } else if (t === 'batches') {
          if (!BATCH_ROLES.some(has)) return fail('Not allowed')
          problem = validateBatch({ ...row, ...this.payload }, row)
        } else if (t === 'batch_invoices') {
          if (!['ZONE_COMMANDER', 'ACCOUNTS'].some(has)) return fail('Not allowed')
          problem = guardInvoiceUpdate(row, this.payload)
        } else if (t === 'training_centres') {
          if (!isAvp() || !inMyZone(row.state_id)) return fail('Not allowed')
          const wp = tcWashroomProblem({ ...row, ...this.payload })
          if (wp) return fail(wp)
        } else if (t === 'training_partners') {
          if (!isAdmin()) return fail('Not allowed')
        } else if (t === 'tc_job_roles') {
          const tc = tcById(row.tc_id)
          if (!isAvp() || !tc || !inMyZone(tc.state_id)) return fail('Not allowed')
          problem = guardPayoutUpdate(row, this.payload)
        } else if (t === 'schemes') {
          if (!isAdmin()) return fail('Only Head - Govt Projects can change schemes')
        } else if (t === 'tender_payment_requests') {
          const to = this.payload.status
          if (row.status === 'requested' && ['entered', 'not_required'].includes(to)) {
            if (!has('ACCOUNTS')) problem = 'Only Accounts makes the entry'
            else if (to === 'entered' && !this.payload.entry_ref) problem = 'Accounts entry reference is required'
            else if (to === 'entered') this.payload.entered_on = iso(0)
          } else if (row.status === 'entered' && to === 'paid') {
            if (!has('PAYMENT')) problem = 'Only the Payment team makes the payment'
            else if (!(this.payload.paid_on && this.payload.reference_no && this.payload.proof_path)) problem = 'Date paid, reference number and proof document are required'
          } else problem = `Invalid step: ${row.status} to ${to}`
        }
        if (problem) return fail(problem)
      }
      for (const row of rows) {
        const before = row.status
        Object.assign(row, this.payload, { updated_at: new Date().toISOString() })
        if (t === 'projects') afterProjectStatus(row, before)
        if (t === 'batches') refreshBatchInvoices(row)
        if (t === 'training_centres') tcCapacity(row)
        if (t === 'batch_invoices') afterInvoiceStatus(row, before)
        if (t === 'tenders' && row.status !== before) {
          const lab = labelOf(row)
          if (row.status === 'go') notify(['BD'], row.id, 'info', `AVP decided to bid (Go): ${lab}. Please help prepare the bid.`)
          if (row.status === 'no_go') notify(['BD'], row.id, 'info', `AVP decided No bid: ${lab}.`)
          if (row.status === 'submitted') notify(['BD'], row.id, 'info', `Bid submitted: ${lab}.`)
          if (row.status === 'won') { notify(['BD', 'ACCOUNTS'], row.id, 'info', `Tender won: ${lab}.`); notify(['ZONE_COMMANDER'], row.id, 'action', `Tender won: ${lab}. Next step is project creation and any PBG request.`) }
          if (row.status === 'lost') notify(['BD', 'ZONE_COMMANDER'], row.id, 'info', `Tender lost: ${lab}.`)
        }
        if (t === 'tender_payment_requests' && row.status !== before) {
          const tn = tables.tenders.find((x) => x.id === row.tender_id)
          const lab = labelOf(tn)
          const kind = KIND_NAME[row.kind]
          if (row.status === 'entered') {
            notify(['PAYMENT'], row.tender_id, 'payment_action', `Please pay ${kind} of Rs ${row.amount} for ${lab}. Accounts entry: ${row.entry_ref}.`)
            notify(['ZONE_COMMANDER'], row.tender_id, 'info', `Accounts has entered the ${kind} request for ${lab}. It now waits for the Payment team.`)
          }
          if (row.status === 'paid') notify(['ZONE_COMMANDER'], row.tender_id, 'info', `${kind} paid for ${lab} (ref ${row.reference_no}). Proof is uploaded.`)
          if (row.status === 'not_required') notify(['ZONE_COMMANDER'], row.tender_id, 'info', `Accounts marked the ${kind} request for ${lab} as not required.`)
          if (['paid', 'not_required'].includes(row.status) && tn.status === 'go' && !tables.tender_payment_requests.some((r) => r.tender_id === row.tender_id && ['requested', 'entered'].includes(r.status))) {
            notify(['ZONE_COMMANDER'], row.tender_id, 'action', `All fee / EMD / PBG requests are complete for ${lab}. The bid can now be submitted.`)
          }
        }
      }
    } else if (this.op === 'delete') {
      rows = visibleRows(t).filter(match)
      if (t === 'tc_projects' || t === 'tc_job_roles') {
        if (!isAvp()) return { data: null, error: null }
        if (t === 'tc_projects') {
          const gone = rows.map((r) => r.tc_id + r.project_id)
          tables.tc_job_roles = tables.tc_job_roles.filter((j) => { const jr = tables.project_job_roles.find((x) => x.id === j.job_role_id); return !gone.includes(j.tc_id + jr?.project_id) })
        }
        tables[t] = tables[t].filter((r) => !rows.includes(r))
        return { data: null, error: null }
      }
      if (t === 'tc_documents') {
        if (!isAvp()) return { data: null, error: null }
        tables[t] = tables[t].filter((r) => !rows.includes(r))
        return { data: null, error: null }
      }
      if (!PROJECT_CHILDREN.includes(t)) return fail('Delete is not allowed')
      for (const r of rows) if (!childAllowed(t, r.project_id)) return fail(`Not allowed to change ${t} now`)
      tables[t] = tables[t].filter((r) => !rows.includes(r))
      return { data: null, error: null }
    } else {
      rows = visibleRows(t).filter(match)
    }

    if (this.order_) {
      const { col, asc, nullsFirst } = this.order_
      rows = [...rows].sort((a, b) => {
        const av = a[col]; const bv = b[col]
        if (av == null && bv == null) return 0
        if (av == null) return nullsFirst ? -1 : 1
        if (bv == null) return nullsFirst ? 1 : -1
        return (av > bv ? 1 : av < bv ? -1 : 0) * (asc ? 1 : -1)
      })
    }
    const out = rows.map((r) => project(t, r, this.sel))
    if (this.op !== 'select' && !this._selected) return { data: null, error: null }
    if (this.mode) return out.length ? { data: out[0], error: null } : (this.mode === 'maybe' ? { data: null, error: null } : fail('No rows found'))
    return { data: out, error: null }
  }
}

// Sample data so every connection can be checked: five approved projects (three ICA entities, three zones), seven centres
// with their projects, job roles and payouts, and nine batches at every stage (not started, running, completed, assessed,
// certified, placed, hold) with bills at every billing step. Demo mode only.
function seedProject(c) {
  const pid = c.id
  tables.projects.push({
    id: pid, scheme_id: 'sc-PMV', tp_id: c.tp, code: c.code, name: c.name, tender_id: null, department: c.dept,
    master_target: c.master, project_value: c.value, stay_type: c.stay, hours_per_day: 8, work_order_no: c.wo, work_order_date: iso(-200),
    start_date: iso(-190), end_date: iso(300), payment_terms: 'Paid in tranches against milestones', status: 'active', created_by: 'ZONE_COMMANDER',
    approved_by: 'demo-admin', approved_at: new Date().toISOString(), approval_note: null, submitted_at: null, resume_status: null,
    billing_dept_name: c.dept, billing_account_no: c.acct, billing_pan: c.pan, billing_tan: c.tan, billing_gst: c.gst,
    created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
  })
  for (const st of c.states) tables.project_states.push({ id: newId('ps'), project_id: pid, state_id: stateId(st), target: Math.round(c.master / c.states.length) })
  for (const r of c.roles) {
    const jr = { id: r.id, project_id: pid, trade_id: r.trade, target: r.target, theory_hours: 40, practical_hours: 160, ojt_hours: 100, ojt_paid: false, rate_per_hour: r.rate, holiday_days: 4 }
    Object.assign(jr, { payable_hours: payableHours(jr), cost_per_candidate: costPerCandidate(jr), total_hours: totalHours(jr) })
    tables.project_job_roles.push(jr)
  }
  c.rates.forEach(([loc, rate], i) => tables.project_residential_rates.push({ id: `rr-${pid}-${i}`, project_id: pid, category: `Category ${i + 1}`, location: loc, rate_per_day: rate }))
  const tr = [['training', 1, 'Tranche 1', 30, 'Batch start date', 10], ['training', 2, 'Tranche 2', 30, 'Certification date', 0], ['training', 3, 'Tranche 3', 40, 'Handholding submission date', 7]]
  if (c.stay !== 'non_residential') tr.push(['residential', 1, 'Residential tranche 1', 100, 'Batch start date', 10])
  for (const [component, seq, name, percent, milestone, offset_days] of tr) tables.project_tranches.push({ id: newId('tr'), project_id: pid, component, seq, name, percent, milestone, offset_days })
}

function seedCentre(c) {
  const tc = { id: c.id, code: c.code, name: c.name, tp_id: c.tp, state_id: stateId(c.state), district_id: null, location: c.city, address: c.address, capacity: 0,
    cap_boys_non_residential: c.cap[0], cap_girls_non_residential: c.cap[1], cap_boys_residential: c.cap[2], cap_girls_residential: c.cap[3],
    tools: c.tools, infrastructure: c.infra, nsdc_tc_id: c.nsdc ?? null, washroom_boys: 2, washroom_girls: 2, offers_residential: c.res, is_active: c.active !== false }
  tcCapacity(tc)
  tables.training_centres.push(tc)
  for (const [pid, roleId, payout] of c.links) {
    if (!tables.tc_projects.some((x) => x.tc_id === c.id && x.project_id === pid)) tables.tc_projects.push({ id: `tcp-${c.id}-${pid}`, tc_id: c.id, project_id: pid })
    const cost = tables.project_job_roles.find((x) => x.id === roleId).cost_per_candidate
    tables.tc_job_roles.push({ id: `tcj-${c.id}-${roleId}`, tc_id: c.id, job_role_id: roleId, payout_default: cost, payout_per_candidate: payout ?? cost })
  }
  for (const d of c.docs ?? []) tables.tc_documents.push({ id: newId('d'), tc_id: c.id, doc_type: d[0], doc_name: null, file_name: d[1], storage_path: `demo/${d[1]}`, uploaded_by: 'ZONE_COMMANDER', uploaded_at: new Date().toISOString() })
}

function seedBatch(c) {
  const b = { id: c.id, code: c.code, project_id: c.project, tc_id: c.tc, job_role_id: c.role, candidates: c.n, residential_candidates: c.res ?? 0,
    start_date: iso(c.s), end_date: iso(c.e), assessment_date: c.a !== undefined ? iso(c.a) : null, certification_date: c.c !== undefined ? iso(c.c) : null,
    placement_submission_date: c.p !== undefined ? iso(c.p) : null, handholding_submission_date: c.h !== undefined ? iso(c.h) : null, on_hold: Boolean(c.hold), created_by: 'TC_CM' }
  tables.batches.push(b)
  refreshBatchInvoices(b)
  return b
}

// Moves a bill through the billing steps with the same rules as the real flow (roles switched for each step).
function seedBillSteps(batchId, billNo, upTo, gst = true) {
  const inv = tables.batch_invoices.find((i) => i.batch_id === batchId && i.bill_no === billNo)
  if (!inv) return
  const steps = [
    ['sent_to_accounts', 'ZONE_COMMANDER', {}],
    ['invoiced', 'ACCOUNTS', { entry_ref: `ACC/2026/${String(100 + billNo + inv.id.length)}`, entry_date: iso(-1), gst_applicable: gst, gst_rate: gst ? 18 : 0 }],
    ['submitted', 'ZONE_COMMANDER', { submitted_on: iso(-1) }],
    ['received', 'ACCOUNTS', { received_on: iso(0), received_amount: null }],
  ]
  const prev = [demoRole, demoZone]
  for (const [to, role, extra] of steps) {
    demoRole = role
    const patch = { status: to, ...extra }
    if (to === 'received') patch.received_amount = inv.total_amount
    const problem = guardInvoiceUpdate(inv, patch)
    if (problem) { console.warn('demo seed:', problem); break }
    Object.assign(inv, patch)
    if (to === upTo) break
  }
  ;[demoRole, demoZone] = prev
}

function seedDemoBilling() {
  seedProject({ id: 'p-seed', code: 'PRJ-PMV-2026-0000', name: 'Gujarat PM Vishwakarma skilling 2026', dept: 'Gujarat Skill Development Mission', tp: 'tp-1', master: 1000, value: 6000000, stay: 'both', wo: 'GSDM/WO/2026/118',
    acct: '39201744852', pan: 'AAAGG1234C', tan: 'AHMG01234B', gst: '24AAAGG1234C1ZV', states: ['GJ'], roles: [{ id: 'jr-seed', trade: 'tr-2', target: 1000, rate: 30 }], rates: [['Ahmedabad', 375], ['Mehsana', 325], ['Kheralu', 250]] })
  seedProject({ id: 'p-ka', code: 'PRJ-PMV-2026-0001', name: 'Karnataka PM Vishwakarma skilling 2026', dept: 'Karnataka Skill Development Corporation', tp: 'tp-1', master: 600, value: 3600000, stay: 'non_residential', wo: 'KSDC/WO/2026/044',
    acct: '52010098321', pan: 'AAAGK2345D', tan: 'BLRK04567C', gst: '29AAAGK2345D1ZP', states: ['KA'], roles: [{ id: 'jr-ka', trade: 'tr-1', target: 600, rate: 30 }], rates: [] })
  seedProject({ id: 'p-rj', code: 'PRJ-PMV-2026-0002', name: 'Rajasthan PM Vishwakarma skilling 2026', dept: 'Rajasthan Skill and Livelihood Development Corporation', tp: 'tp-2', master: 800, value: 4800000, stay: 'both', wo: 'RSLDC/WO/2026/071',
    acct: '71200033411', pan: 'AAAGR3456E', tan: 'JPRR05678D', gst: '08AAAGR3456E1ZM', states: ['RJ'], roles: [{ id: 'jr-rj1', trade: 'tr-3', target: 400, rate: 28 }, { id: 'jr-rj2', trade: 'tr-4', target: 400, rate: 32 }], rates: [['Jaipur', 350], ['Jodhpur', 300]] })
  seedProject({ id: 'p-wb', code: 'PRJ-PMV-2026-0003', name: 'West Bengal PM Vishwakarma skilling 2026', dept: 'West Bengal State Council for Vocational Training', tp: 'tp-3', master: 500, value: 3000000, stay: 'residential', wo: 'WBSCVT/WO/2026/019',
    acct: '90110022557', pan: 'AAAGW4567F', tan: 'CALW06789E', gst: '19AAAGW4567F1ZK', states: ['WB'], roles: [{ id: 'jr-wb', trade: 'tr-5', target: 500, rate: 30 }], rates: [['Kolkata', 400]] })
  seedProject({ id: 'p-mp', code: 'PRJ-PMV-2026-0004', name: 'Madhya Pradesh PM Vishwakarma skilling 2026', dept: 'MP State Skill Development Society', tp: 'tp-1', master: 300, value: 1800000, stay: 'non_residential', wo: 'MPSSDS/WO/2026/052',
    acct: '61000044120', pan: 'AAAGM5678G', tan: 'BPLM07890F', gst: '23AAAGM5678G1ZH', states: ['MP'], roles: [{ id: 'jr-mp', trade: 'tr-6', target: 300, rate: 32 }], rates: [] })

  seedCentre({ id: 'tc-1', code: 'TC-GJ-001', name: 'Ahmedabad Skill Centre', tp: 'tp-1', state: 'GJ', city: 'Ahmedabad', address: 'Naroda, Ahmedabad', cap: [40, 40, 20, 20], res: true, nsdc: 'TC-NSDC-12345',
    tools: 'Sewing machines, overlockers, cutting tables', infra: '3 classrooms, hostel for 40, separate washrooms', links: [['p-seed', 'jr-seed']], docs: [['rent_agreement', 'Ahmedabad rent agreement.pdf'], ['electricity_bill', 'Electricity bill Nov.pdf'], ['centre_drawing', 'Centre drawing.pdf']] })
  seedCentre({ id: 'tc-2', code: 'TC-GJ-002', name: 'Mehsana Skill Centre', tp: 'tp-1', state: 'GJ', city: 'Mehsana', address: 'Mehsana', cap: [40, 40, 0, 0], res: false, tools: 'Sewing machines', infra: '2 classrooms', links: [['p-seed', 'jr-seed', 5500]], docs: [['rent_agreement', 'Mehsana rent agreement.pdf']] })
  seedCentre({ id: 'tc-3', code: 'TC-KA-001', name: 'Bengaluru Skill Centre', tp: 'tp-1', state: 'KA', city: 'Bengaluru', address: 'Peenya, Bengaluru', cap: [30, 30, 0, 0], res: false, nsdc: 'TC-NSDC-22871', tools: 'Carpentry workshop tools', infra: 'Workshop, 2 classrooms', links: [['p-ka', 'jr-ka']], docs: [['rent_agreement', 'Bengaluru lease.pdf']] })
  seedCentre({ id: 'tc-4', code: 'TC-RJ-001', name: 'Jaipur Skill Centre', tp: 'tp-2', state: 'RJ', city: 'Jaipur', address: 'Sanganer, Jaipur', cap: [30, 30, 20, 20], res: true, tools: 'Potter wheels, kiln, forge', infra: 'Hostel for 40, 3 classrooms', links: [['p-rj', 'jr-rj1'], ['p-rj', 'jr-rj2']], docs: [['rent_agreement', 'Jaipur rent agreement.pdf'], ['centre_drawing', 'Jaipur drawing.pdf']] })
  seedCentre({ id: 'tc-5', code: 'TC-RJ-002', name: 'Jodhpur Skill Centre', tp: 'tp-2', state: 'RJ', city: 'Jodhpur', address: 'Basni, Jodhpur', cap: [25, 25, 0, 0], res: false, tools: 'Forge, anvils', infra: '2 classrooms', links: [['p-rj', 'jr-rj2']], docs: [] })
  seedCentre({ id: 'tc-6', code: 'TC-WB-001', name: 'Kolkata Skill Centre', tp: 'tp-3', state: 'WB', city: 'Kolkata', address: 'Salt Lake, Kolkata', cap: [0, 0, 25, 25], res: true, tools: 'Masonry practice yard', infra: 'Hostel for 50, practice yard', links: [['p-wb', 'jr-wb']], docs: [['rent_agreement', 'Kolkata rent agreement.pdf'], ['electricity_bill', 'Kolkata electricity bill.pdf']] })
  seedCentre({ id: 'tc-7', code: 'TC-MP-001', name: 'Indore Skill Centre (closed)', tp: 'tp-1', state: 'MP', city: 'Indore', address: 'Vijay Nagar, Indore', cap: [20, 20, 0, 0], res: false, active: false, tools: 'Jewellery workbenches', infra: '2 classrooms', links: [['p-mp', 'jr-mp']], docs: [] })

  // 1 Running at Mehsana, Completed at Ahmedabad (billing due), 2 Karnataka: Assessed and Running (bill due today)
  seedBatch({ id: 'b-seed-1', code: 'B-2026-00001', project: 'p-seed', tc: 'tc-1', role: 'jr-seed', n: 30, res: 15, s: -40, e: -10 })
  seedBatch({ id: 'b-seed-2', code: 'B-2026-00002', project: 'p-seed', tc: 'tc-2', role: 'jr-seed', n: 25, s: -5, e: 25 })
  const b3 = seedBatch({ id: 'b-3', code: 'B-2026-00003', project: 'p-ka', tc: 'tc-3', role: 'jr-ka', n: 30, s: -80, e: -50, a: -45 })
  seedBillSteps(b3.id, 1, 'received')
  seedBatch({ id: 'b-4', code: 'B-2026-00004', project: 'p-ka', tc: 'tc-3', role: 'jr-ka', n: 28, s: -10, e: 20 })
  // 3 Rajasthan: Completed (bill sent to Accounts), Certified (bills invoiced and submitted)
  const b5 = seedBatch({ id: 'b-5', code: 'B-2026-00005', project: 'p-rj', tc: 'tc-4', role: 'jr-rj1', n: 40, res: 20, s: -30, e: -5 })
  seedBillSteps(b5.id, 1, 'sent_to_accounts')
  const b6 = seedBatch({ id: 'b-6', code: 'B-2026-00006', project: 'p-rj', tc: 'tc-5', role: 'jr-rj2', n: 25, s: -95, e: -65, a: -60, c: -50 })
  seedBillSteps(b6.id, 1, 'received'); seedBillSteps(b6.id, 2, 'submitted')
  // 4 West Bengal (Rojgar Vikas, no GST): Placed with every bill received; and one on Hold
  const b7 = seedBatch({ id: 'b-7', code: 'B-2026-00007', project: 'p-wb', tc: 'tc-6', role: 'jr-wb', n: 30, res: 30, s: -170, e: -140, a: -135, c: -125, p: -100, h: -90 })
  for (const n of [1, 2, 3]) seedBillSteps(b7.id, n, 'received', false)
  seedBatch({ id: 'b-8', code: 'B-2026-00008', project: 'p-wb', tc: 'tc-6', role: 'jr-wb', n: 24, res: 24, s: -20, e: 10, hold: true })
  // 5 Madhya Pradesh: not started (centre since closed: no new batches can be added)
  seedBatch({ id: 'b-9', code: 'B-2026-00009', project: 'p-mp', tc: 'tc-7', role: 'jr-mp', n: 20, s: 15, e: 45 })

  // bill notifications again, from the final state: only bills still waiting are flagged to the AVP of their zone
  tables.notifications = tables.notifications.filter((n) => !n.invoice_id)
  for (const i of tables.batch_invoices) {
    if (i.status === 'pending' && i.due_date && i.due_date <= iso(0) && i.amount !== null) {
      notifyInvoice(BILLING_OWNERS, i, 'billing_due', `Billing due: ${invLabel(i)}. Please approve and send it to Accounts.`)
      i.due_notified_at = new Date().toISOString()
    } else if (i.status === 'sent_to_accounts') notifyInvoice(['ACCOUNTS'], i, 'accounts_action', `Please make the accounting entry so the invoice can be generated: ${invLabel(i)}. Department: ${i.bill_dept_name}.`)
    else if (i.status === 'invoiced') notifyInvoice(BILLING_OWNERS, i, 'action', `Invoice ${i.invoice_no} is ready: ${invLabel(i)}. Please submit it to the department.`)
  }
}
seedDemoBilling()

export const demoClient = {
  from: (table) => new Query(table),
  rpc: async (name) => {
    if (name === 'list_avps') return { data: tables.profiles.filter((p) => p.id.startsWith('avp-')).map(({ id, full_name }) => ({ id, full_name })), error: null }
    return { data: null, error: { message: `Unknown function ${name}` } }
  },
  storage: {
    from: () => ({
      upload: async (path, file) => { files.set(path, file); return { data: { path }, error: null } },
      createSignedUrl: async (path) => {
        const f = files.get(path)
        const signedUrl = f ? URL.createObjectURL(f) : 'data:text/plain,Demo%20file%20-%20no%20real%20file%20is%20stored%20in%20demo%20mode'
        return { data: { signedUrl }, error: null }
      },
    }),
  },
  auth: {
    getSession: async () => ({ data: { session: null } }),
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    signOut: async () => ({ error: null }),
  },
}
