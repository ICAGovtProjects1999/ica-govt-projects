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

export function projectPermissions(roles, project, userId) {
  const avp = roles.includes('ZONE_COMMANDER')
  const admin = roles.includes('HO_ADMIN')
  const draft = project?.status === 'draft'
  return {
    create: avp,
    edit: avp && draft,
    submit: avp && draft,
    approve: admin && project?.status === 'pending_approval' && project?.created_by !== userId,
    close: admin && project?.status === 'active',
    upload: (avp || roles.includes('ACCOUNTS')) && Boolean(project),
    mapPartners: avp && ['draft', 'active'].includes(project?.status),
  }
}

// What is still missing before the AVP can submit the project (same list as the database check).
export function missingItems(project, states, milestones, partners) {
  const out = []
  if (!project.work_order_no || !project.work_order_date) out.push('work order number and date')
  if (!project.start_date || !project.end_date) out.push('start and end dates')
  if (!states.some((s) => Number(s.target) > 0)) out.push('at least one state with a target')
  const pct = milestones.reduce((a, m) => a + Number(m.percent || 0), 0)
  if (Math.round(pct * 100) !== 10000) out.push(`billing milestones adding up to 100 percent (now ${Math.round(pct * 100) / 100})`)
  if (partners.length === 0) out.push('at least one mapped training partner')
  return out
}

export const milestoneAmount = (percent, value) => (value ? (Number(percent) / 100) * Number(value) : null)
