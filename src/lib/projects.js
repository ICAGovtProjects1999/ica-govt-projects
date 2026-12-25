// Project rules shared by the project screens. The database (database/010_projects.sql) enforces
// the same rules; these only decide what the screens show.

export const PROJECT_STATUS = {
  draft: { label: 'Draft', note: 'Being prepared by the AVP' },
  revising: { label: 'On hold - changes being prepared', note: 'On hold while the AVP prepares changes. Training and batches continue' },
  pending_approval: { label: 'Waiting for approval', note: 'With Head - Govt Projects for approval' },
  active: { label: 'Active', note: 'Approved and running' },
  closed: { label: 'Closed', note: 'Project completed' },
}

export const PROJECT_DOC_TYPES = {
  work_order: 'Work order',
  agreement: 'Agreement / contract',
  approval_note: 'Approval note',
  other: 'Other',
}

export const GENDERS = ['Male', 'Female', 'Transgender']
export const CASTES = ['General', 'OBC', 'SC', 'ST', 'Minority', 'Other']
export const POVERTY = ['BPL', 'APL']
// Splits of the master target other than state-wise and job-role-wise (those two are always required).
export const SPLITS = [
  { key: 'residential', label: 'Residential / non-residential-wise', categories: ['Residential', 'Non-residential'], onlyBoth: true },
  { key: 'gender', label: 'Gender-wise', categories: GENDERS },
  { key: 'caste', label: 'Caste category-wise', categories: CASTES },
  { key: 'poverty', label: 'BPL / APL-wise', categories: POVERTY },
]

// Events that make a payment tranche due. The tranche falls due "days after" the event, worked out per batch
// when the training centre records the event date (batch start date, batch end date, certification date, placement submission date, handholding submission date).
export const MILESTONES = [
  'Batch start date', 'Batch end date', 'Certification date', 'Placement submission date', 'Handholding submission date',
]

export const STAY_TYPES = {
  non_residential: { label: 'Non-residential', note: 'Training only.' },
  residential: { label: 'Residential', note: 'Every candidate stays at the centre. Training and residential are paid through separate tranches.' },
  both: { label: 'Residential and non-residential (both)', note: 'In a batch, some candidates opt for the residential facility and some do not. Residential is billed only for those who opt for it.' },
}
export const hasResidential = (p) => Boolean(p?.stay_type) && p.stay_type !== 'non_residential'

// Residential training days for a job role = total hours (theory + practical + OJT) / hours per day, rounded up,
// plus holidays entered by the AVP.
export const totalHours = (r) => Number(r.theory_hours || 0) + Number(r.practical_hours || 0) + Number(r.ojt_hours || 0)
export const trainingDays = (r, hoursPerDay = 8) => {
  const h = Number(hoursPerDay) > 0 ? Number(hoursPerDay) : 8
  return totalHours(r) > 0 ? Math.ceil(totalHours(r) / h) + Number(r.holiday_days || 0) : 0
}
// Residential cost per candidate = training days x rate per day at the centre's location.
export const residentialCostPerCandidate = (r, hoursPerDay, ratePerDay) => trainingDays(r, hoursPerDay) * Number(ratePerDay || 0)
// A fixed residential cost per candidate on the job role wins; otherwise training days x the location's rate per day.
export const hasFixedResidential = (r) => Number(r?.residential_cost_per_candidate || 0) > 0
export const residentialCost = (r, hoursPerDay, ratePerDay) => (hasFixedResidential(r) ? Number(r.residential_cost_per_candidate) : residentialCostPerCandidate(r, hoursPerDay, ratePerDay))

export function projectPermissions(roles, project) {
  const avp = roles.includes('ZONE_COMMANDER')
  const admin = roles.includes('HO_ADMIN')
  const status = project?.status
  const preparing = ['draft', 'revising'].includes(status)
  return {
    create: avp,
    // An approved or closed project is changed only through a revision: the AVP starts it (project on hold),
    // submits the changes, and Head - Govt Projects must approve them. Nobody edits while the changes wait for approval.
    startRevision: avp && ['active', 'closed'].includes(status),
    edit: Boolean(project) && avp && preparing,
    submit: avp && preparing,
    approve: admin && status === 'pending_approval',
    close: admin && status === 'active',
    upload: (avp || roles.includes('ACCOUNTS')) && Boolean(project),
  }
}

// A project is on hold while changes are being prepared or wait for approval; training carries on regardless.
export const isOnHold = (project) => project?.status === 'revising' || (project?.status === 'pending_approval' && Boolean(project?.resume_status))

// Training hours a candidate is paid for: OJT counts only when the scheme pays for it.
export const payableHours = (r) => Number(r.theory_hours || 0) + Number(r.practical_hours || 0) + (r.ojt_paid ? Number(r.ojt_hours || 0) : 0)
// Cost per candidate for a job role = payable hours x rate per hour.
export const costPerCandidate = (r) => payableHours(r) * Number(r.rate_per_hour || 0)
// Value of the job role at its target = target x cost per candidate.
export const roleValue = (r) => Number(r.target || 0) * costPerCandidate(r)

const sum = (rows, key = 'target') => rows.reduce((a, r) => a + Number(r[key] || 0), 0)
export const round2 = (n) => Math.round(n * 100) / 100

// What is still missing before the AVP can submit (same list as app.project_missing in the database).
export function missingItems(project, { states = [], jobRoles = [], allocations = [], tranches = [], rates = [] }) {
  const out = []
  if (!project.work_order_no || !project.work_order_date) out.push('work order number and date')
  if (!project.start_date || !project.end_date) out.push('start and end dates')
  const master = Number(project.master_target || 0)
  if (master <= 0) {
    out.push('master target (total number of candidates)')
  } else {
    const st = sum(states)
    if (st !== master) out.push(`state-wise targets adding up to the master target (now ${st} of ${master})`)
    const jr = sum(jobRoles)
    if (jr !== master) out.push(`job role targets adding up to the master target (now ${jr} of ${master})`)
    for (const dim of ['district', 'gender', 'caste', 'poverty', 'residential']) {
      const t = sum(allocations.filter((a) => a.dimension === dim))
      if (t > 0 && t !== master) out.push(`${dim}-wise targets adding up to the master target (now ${t} of ${master})`)
    }
  }
  if (jobRoles.some((r) => payableHours(r) <= 0 || Number(r.rate_per_hour || 0) <= 0)) out.push('training hours and rate per hour for every job role')
  const pct = round2(sum(tranches.filter((t) => (t.component ?? 'training') === 'training'), 'percent'))
  if (pct !== 100) out.push(`training payment tranches adding up to 100 percent (now ${pct})`)
  if (hasResidential(project)) {
    if (rates.length === 0 && jobRoles.some((r) => !hasFixedResidential(r))) out.push('a residential cost per candidate for every job role (or a residential rate per day)')
    const rp = round2(sum(tranches.filter((t) => t.component === 'residential'), 'percent'))
    if (rp !== 100) out.push(`residential payment tranches adding up to 100 percent (now ${rp})`)
  }
  if (!project.tp_id) out.push('the training partner (ICA entity) that runs and bills the project')
  return out
}
