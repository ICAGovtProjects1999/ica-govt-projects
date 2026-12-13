import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { formatDate, formatMoney } from '../../lib/format'
import { PROJECT_STATUS, STAY_TYPES, projectPermissions } from '../../lib/projects'
import { db } from '../../lib/supabase'

export default function ProjectList() {
  const { roles } = useAuth()
  const navigate = useNavigate()
  const perms = projectPermissions(roles)
  const [rows, setRows] = useState([])
  const [states, setStates] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))
  const [status, setStatus] = useState('all')
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    Promise.all([
      db.from('projects').select('id, code, name, department, master_target, stay_type, project_value, start_date, end_date, status, approval_note, schemes(name), tenders(tender_ref)').order('created_at', { ascending: false }),
      db.from('project_states').select('project_id, target, states(name)'),
    ]).then(([p, s]) => {
      if (cancelled) return
      setRows(p.data ?? [])
      setStates(s.data ?? [])
      setError(p.error?.message ?? s.error?.message ?? null)
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const stateNames = useMemo(() => {
    const m = {}
    for (const s of states) (m[s.project_id] ??= []).push(s.states?.name)
    return m
  }, [states])

  const waiting = rows.filter((p) => p.status === 'pending_approval')
  const returned = rows.filter((p) => p.status === 'draft' && p.approval_note)
  const shown = rows.filter((p) => {
    if (status !== 'all' && p.status !== status) return false
    const q = search.trim().toLowerCase()
    return !q || [p.code, p.name, p.department].some((v) => v && v.toLowerCase().includes(q))
  })

  if (!db) return <p className="notice">Connect Supabase to view projects.</p>

  return (
    <div>
      <div className="row-between">
        <h1>Projects</h1>
        {perms.create && <button type="button" onClick={() => navigate('/projects/new')}>New project</button>}
      </div>
      {roles.includes('HO_ADMIN') && waiting.length > 0 && (
        <div className="card flagbox">
          <strong>Waiting for your approval ({waiting.length})</strong>
          <ul className="flaglist">{waiting.map((p) => <li key={p.id}><Link to={`/projects/${p.id}`}>{p.code} - {p.name}</Link></li>)}</ul>
        </div>
      )}
      {roles.includes('ZONE_COMMANDER') && returned.length > 0 && (
        <div className="card flagbox red">
          <strong>Returned to you ({returned.length})</strong>
          <ul className="flaglist">{returned.map((p) => <li key={p.id}><Link to={`/projects/${p.id}`}>{p.code} - {p.name}</Link>: {p.approval_note}</li>)}</ul>
        </div>
      )}
      <div className="toolbar">
        <input placeholder="Search project code, name, department" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="all">All statuses</option>
          {Object.entries(PROJECT_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </select>
      </div>
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Loading...</p> : shown.length === 0 ? (
        <p className="muted">No projects yet.{perms.create ? ' Create one from a won tender with New project.' : ''}</p>
      ) : (
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>Scheme</th><th>Type</th><th>States</th><th>Target</th><th>Value</th><th>Period</th><th>Status</th></tr></thead>
          <tbody>
            {shown.map((p) => (
              <tr key={p.id} className="clickable" onClick={() => navigate(`/projects/${p.id}`)}>
                <td><Link to={`/projects/${p.id}`} onClick={(e) => e.stopPropagation()}>{p.code}</Link></td>
                <td>{p.name}</td>
                <td>{p.schemes?.name ?? '-'}</td>
                <td>{STAY_TYPES[p.stay_type ?? 'non_residential'].label}</td>
                <td>{(stateNames[p.id] ?? []).join(', ') || '-'}</td>
                <td>{p.master_target ?? '-'}</td>
                <td>{formatMoney(p.project_value)}</td>
                <td>{p.start_date ? `${formatDate(p.start_date)} to ${formatDate(p.end_date)}` : '-'}</td>
                <td><span className={`badge ${p.status}`}>{PROJECT_STATUS[p.status].label}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
