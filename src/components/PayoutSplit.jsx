import { formatMoney } from '../lib/format'

// The payout is split over the project's own training tranches, so it follows them automatically.
export default function PayoutSplit({ tranches, amount }) {
  if (!tranches.length) return <p className="muted">The project has no training tranches yet.</p>
  return (
    <p className="muted">
      Split over the project tranches:{' '}
      {tranches.map((t) => `${t.name} (${t.percent}%${t.milestone ? `, ${t.milestone}${t.offset_days > 0 ? ` + ${t.offset_days} days` : ''}` : ''}): ${Number(amount) > 0 ? formatMoney(Number(amount) * Number(t.percent) / 100) : '-'}`).join(' | ')}
    </p>
  )
}
