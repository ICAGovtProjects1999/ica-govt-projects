import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import PayoutSplit from '../../components/PayoutSplit'
import { formatMoney } from '../../lib/format'
import { payoutBases, pct } from '../../lib/payout'
import { db } from '../../lib/supabase'

const CAP_KEYS = ['cap_boys_non_residential', 'cap_girls_non_residential', 'cap_boys_residential', 'cap_girls_residential']
const EMPTY = { name: '', code: '', nsdc_tc_id: '', state_id: '', location: '', address: '', latitude: '', longitude: '', offers_residential: false, tools: '', infrastructure: '', washroom_boys: '', washroom_girls: '', is_active: true, payout_percent: '', residential_payout_percent: '', cap_boys_non_residential: '', cap_girls_non_residential: '', cap_boys_residential: '', cap_girls_residential: '' }

// Create or edit a centre: the AVP of the zone picks the project(s) it works for and the job roles it runs.
// The training partner (ICA entity) is the one set on the project, so it is not chosen here.
const hasRes = (p) => Boolean(p?.stay_type) && p.stay_type !== 'non_residential'

export default function CentreForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { roles, scopes } = useAuth()
  const canEdit = roles.includes('ZONE_COMMANDER')
  const myZones = scopes.filter((x) => x.role_code === 'ZONE_COMMANDER' && x.scope_id).map((x) => x.scope_id)
  const [form, setForm] = useState(EMPTY)
  const [lists, setLists] = useState({ tps: [], states: [], projects: [], projectStates: [], jobRoles: [], centres: [], tranches: [], rates: [] })
  const [pick, setPick] = useState({ projects: [], jobRoles: [] })
  const [saved, setSaved] = useState({ projects: [], jobRoles: [] })
  // Amounts the AVP typed over the automatic ones (percent x base). Anything not here follows the percent.
  const [payouts, setPayouts] = useState({})
  const [resPayouts, setResPayouts] = useState({})
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [loading, setLoading] = useState(Boolean(db))

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    ;(async () => {
      const [t, s, p, ps, jr, c, ptr, rr] = await Promise.all([
        db.from('training_partners').select('id, name').order('name'),
        db.from('states').select('id, name, code, zone_id').order('name'),
        db.from('projects').select('id, code, name, status, resume_status, tp_id, stay_type, hours_per_day').order('code'),
        db.from('project_states').select('project_id, state_id'),
        db.from('project_job_roles').select('id, project_id, target, total_hours, cost_per_candidate, residential_cost_per_candidate, theory_hours, practical_hours, ojt_hours, holiday_days, trades(name)'),
        db.from('training_centres').select('id, code'),
        db.from('project_tranches').select('project_id, seq, name, percent, component, milestone, offset_days').eq('component', 'training').order('seq'),
        db.from('project_residential_rates').select('project_id, location, rate_per_day'),
      ])
      let tc = null; let mp = []; let mr = []; const pay = {}; const resPay = {}
      if (id) {
        const [a, b, d] = await Promise.all([
          db.from('training_centres').select('*').eq('id', id).maybeSingle(),
          db.from('tc_projects').select('project_id').eq('tc_id', id),
          db.from('tc_job_roles').select('job_role_id, payout_per_candidate, payout_default, residential_payout_per_candidate, residential_payout_default').eq('tc_id', id),
        ])
        tc = a.data; mp = (b.data ?? []).map((x) => x.project_id); mr = (d.data ?? []).map((x) => x.job_role_id)
        for (const x of d.data ?? []) {
          // an amount that differs from the automatic one was typed by the AVP, so it stays as typed
          if (Number(x.payout_per_candidate) !== Number(x.payout_default)) pay[x.job_role_id] = String(x.payout_per_candidate)
          if (x.residential_payout_per_candidate != null && Number(x.residential_payout_per_candidate) !== Number(x.residential_payout_default)) resPay[x.job_role_id] = String(x.residential_payout_per_candidate)
        }
      }
      if (cancelled) return
      const running = (p.data ?? []).filter((x) => x.status === 'active' || (['revising', 'pending_approval'].includes(x.status) && x.resume_status === 'active'))
      setLists({ tps: t.data ?? [], states: (s.data ?? []).filter((x) => myZones.length === 0 || myZones.includes(x.zone_id)), projects: running, projectStates: ps.data ?? [], jobRoles: jr.data ?? [], centres: c.data ?? [], tranches: ptr.data ?? [], rates: rr.data ?? [] })
      if (tc) setForm(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, tc[k] ?? EMPTY[k]])))
      setPick({ projects: mp, jobRoles: mr }); setSaved({ projects: mp, jobRoles: mr }); setPayouts(pay); setResPayouts(resPay)
      setLoading(false)
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const stateProjects = useMemo(() => lists.projects.filter((p) => lists.projectStates.some((x) => x.project_id === p.id && x.state_id === form.state_id)), [lists, form.state_id])
  const stateIds = useMemo(() => [...new Set(lists.projects.flatMap((p) => lists.projectStates.filter((x) => x.project_id === p.id).map((x) => x.state_id)))], [lists])
  const total = CAP_KEYS.reduce((a, k) => a + (k.endsWith('_residential') && !k.includes('non') && !form.offers_residential ? 0 : Number(form[k] || 0)), 0)
  const pickedProjects = lists.projects.filter((p) => pick.projects.includes(p.id))
  const entityId = pickedProjects[0]?.tp_id ?? ''
  const entityName = lists.tps.find((t) => t.id === entityId)?.name
  // Automatic payout = the centre's % of the project's rate; the AVP can overwrite the amount.
  const basesOf = (j) => payoutBases(j, lists.projects.find((p) => p.id === j.project_id), lists.rates, form.location, form.offers_residential)
  const autoTraining = (j) => pct(basesOf(j).training, form.payout_percent)
  const autoRes = (j) => { const b = basesOf(j).residential; return b == null ? null : pct(b, form.residential_payout_percent) }
  const trainingAmount = (j) => (payouts[j.id] !== undefined ? payouts[j.id] : (autoTraining(j) > 0 ? String(autoTraining(j)) : ''))
  const resAmount = (j) => (resPayouts[j.id] !== undefined ? resPayouts[j.id] : (autoRes(j) != null && autoRes(j) > 0 ? String(autoRes(j)) : ''))
  const pickedRoles = lists.jobRoles.filter((j) => pick.jobRoles.includes(j.id))
  const anyResidentialBase = pickedRoles.some((j) => basesOf(j).residential != null)

  if (!db) return <p className="notice">Connect Supabase to manage training centres.</p>
  if (loading) return <p className="muted">Loading...</p>
  if (!canEdit) return <p className="notice">Only the AVP of the zone creates or changes a training centre.</p>

  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }))
  const toggle = (key, value) => (e) => {
    setPick((p) => ({ ...p, [key]: e.target.checked ? [...p[key], value] : p[key].filter((x) => x !== value) }))
  }
  const pickProject = (pid) => (e) => setPick((p) => {
    if (e.target.checked) return { ...p, projects: [...p.projects, pid] }
    const gone = lists.jobRoles.filter((j) => j.project_id === pid).map((j) => j.id)
    return { projects: p.projects.filter((x) => x !== pid), jobRoles: p.jobRoles.filter((x) => !gone.includes(x)) }
  })

  function useMyLocation() {
    if (!navigator.geolocation) { setError('This browser cannot give the location'); return }
    navigator.geolocation.getCurrentPosition(
      (pos) => setForm((f) => ({ ...f, latitude: pos.coords.latitude.toFixed(6), longitude: pos.coords.longitude.toFixed(6) })),
      () => setError('The location could not be read. Allow location for this site or type the numbers'),
      { enableHighAccuracy: true, timeout: 20000 })
  }

  async function save(e) {
    e.preventDefault()
    setError(null)
    const hasGeo = String(form.latitude).trim() !== '' || String(form.longitude).trim() !== ''
    if ((!id || hasGeo) && !(Number(form.latitude) >= 6 && Number(form.latitude) <= 38 && Number(form.longitude) >= 68 && Number(form.longitude) <= 98)) { setError('Enter the latitude and longitude of the centre. They must be inside India (latitude 6 to 38, longitude 68 to 98)'); return }
    if (pick.projects.length === 0) { setError('Choose at least one project this centre works for'); return }
    if (new Set(pickedProjects.map((p) => p.tp_id)).size > 1) { setError('The chosen projects belong to different ICA entities. A centre works for one training partner, so choose projects of the same entity'); return }
    if (!entityId) { setError('The chosen project has no training partner (ICA entity). Set it on the project first'); return }
    if (!(Number(form.washroom_boys) >= 1 && Number(form.washroom_girls) >= 1)) { setError('Washrooms for boys and for girls are mandatory: each must be at least 1'); return }
    if (pick.jobRoles.length === 0) { setError('Choose at least one job role the centre will run'); return }
    const pctOk = (v) => Number(v) > 0 && Number(v) <= 100
    if (!pctOk(form.payout_percent)) { setError('Enter the centre payout % (more than 0 and up to 100)'); return }
    if (anyResidentialBase && !pctOk(form.residential_payout_percent)) { setError('Enter the residential payout % (more than 0 and up to 100)'); return }
    if (pickedRoles.some((j) => !(Number(trainingAmount(j)) > 0))) { setError('The payout per candidate must be more than zero for every job role the centre runs'); return }
    if (pickedRoles.some((j) => basesOf(j).residential != null && !(Number(resAmount(j)) >= 0))) { setError('Give the residential payout per candidate for every job role'); return }
    setSaving(true)
    const stateCode = (lists.states.find((s) => s.id === form.state_id)?.code ?? 'XX').toUpperCase()
    const payload = {
      name: form.name.trim(), nsdc_tc_id: form.nsdc_tc_id.trim() || null, tp_id: entityId, state_id: form.state_id,
      washroom_boys: Number(form.washroom_boys), washroom_girls: Number(form.washroom_girls), is_active: form.is_active,
      payout_percent: Number(form.payout_percent), residential_payout_percent: anyResidentialBase ? Number(form.residential_payout_percent) : null,
      latitude: String(form.latitude).trim() === '' ? null : Number(form.latitude), longitude: String(form.longitude).trim() === '' ? null : Number(form.longitude),
      location: form.location.trim() || null, address: form.address.trim() || null, offers_residential: form.offers_residential,
      tools: form.tools.trim() || null, infrastructure: form.infrastructure.trim() || null,
      ...Object.fromEntries(CAP_KEYS.map((k) => [k, Number(form[k] || 0)])),
    }
    let tcId = id
    if (id) {
      const { error: err } = await db.from('training_centres').update(payload).eq('id', id)
      if (err) { setError(err.message); setSaving(false); return }
    } else {
      payload.code = form.code.trim().toUpperCase() || `TC-${stateCode}-${String(lists.centres.length + 1).padStart(3, '0')}`
      const { data, error: err } = await db.from('training_centres').insert(payload).select('id').single()
      if (err) { setError(err.code === '23505' ? 'A centre with this code already exists. Change the code.' : err.message); setSaving(false); return }
      tcId = data.id
    }
    // Projects and job roles: remove what was unticked (job roles first), then add what was ticked (projects first).
    const dropRoles = saved.jobRoles.filter((x) => !pick.jobRoles.includes(x))
    if (dropRoles.length) {
      const used = await db.from('batches').select('job_role_id').eq('tc_id', tcId)
      const blocked = (used.data ?? []).filter((b) => dropRoles.includes(b.job_role_id))
      if (blocked.length) { setError('A job role that already has batches at this centre cannot be removed'); setSaving(false); return }
    }
    const dropProjects = saved.projects.filter((x) => !pick.projects.includes(x))
    for (const j of dropRoles) { const { error: err } = await db.from('tc_job_roles').delete().eq('tc_id', tcId).eq('job_role_id', j); if (err) { setError(err.message); setSaving(false); return } }
    for (const p of dropProjects) { const { error: err } = await db.from('tc_projects').delete().eq('tc_id', tcId).eq('project_id', p); if (err) { setError(err.message); setSaving(false); return } }
    for (const p of pick.projects.filter((x) => !saved.projects.includes(x))) { const { error: err } = await db.from('tc_projects').insert({ tc_id: tcId, project_id: p }); if (err) { setError(err.message); setSaving(false); return } }
    const resFields = (j) => { const row = lists.jobRoles.find((x) => x.id === j); const r = row && basesOf(row).residential != null ? Number(resAmount(row)) : null; return r == null ? {} : { residential_payout_per_candidate: r, residential_payout_default: autoRes(row) } }
    for (const j of pick.jobRoles.filter((x) => !saved.jobRoles.includes(x))) { const row = lists.jobRoles.find((x) => x.id === j); const { error: err } = await db.from('tc_job_roles').insert({ tc_id: tcId, job_role_id: j, payout_per_candidate: Number(trainingAmount(row)), ...resFields(j) }); if (err) { setError(err.message); setSaving(false); return } }
    for (const j of pick.jobRoles.filter((x) => saved.jobRoles.includes(x))) {
      const row = lists.jobRoles.find((x) => x.id === j)
      const patch = { payout_per_candidate: Number(trainingAmount(row)), ...resFields(j) }
      const { error: err } = await db.from('tc_job_roles').update(patch).eq('tc_id', tcId).eq('job_role_id', j)
      if (err) { setError(err.message); setSaving(false); return }
    }
    setSaving(false)
    navigate(`/centres/${tcId}`)
  }

  return (
    <form onSubmit={save} className="card">
      <p><Link to="/centres">Training centres</Link></p>
      <h1>{id ? 'Edit training centre' : 'New training centre'}</h1>
      {error && <p className="error">{error}</p>}
      <h2>Centre</h2>
      <div className="grid2">
        <label><span className="req">Centre name</span><input required value={form.name} onChange={set('name')} /></label>
        {!id && <label>Code (made automatically if empty)<input value={form.code} onChange={set('code')} /></label>}
        <label>NSDC TC ID<input value={form.nsdc_tc_id} onChange={set('nsdc_tc_id')} /></label>
        <div><span>Training partner (ICA entity)</span><div className="static-field">{entityName ?? 'Set from the project you choose below'}</div></div>
        <label><span className="req">State</span>
          <select required value={form.state_id} disabled={Boolean(id)} onChange={(e) => { set('state_id')(e); setPick({ projects: [], jobRoles: [] }) }}>
            <option value="">Select</option>{lists.states.filter((s) => stateIds.includes(s.id)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>City / town (used to pick the residential rate)<input value={form.location} onChange={set('location')} placeholder="e.g. Ahmedabad, Mehsana, Kheralu" /></label>
      </div>
      <label>Address<input value={form.address} onChange={set('address')} /></label>
      <h2>Location of the centre</h2>
      <p className="muted">The latitude and longitude are used to check that the trainer's daily photos are taken at the centre. Open the centre in Google Maps, right-click the building and click the numbers to copy them, or press the button below when you are at the centre.</p>
      <div className="grid2">
        <label><span className={id ? '' : 'req'}>Latitude (e.g. 23.022505)</span><input type="number" step="any" min="6" max="38" required={!id} value={form.latitude} onChange={set('latitude')} /></label>
        <label><span className={id ? '' : 'req'}>Longitude (e.g. 72.571365)</span><input type="number" step="any" min="68" max="98" required={!id} value={form.longitude} onChange={set('longitude')} /></label>
      </div>
      <div className="actions"><button type="button" className="secondary" onClick={useMyLocation}>Use my current location</button>
        {Number(form.latitude) > 0 && Number(form.longitude) > 0 && <a href={`https://www.google.com/maps?q=${form.latitude},${form.longitude}`} target="_blank" rel="noreferrer">Check on the map</a>}</div>

      <h2>Capacity and facilities</h2>
      <label className="check"><input type="checkbox" checked={form.offers_residential} onChange={set('offers_residential')} style={{ width: 'auto' }} /> This centre offers the residential facility</label>
      <table style={{ maxWidth: 420 }}>
        <thead><tr><th>Training capacity</th><th>Boys</th><th>Girls</th></tr></thead>
        <tbody>
          <tr><td>Non-residential</td><td><input type="number" min="0" value={form.cap_boys_non_residential} onChange={set('cap_boys_non_residential')} /></td><td><input type="number" min="0" value={form.cap_girls_non_residential} onChange={set('cap_girls_non_residential')} /></td></tr>
          <tr><td>Residential</td><td><input type="number" min="0" disabled={!form.offers_residential} value={form.offers_residential ? form.cap_boys_residential : ''} onChange={set('cap_boys_residential')} /></td><td><input type="number" min="0" disabled={!form.offers_residential} value={form.offers_residential ? form.cap_girls_residential : ''} onChange={set('cap_girls_residential')} /></td></tr>
          <tr><td><span className="req">Washrooms</span></td><td><input type="number" min="1" required value={form.washroom_boys} onChange={set('washroom_boys')} /></td><td><input type="number" min="1" required value={form.washroom_girls} onChange={set('washroom_girls')} /></td></tr>
        </tbody>
      </table>
      <p className="muted">Total capacity: <strong>{total}</strong> candidates at a time. Washrooms for boys and for girls are mandatory.</p>
      {id && <label className="check"><input type="checkbox" checked={form.is_active} onChange={set('is_active')} style={{ width: 'auto' }} /> Centre is active (untick to mark it closed; a closed centre cannot get new batches)</label>}
      <label>Tools and equipment<textarea rows={2} value={form.tools} onChange={set('tools')} /></label>
      <label>Basic infrastructure (classrooms, hostel, washrooms, power, internet)<textarea rows={2} value={form.infrastructure} onChange={set('infrastructure')} /></label>

      <h2>Centre payout</h2>
      <p className="muted">The payout to this centre is a percentage of the project's rate. The amount for each job role is worked out from the percentage below and can be changed in the job role list further down. A later revision of the rate from a cut-off date is added on the centre page.</p>
      <div className="grid2">
        <label><span className="req">Training payout (% of the project's cost per candidate)</span>
          <input type="number" min="0.01" max="100" step="any" required value={form.payout_percent} onChange={set('payout_percent')} placeholder="e.g. 80" />
        </label>
        {form.offers_residential && (
          <label>Residential payout (% of the residential cost per candidate)
            <input type="number" min="0.01" max="100" step="any" value={form.residential_payout_percent} onChange={set('residential_payout_percent')} placeholder="e.g. 70" />
          </label>
        )}
      </div>

      <h2>Projects and job roles</h2>
      {!form.state_id ? <p className="muted">Choose the state first. The projects running there will be listed.</p> : stateProjects.length === 0 ? <p className="muted">No approved project runs in this state yet.</p> : (
        stateProjects.map((p) => (
          <div key={p.id} className="card">
            <label className="check"><input type="checkbox" style={{ width: 'auto' }} disabled={!pick.projects.includes(p.id) && Boolean(entityId) && p.tp_id !== entityId} checked={pick.projects.includes(p.id)} onChange={pickProject(p.id)} /> <strong>{p.code}</strong> - {p.name} <span className="muted">({lists.tps.find((t) => t.id === p.tp_id)?.name ?? 'no ICA entity set'})</span></label>
            {pick.projects.includes(p.id) && (
              <div>
                <p className="muted">Choose the job roles of this project that the centre will run. The payout per candidate is worked out from the % above and is linked to the project's payment tranches. You can add more later.</p>
                {lists.jobRoles.filter((j) => j.project_id === p.id).map((j) => (
                  <div key={j.id}>
                    <label className="check"><input type="checkbox" style={{ width: 'auto' }} checked={pick.jobRoles.includes(j.id)} onChange={toggle('jobRoles', j.id)} /> {j.trades?.name} <span className="muted">(project target {j.target}, {j.total_hours} hours)</span></label>
                    {pick.jobRoles.includes(j.id) && (() => {
                      const b = basesOf(j)
                      const typed = payouts[j.id] !== undefined && Number(payouts[j.id]) !== autoTraining(j)
                      const resTyped = resPayouts[j.id] !== undefined && Number(resPayouts[j.id]) !== Number(autoRes(j))
                      return (
                        <div style={{ marginLeft: 28 }}>
                          <label className="inline"><span className="req">Training payout per candidate (Rs)</span>
                            <input type="number" min="1" step="any" style={{ maxWidth: 160 }} value={trainingAmount(j)} onChange={(e) => setPayouts((x) => ({ ...x, [j.id]: e.target.value }))} />
                          </label>
                          <span className="muted"> {form.payout_percent || '__'}% of {formatMoney(b.training)} = {autoTraining(j) > 0 ? formatMoney(autoTraining(j)) : '-'}. Change the amount only if this centre differs.{' '}
                            {typed && <button type="button" className="link" onClick={() => setPayouts((x) => { const n = { ...x }; delete n[j.id]; return n })}>Back to automatic</button>}</span>
                          <PayoutSplit tranches={lists.tranches.filter((t) => t.project_id === p.id)} amount={trainingAmount(j)} />
                          {form.offers_residential && hasRes(p) && (
                            b.residential == null
                              ? <p className="error-text">The project has no residential rate for "{form.location || 'this city'}". Add the city above exactly as in the project's rate list, or add the rate to the project.</p>
                              : (
                                <div>
                                  <label className="inline">Residential payout per candidate (Rs)
                                    <input type="number" min="0" step="any" style={{ maxWidth: 160 }} value={resAmount(j)} onChange={(e) => setResPayouts((x) => ({ ...x, [j.id]: e.target.value }))} />
                                  </label>
                                  <span className="muted"> {form.residential_payout_percent || '__'}% of {formatMoney(b.residential)} ({b.rate ? `residential cost at ${b.rate.location}` : 'fixed residential cost for this job role'}) = {autoRes(j) > 0 ? formatMoney(autoRes(j)) : '-'}.{' '}
                                    {resTyped && <button type="button" className="link" onClick={() => setResPayouts((x) => { const n = { ...x }; delete n[j.id]; return n })}>Back to automatic</button>}</span>
                                </div>
                              )
                          )}
                        </div>
                      )
                    })()}
                  </div>
                ))}
              </div>
            )}
          </div>
        ))
      )}
      <div className="actions"><button type="submit" disabled={saving}>{saving ? 'Saving...' : id ? 'Save changes' : 'Create training centre'}</button></div>
    </form>
  )
}
