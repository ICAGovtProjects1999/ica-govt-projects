import { Link } from 'react-router-dom'

export default function ActionPanel({ items }) {
  if (items.length === 0) return null
  const red = items.some((i) => i.level === 'red')
  return (
    <div className={red ? 'card flagbox red' : 'card flagbox'}>
      <strong>Needs your action ({items.length})</strong>
      <ul className="flaglist">
        {items.slice(0, 8).map((i) => (
          <li key={i.id}>
            <Link to={`/tenders/${i.tenderId ?? i.tender.id}`}>{i.tender?.tender_ref ?? 'Tender'}{i.tender?.title ? ` - ${i.tender.title}` : ''}</Link>: {i.text}
          </li>
        ))}
      </ul>
      {items.length > 8 && <p className="muted">and {items.length - 8} more</p>}
    </div>
  )
}
