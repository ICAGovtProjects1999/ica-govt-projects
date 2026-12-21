import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { db } from '../../lib/supabase'

export default function CentreList() {
  const { roles } = useAuth()
  const navigate = useNavigate()
  const canAdd = roles.includes('ZONE_COMMANDER')
  const [rows, setRows] = useState([])
  const [maps, setMaps] = useState({ projects: [], roles: [] })
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    Promise.all([
      db.from('training_centres').select('*, training_partners(name), states(name)').order('name'),
      db.from('tc_projects').select('tc_id, project_id, projects(code)'),
      db.from('tc_job_roles').select('tc_id, job_role_id'),
    ]).then(([c, p, r]) => {
      if (cancelled) return
      setRows(c.data ?? []); setMaps({ projects: p.data ?? [], roles: r.data ?? [] })
      setError(c.error?.message ?? null); setLoading(false)
    })
    return () => { cancelled = true }
  }, [])

  if (!db) return <p className="notice">Connect Supabase to view training centres.</p>
  return (
    <div>
      <div className="row-between">
        <h1>Training centres</h1>
        {canAdd && <button type="button" onClick={() => navigate('/centres/new')}>New training centre</button>}
      </div>
      <p className="muted">The AVP creates a centre in a state of their zone for an approved project, sets its capacity and washrooms, and chooses which of the project's job roles it will run. The training partner is the ICA entity of the project. Batches can be created only for those job roles, and not at a closed centre. AVPs see only the centres of their zone; a centre's own staff see only that centre.</p>
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Loading...</p> : rows.length === 0 ? <p className="muted">No training centres yet.</p> : (
        <table>
          <thead><tr><th>Code</th><th>Name</th><th>State</th><th>City / town</th><th>Projects</th><th>Job roles</th><th>Capacity</th><th>Residential</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="clickable" onClick={() => navigate(`/centres/${r.id}`)}>
                <td><Link to={`/centres/${r.id}`} onClick={(e) => e.stopPropagation()}>{r.code}</Link></td>
                <td>{r.name}</td><td>{r.states?.name}</td><td>{r.location ?? '-'}</td>
                <td>{maps.projects.filter((m) => m.tc_id === r.id).map((m) => m.projects?.code).join(', ') || '-'}</td>
                <td>{maps.roles.filter((m) => m.tc_id === r.id).length}</td>
                <td>{r.capacity ?? '-'}</td><td>{r.offers_residential ? 'Yes' : 'No'}</td><td><span className={`badge ${r.is_active ? 'ok' : 'red'}`}>{r.is_active ? 'Active' : 'Closed'}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
