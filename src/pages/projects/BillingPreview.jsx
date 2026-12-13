import { useState } from 'react'
import { formatMoney } from '../../lib/format'
import { costPerCandidate, payableHours, round2 } from '../../lib/projects'

function Tranches({ rows, batch }) {
  return rows.map((t, i) => <td key={i}>{formatMoney((batch * Number(t.percent)) / 100)}</td>)
}
const heads = (rows) => rows.map((t, i) => <th key={i}>{t.name || `Tranche ${i + 1}`} ({round2(Number(t.percent))}%)</th>)

// Shows how the billing works out: cost per candidate for each job role, then, for a batch of a chosen
// size, the batch billing and the amount of each tranche (a percentage of the batch billing).
// Residential projects also get the residential cost and its own tranches.
export default function BillingPreview({ jobRoles, tranches, nameOf, residentialPerCandidate = 0, residentialTranches = [] }) {
  const [size, setSize] = useState(30)
  const roles = jobRoles.filter((r) => costPerCandidate(r) > 0)
  const rows = tranches.filter((t) => Number(t.percent) > 0)
  const resRows = residentialTranches.filter((t) => Number(t.percent) > 0)
  if (roles.length === 0 || rows.length === 0) return <p className="muted">Add a job role with hours and a rate, and the payment tranches, to see the billing worked out.</p>
  return (
    <div>
      <label className="inline">Example batch size <input type="number" min="1" value={size} style={{ width: 90 }} onChange={(e) => setSize(e.target.value)} /> candidates</label>
      <h3>Training</h3>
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
                <Tranches rows={rows} batch={batch} />
              </tr>
            )
          })}
        </tbody>
      </table>
      {residentialPerCandidate > 0 && resRows.length > 0 && (
        <>
          <h3>Residential</h3>
          <table>
            <thead><tr><th>Residential cost per candidate</th><th>Batch billing</th>{heads(resRows)}</tr></thead>
            <tbody>
              <tr>
                <td>{formatMoney(residentialPerCandidate)}</td>
                <td>{formatMoney(Number(size || 0) * residentialPerCandidate)}</td>
                <Tranches rows={resRows} batch={Number(size || 0) * residentialPerCandidate} />
              </tr>
            </tbody>
          </table>
        </>
      )}
    </div>
  )
}
