import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { missingDocs } from '../../lib/candidates'
import { formatDate } from '../../lib/format'
import { db } from '../../lib/supabase'

const MANAGE = ['TC_CM', 'TC_ADMIN_MIS', 'ZONE_COMMANDER']

export default function CandidateList() {
  const { roles } = useAuth()
  const navigate = useNavigate()
  const flash = useLocation().state?.flash
  const [rows, setRows] = useState([])
  const [centres, setCentres] = useState([])
  const [tc, setTc] = useState('')
  const [q, setQ] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const canManage = roles.some((r) => MANAGE.includes(r))

  useEffect(() => {
    if (!db) return
    Promise.all([
      db.from('candidates').select('*, training_centres(code, name), candidate_documents(doc_type), batch_candidates(batches(code, end_date))').order('created_at', { ascending: false }).limit(2000),
      db.from('training_centres').select('id, code, name').eq('is_active', true).order('name'),
    ]).then(([c, t]) => { setRows(c.data ?? []); setCentres(t.data ?? []); setError(c.error?.message ?? null); setLoading(false) })
  }, [])

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    return rows.filter((r) => (!tc || r.tc_id === tc) && (!s || [r.full_name, r.aadhaar_no, r.mobile, r.code].some((v) => String(v ?? '').toLowerCase().includes(s))))
  }, [rows, tc, q])

  if (!db) return <p className="notice">Connect Supabase to view candidates.</p>
  return (
    <div>
      <div className="row-between">
        <h1>Candidates</h1>
        {canManage && <div className="actions"><button type="button" onClick={() => navigate('/candidates/new')}>Add candidate</button><button type="button" className="secondary" onClick={() => navigate('/candidates/upload')}>Upload Excel</button></div>}
      </div>
      <p className="muted">Candidates are added one by one or from an Excel file, and then enrolled in a batch from the batch page. No approval is needed for a candidate.</p>
      <div className="toolbar">
        <select value={tc} onChange={(e) => setTc(e.target.value)}><option value="">All centres</option>{centres.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</select>
        <input placeholder="Search name, Aadhaar, mobile or code" value={q} onChange={(e) => setQ(e.target.value)} style={{ minWidth: 280 }} />
        <span className="muted">{shown.length} candidates</span>
      </div>
      {flash && <p className="ok-text"><strong>{flash}</strong></p>}
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Loading...</p> : shown.length === 0 ? <p className="muted">No candidates found.</p> : (
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>Mobile</th><th>Centre</th><th>Documents</th><th>Batch</th><th>Added</th></tr></thead>
          <tbody>{shown.map((r) => {
            const miss = missingDocs(r.candidate_documents ?? [])
            const live = (r.batch_candidates ?? []).filter((b) => b.batches && b.batches.end_date >= today).map((b) => b.batches.code)
            return (
              <tr key={r.id}>
                <td><Link to={`/candidates/${r.id}`}>{r.code}</Link></td><td>{r.full_name}</td><td>{r.mobile}</td><td>{r.training_centres?.name}</td>
                <td>{miss.length === 0 ? <span className="badge verified">Complete</span> : <span className="badge amber">Missing: {miss.join(', ')}</span>}</td>
                <td>{live.length ? live.join(', ') : '-'}</td><td>{formatDate(r.created_at)}</td>
              </tr>
            )
          })}</tbody>
        </table>
      )}
    </div>
  )
}
