import { hasFixedResidential, hasResidential, residentialCostPerCandidate } from './projects'

// Rounded to paise. pct(10000, 80) = 8000
export const pct = (base, percent) => Math.round(Number(base || 0) * Number(percent || 0)) / 100

// The residential rate per day that applies to a centre: the project's rate for the centre's city or town.
export const rateFor = (rates, projectId, location) => {
  const loc = String(location || '').trim().toLowerCase()
  return rates.find((r) => r.project_id === projectId && String(r.location || '').trim().toLowerCase() === loc) ?? null
}

// The two amounts a centre's payout is a percentage of, for one job role of a project.
// training = the project's cost per candidate; residential = the job role's fixed residential cost per candidate, or else
// training days x rate per day at the centre's location
// (null when the project or centre has no residential facility, or the project has no rate for the city).
export function payoutBases(role, project, rates, location, offersResidential) {
  const training = Number(role.cost_per_candidate || 0)
  let residential = null
  let rate = null
  if (offersResidential && hasResidential(project)) {
    if (hasFixedResidential(role)) {
      residential = Number(role.residential_cost_per_candidate)
    } else {
      rate = rateFor(rates, role.project_id, location)
      if (rate) residential = residentialCostPerCandidate(role, project.hours_per_day, rate.rate_per_day)
    }
  }
  return { training, residential, rate }
}
