import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { formatDate, formatMoney } from '../../lib/format'
import { payoutBases, pct } from '../../lib/payout'
import { db } from '../../lib/supabase'
import DateInput from '../../components/DateInput'
import RentCard from './RentCard'

const FINANCE_ROLES = ['TC_CM', 'TC_ADMIN_MIS', 'ZONE_COMMANDER', 'HO_ADMIN', 'ACCOUNTS', 'PAYMENT', 'AUDIT', 'MANAGEMENT']

const DOC_TYPES = { rent_agreement: 'Rent agreement', electricity_bill: 'Electricity bill', centre_drawing: 'Centre drawing', other: 'Other' }

export default function CentreDetail() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { roles } = useAuth()
  const [d, setD] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))
  const [error, setError] = useState(null)
  const [docType, setDocType] = useState('rent_agreement')
  const [docName, setDocName] = useState('')
  const [file, setFile] = useState(null)
  const [busy, setBusy] = useState(false)
  const [amounts, setAmounts] = useState({})
  const [resAmounts, setResAmounts] = useState({})
  const [rev, setRev] = useState({ date: '', training: '', residential: '', note: '', typed: {}, typedRes: {} })
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    Promise.all([
      db.from('training_centres').select('*, training_partners(name), states(name)').eq('id', id).maybeSingle(),
      db.from('tc_projects').select('project_id, projects(code, name)').eq('tc_id', id),
      db.from('tc_job_roles').select('*').eq('tc_id', id),
      db.from('project_job_roles').select('*, trades(name)'),
      db.from('project_tranches').select('project_id, seq, name, percent, milestone, offset_days').eq('component', 'training').order('seq'),
      db.from('tc_documents').select('*').eq('tc_id', id).order('uploaded_at', { ascending: false }),
      db.from('projects').select('id, stay_type, hours_per_day'),
      db.from('project_residential_rates').select('project_id, location, rate_per_day'),
      db.from('tc_payout_revisions').select('*').eq('tc_id', id).order('effective_from'),
    ]).then(([c, p, r, j, tr, dc, pj, rr, rv]) => {
      if (cancelled) return
      setD({ tc: c.data, projectRows: pj.data ?? [], rates: rr.data ?? [], revisions: rv.data ?? [], projects: p.data ?? [], tranches: tr.data ?? [], docs: dc.data ?? [], roles: (r.data ?? []).map((x) => ({ ...(j.data ?? []).find((y) => y.id === x.job_role_id), link: x })).filter((x) => x.id) })
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [id, tick])

  if (!db) return <p className="notice">Connect Supabase to view training centres.</p>
  if (loading) return <p className="muted">Loading...</p>
  const tc = d?.tc
  if (!tc) return <div><p className="muted">Not found, or you do not have access.</p><Link to="/centres">Back to centres</Link></div>
  const isAvp = roles.includes('ZONE_COMMANDER')
  async function upload(e) {
    e.preventDefault()
    if (!file) return
    setBusy(true); setError(null)
    const path = `${id}/${Date.now()}-${file.name.replace(/[^\w.\- ]+/g, '_')}`
    const up = await db.storage.from('tc-docs').upload(path, file, { upsert: false })
    if (up.error) { setBusy(false); setError(up.error.message); return }
    const { error: err } = await db.from('tc_documents').insert({ tc_id: id, doc_type: docType, doc_name: docName.trim() || null, file_name: file.name, storage_path: path })
    setBusy(false)
    if (err) setError(err.message)
    else { setFile(null); setDocName(''); e.target.reset(); setTick((x) => x + 1) }
  }
  async function openDoc(doc) {
    const { data, error: err } = await db.storage.from('tc-docs').createSignedUrl(doc.storage_path, 60)
    if (err) setError(err.message); else window.open(data.signedUrl, '_blank', 'noopener')
  }
  async function removeDoc(doc) {
    const { error: err } = await db.from('tc_documents').delete().eq('id', doc.id)
    if (err) setError(err.message); else setTick((x) => x + 1)
  }
  async function savePayout(link) {
    setError(null)
    const patch = { payout_per_candidate: Number(amounts[link.id] ?? link.payout_per_candidate) }
    if (resAmounts[link.id] !== undefined) patch.residential_payout_per_candidate = Number(resAmounts[link.id])
    const { error: err } = await db.from('tc_job_roles').update(patch).eq('id', link.id)
    if (err) setError(err.message); else { setAmounts((x) => { const n = { ...x }; delete n[link.id]; return n }); setResAmounts((x) => { const n = { ...x }; delete n[link.id]; return n }); setTick((y) => y + 1) }
  }
  const bases = (r) => payoutBases(r, d.projectRows.find((x) => x.id === r.project_id), d.rates, tc.location, tc.offers_residential)
  async function saveRevision(e) {
    e.preventDefault()
    setError(null)
    const ok = (v) => Number(v) > 0 && Number(v) <= 100
    if (!rev.date) { setError('Choose the date from which the revised rate applies'); return }
    if (!ok(rev.training)) { setError('Enter the revised training payout % (more than 0 and up to 100)'); return }
    const anyRes = d.roles.some((r) => bases(r).residential != null)
    if (anyRes && !ok(rev.residential)) { setError('Enter the revised residential payout %'); return }
    if (d.revisions.some((x) => x.effective_from === rev.date)) { setError('A revision already exists for this date. Remove it first, or choose another date'); return }
    const rows = d.roles.map((r) => {
      const b = bases(r)
      const t = rev.typed[r.link.id] ?? String(pct(b.training, rev.training))
      const rs = b.residential == null ? null : Number(rev.typedRes[r.link.id] ?? pct(b.residential, rev.residential))
      return { tc_id: id, tc_job_role_id: r.link.id, effective_from: rev.date, training_percent: Number(rev.training), residential_percent: b.residential == null ? null : Number(rev.residential), payout_per_candidate: Number(t), residential_payout_per_candidate: rs, note: rev.note.trim() || null }
    })
    if (rows.some((x) => !(x.payout_per_candidate > 0))) { setError('The revised payout per candidate must be more than zero for every job role'); return }
    setBusy(true)
    const { error: err } = await db.from('tc_payout_revisions').insert(rows)
    setBusy(false)
    if (err) setError(err.message)
    else { setRev({ date: '', training: '', residential: '', note: '', typed: {}, typedRes: {} }); setTick((x) => x + 1) }
  }
  async function removeRevision(date) {
    if (!window.confirm(`Remove the revision from ${formatDate(date)}? Batches starting on or after that date will use the earlier rate.`)) return
    const { error: err } = await db.from('tc_payout_revisions').delete().eq('tc_id', id).eq('effective_from', date)
    if (err) setError(err.message); else setTick((x) => x + 1)
  }

  const facts = [
    ['Code', tc.code], ['NSDC TC ID', tc.nsdc_tc_id ?? '-'], ['Training partner', tc.training_partners?.name], ['State', tc.states?.name], ['City / town', tc.location ?? '-'], ['Address', tc.address ?? '-'], ['Location (lat, long)', tc.latitude != null && tc.longitude != null ? <a href={`https://www.google.com/maps?q=${tc.latitude},${tc.longitude}`} target="_blank" rel="noreferrer">{tc.latitude}, {tc.longitude}</a> : 'Not entered. Ask the AVP to add it'],
    ['Status', tc.is_active ? 'Active' : 'Closed (no new batches)'], ['Residential facility', tc.offers_residential ? 'Yes' : 'No'], ['Washrooms', `Boys ${tc.washroom_boys ?? '-'}, girls ${tc.washroom_girls ?? '-'}`],
    ['Capacity', `${tc.capacity ?? 0} in total: boys ${tc.cap_boys_non_residential ?? 0} and girls ${tc.cap_girls_non_residential ?? 0} non-residential${tc.offers_residential ? `, boys ${tc.cap_boys_residential ?? 0} and girls ${tc.cap_girls_residential ?? 0} residential` : ''}`],
    ['Tools and equipment', tc.tools ?? '-'], ['Basic infrastructure', tc.infrastructure ?? '-'],
  ]
  return (
    <div>
      <p><Link to="/centres">Training centres</Link> / {tc.code}</p>
      <div className="row-between"><h1>{tc.name}</h1>{roles.includes('ZONE_COMMANDER') && <button type="button" className="secondary" onClick={() => navigate(`/centres/${id}/edit`)}>Edit centre</button>}</div>
      {error && <p className="error">{error}</p>}
      <div className="card"><dl className="facts">{facts.map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></div>
      {roles.some((r) => FINANCE_ROLES.includes(r)) && <RentCard tc={tc} />}
      <div className="card">
        <h2>Projects and job roles</h2>
        {d.projects.length === 0 ? <p className="muted">Not mapped to a project yet.</p> : d.projects.map((p) => (
          <div key={p.project_id}>
            <p><Link to={`/projects/${p.project_id}`}>{p.projects?.code} - {p.projects?.name}</Link></p>
            <ul>{d.roles.filter((r) => r.project_id === p.project_id).map((r) => <li key={r.id}>{r.trades?.name} <span className="muted">({r.total_hours} hours)</span></li>)}</ul>
          </div>
        ))}
      </div>
      <div className="card">
        <h2>Payout to the centre</h2>
        <p className="muted">
          Training payout: <strong>{tc.payout_percent ?? 100}%</strong> of the project's cost per candidate
          {tc.offers_residential && tc.residential_payout_percent != null && <>; residential payout: <strong>{tc.residential_payout_percent}%</strong> of the residential cost per candidate</>}.
          The amount is worked out from the percentage and split over the project's training tranches. The AVP can change an amount if this centre's payout is different.
          {d.revisions.length > 0 && ' This is the original rate; later revisions are listed below.'}
        </p>
        {d.roles.length === 0 ? <p className="muted">No job roles yet.</p> : d.roles.map((r) => {
          const link = r.link
          const b = bases(r)
          const edited = link.payout_default !== null && link.payout_default !== undefined && Number(link.payout_per_candidate) !== Number(link.payout_default)
          const resEdited = link.residential_payout_per_candidate != null && link.residential_payout_default != null && Number(link.residential_payout_per_candidate) !== Number(link.residential_payout_default)
          const tr = d.tranches.filter((t) => t.project_id === r.project_id)
          const dirty = amounts[link.id] !== undefined || resAmounts[link.id] !== undefined
          return (
            <div key={r.id} className="card">
              <div className="row-between"><strong>{r.trades?.name}: {formatMoney(link.payout_per_candidate)} per candidate</strong><span className={`badge ${edited ? 'amber' : 'ok'}`}>{edited ? `Edited (automatic ${formatMoney(link.payout_default)})` : 'Automatic'}</span></div>
              <table>
                <thead><tr><th>Tranche</th><th>Share</th><th>Milestone</th><th>Payout per candidate</th></tr></thead>
                <tbody>{tr.map((t) => <tr key={t.seq}><td>{t.name}</td><td>{t.percent}%</td><td>{t.milestone ? `${t.milestone}${t.offset_days > 0 ? ` + ${t.offset_days} days` : ''}` : '-'}</td><td>{formatMoney(Number(link.payout_per_candidate) * Number(t.percent) / 100)}</td></tr>)}</tbody>
              </table>
              {link.residential_payout_per_candidate != null && (
                <p><strong>Residential payout: {formatMoney(link.residential_payout_per_candidate)} per candidate</strong> <span className={`badge ${resEdited ? 'amber' : 'ok'}`}>{resEdited ? `Edited (automatic ${formatMoney(link.residential_payout_default)})` : 'Automatic'}</span></p>
              )}
              {isAvp && (
                <div className="toolbar">
                  <label className="inline">Training payout (Rs) <input type="number" min="1" step="any" style={{ maxWidth: 140 }} value={amounts[link.id] ?? link.payout_per_candidate} onChange={(e) => setAmounts((x) => ({ ...x, [link.id]: e.target.value }))} /></label>
                  {link.residential_payout_per_candidate != null && (
                    <label className="inline">Residential payout (Rs) <input type="number" min="0" step="any" style={{ maxWidth: 140 }} value={resAmounts[link.id] ?? link.residential_payout_per_candidate} onChange={(e) => setResAmounts((x) => ({ ...x, [link.id]: e.target.value }))} /></label>
                  )}
                  <button type="button" disabled={!dirty} onClick={() => savePayout(link)}>Save payout</button>
                  {edited && <button type="button" className="secondary" onClick={() => { setAmounts((x) => ({ ...x, [link.id]: String(link.payout_default) })) }}>Training back to automatic</button>}
                  {resEdited && <button type="button" className="secondary" onClick={() => { setResAmounts((x) => ({ ...x, [link.id]: String(link.residential_payout_default) })) }}>Residential back to automatic</button>}
                </div>
              )}
              {b.residential == null && tc.offers_residential && <p className="muted">No residential payout: the project has no residential rate for "{tc.location ?? 'this city'}".</p>}
            </div>
          )
        })}
      </div>
      <div className="card">
        <h2>Revised payout rate (cut-off date)</h2>
        <p className="muted">When the rate is revised, add the date from which it applies. Batches that start on or after that date use the revised rate; batches that started earlier keep the old one.</p>
        {d.revisions.length === 0 ? <p className="muted">No revision yet. The original rate above applies to every batch.</p> : (
          <table>
            <thead><tr><th>From</th><th>Job role</th><th>Training %</th><th>Training payout</th><th>Residential %</th><th>Residential payout</th><th>Note</th><th /></tr></thead>
            <tbody>
              {[...new Set(d.revisions.map((x) => x.effective_from))].flatMap((date) => d.revisions.filter((x) => x.effective_from === date).map((x, i) => {
                const role = d.roles.find((r) => r.link.id === x.tc_job_role_id)
                return (
                  <tr key={x.id}>
                    <td>{i === 0 ? formatDate(date) : ''}</td><td>{role?.trades?.name}</td><td>{x.training_percent ?? '-'}</td><td>{formatMoney(x.payout_per_candidate)}</td>
                    <td>{x.residential_percent ?? '-'}</td><td>{x.residential_payout_per_candidate != null ? formatMoney(x.residential_payout_per_candidate) : '-'}</td><td>{x.note ?? ''}</td>
                    <td>{i === 0 && isAvp && <button type="button" className="link" onClick={() => removeRevision(date)}>Remove</button>}</td>
                  </tr>
                )
              }))}
            </tbody>
          </table>
        )}
        {isAvp && d.roles.length > 0 && (
          <form onSubmit={saveRevision} className="card">
            <strong>Add a revision</strong>
            <div className="grid2">
              <label><span className="req">Applies from (batch start date)</span><DateInput required value={rev.date} onChange={(e) => setRev({ ...rev, date: e.target.value })} /></label>
              <label><span className="req">Revised training payout %</span><input type="number" min="0.01" max="100" step="any" required value={rev.training} onChange={(e) => setRev({ ...rev, training: e.target.value, typed: {} })} /></label>
              {d.roles.some((r) => bases(r).residential != null) && <label>Revised residential payout %<input type="number" min="0.01" max="100" step="any" value={rev.residential} onChange={(e) => setRev({ ...rev, residential: e.target.value, typedRes: {} })} /></label>}
              <label>Note (optional)<input value={rev.note} onChange={(e) => setRev({ ...rev, note: e.target.value })} placeholder="e.g. revised by government order dated ..." /></label>
            </div>
            {Number(rev.training) > 0 && (
              <table>
                <thead><tr><th>Job role</th><th>Training payout (Rs)</th>{d.roles.some((r) => bases(r).residential != null) && <th>Residential payout (Rs)</th>}</tr></thead>
                <tbody>{d.roles.map((r) => {
                  const b = bases(r)
                  return (
                    <tr key={r.id}>
                      <td>{r.trades?.name}</td>
                      <td><input type="number" min="1" step="any" style={{ maxWidth: 140 }} value={rev.typed[r.link.id] ?? String(pct(b.training, rev.training))} onChange={(e) => setRev({ ...rev, typed: { ...rev.typed, [r.link.id]: e.target.value } })} /></td>
                      {d.roles.some((x) => bases(x).residential != null) && <td>{b.residential == null ? '-' : <input type="number" min="0" step="any" style={{ maxWidth: 140 }} value={rev.typedRes[r.link.id] ?? String(pct(b.residential, rev.residential))} onChange={(e) => setRev({ ...rev, typedRes: { ...rev.typedRes, [r.link.id]: e.target.value } })} />}</td>}
                    </tr>
                  )
                })}</tbody>
              </table>
            )}
            <button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save revision'}</button>
          </form>
        )}
      </div>
      <div className="card">
        <h2>Documents</h2>
        {d.docs.length === 0 ? <p className="muted">No documents uploaded yet.</p> : (
          <table>
            <thead><tr><th>Type</th><th>Name</th><th>File</th><th>Uploaded</th><th /></tr></thead>
            <tbody>{d.docs.map((x) => (
              <tr key={x.id}><td>{DOC_TYPES[x.doc_type]}</td><td>{x.doc_name ?? '-'}</td><td><button type="button" className="link" onClick={() => openDoc(x)}>{x.file_name}</button></td><td>{formatDate(x.uploaded_at)}</td>
                <td>{isAvp && <button type="button" className="link" onClick={() => removeDoc(x)}>Remove</button>}</td></tr>
            ))}</tbody>
          </table>
        )}
        {isAvp && (
          <form onSubmit={upload} className="toolbar">
            <select value={docType} onChange={(e) => setDocType(e.target.value)}>{Object.entries(DOC_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            <input placeholder="Name (optional)" value={docName} onChange={(e) => setDocName(e.target.value)} />
            <input type="file" required onChange={(e) => setFile(e.target.files[0] ?? null)} />
            <button type="submit" disabled={busy}>{busy ? 'Uploading...' : 'Upload'}</button>
          </form>
        )}
      </div>
    </div>
  )
}
