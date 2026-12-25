import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { BATCH_STATUS_STYLE, batchStatus, billingStatus } from '../../lib/batches'
import { formatDate } from '../../lib/format'
import { db } from '../../lib/supabase'

export default function BatchList() {
  const { roles } = useAuth()
  const navigate = useNavigate()
  const canCreate = ['TC_CM', 'TC_ADMIN_MIS', 'ZONE_COMMANDER'].some((r) => roles.includes(r))
  const [rows, setRows] = useState([])
  const [bills, setBills] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    Promise.all([
      db.from('batches')
        .select('id, code, candidates, residential_candidates, start_date, end_date, assessment_date, certification_date, placement_submission_date, on_hold, projects(code, name), training_centres(name), project_job_roles(trades(name)), trainers(full_name)')
        .order('start_date', { ascending: false }),
      db.from('batch_invoices').select('batch_id, bill_no, status'),
    ])
      .then(([{ data, error: err }, inv]) => {
        if (cancelled) return
        setRows(data ?? [])
        setBills(inv.data ?? [])
        setError(err ? err.message : null)
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  if (!db) return <p className="notice">Connect Supabase to view batches.</p>
  return (
    <div>
      <div className="row-between">
        <h1>Batches</h1>
        {canCreate && <button type="button" onClick={() => navigate('/batches/new')}>New batch</button>}
      </div>
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Loading...</p> : rows.length === 0 ? <p className="muted">No batches yet.</p> : (
        <table>
          <thead><tr><th>Batch</th><th>Project</th><th>Centre</th><th>Job role</th><th>Trainer</th><th>Candidates</th><th>Residential</th><th>Start</th><th>End</th><th>Status</th><th>Billing</th></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.id} className="clickable" onClick={() => navigate(`/batches/${b.id}`)}>
                <td><Link to={`/batches/${b.id}`} onClick={(e) => e.stopPropagation()}>{b.code}</Link></td>
                <td>{b.projects?.code}</td><td>{b.training_centres?.name}</td><td>{b.project_job_roles?.trades?.name}</td><td>{b.trainers?.full_name ?? '-'}</td>
                <td>{b.candidates}</td><td>{b.residential_candidates}</td><td>{formatDate(b.start_date)}</td><td>{formatDate(b.end_date)}</td>
                <td><span className={`badge ${BATCH_STATUS_STYLE[batchStatus(b)]}`}>{batchStatus(b)}</span></td>
                <td>{billingStatus(bills.filter((x) => x.batch_id === b.id)).map((c) => <span key={c.text} className={`badge ${c.level}`}>{c.text} </span>)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
