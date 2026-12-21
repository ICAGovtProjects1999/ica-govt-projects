import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { INVOICE_STATUS, billingActions, invoiceFlag } from '../../lib/billing'
import { formatDate, formatMoney } from '../../lib/format'
import { db } from '../../lib/supabase'

export default function BillingList() {
  const { roles } = useAuth()
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))
  const [view, setView] = useState('action')
  const [status, setStatus] = useState('all')

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    db.from('batch_invoices').select('*, batches(code, training_centres(name))').order('due_date', { ascending: true, nullsFirst: false })
      .then(({ data, error: err }) => {
        if (cancelled) return
        setRows(data ?? [])
        setError(err ? err.message : null)
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  const actions = useMemo(() => billingActions(roles, rows), [roles, rows])
  const actionIds = new Set(actions.map((a) => a.id))
  const shown = rows.filter((r) => (view === 'action' ? actionIds.has(r.id) : status === 'all' || r.status === status))

  if (!db) return <p className="notice">Connect Supabase to view billing.</p>
  return (
    <div>
      <h1>Billing and receipts</h1>
      <p className="muted">Each batch's payment tranches fall due from the milestone dates the training centre records. When one is due, the AVP approves it and sends it to Accounts with the department's details. Accounts only makes the entry in the accounting software here; the system then generates the invoice (training and residential in one bill, with GST if it applies). The AVP submits it to the department.</p>
      {actions.length > 0 && (
        <div className={actions.some((a) => a.level === 'red') ? 'card flagbox red' : 'card flagbox'}>
          <strong>Needs your action ({actions.length})</strong>
          <ul className="flaglist">
            {actions.slice(0, 8).map((a) => {
              const r = rows.find((x) => x.id === a.id)
              return <li key={a.id}><Link to={`/billing/${a.id}`}>{r.batches?.code} / {r.tranche_name}</Link>: {a.text}</li>
            })}
          </ul>
        </div>
      )}
      <div className="tabs">
        <button type="button" className={view === 'action' ? 'tab active' : 'tab'} onClick={() => setView('action')}>Needs action ({actionIds.size})</button>
        <button type="button" className={view === 'all' ? 'tab active' : 'tab'} onClick={() => setView('all')}>All ({rows.length})</button>
      </div>
      {view === 'all' && (
        <div className="toolbar">
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">All statuses</option>
            {Object.entries(INVOICE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
          </select>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Loading...</p> : shown.length === 0 ? <p className="muted">Nothing to show.</p> : (
        <table>
          <thead><tr><th>Batch</th><th>Centre</th><th>Tranche</th><th>Amount</th><th>Due date</th><th>Status</th></tr></thead>
          <tbody>
            {shown.map((i) => {
              const flag = invoiceFlag(i)
              return (
                <tr key={i.id} className="clickable" onClick={() => navigate(`/billing/${i.id}`)}>
                  <td><Link to={`/billing/${i.id}`} onClick={(e) => e.stopPropagation()}>{i.batches?.code}</Link></td>
                  <td>{i.batches?.training_centres?.name}</td>
                  <td>{i.tranche_name}{i.residential_percent > 0 && <span className="muted"> (training + residential)</span>}</td>
                  <td>{i.amount === null ? 'Rate missing' : formatMoney(i.amount)}</td>
                  <td>{i.due_date ? formatDate(i.due_date) : `Waiting for ${i.milestone?.toLowerCase() ?? 'date'}`}</td>
                  <td><span className={`badge ${i.status}`}>{INVOICE_STATUS[i.status].label}</span>{flag?.text && <> <span className={`badge ${flag.level}`}>{flag.text}</span></>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
    </div>
  )
}
