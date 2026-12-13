import { useState } from 'react'
import { formatMoney } from '../../lib/format'
import { costPerCandidate, hasResidential, payableHours, residentialCostPerCandidate, round2, trainingDays } from '../../lib/projects'

const heads = (rows) => rows.map((t, i) => <th key={i}>{t.name || `Tranche ${i + 1}`} ({round2(Number(t.percent))}%)</th>)
const cells = (rows, batch) => rows.map((t, i) => <td key={i}>{formatMoney((batch * Number(t.percent)) / 100)}</td>)

// Shows how a batch is billed. Training: candidates x cost per candidate, paid in tranches. Residential: training
// days x rate per day (by location) x only the candidates who opt for the residential facility, in its own tranches.
export default function BillingPreview({ project, jobRoles, tranches, residentialTranches = [], rates = [], nameOf }) {
  const stay = project?.stay_type ?? 'non_residential'
  const [size, setSize] = useState(30)
  const [resCount, setResCount] = useState(15)
  const roles = jobRoles.filter((r) => costPerCandidate(r) > 0)
  const rows = tranches.filter((t) => Number(t.percent) > 0)
  const resRows = residentialTranches.filter((t) => Number(t.percent) > 0)
  if (roles.length === 0 || rows.length === 0) return <p className="muted">Add a job role with hours and a rate, and the payment tranches, to see the billing worked out.</p>
  const residents = stay === 'residential' ? Number(size || 0) : Math.min(Number(resCount || 0), Number(size || 0))
  const hpd = project?.hours_per_day ?? 8
  return (
    <div>
      <label className="inline">Example batch size <input type="number" min="1" value={size} style={{ width: 90 }} onChange={(e) => setSize(e.target.value)} /> candidates</label>
      {stay === 'both' && (
        <label className="inline"> of whom opt for residential <input type="number" min="0" value={resCount} style={{ width: 90 }} onChange={(e) => setResCount(e.target.value)} /></label>
      )}
      <h3>Training (all {size || 0} candidates)</h3>
      <table>
        <thead>
          <tr><th>Job role</th><th>Payable hours</th><th>Cost per candidate</th><th>Batch billing</th>{heads(rows)}</tr>
        </thead>
        <tbody>
          {roles.map((r, n) => {
            const batch = Number(size || 0) * costPerCandidate(r)
            return (
              <tr key={r.id ?? n}>
                <td>{nameOf(r)}</td>
                <td>{payableHours(r)}{!r.ojt_paid && Number(r.ojt_hours) > 0 ? ' (OJT not paid)' : ''}</td>
                <td>{formatMoney(costPerCandidate(r))}</td>
                <td>{formatMoney(batch)}</td>
                {cells(rows, batch)}
              </tr>
            )
          })}
        </tbody>
      </table>
      {hasResidential(project) && (
        <>
          <h3>Residential ({residents} candidate{residents === 1 ? '' : 's'} in the batch opt for it)</h3>
          {rates.length === 0 || resRows.length === 0 ? <p className="muted">Add a residential rate per day and the residential payment tranches to see this.</p> : (
            <table>
              <thead>
                <tr><th>Job role</th><th>Training days</th><th>Location</th><th>Rate / day</th><th>Cost per candidate</th><th>Batch residential billing</th>{heads(resRows)}</tr>
              </thead>
              <tbody>
                {roles.flatMap((r, n) => rates.map((rt, k) => {
                  const per = residentialCostPerCandidate(r, hpd, rt.rate_per_day)
                  const batch = residents * per
                  return (
                    <tr key={`${n}-${k}`}>
                      <td>{k === 0 ? nameOf(r) : ''}</td>
                      <td>{k === 0 ? `${trainingDays(r, hpd)} (incl. ${Number(r.holiday_days || 0)} holidays)` : ''}</td>
                      <td>{rt.location} ({rt.category})</td>
                      <td>{formatMoney(rt.rate_per_day)}</td>
                      <td>{formatMoney(per)}</td>
                      <td>{formatMoney(batch)}</td>
                      {cells(resRows, batch)}
                    </tr>
                  )
                }))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  )
}
