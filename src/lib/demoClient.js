import { costPerCandidate, missingItems, payableHours, totalHours } from './projects'

// A tiny in-memory stand-in for the Supabase client, used only in the dev server with the
// dev identity switched on and no Supabase keys. It lets every screen be tried without a
// database. Data lives in the browser tab and resets on reload. It copies the main business
// rules of the real database (see database/006_tenders.sql) but is NOT a security check.

let demoRole = null
export function setDemoRole(role) {
  demoRole = role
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
    { id: 'demo-admin', full_name: 'Demo HO Admin', email: 'admin@demo', is_active: true },
    { id: 'avp-1', full_name: 'AVP 1 (West, South, Delhi)', email: 'avp1@demo', is_active: true },
    { id: 'avp-2', full_name: 'AVP 2 (North)', email: 'avp2@demo', is_active: true },
    { id: 'avp-3', full_name: 'AVP 3 (East, North-East)', email: 'avp3@demo', is_active: true },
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
    { id: 'tp-1', name: 'Shree Skill Academy', is_active: true },
    { id: 'tp-2', name: 'Bharat Vocational Trust', is_active: true },
    { id: 'tp-3', name: 'Udyam Training Services', is_active: true },
  ],
  projects: [],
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
  project_tps: [],
  project_documents: [],
  tender_documents: [
    { id: 'd-1', tender_id: 't-2', doc_type: 'tender_notice', doc_name: null, file_name: 'KSDC tender notice.pdf', storage_path: 'demo/notice.pdf', uploaded_by: 'demo-bd', uploaded_at: new Date().toISOString() },
  ],
}

const RELATIONS = {
  tenders: { states: { fk: 'state_id', table: 'states' }, schemes: { fk: 'scheme_id', table: 'schemes' } },
  states: { zones: { fk: 'zone_id', table: 'zones' } },
  tender_payment_requests: { tenders: { fk: 'tender_id', table: 'tenders' } },
  project_job_roles: { trades: { fk: 'trade_id', table: 'trades' } },
  project_allocations: { districts: { fk: 'district_id', table: 'districts' } },
  districts: { states: { fk: 'state_id', table: 'states' } },
  projects: { schemes: { fk: 'scheme_id', table: 'schemes' }, tenders: { fk: 'tender_id', table: 'tenders' } },
  project_states: { states: { fk: 'state_id', table: 'states' } },
  project_tps: { training_partners: { fk: 'tp_id', table: 'training_partners' } },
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

function visibleRows(table) {
  const rows = tables[table]
  if (table === 'notifications') return rows.filter((n) => n.user_id === demoRole)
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
const PROJECT_CHILDREN = ['project_residential_rates', 'project_states', 'project_allocations', 'project_job_roles', 'project_tranches', 'project_tps']
const projectById = (id) => tables.projects.find((p) => p.id === id)
const projectLabel = (p) => `${p.code} - ${p.name}`

export function projectMissing(projectId) {
  const rows = (t) => tables[t].filter((r) => r.project_id === projectId)
  return missingItems(projectById(projectId), {
    states: rows('project_states'), jobRoles: rows('project_job_roles'), allocations: rows('project_allocations'),
    tranches: rows('project_tranches'), partners: rows('project_tps'), rates: rows('project_residential_rates'),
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
    if (row.status === 'pending_approval') return 'The project is waiting for approval. It can be edited again once it is returned or approved'
    if (isAdmin() && row.status === 'draft') return 'HO Admin does not edit a draft project'
  }
  if (!patch.status || patch.status === row.status) return isAvp() || isAdmin() ? null : 'Not allowed'
  const to = patch.status
  if (row.status === 'draft' && to === 'pending_approval') {
    if (!isAvp()) return 'Only the AVP who created the project can submit it'
    const missing = projectMissing(row.id)
    if (missing.length) return `Project is not complete. Missing: ${missing.join('; ')}`
    patch.submitted_at = new Date().toISOString()
    patch.approval_note = null
  } else if (row.status === 'pending_approval' && to === 'active') {
    if (!isAdmin()) return 'Only HO Admin can approve a project'
    if (row.created_by === demoRole) return 'A project cannot be approved by the person who created it'
    patch.approved_by = demoRole
    patch.approved_at = new Date().toISOString()
  } else if (row.status === 'pending_approval' && to === 'draft') {
    if (!isAdmin()) return 'Only HO Admin can return a project'
    if (!patch.approval_note) return 'Give a reason when returning a project'
  } else if (row.status === 'active' && to === 'closed') {
    if (!isAdmin()) return 'Only HO Admin can close a project'
  } else return `Invalid status change: ${row.status} to ${to}`
  return null
}

function afterProjectStatus(row, before) {
  if (row.status === before) return
  const lab = projectLabel(row)
  if (row.status === 'pending_approval') notifyProject(['HO_ADMIN'], row.id, 'approval_needed', `Project ${lab} is waiting for your approval.`)
  if (row.status === 'active') {
    notifyProject(['ZONE_COMMANDER'], row.id, 'info', `Project approved: ${lab}.`)
    notifyProject(['ACCOUNTS', 'BD'], row.id, 'info', `Project approved: ${lab}. Billing milestones are now set.`)
  }
  if (row.status === 'draft') notifyProject(['ZONE_COMMANDER'], row.id, 'action', `Project returned: ${lab}. Reason: ${row.approval_note ?? '-'}`)
  if (row.status === 'closed') notifyProject(['ACCOUNTS'], row.id, 'info', `Project closed: ${lab}.`)
}

// Parts of a project (states, split, job roles, tranches, partners) can be changed by the AVP in draft,
// active and closed, and by HO Admin when active or closed; never while waiting for approval.
function childAllowed(table, projectId) {
  const p = projectById(projectId)
  if (!p || p.status === 'pending_approval') return false
  return isAvp() || (isAdmin() && ['active', 'closed'].includes(p.status))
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
        } else if (t === 'schemes') {
          if (!isAdmin()) return fail('Only HO Admin can change schemes')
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
