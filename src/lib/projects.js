// Project rules shared by the project screens. The database (database/010_projects.sql) enforces
// the same rules; these only decide what the screens show.

export const PROJECT_STATUS = {
  draft: { label: 'Draft', note: 'Being prepared by the AVP' },
  pending_approval: { label: 'Waiting for approval', note: 'With Head Office for approval' },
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
  { key: 'gender', label: 'Gender-wise', categories: GENDERS },
  { key: 'caste', label: 'Caste category-wise', categories: CASTES },
  { key: 'poverty', label: 'BPL / APL-wise', categories: POVERTY },
]

// Events that can make a payment tranche due. The batch and training centre stages are mapped to these
// later, so Billing can raise the tranche for a batch when its centre reaches the milestone.
export const MILESTONES = [
  'Batch started', 'Attendance threshold met', 'Training completed', 'Assessment completed', 'Certification done',
  'Placement achieved', 'Handholding completed', 'Residential stay completed',
]

// Residential cost per candidate = rate per day x number of days (zero for non-residential projects).
export const residentialCost = (p) => (p?.is_residential ? Number(p.residential_rate_per_day || 0) * Number(p.residential_days || 0) : 0)

export function projectPermissions(roles, project) {
  const avp = roles.includes('ZONE_COMMANDER')
  const admin = roles.includes('HO_ADMIN')
  const status = project?.status
  const afterApproval = ['active', 'closed'].includes(status)
  return {
    create: avp,
    // Details stay editable after approval and after closure; only locked while waiting for approval.
    edit: Boolean(project) && ((avp && status !== 'pending_approval') || (admin && afterApproval)),
    submit: avp && status === 'draft',
    approve: admin && status === 'pending_approval',
    close: admin && status === 'active',
    upload: (avp || roles.includes('ACCOUNTS')) && Boolean(project),
    mapPartners: Boolean(project) && ((avp && status !== 'pending_approval') || (admin && afterApproval)),
  }
}

// Training hours a candidate is paid for: OJT counts only when the scheme pays for it.
export const payableHours = (r) => Number(r.theory_hours || 0) + Number(r.practical_hours || 0) + (r.ojt_paid ? Number(r.ojt_hours || 0) : 0)
// Cost per candidate for a job role = payable hours x rate per hour.
export const costPerCandidate = (r) => payableHours(r) * Number(r.rate_per_hour || 0)
// Value of the job role at its target = target x cost per candidate.
export const roleValue = (r) => Number(r.target || 0) * costPerCandidate(r)

const sum = (rows, key = 'target') => rows.reduce((a, r) => a + Number(r[key] || 0), 0)
export const round2 = (n) => Math.round(n * 100) / 100

// What is still missing before the AVP can submit (same list as app.project_missing in the database).
export function missingItems(project, { states = [], jobRoles = [], allocations = [], tranches = [], partners = [] }) {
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
    for (const dim of ['district', 'gender', 'caste', 'poverty']) {
      const t = sum(allocations.filter((a) => a.dimension === dim))
      if (t > 0 && t !== master) out.push(`${dim}-wise targets adding up to the master target (now ${t} of ${master})`)
    }
  }
  if (project.is_residential && (Number(project.residential_rate_per_day || 0) <= 0 || Number(project.residential_days || 0) <= 0)) out.push('residential rate per day and number of days')
  if (jobRoles.some((r) => payableHours(r) <= 0 || Number(r.rate_per_hour || 0) <= 0)) out.push('training hours and rate per hour for every job role')
  const pct = round2(sum(tranches.filter((t) => (t.component ?? 'training') === 'training'), 'percent'))
  if (pct !== 100) out.push(`training payment tranches adding up to 100 percent (now ${pct})`)
  if (project.is_residential) {
    const rp = round2(sum(tranches.filter((t) => t.component === 'residential'), 'percent'))
    if (rp !== 100) out.push(`residential payment tranches adding up to 100 percent (now ${rp})`)
  }
  if (partners.length === 0) out.push('at least one mapped training partner')
  return out
}
