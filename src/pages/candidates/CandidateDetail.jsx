import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import DateInput from '../../components/DateInput'
import { BLANK, CASTES, DOC_LABEL, GENDERS, MANDATORY_DOCS, cleanCandidate, friendlyCandidateError, missingDocs, validateCandidate } from '../../lib/candidates'
import { formatDate } from '../../lib/format'
import { STATES, districtsOf } from '../../lib/india'
import { db } from '../../lib/supabase'

const MANAGE = ['TC_CM', 'TC_ADMIN_MIS', 'ZONE_COMMANDER']
const MAX_MB = 10
const safeName = (n) => n.replace(/[^\w.\- ]+/g, '_')

// One candidate: details (manual entry / edit) and documents. Opened at /candidates/new and /candidates/:id.
export default function CandidateDetail() {
  const { id } = useParams()
  const isNew = !id
  const navigate = useNavigate()
  const flash = useLocation().state?.flash
  const { roles } = useAuth()
  const canManage = roles.some((r) => MANAGE.includes(r))
  const [form, setForm] = useState({ ...BLANK, tc_id: '' })
  const [cand, setCand] = useState(null)
  const [docs, setDocs] = useState([])
  const [enrol, setEnrol] = useState([])
  const [centres, setCentres] = useState([])
  const [extra, setExtra] = useState({ type: 'experience', name: '', file: null })
  const [loading, setLoading] = useState(!isNew)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [msg, setMsg] = useState(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    if (db && isNew) db.from('training_centres').select('id, code, name').eq('is_active', true).order('name').then(({ data }) => setCentres(data ?? []))
  }, [isNew])
  const refreshDocs = useCallback(async (cid) => {
    const { data } = await db.from('candidate_documents').select('*').eq('candidate_id', cid).order('uploaded_at')
    setDocs(data ?? [])
  }, [])
  useEffect(() => {
    if (!db || isNew) return undefined
    let cancelled = false
    Promise.all([
      db.from('candidates').select('*, training_centres(code, name)').eq('id', id).maybeSingle(),
      db.from('candidate_documents').select('*').eq('candidate_id', id).order('uploaded_at'),
      db.from('batch_candidates').select('residential, batches(id, code, start_date, end_date)').eq('candidate_id', id),
    ]).then(([c, d, b]) => {
      if (cancelled) return
      setCand(c.data); setDocs(d.data ?? []); setEnrol(b.data ?? [])
      if (c.data) setForm({ ...BLANK, ...Object.fromEntries(Object.entries(c.data).map(([k, v]) => [k, v ?? ''])) })
      setError(c.error?.message ?? null); setLoading(false)
    })
    return () => { cancelled = true }
  }, [id, isNew, tick])

  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const dis = !canManage
  async function save(e) {
    e.preventDefault()
    setError(null); setMsg(null)
    const problem = validateCandidate(form) ?? (isNew && !form.tc_id ? 'Choose the centre' : null)
    if (problem) { setError(problem); return }
    setBusy(true)
    const row = cleanCandidate(form)
    if (isNew) {
      const res = await db.from('candidates').insert({ ...row, tc_id: form.tc_id, source: 'manual' }).select('id').single()
      setBusy(false)
      if (res.error) setError(friendlyCandidateError(res.error.message)); else navigate(`/candidates/${res.data.id}`, { state: { flash: 'Candidate saved successfully. Now upload the photo, Aadhaar card and highest qualification marksheet below.' } })
    } else {
      const res = await db.from('candidates').update(row).eq('id', id)
      setBusy(false)
      if (res.error) setError(friendlyCandidateError(res.error.message)); else { setMsg('Saved successfully'); setTick((x) => x + 1) }
    }
  }
  async function upload(type, file, name = null) {
    if (!file) return
    setError(null)
    if (file.size > MAX_MB * 1024 * 1024) { setError(`File is larger than ${MAX_MB} MB`); return }
    setBusy(true)
    const path = `${cand.tc_id}/${cand.id}/${type}-${Date.now()}-${safeName(file.name)}`
    const up = await db.storage.from('candidate-docs').upload(path, file, { upsert: false })
    if (up.error) { setBusy(false); setError(up.error.message); return }
    const existing = ['experience', 'other'].includes(type) ? null : docs.find((x) => x.doc_type === type)
    const res = existing
      ? await db.from('candidate_documents').update({ file_name: file.name, storage_path: path, uploaded_at: new Date().toISOString() }).eq('id', existing.id)
      : await db.from('candidate_documents').insert({ candidate_id: cand.id, doc_type: type, doc_name: name, file_name: file.name, storage_path: path })
    if (res.error) { await db.storage.from('candidate-docs').remove([path]); setBusy(false); setError(res.error.message); return }
    if (existing) await db.storage.from('candidate-docs').remove([existing.storage_path])
    setBusy(false); refreshDocs(cand.id)
  }
  async function openDoc(d) {
    const { data, error: err } = await db.storage.from('candidate-docs').createSignedUrl(d.storage_path, 60)
    if (err) setError(err.message); else window.open(data.signedUrl, '_blank', 'noopener')
  }
  async function removeDoc(d) {
    const { error: err } = await db.from('candidate_documents').delete().eq('id', d.id)
    if (err) { setError(err.message); return }
    await db.storage.from('candidate-docs').remove([d.storage_path])
    refreshDocs(cand.id)
  }
  async function addExtra(e) {
    e.preventDefault()
    if (!extra.file) return
    await upload(extra.type, extra.file, extra.name.trim() || null)
    setExtra({ type: extra.type, name: '', file: null }); e.target.reset()
  }

  if (!db) return <p className="notice">Connect Supabase to view candidates.</p>
  if (loading) return <p className="muted">Loading...</p>
  if (!isNew && !cand) return <div><p className="muted">Candidate not found, or you do not have access.</p><Link to="/candidates">Back to candidates</Link></div>
  const miss = missingDocs(docs)
  const others = docs.filter((x) => ['experience', 'other'].includes(x.doc_type))
  const field = (label, k, props = {}) => <label>{label}{props.req ? <span className="req" /> : null}<input value={form[k] ?? ''} onChange={set(k)} disabled={dis} {...props} req={undefined} /></label>
  const districts = districtsOf(form.state)

  return (
    <div>
      <p><Link to="/candidates">Candidates</Link> / {isNew ? 'New' : cand.code}</p>
      <h1>{isNew ? 'Add candidate' : cand.full_name}</h1>
      {!isNew && <p className="muted">{cand.code} | {cand.training_centres?.name} | added {formatDate(cand.created_at)} ({cand.source === 'excel' ? 'Excel upload' : 'manual entry'})</p>}
      {flash && !error && <p className="ok-text"><strong>{flash}</strong></p>}
      {error && <p className="error">{error}</p>}
      <form onSubmit={save} className="card">
        <h2>Candidate details</h2>
        <div className="grid2">
          {isNew && <label>Training centre<span className="req" /><select value={form.tc_id} onChange={set('tc_id')}><option value="">Select</option>{centres.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</select></label>}
          {field('Candidate name', 'full_name', { req: true })}
          {field('Father name', 'father_name')}
          <label>Gender<span className="req" /><select value={form.gender} onChange={set('gender')} disabled={dis}><option value="">Select</option>{GENDERS.map((g) => <option key={g}>{g}</option>)}</select></label>
          <label>Date of birth (at least 17 years 6 months old)<span className="req" /><DateInput value={form.dob} onChange={set('dob')} disabled={dis} /></label>
          <label>Caste category<span className="req" /><select value={form.caste_category} onChange={set('caste_category')} disabled={dis}><option value="">Select</option>{CASTES.map((g) => <option key={g}>{g}</option>)}</select></label>
          <label className="inline"><input type="checkbox" checked={Boolean(form.minority)} onChange={set('minority')} disabled={dis} /> Minority</label>
          <label className="inline"><input type="checkbox" checked={Boolean(form.pwd)} onChange={set('pwd')} disabled={dis} /> Person with disability (PWD)</label>
          {field('Religion', 'religion')}
          {field('Highest qualification', 'highest_qualification', { req: true })}
          {field('Aadhaar number (12 digits)', 'aadhaar_no', { req: true, inputMode: 'numeric', maxLength: 14 })}
          {field('Mobile number (10 digits)', 'mobile', { req: true, inputMode: 'numeric', maxLength: 10 })}
          {field('Email', 'email', { type: 'email' })}
          <label>State<span className="req" /><select value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value, district: '' })} disabled={dis}><option value="">Select state</option>{STATES.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label>District<span className="req" /><input list="cand-districts" value={form.district} onChange={set('district')} disabled={dis || !form.state} placeholder={form.state ? 'Select or type' : 'Choose the state first'} /><datalist id="cand-districts">{districts.map((x) => <option key={x} value={x} />)}</datalist></label>
        </div>
        <label>Address<span className="req" /><textarea rows={2} value={form.address} onChange={set('address')} disabled={dis} /></label>
        <label className="inline"><input type="checkbox" checked={Boolean(form.residential_opted)} onChange={set('residential_opted')} disabled={dis} /> Wants the residential facility (can be changed again when enrolling in a batch)</label>
        {canManage && <div className="actions"><button type="submit" disabled={busy}>{isNew ? 'Save and add documents' : 'Save details'}</button>{msg && <span className="ok-text">{msg}</span>}</div>}
      </form>

      {!isNew && (
        <>
          <div className="card">
            <h2>Documents</h2>
            <p className="muted">Photo, Aadhaar card and highest qualification marksheet are mandatory before the candidate can be enrolled in a batch. Photo or PDF, up to {MAX_MB} MB.</p>
            {miss.length > 0 ? <p className="error-text">Still needed: {miss.join(', ')}</p> : <p className="ok-text">All mandatory documents are uploaded.</p>}
            <table>
              <thead><tr><th>Mandatory document</th><th>File</th><th>Uploaded on</th><th>{canManage ? 'Upload / replace' : ''}</th></tr></thead>
              <tbody>{MANDATORY_DOCS.map((d) => {
                const have = docs.find((x) => x.doc_type === d.type)
                return (
                  <tr key={d.type}><td>{d.label}<span className="req" /></td>
                    <td>{have ? <button type="button" className="link" onClick={() => openDoc(have)}>{have.file_name}</button> : <span className="error-text">Not uploaded</span>}</td>
                    <td>{have ? formatDate(have.uploaded_at) : '-'}</td>
                    <td>{canManage && <input type="file" accept={d.image ? 'image/*' : 'image/*,.pdf'} disabled={busy} onChange={(e) => { upload(d.type, e.target.files[0]); e.target.value = '' }} />}</td></tr>
                )
              })}</tbody>
            </table>
            <h3>Experience letter and other documents (optional)</h3>
            {others.length === 0 ? <p className="muted">None added.</p> : (
              <table>
                <thead><tr><th>Type</th><th>Name</th><th>File</th><th>Uploaded on</th><th /></tr></thead>
                <tbody>{others.map((d) => <tr key={d.id}><td>{DOC_LABEL[d.doc_type]}</td><td>{d.doc_name ?? '-'}</td><td><button type="button" className="link" onClick={() => openDoc(d)}>{d.file_name}</button></td><td>{formatDate(d.uploaded_at)}</td><td>{canManage && <button type="button" className="link" onClick={() => removeDoc(d)}>Remove</button>}</td></tr>)}</tbody>
              </table>
            )}
            {canManage && (
              <form onSubmit={addExtra} className="toolbar">
                <select value={extra.type} onChange={(e) => setExtra({ ...extra, type: e.target.value })}><option value="experience">Experience letter</option><option value="other">Other document</option></select>
                <input placeholder="Name (optional)" value={extra.name} onChange={(e) => setExtra({ ...extra, name: e.target.value })} />
                <input type="file" accept="image/*,.pdf" required onChange={(e) => setExtra({ ...extra, file: e.target.files[0] ?? null })} />
                <button type="submit" disabled={busy}>Add document</button>
              </form>
            )}
          </div>
          <div className="card">
            <h2>Batches</h2>
            {enrol.length === 0 ? <p className="muted">Not enrolled in any batch yet. Open a batch and enrol the candidate there.</p> : (
              <table>
                <thead><tr><th>Batch</th><th>Start</th><th>End</th><th>Residential</th></tr></thead>
                <tbody>{enrol.map((b) => <tr key={b.batches.id}><td><Link to={`/batches/${b.batches.id}`}>{b.batches.code}</Link></td><td>{formatDate(b.batches.start_date)}</td><td>{formatDate(b.batches.end_date)}</td><td>{b.residential ? 'Yes' : 'No'}</td></tr>)}</tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  )
}
