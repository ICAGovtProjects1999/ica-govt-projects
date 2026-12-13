import { useState } from 'react'
import { formatMoney } from '../../lib/format'
import { costPerCandidate, payableHours, round2 } from '../../lib/projects'

// Shows how the billing works out: cost per candidate for each job role, then, for a batch of a chosen
// size, the batch billing and the amount of each tranche (a percentage of the batch billing).
export default function BillingPreview({ jobRoles, tranches, nameOf }) {
  const [size, setSize] = useState(30)
  const roles = jobRoles.filter((r) => costPerCandidate(r) > 0)
  const rows = tranches.filter((t) => Number(t.percent) > 0)
  if (roles.length === 0 || rows.length === 0) return <p className="muted">Add a job role with hours and a rate, and the billing tranches, to see the billing worked out.</p>
  return (
    <div>
      <label className="inline">Example batch size <input type="number" min="1" value={size} style={{ width: 90 }} onChange={(e) => setSize(e.target.value)} /> candidates</label>
      <table>
        <thead>
          <tr>
            <th>Job role</th><th>Payable hours</th><th>Cost per candidate</th><th>Batch billing</th>
            {rows.map((t, i) => <th key={i}>{t.name || `Tranche ${i + 1}`} ({round2(Number(t.percent))}%)</th>)}
          </tr>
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
                {rows.map((t, i) => <td key={i}>{formatMoney((batch * Number(t.percent)) / 100)}</td>)}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
