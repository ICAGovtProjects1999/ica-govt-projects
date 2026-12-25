import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { db } from '../../lib/supabase'
import { STATUS_LABEL } from '../../lib/trainers'

export default function TrainerList() {
  const navigate = useNavigate()
  const [rows, setRows] = useState([])
  const [status, setStatus] = useState('')
  const [q, setQ] = useState('')
  const [moves, setMoves] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    db.from('trainers').select('id, code, full_name, mobile, email, status, tr_id, tc_id, training_centres(code, name)').order('created_at', { ascending: false }).then(({ data, error: err }) => {
      if (cancelled) return
      setRows(data ?? []); setError(err?.message ?? null); setLoading(false)
    })
    db.from('trainer_transfers').select('id, trainer_id, requested_at, reason, from_tc:training_centres!trainer_transfers_from_tc_id_fkey(name), to_tc:training_centres!trainer_transfers_to_tc_id_fkey(name), trainers(full_name, code)').eq('status', 'pending').then(({ data }) => { if (!cancelled) setMoves(data ?? []) })
    return () => { cancelled = true }
  }, [])

  if (!db) return <p className="notice">Connect Supabase to view trainers.</p>
  const term = q.trim().toLowerCase()
  const shown = rows.filter((r) => (!status || r.status === status) && (!term || [r.full_name, r.code, r.mobile, r.tr_id, r.training_centres?.name].some((v) => String(v ?? '').toLowerCase().includes(term))))
  return (
    <div>
      <h1>Trainers</h1>
      <p className="muted">Trainers register themselves with the centre code given by the Centre Manager, fill in their profile and submit it. The Centre Manager (or the AVP) verifies it once. Give the centre code to each new trainer so he can register from the sign-in page.</p>
      {moves.length > 0 && (
        <div className="card flagbox">
          <h2>Requests to change centre ({moves.length})</h2>
          <table>
            <thead><tr><th>Trainer</th><th>From</th><th>To</th><th>Reason</th></tr></thead>
            <tbody>{moves.map((m) => <tr key={m.id}><td><Link to={`/trainers/${m.trainer_id}`}>{m.trainers?.full_name} ({m.trainers?.code})</Link></td><td>{m.from_tc?.name}</td><td>{m.to_tc?.name}</td><td>{m.reason ?? '-'}</td></tr>)}</tbody>
          </table>
          <p className="muted">The Centre Manager of the "From" centre approves or rejects; open the trainer to decide.</p>
        </div>
      )}
      <div className="toolbar">
        <input placeholder="Search name, code, mobile, TR ID or centre" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 280 }} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {Object.entries(STATUS_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Loading...</p> : shown.length === 0 ? <p className="muted">No trainers found.</p> : (
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>Centre</th><th>Mobile</th><th>TR ID</th><th>Status</th></tr></thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} className="clickable" onClick={() => navigate(`/trainers/${r.id}`)}>
                <td><Link to={`/trainers/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.code}</Link></td>
                <td>{r.full_name}</td><td>{r.training_centres?.name ?? '-'}</td><td>{r.mobile ?? '-'}</td><td>{r.tr_id ?? '-'}</td>
                <td><span className={`badge ${r.status}`}>{STATUS_LABEL[r.status]}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
