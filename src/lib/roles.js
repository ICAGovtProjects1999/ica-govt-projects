// Roles, modules and which role sees which module.
// This only decides what the menu shows. The database (row-level security)
// is what actually enforces who can read or change data.
// Source: design document, sections 2 and 4.

export const ROLES = {
  HO_ADMIN:          { name: 'Head - Govt Projects',    scope: 'global' },
  BD:                { name: 'BD team',                scope: 'global' },
  ZONE_COMMANDER:    { name: 'AVP (Zone Commander)',   scope: 'zone' },
  TC_CM:             { name: 'TC Centre Manager',      scope: 'tc' },
  TC_ADMIN_MIS:      { name: 'TC Admin / MIS',         scope: 'tc' },
  TC_PLACEMENT:      { name: 'TC Placement',           scope: 'tc' },
  TC_TRAINER:        { name: 'TC Trainer',             scope: 'tc' },
  TP_MIS:            { name: 'TP MIS',                 scope: 'tp' },
  TP_PLACEMENT:      { name: 'TP Placement',           scope: 'tp' },
  AUDIT:             { name: 'Audit team',             scope: 'global' },
  ACCOUNTS:          { name: 'Accounts team',          scope: 'global' },
  PAYMENT:           { name: 'Payment team',           scope: 'global' },
  MANAGEMENT:        { name: 'Management (read-only)', scope: 'global' },
}

// phase = the roadmap phase in which the module gets real screens.
export const MODULES = [
  { key: 'dashboard',    label: 'Dashboard',            path: '/',             phase: 1 },
  { key: 'tenders',      label: 'Tenders',              path: '/tenders',      phase: 2 },
  { key: 'projects',     label: 'Projects',             path: '/projects',     phase: 2 },
  { key: 'partners',     label: 'Training partners',    path: '/partners',     phase: 2 },
  { key: 'centres',      label: 'Training centres',     path: '/centres',      phase: 2 },
  { key: 'batches',      label: 'Batches',              path: '/batches',      phase: 2 },
  { key: 'trainers',     label: 'Trainers',             path: '/trainers',     phase: 3 },
  { key: 'myprofile',    label: 'My profile',           path: '/my-profile',   phase: 3 },
  { key: 'trainees',     label: 'Candidates',           path: '/candidates',   phase: 3 },
  { key: 'attendance',   label: 'Attendance',           path: '/attendance',   phase: 3 },
  { key: 'assessments',  label: 'Assessments',          path: '/assessments',  phase: 3 },
  { key: 'certificates', label: 'Certificates',         path: '/certificates', phase: 3 },
  { key: 'placements',   label: 'Placements',           path: '/placements',   phase: 4 },
  { key: 'handholding',  label: 'Handholding',          path: '/handholding',  phase: 4 },
  { key: 'flags',        label: 'Flags',                path: '/flags',        phase: 4 },
  { key: 'billing',      label: 'Billing and receipts', path: '/billing',      phase: 5 },
  { key: 'payments',     label: 'Payments',      path: '/payments',     phase: 5 },
  { key: 'audit',        label: 'Audit',                path: '/audit',        phase: 5 },
  { key: 'reports',      label: 'Reports and MIS',      path: '/reports',      phase: 5 },
  { key: 'masterdata',   label: 'Master data',          path: '/master-data',  phase: 1 },
  { key: 'users',        label: 'Users and roles',      path: '/users',        phase: 1 },
]

const FIELD_OPS = ['dashboard', 'projects', 'centres', 'batches', 'trainers', 'trainees', 'attendance',
  'assessments', 'certificates', 'placements', 'handholding', 'flags', 'reports', 'masterdata']

export const ROLE_MODULES = {
  HO_ADMIN: MODULES.filter((m) => m.key !== 'myprofile').map((m) => m.key),
  BD: ['dashboard', 'tenders', 'reports', 'masterdata'],
  ZONE_COMMANDER: ['tenders', 'partners', 'billing', 'payments', 'audit', ...FIELD_OPS],
  TC_CM: ['dashboard', 'centres', 'batches', 'trainers', 'trainees', 'attendance', 'assessments',
    'certificates', 'placements', 'handholding', 'payments', 'flags', 'audit', 'reports'],
  TC_ADMIN_MIS: ['dashboard', 'batches', 'trainers', 'trainees', 'attendance', 'assessments', 'certificates', 'flags', 'reports'],
  TC_PLACEMENT: ['dashboard', 'trainees', 'placements', 'handholding', 'flags'],
  TC_TRAINER: ['dashboard', 'myprofile', 'batches', 'attendance', 'assessments', 'certificates', 'flags'],
  TP_MIS: ['dashboard', 'centres', 'batches', 'trainees', 'attendance', 'flags', 'reports'],
  TP_PLACEMENT: ['dashboard', 'trainees', 'placements', 'handholding', 'flags', 'reports'],
  AUDIT: ['dashboard', 'projects', 'partners', 'centres', 'batches', 'trainers', 'trainees',
    'attendance', 'assessments', 'certificates', 'placements', 'handholding', 'flags', 'audit', 'payments', 'reports', 'masterdata'],
  ACCOUNTS: ['dashboard', 'tenders', 'projects', 'billing', 'payments', 'flags', 'reports'],
  PAYMENT: ['dashboard', 'tenders', 'payments', 'flags', 'reports'],
  MANAGEMENT: ['dashboard', 'tenders', 'projects', 'partners', 'flags', 'billing', 'payments', 'reports', 'masterdata'],
}

export function modulesForRoles(roleCodes) {
  const allowed = new Set(roleCodes.flatMap((r) => ROLE_MODULES[r] ?? []))
  return MODULES.filter((m) => allowed.has(m.key))
}
