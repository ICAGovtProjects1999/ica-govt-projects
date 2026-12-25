import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { formatDate, formatMoney } from '../../lib/format'
import { isOnHold, PROJECT_DOC_TYPES, PROJECT_STATUS, SPLITS, costPerCandidate, missingItems, payableHours, projectPermissions, roleValue, STAY_TYPES, hasResidential, totalHours, trainingDays } from '../../lib/projects'
import BillingPreview from './BillingPreview'
import { db } from '../../lib/supabase'

const BUCKET = 'project-docs'

function Documents({ project, docs, canUpload, onChange }) {
  const [file, setFile] = useState(null)
  const [type, setType] = useState('work_order')
  const [name, setName] = useState('')
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  async function upload(e) {
    e.preventDefault()
    if (!file) return
    const form = e.target
    setBusy(true)
    setError(null)
    try {
      const path = `${project.id}/${Date.now()}-${file.name.replace(/[^\w.\- ]+/g, '_')}`
      const up = await db.storage.from(BUCKET).upload(path, file, { upsert: false })
      if (up.error) throw up.error
      const ins = await db.from('project_documents').insert({ project_id: project.id, doc_type: type, doc_name: name || null, file_name: file.name, storage_path: path })
      if (ins.error) throw ins.error
      setFile(null)
      setName('')
      form.reset()
      onChange()
    } catch (err) {
      setError(err.message)
    }
    setBusy(false)
  }

  async function open(path) {
    const { data, error: err } = await db.storage.from(BUCKET).createSignedUrl(path, 60)
    if (err) setError(err.message)
    else window.open(data.signedUrl, '_blank', 'noopener')
  }

  return (
    <div className="card">
      <h2>Documents</h2>
      {error && <p className="error">{error}</p>}
      {docs.length === 0 ? <p className="muted">No documents yet. Upload the signed work order here.</p> : (
        <table>
          <thead><tr><th>Type</th><th>Name</th><th>File</th><th>Added</th></tr></thead>
          <tbody>
            {docs.map((d) => (
              <tr key={d.id}>
                <td>{PROJECT_DOC_TYPES[d.doc_type]}</td>
                <td>{d.doc_name ?? '-'}</td>
                <td><button type="button" className="link" onClick={() => open(d.storage_path)}>{d.file_name}</button></td>
                <td>{formatDate(d.uploaded_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {canUpload && (
        <form onSubmit={upload} className="toolbar">
          <select value={type} onChange={(e) => setType(e.target.value)}>
            {Object.entries(PROJECT_DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <input placeholder="Name (optional)" value={name} onChange={(e) => setName(e.target.value)} />
          <input type="file" required onChange={(e) => setFile(e.target.files[0] ?? null)} />
          <button type="submit" disabled={busy}>{busy ? 'Uploading...' : 'Upload'}</button>
        </form>
      )}
    </div>
  )
}

export default function ProjectDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { roles } = useAuth()
  const [project, setProject] = useState(null)
  const [states, setStates] = useState([])
  const [jobRoles, setJobRoles] = useState([])
  const [allocations, setAllocations] = useState([])
  const [tranches, setTranches] = useState([])
  const [rates, setRates] = useState([])
  const [allPartners, setAllPartners] = useState([])
  const [docs, setDocs] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [note, setNote] = useState('')

  const load = useCallback(async () => {
    const [p, s, jr, al, tr, d, tp, rr] = await Promise.all([
      db.from('projects').select('*, schemes(name), tenders(tender_ref, title)').eq('id', id).maybeSingle(),
      db.from('project_states').select('state_id, target, states(name)').eq('project_id', id),
      db.from('project_job_roles').select('*, trades(name, sectors(name))').eq('project_id', id),
      db.from('project_allocations').select('*, districts(name)').eq('project_id', id),
      db.from('project_tranches').select('*').eq('project_id', id).order('seq'),
      db.from('project_documents').select('*').eq('project_id', id).order('uploaded_at', { ascending: false }),
      db.from('training_partners').select('id, name').eq('is_active', true).order('name'),
      db.from('project_residential_rates').select('*').eq('project_id', id),
    ])
    setProject(p.data)
    setStates(s.data ?? [])
    setJobRoles(jr.data ?? [])
    setAllocations(al.data ?? [])
    setTranches(tr.data ?? [])
    setRates(rr.data ?? [])
    setDocs(d.data ?? [])
    setAllPartners(tp.data ?? [])
    setError([p, s, jr, al, tr, d, tp, rr].find((r) => r.error)?.error?.message ?? null)
    setLoading(false)
  }, [id])

  useEffect(() => {
    if (!db) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  if (!db) return <p className="notice">Connect Supabase to view projects.</p>
  if (loading) return <p className="muted">Loading...</p>
  if (!project) return <div><p className="muted">Project not found, or you do not have access to it.</p><Link to="/projects">Back to projects</Link></div>

  const perms = projectPermissions(roles, project)
  const missing = missingItems(project, { states, jobRoles, allocations, tranches, rates })
  const master = Number(project.master_target || 0)
  const total = (rows) => rows.reduce((a, r) => a + Number(r.target || 0), 0)
  const totalRow = (value) => <tr key="total"><td><strong>Total</strong></td><td><strong>{value}</strong>{master > 0 && value !== master ? <span className="error-text"> (master target {master})</span> : ''}</td></tr>
  const st = PROJECT_STATUS[project.status]

  async function move(status, extra = {}) {
    setError(null)
    const { error: err } = await db.from('projects').update({ status, ...extra }).eq('id', id)
    if (err) setError(err.message)
    else { setNote(''); load() }
    return !err
  }

  const facts = [
    ['Scheme', project.schemes?.name ?? '-'],
    ['Department / client', project.department ?? '-'],
    ['Training partner (ICA entity)', allPartners.find((x) => x.id === project.tp_id)?.name ?? 'Not chosen yet'],
    ['Billing details', project.billing_dept_name ? `${project.billing_dept_name} | A/c ${project.billing_account_no ?? '-'} | PAN ${project.billing_pan ?? '-'} | TAN ${project.billing_tan ?? '-'} | GST ${project.billing_gst ?? '-'}` : 'Not added yet (needed before billing can go to Accounts)'],
    ['From tender', project.tenders ? <Link to={`/tenders/${project.tender_id}`}>{project.tenders.tender_ref} - {project.tenders.title}</Link> : 'Direct work order (no tender)'],
    ['Project type', STAY_TYPES[project.stay_type ?? 'non_residential'].label],
    ['Training hours per day', project.hours_per_day ?? 8],
    ['Master target', master > 0 ? `${master} candidates` : '-'],
    ['Project value', formatMoney(project.project_value)],
    ['Work order', project.work_order_no ? `${project.work_order_no} dated ${formatDate(project.work_order_date)}` : '-'],
    ['Project period', project.start_date ? `${formatDate(project.start_date)} to ${formatDate(project.end_date)}` : '-'],
    ['Payment terms', project.payment_terms ?? '-'],
  ]

  return (
    <div>
      <p><Link to="/projects">Projects</Link> / {project.code}</p>
      <div className="row-between">
        <h1>{project.name}</h1>
        <span className={`badge ${project.status}`}>{st.label}</span>
      </div>
      <p className="muted">{project.code} - {st.note}</p>
      {error && <p className="error">{error}</p>}
      {isOnHold(project) && (
        <div className="card flagbox"><strong>Project on hold.</strong> {project.status === 'revising' ? 'The AVP is preparing changes.' : 'Changes are waiting for Head - Govt Projects approval.'} Nothing in the project can be changed by anyone else. Batches, attendance and training are not affected.</div>
      )}
      {['draft', 'revising'].includes(project.status) && project.approval_note && (
        <div className="card flagbox red"><strong>Returned by Head - Govt Projects:</strong> {project.approval_note}</div>
      )}

      <div className="card">
        <dl className="facts">
          {facts.map(([k, v]) => (<div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>))}
          {project.approved_at && <><dt>Approved on</dt><dd>{formatDate(project.approved_at)}</dd></>}
        </dl>
        {perms.edit && <div className="actions"><button type="button" className="secondary" onClick={() => navigate(`/projects/${id}/edit`)}>Edit project</button></div>}
        {perms.startRevision && (
          <div className="actions">
            <button type="button" className="secondary" onClick={async () => { if (await move('revising')) navigate(`/projects/${id}/edit`) }}>Edit project</button>
            <span className="muted">Starting an edit puts the project on hold. Your changes go to Head - Govt Projects for approval; batches, attendance and training carry on meanwhile.</span>
          </div>
        )}
        {project.status === 'pending_approval' && <p className="muted">Editing is paused while the project waits for approval.</p>}
      </div>

      <div className="card">
        <h2>Allocation of the master target ({master || '-'})</h2>
        <h3>State-wise</h3>
        {states.length === 0 ? <p className="muted">No state added yet.</p> : (
          <table>
            <thead><tr><th>State</th><th>Target</th></tr></thead>
            <tbody>
              {states.map((s) => <tr key={s.state_id}><td>{s.states?.name}</td><td>{s.target ?? '-'}</td></tr>)}
              {totalRow(total(states))}
            </tbody>
          </table>
        )}
        {allocations.some((a) => a.dimension === 'district') && (
          <>
            <h3>District-wise</h3>
            <table>
              <thead><tr><th>District</th><th>Target</th></tr></thead>
              <tbody>
                {allocations.filter((a) => a.dimension === 'district').map((a) => <tr key={a.id ?? a.district_id}><td>{a.districts?.name}</td><td>{a.target}</td></tr>)}
                {totalRow(total(allocations.filter((a) => a.dimension === 'district')))}
              </tbody>
            </table>
          </>
        )}
        {SPLITS.filter((sp) => allocations.some((a) => a.dimension === sp.key)).map((sp) => (
          <div key={sp.key}>
            <h3>{sp.label}</h3>
            <table>
              <thead><tr><th>Category</th><th>Target</th></tr></thead>
              <tbody>
                {allocations.filter((a) => a.dimension === sp.key).map((a) => <tr key={a.id ?? a.category}><td>{a.category}</td><td>{a.target}</td></tr>)}
                {totalRow(total(allocations.filter((a) => a.dimension === sp.key)))}
              </tbody>
            </table>
          </div>
        ))}
      </div>

      <div className="card">
        <h2>Job roles and training hours</h2>
        {jobRoles.length === 0 ? <p className="muted">No job role added yet.</p> : (
          <table>
            <thead><tr><th>Sector</th><th>Job role</th><th>Version</th><th>Target</th><th>Theory</th><th>Practical</th><th>OJT</th><th>Payable hrs</th><th>Rate / hr</th><th>Cost per candidate</th>{hasResidential(project) && <><th>Residential cost / candidate</th><th>Holidays</th><th>Training days</th></>}<th>Value at target</th></tr></thead>
            <tbody>
              {jobRoles.map((r) => (
                <tr key={r.id ?? r.trade_id}>
                  <td>{r.trades?.sectors?.name ?? ''}</td><td>{r.trades?.name}</td><td>{r.version ?? ''}</td><td>{r.target}</td><td>{r.theory_hours}</td><td>{r.practical_hours}</td>
                  <td>{r.ojt_hours}{Number(r.ojt_hours) > 0 ? (r.ojt_paid ? ' (paid)' : ' (not paid)') : ''}</td>
                  <td>{payableHours(r)}</td><td>{formatMoney(r.rate_per_hour)}</td><td>{formatMoney(costPerCandidate(r))}</td>
                  {hasResidential(project) && <><td>{Number(r.residential_cost_per_candidate) > 0 ? formatMoney(r.residential_cost_per_candidate) : 'By rate per day'}</td><td>{r.holiday_days ?? 0}</td><td title={`${totalHours(r)} hours / ${project.hours_per_day ?? 8} per day plus holidays`}>{trainingDays(r, project.hours_per_day)}</td></>}
                  <td>{formatMoney(roleValue(r))}</td>
                </tr>
              ))}
              <tr><td><strong>Total</strong></td><td><strong>{total(jobRoles)}</strong>{master > 0 && total(jobRoles) !== master ? <span className="error-text"> (master {master})</span> : ''}</td><td colSpan={hasResidential(project) ? 8 : 6} /><td><strong>{formatMoney(jobRoles.reduce((a, r) => a + roleValue(r), 0))}</strong></td></tr>
            </tbody>
          </table>
        )}
      </div>

      {hasResidential(project) && (
        <div className="card">
          <h2>Residential rate per day</h2>
          {rates.length === 0 ? <p className="muted">No rate added yet.</p> : (
            <table>
              <thead><tr><th>Category</th><th>Location</th><th>Rate per candidate per day</th></tr></thead>
              <tbody>{rates.map((r) => <tr key={r.id ?? r.location}><td>{r.category}</td><td>{r.location}</td><td>{formatMoney(r.rate_per_day)}</td></tr>)}</tbody>
            </table>
          )}
        </div>
      )}

      <div className="card">
        <h2>Payment tranches and milestones</h2>
        {[['Training payment tranches', 'training'], ['Residential payment tranches', 'residential']]
          .filter(([, c]) => c === 'training' || hasResidential(project))
          .map(([title, c]) => {
            const rows = tranches.filter((m) => (m.component ?? 'training') === c)
            return (
              <div key={c}>
                <h3>{title}</h3>
                {rows.length === 0 ? <p className="muted">No tranche added yet.</p> : (
                  <table>
                    <thead><tr><th>#</th><th>Tranche</th><th>% of batch billing</th><th>Payment milestone</th><th>Due</th></tr></thead>
                    <tbody>{rows.map((m, i) => <tr key={m.id ?? `${c}${i}`}><td>{i + 1}</td><td>{m.name}</td><td>{m.percent}%</td><td>{m.milestone ?? '-'}</td><td>{m.milestone ? (Number(m.offset_days) > 0 ? `${m.offset_days} days after ${m.milestone.toLowerCase()}` : `on ${m.milestone.toLowerCase()}`) : '-'}</td></tr>)}</tbody>
                  </table>
                )}
              </div>
            )
          })}
        <h3>Billing worked out for a batch</h3>
        <BillingPreview
          project={project}
          jobRoles={jobRoles}
          tranches={tranches.filter((m) => (m.component ?? 'training') === 'training')}
          nameOf={(r) => r.trades?.name ?? 'Job role'}
          rates={rates}
          residentialTranches={tranches.filter((m) => m.component === 'residential')}
        />
      </div>

      <Documents project={project} docs={docs} canUpload={perms.upload && project.status !== 'closed'} onChange={load} />

      {perms.submit && (
        <div className="card">
          <h2>{project.status === 'revising' ? 'Submit changes for approval' : 'Submit for approval'}</h2>
          {missing.length > 0 ? (
            <>
              <p>Before you can submit, the project still needs:</p>
              <ul>{missing.map((m) => <li key={m}>{m}</li>)}</ul>
              <button type="button" className="secondary" onClick={() => navigate(`/projects/${id}/edit`)}>Complete the project</button>
            </>
          ) : (
            <>
              <p className="muted">Head - Govt Projects will be notified. You cannot edit the project while it is waiting for approval.</p>
              <button type="button" onClick={() => move('pending_approval')}>{project.status === 'revising' ? 'Submit changes for approval' : 'Submit for approval'}</button>
            </>
          )}
        </div>
      )}

      {project.status === 'pending_approval' && perms.approve && (
        <div className="card">
          <h2>Approval</h2>
          <label>Reason (needed only when returning)<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="actions">
            <button type="button" onClick={() => move(project.resume_status ?? 'active')}>{project.resume_status ? 'Approve changes' : 'Approve project'}</button>
            <button type="button" className="danger" disabled={!note} title={note ? '' : 'Give a reason first'} onClick={() => move(project.resume_status ? 'revising' : 'draft', { approval_note: note })}>Return to AVP</button>
          </div>
          <p className="muted">A project cannot be approved by the person who created it.</p>
        </div>
      )}
      {project.status === 'pending_approval' && !perms.approve && <p className="muted">Waiting for Head - Govt Projects approval.</p>}

      {perms.close && (
        <div className="actions"><button type="button" className="secondary" onClick={() => move('closed')}>Close project</button></div>
      )}
    </div>
  )
}
