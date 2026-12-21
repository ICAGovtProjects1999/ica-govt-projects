import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { formatDate, formatMoney } from '../../lib/format'
import { db } from '../../lib/supabase'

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
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    Promise.all([
      db.from('training_centres').select('*, training_partners(name), states(name)').eq('id', id).maybeSingle(),
      db.from('tc_projects').select('project_id, projects(code, name)').eq('tc_id', id),
      db.from('tc_job_roles').select('*').eq('tc_id', id),
      db.from('project_job_roles').select('id, project_id, target, total_hours, trades(name)'),
      db.from('project_tranches').select('project_id, seq, name, percent, milestone, offset_days').eq('component', 'training').order('seq'),
      db.from('tc_documents').select('*').eq('tc_id', id).order('uploaded_at', { ascending: false }),
    ]).then(([c, p, r, j, tr, dc]) => {
      if (cancelled) return
      setD({ tc: c.data, projects: p.data ?? [], tranches: tr.data ?? [], docs: dc.data ?? [], roles: (r.data ?? []).map((x) => ({ ...(j.data ?? []).find((y) => y.id === x.job_role_id), link: x })).filter((x) => x.id) })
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
    const { error: err } = await db.from('tc_job_roles').update({ payout_per_candidate: Number(amounts[link.id]) }).eq('id', link.id)
    if (err) setError(err.message); else { setAmounts((x) => { const n = { ...x }; delete n[link.id]; return n }); setTick((y) => y + 1) }
  }

  const facts = [
    ['Code', tc.code], ['NSDC TC ID', tc.nsdc_tc_id ?? '-'], ['Training partner', tc.training_partners?.name], ['State', tc.states?.name], ['City / town', tc.location ?? '-'], ['Address', tc.address ?? '-'],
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
        <p className="muted">Worked out automatically when the centre is set up: the project's cost per candidate, split over the project's training tranches, so it follows the project. The AVP can edit the amount if this centre's payout is different.</p>
        {d.roles.length === 0 ? <p className="muted">No job roles yet.</p> : d.roles.map((r) => {
          const link = r.link
          const edited = link.payout_default !== null && link.payout_default !== undefined && Number(link.payout_per_candidate) !== Number(link.payout_default)
          const tr = d.tranches.filter((t) => t.project_id === r.project_id)
          return (
            <div key={r.id} className="card">
              <div className="row-between"><strong>{r.trades?.name}: {formatMoney(link.payout_per_candidate)} per candidate</strong><span className={`badge ${edited ? 'amber' : 'ok'}`}>{edited ? `Edited (automatic ${formatMoney(link.payout_default)})` : 'Automatic'}</span></div>
              <table>
                <thead><tr><th>Tranche</th><th>Share</th><th>Milestone</th><th>Payout per candidate</th></tr></thead>
                <tbody>{tr.map((t) => <tr key={t.seq}><td>{t.name}</td><td>{t.percent}%</td><td>{t.milestone ? `${t.milestone}${t.offset_days > 0 ? ` + ${t.offset_days} days` : ''}` : '-'}</td><td>{formatMoney(Number(link.payout_per_candidate) * Number(t.percent) / 100)}</td></tr>)}</tbody>
              </table>
              {isAvp && (
                <div className="toolbar">
                  <label className="inline">Payout per candidate (Rs) <input type="number" min="1" step="any" style={{ maxWidth: 140 }} value={amounts[link.id] ?? link.payout_per_candidate} onChange={(e) => setAmounts((x) => ({ ...x, [link.id]: e.target.value }))} /></label>
                  <button type="button" disabled={amounts[link.id] === undefined || Number(amounts[link.id]) === Number(link.payout_per_candidate)} onClick={() => savePayout(link)}>Save payout</button>
                  {edited && <button type="button" className="secondary" onClick={() => { setAmounts((x) => ({ ...x, [link.id]: String(link.payout_default) })) }}>Back to automatic</button>}
                </div>
              )}
            </div>
          )
        })}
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
