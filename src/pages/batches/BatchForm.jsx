import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { db } from '../../lib/supabase'

export default function BatchForm() {
  const navigate = useNavigate()
  const [projects, setProjects] = useState([])
  const [tps, setTps] = useState([])
  const [tcRoles, setTcRoles] = useState([])
  const [centres, setCentres] = useState([])
  const [roles, setRoles] = useState([])
  const [form, setForm] = useState({ project_id: '', tc_id: '', job_role_id: '', candidates: '', residential_candidates: '0', start_date: '', end_date: '' })
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    Promise.all([
      db.from('projects').select('id, code, name, stay_type, status, resume_status').order('code'),
      db.from('tc_projects').select('project_id, tc_id'),
      db.from('training_centres').select('id, name, tp_id, location, offers_residential').eq('is_active', true).order('name'),
      db.from('project_job_roles').select('id, project_id, trades(name)'),
      db.from('tc_job_roles').select('tc_id, job_role_id'),
    ]).then(([p, t, c, r, tr]) => {
      if (cancelled) return
      setProjects((p.data ?? []).filter((x) => x.status === 'active' || (['revising', 'pending_approval'].includes(x.status) && x.resume_status === 'active'))); setTps(t.data ?? []); setCentres(c.data ?? []); setRoles(r.data ?? []); setTcRoles(tr.data ?? [])
      setError([p, t, c, r, tr].find((x) => x.error)?.error?.message ?? null)
    })
    return () => { cancelled = true }
  }, [])

  if (!db) return <p className="notice">Connect Supabase to create batches.</p>
  const project = projects.find((p) => p.id === form.project_id)
  const mappedTcs = new Set(tps.filter((t) => t.project_id === form.project_id).map((t) => t.tc_id))
  const projectCentres = centres.filter((c) => mappedTcs.has(c.id))
  const centre = centres.find((c) => c.id === form.tc_id)
  const residentialOk = project && project.stay_type !== 'non_residential' && centre?.offers_residential
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))

  async function save(e) {
    e.preventDefault()
    setError(null)
    setSaving(true)
    const payload = {
      project_id: form.project_id, tc_id: form.tc_id, job_role_id: form.job_role_id, candidates: Number(form.candidates),
      residential_candidates: residentialOk ? (project.stay_type === 'residential' ? Number(form.candidates) : Number(form.residential_candidates || 0)) : 0,
      start_date: form.start_date, end_date: form.end_date,
    }
    const res = await db.from('batches').insert(payload).select('id').single()
    setSaving(false)
    if (res.error) setError(res.error.message)
    else navigate(`/batches/${res.data.id}`)
  }

  return (
    <form onSubmit={save} className="card">
      <h1>New batch</h1>
      <p className="muted">A batch is created for an approved project, at a centre that is mapped to it and set up for the job role. The invoice schedule is worked out from the project's payment tranches once the batch is saved.</p>
      {error && <p className="error">{error}</p>}
      <div className="grid2">
        <label><span className="req">Project</span>
          <select required value={form.project_id} onChange={(e) => setForm({ ...form, project_id: e.target.value, tc_id: '', job_role_id: '' })}>
            <option value="">Select an active project</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.code} - {p.name}</option>)}
          </select>
        </label>
        <label><span className="req">Training centre</span>
          <select required value={form.tc_id} onChange={set('tc_id')} disabled={!form.project_id}>
            <option value="">{form.project_id ? 'Select a centre' : 'Choose the project first'}</option>
            {projectCentres.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.location ?? 'no location'})</option>)}
          </select>
        </label>
        <label><span className="req">Job role</span>
          <select required value={form.job_role_id} onChange={set('job_role_id')} disabled={!form.project_id}>
            <option value="">Select</option>
            {roles.filter((r) => r.project_id === form.project_id && tcRoles.some((x) => x.tc_id === form.tc_id && x.job_role_id === r.id)).map((r) => <option key={r.id} value={r.id}>{r.trades?.name}</option>)}
          </select>
        </label>
        <label><span className="req">Candidates in the batch</span><input type="number" min="1" required value={form.candidates} onChange={set('candidates')} /></label>
        {residentialOk && project.stay_type === 'both' && (
          <label>Candidates who opt for the residential facility<input type="number" min="0" max={form.candidates || undefined} value={form.residential_candidates} onChange={set('residential_candidates')} /></label>
        )}
        {residentialOk && project.stay_type === 'residential' && <p className="muted">Residential project: every candidate of the batch is residential.</p>}
        <label><span className="req">Batch start date</span><input type="date" required value={form.start_date} onChange={set('start_date')} /></label>
        <label><span className="req">Batch end date</span><input type="date" required value={form.end_date} onChange={set('end_date')} /></label>
      </div>
      {form.tc_id && project?.stay_type !== 'non_residential' && !centre?.offers_residential && <p className="muted">This centre does not offer the residential facility, so no candidate can be residential here.</p>}
      <div className="actions">
        <button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Create batch'}</button>
        <button type="button" className="secondary" onClick={() => navigate('/batches')}>Cancel</button>
      </div>
    </form>
  )
}
