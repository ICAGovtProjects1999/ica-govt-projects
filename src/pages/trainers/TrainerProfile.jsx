import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import DateInput from '../../components/DateInput'
import { formatDate } from '../../lib/format'
import { STATES, districtsOf } from '../../lib/india'
import { db } from '../../lib/supabase'
import { BLANK_EXP, BLANK_QUAL, DOC_LABEL, EXP_DOC_KINDS, MANDATORY_DOCS, QUAL_LEVELS, STATUS_LABEL, cleanTrainer, friendlyTrainerError, trainerMissing, validateExperience, validateTrainer } from '../../lib/trainers'

const MAX_MB = 10
const STAFF = ['TC_CM', 'TC_ADMIN_MIS']
const VERIFIERS = ['TC_CM']
const safeName = (n) => n.replace(/[^\w.\- ]+/g, '_')

// One trainer's complete profile. Opened by the trainer himself ("My profile") and by the centre's staff (/trainers/:id).
export default function TrainerProfile({ self = false }) {
  const params = useParams()
  const { profile, roles } = useAuth()
  const [t, setT] = useState(null)
  const [centre, setCentre] = useState(null)
  const [form, setForm] = useState(null)
  const [quals, setQuals] = useState([])
  const [docs, setDocs] = useState([])
  const [photoUrl, setPhotoUrl] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [msg, setMsg] = useState(null)
  const [note, setNote] = useState('')
  const [extra, setExtra] = useState({ type: 'qualification', name: '', file: null })
  const [tick, setTick] = useState(0)
  const [tab, setTab] = useState('profile')
  const [exps, setExps] = useState([])
  const [expForm, setExpForm] = useState({ ...BLANK_EXP })
  const [expEdit, setExpEdit] = useState(null)
  const [expKind, setExpKind] = useState({})
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const [banks, setBanks] = useState([])
  const [otherDistrict, setOtherDistrict] = useState({ addr: false, perm: false })
  const [transfers, setTransfers] = useState([])
  const [myBatches, setMyBatches] = useState([])
  const [mv, setMv] = useState({ code: '', centre: null, reason: '', note: '' })
  const reload = useCallback(() => setTick((x) => x + 1), [])
  // After a file upload only the document list is refreshed, so details typed but not yet saved stay in the boxes.
  const refreshDocs = useCallback(async (trainerId) => {
    const { data } = await db.from('trainer_documents').select('*').eq('trainer_id', trainerId).order('uploaded_at')
    setDocs(data ?? [])
  }, [])

  const refreshExps = useCallback(async (trainerId) => {
    const { data } = await db.from('trainer_experience').select('*').eq('trainer_id', trainerId).order('from_date', { ascending: false })
    setExps(data ?? [])
  }, [])

  useEffect(() => {
    if (db) db.from('banks').select('name').order('name').then(({ data }) => setBanks((data ?? []).map((b) => b.name)))
  }, [])

  useEffect(() => {
    if (!db || !profile) return undefined
    let cancelled = false
    const q = db.from('trainers').select('*, training_centres(code, name)')
    ;(self ? q.eq('user_id', profile.id) : q.eq('id', params.id)).maybeSingle().then(async ({ data, error: err }) => {
      if (cancelled) return
      if (err) { setError(err.message); setLoading(false); return }
      if (!data) { setT(null); setLoading(false); return }
      const [qr, dr, er] = await Promise.all([
        db.from('trainer_qualifications').select('*').eq('trainer_id', data.id),
        db.from('trainer_documents').select('*').eq('trainer_id', data.id).order('uploaded_at'),
        db.from('trainer_experience').select('*').eq('trainer_id', data.id).order('from_date', { ascending: false }),
      ])
      if (cancelled) return
      setExps(er.data ?? [])
      const list = qr.data ?? []
      const rank = (l) => Object.keys(QUAL_LEVELS).indexOf(l)
      const ordered = [...list].sort((a, b) => rank(a.level) - rank(b.level))
      for (const lv of ['12th', '10th']) if (!ordered.some((x) => x.level === lv)) ordered.unshift({ ...BLANK_QUAL, level: lv })
      setT(data); setCentre(data.training_centres)
      setForm({ ...data, perm_same: data.perm_same ?? true, experience_years: data.experience_years ?? '' })
      setQuals(ordered.map((x) => ({ ...x, passing_year: x.passing_year ?? '', percentage: x.percentage ?? '', course_name: x.course_name ?? '', board_university: x.board_university ?? '' })))
      const [tr, bt] = await Promise.all([
        db.from('trainer_transfers').select('*, from_tc:training_centres!trainer_transfers_from_tc_id_fkey(name, code), to_tc:training_centres!trainer_transfers_to_tc_id_fkey(name, code)').eq('trainer_id', data.id).order('requested_at', { ascending: false }),
        db.from('batches').select('id, code, start_date, end_date, on_hold').eq('trainer_id', data.id).order('start_date', { ascending: false }),
      ])
      if (cancelled) return
      setTransfers(tr.data ?? []); setMyBatches(bt.data ?? [])
      setDocs(dr.data ?? []); setLoading(false)
    })
    return () => { cancelled = true }
  }, [self, params.id, profile, tick])

  const photo = docs.find((d) => d.doc_type === 'photo')
  useEffect(() => {
    if (!db || !photo) return undefined
    let cancelled = false
    db.storage.from('trainer-docs').createSignedUrl(photo.storage_path, 3600).then(({ data }) => { if (!cancelled) setPhotoUrl(data?.signedUrl ?? null) })
    return () => { cancelled = true }
  }, [photo?.storage_path]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!db) return <p className="notice">Connect Supabase to use trainer profiles.</p>
  if (loading) return <p className="muted">Loading...</p>
  if (!t || !form) return <div><p className="muted">{self ? 'No trainer profile is linked to this login.' : 'Trainer not found, or you do not have access.'}</p>{!self && <Link to="/trainers">Back to trainers</Link>}</div>

  const isOwner = t.user_id === profile.id
  const isStaff = roles.some((r) => STAFF.includes(r))
  const canVerify = roles.some((r) => VERIFIERS.includes(r)) && !isOwner
  const canDecideMove = roles.some((r) => ['TC_CM', 'ZONE_COMMANDER'].includes(r)) && !isOwner
  const canEdit = (isOwner && ['draft', 'returned'].includes(t.status)) || isStaff
  const missing = trainerMissing(form, quals.filter((x) => x.id), docs)
  const dis = !canEdit
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const field = (label, k, props = {}) => (
    <label>{label}{props.required ? <span className="req" /> : null}
      {props.type === 'date'
        ? <DateInput value={form[k] ?? ''} onChange={set(k)} disabled={dis} />
        : <input value={form[k] ?? ''} onChange={set(k)} disabled={dis} {...props} required={false} />}
    </label>
  )
  // State and district dropdowns for the whole of India; choosing another state clears the district.
  const place = (prefix, label) => {
    const st = form[`${prefix}_state`] ?? ''
    const di = form[`${prefix}_district`] ?? ''
    const list = districtsOf(st)
    const other = otherDistrict[prefix] || (di && !list.includes(di))
    return (
      <>
        <label>State{label}<span className="req" />
          <select value={st} disabled={dis} onChange={(e) => { setForm({ ...form, [`${prefix}_state`]: e.target.value, [`${prefix}_district`]: '' }); setOtherDistrict({ ...otherDistrict, [prefix]: false }) }}>
            <option value="">Select state</option>
            {STATES.map((x) => <option key={x} value={x}>{x}</option>)}
            {st && !STATES.includes(st) && <option value={st}>{st}</option>}
          </select>
        </label>
        <label>District<span className="req" />
          <select value={other ? '__other' : di} disabled={dis || !st} onChange={(e) => {
            if (e.target.value === '__other') { setOtherDistrict({ ...otherDistrict, [prefix]: true }); setForm({ ...form, [`${prefix}_district`]: '' }) }
            else { setOtherDistrict({ ...otherDistrict, [prefix]: false }); setForm({ ...form, [`${prefix}_district`]: e.target.value }) }
          }}>
            <option value="">{st ? 'Select district' : 'Choose the state first'}</option>
            {list.map((x) => <option key={x} value={x}>{x}</option>)}
            <option value="__other">Other (not in the list)</option>
          </select>
          {other && <input style={{ marginTop: 6 }} placeholder="Type the district" value={di} disabled={dis} onChange={set(`${prefix}_district`)} />}
        </label>
      </>
    )
  }
  const setQual = (i, k) => (e) => setQuals(quals.map((x, n) => (n === i ? { ...x, [k]: e.target.value } : x)))

  async function save({ quiet = false } = {}) {
    setError(null); setMsg(null)
    const problem = validateTrainer(form)
    if (problem) { setError(problem); return false }
    if (!String(form.full_name ?? '').trim()) { setError('Enter the full name'); return false }
    setBusy(true)
    const { error: e1 } = await db.from('trainers').update(cleanTrainer(form)).eq('id', t.id)
    if (e1) { setBusy(false); setError(friendlyTrainerError(e1.message)); return false }
    const keep = quals.filter((x) => (['10th', '12th'].includes(x.level) ? (x.board_university || x.passing_year || x.percentage || x.course_name) : (x.course_name || x.board_university || x.passing_year || x.percentage)))
    const d = await db.from('trainer_qualifications').delete().eq('trainer_id', t.id)
    if (d.error) { setBusy(false); setError(d.error.message); return false }
    if (keep.length) {
      const rows = keep.map((x) => ({ trainer_id: t.id, level: x.level, course_name: x.course_name || null, board_university: x.board_university || null, passing_year: x.passing_year ? Number(x.passing_year) : null, percentage: x.percentage !== '' ? Number(x.percentage) : null }))
      const { error: e2 } = await db.from('trainer_qualifications').insert(rows)
      if (e2) { setBusy(false); setError(e2.message); return false }
    }
    setBusy(false)
    if (!quiet) setMsg('Saved.')
    reload()
    return true
  }

  async function saveExp(e) {
    e.preventDefault()
    setError(null); setMsg(null)
    const problem = validateExperience(expForm)
    if (problem) { setError(problem); return }
    const row = { organization: expForm.organization.trim(), designation: expForm.designation.trim(), from_date: expForm.from_date, to_date: expForm.to_date || null, details: expForm.details.trim() || null }
    setBusy(true)
    const res = expEdit ? await db.from('trainer_experience').update(row).eq('id', expEdit) : await db.from('trainer_experience').insert({ ...row, trainer_id: t.id })
    setBusy(false)
    if (res.error) { setError(res.error.message); return }
    setExpForm({ ...BLANK_EXP }); setExpEdit(null); setMsg(expEdit ? 'Experience updated' : 'Experience added. Attach its documents below.')
    refreshExps(t.id)
  }
  async function removeExp(x) {
    if (!window.confirm('Remove this experience and its documents?')) return
    setError(null)
    const paths = docs.filter((d) => d.experience_id === x.id).map((d) => d.storage_path)
    const { error: err } = await db.from('trainer_experience').delete().eq('id', x.id)
    if (err) { setError(err.message); return }
    if (paths.length) await db.storage.from('trainer-docs').remove(paths)
    if (expEdit === x.id) { setExpEdit(null); setExpForm({ ...BLANK_EXP }) }
    refreshExps(t.id); refreshDocs(t.id)
  }
  function editExp(x) {
    setExpEdit(x.id); setError(null); setMsg(null)
    setExpForm({ organization: x.organization, designation: x.designation, from_date: x.from_date, to_date: x.to_date ?? '', details: x.details ?? '' })
  }

  async function uploadDoc(type, file, name = null, experienceId = null) {
    if (!file) return
    setError(null); setMsg(null)
    if (file.size > MAX_MB * 1024 * 1024) { setError(`File is larger than ${MAX_MB} MB`); return }
    setBusy(true)
    const path = `${t.id}/${type}-${Date.now()}-${safeName(file.name)}`
    const up = await db.storage.from('trainer-docs').upload(path, file, { upsert: false })
    if (up.error) { setBusy(false); setError(up.error.message); return }
    const existing = ['qualification', 'other', 'experience'].includes(type) ? null : docs.find((x) => x.doc_type === type)
    const res = existing
      ? await db.from('trainer_documents').update({ file_name: file.name, storage_path: path, uploaded_at: new Date().toISOString() }).eq('id', existing.id)
      : await db.from('trainer_documents').insert({ trainer_id: t.id, doc_type: type, doc_name: name, experience_id: experienceId, file_name: file.name, storage_path: path })
    if (res.error) { await db.storage.from('trainer-docs').remove([path]); setBusy(false); setError(res.error.message); return }
    if (existing) await db.storage.from('trainer-docs').remove([existing.storage_path])
    setBusy(false); refreshDocs(t.id)
  }
  async function openDoc(d) {
    const { data, error: err } = await db.storage.from('trainer-docs').createSignedUrl(d.storage_path, 60)
    if (err) setError(err.message); else window.open(data.signedUrl, '_blank', 'noopener')
  }
  async function removeDoc(d) {
    const { error: err } = await db.from('trainer_documents').delete().eq('id', d.id)
    if (err) { setError(err.message); return }
    await db.storage.from('trainer-docs').remove([d.storage_path])
    refreshDocs(t.id)
  }
  async function move(status, extraFields = {}) {
    setError(null); setMsg(null)
    if (status === 'submitted' && !(await save({ quiet: true }))) return
    const { error: err } = await db.from('trainers').update({ status, ...extraFields }).eq('id', t.id)
    if (err) setError(err.message); else { setNote(''); reload() }
  }
  async function checkCentre() {
    setError(null)
    const { data, error: err } = await db.rpc('find_centre_by_code', { p_code: mv.code })
    if (err) { setError(err.message); return }
    const c = (data ?? [])[0]
    if (!c) { setMv({ ...mv, centre: null }); setError('No active centre has this code'); return }
    if (c.id === t.tc_id) { setMv({ ...mv, centre: null }); setError('You already belong to this centre'); return }
    setMv({ ...mv, centre: c })
  }
  async function requestMove() {
    setError(null)
    const { error: err } = await db.from('trainer_transfers').insert({ trainer_id: t.id, from_tc_id: t.tc_id, to_tc_id: mv.centre.id, reason: mv.reason.trim() || null })
    if (err) setError(err.message); else { setMv({ code: '', centre: null, reason: '', note: '' }); reload() }
  }
  async function decideMove(tr, status) {
    setError(null)
    const { error: err } = await db.from('trainer_transfers').update({ status, decision_note: mv.note.trim() || null }).eq('id', tr.id)
    if (err) setError(err.message); else { setMv({ ...mv, note: '' }); reload() }
  }
  async function addExtra(e) {
    e.preventDefault()
    if (!extra.file) return
    if (!extra.name.trim()) { setError('Give the document a name'); return }
    await uploadDoc(extra.type, extra.file, extra.name.trim())
    setExtra({ type: extra.type, name: '', file: null }); e.target.reset()
  }

  const mandatoryRow = (d) => {
    const have = docs.find((x) => x.doc_type === d.type)
    return (
      <tr key={d.type}>
        <td>{d.label}<span className="req" />{d.note && <div className="muted">{d.note}</div>}</td>
        <td>{have ? <button type="button" className="link" onClick={() => openDoc(have)}>{have.file_name}</button> : <span className="error-text">Not uploaded</span>}</td>
        <td>{have ? formatDate(have.uploaded_at) : '-'}</td>
        <td>{canEdit && <input type="file" accept={d.image ? 'image/*' : 'image/*,.pdf'} disabled={busy} onChange={(e) => { uploadDoc(d.type, e.target.files[0]); e.target.value = '' }} />}</td>
      </tr>
    )
  }
  const pendingMove = transfers.find((x) => x.status === 'pending')
  const openBatches = myBatches.filter((b) => b.end_date >= today)
  const others = docs.filter((x) => ['qualification', 'other'].includes(x.doc_type))

  return (
    <div>
      <div className="row-between">
        <h1>{self ? 'My trainer profile' : form.full_name}</h1>
        {!self && <Link to="/trainers">Back to trainers</Link>}
      </div>
      <div className="card">
        <div style={{ display: 'flex', gap: 16, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ width: 110, height: 140, background: '#f3f4f6', borderRadius: 8, overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            {photo && photoUrl ? <img src={photoUrl} alt="Trainer" style={{ width: '100%', height: '100%', objectFit: 'cover' }} /> : <span className="muted">No photo</span>}
          </div>
          <div>
            <p style={{ margin: 0 }}><strong>{t.code}</strong> <span className={`badge ${t.status}`}>{STATUS_LABEL[t.status]}</span></p>
            <p className="muted" style={{ margin: '4px 0' }}>Training centre: {centre?.name} ({centre?.code})</p>
            {t.status === 'verified' && <p className="ok-text" style={{ margin: 0 }}>Verified on {formatDate(t.verified_at)}.</p>}
            {t.status === 'returned' && <p className="error-text" style={{ margin: 0 }}>Returned by the Centre Manager: {t.return_note}</p>}
            {canEdit && <label style={{ marginTop: 8 }}>{photo ? 'Change photo' : 'Upload photo'}<span className="req" />
              <input type="file" accept="image/*" disabled={busy} onChange={(e) => { uploadDoc('photo', e.target.files[0]); e.target.value = '' }} /></label>}
          </div>
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      {msg && <p className="ok-text">{msg}</p>}
      {isOwner && t.status === 'verified' && <p className="notice">Your profile is verified. To change any detail, ask your Centre Manager.</p>}
      {isOwner && t.status === 'submitted' && <p className="notice">Your profile has been sent to the Centre Manager for verification. You can use the system once it is verified.</p>}

      <div className="tabs">
        <button type="button" className={`tab ${tab === 'profile' ? 'active' : ''}`} onClick={() => setTab('profile')}>Profile and documents</button>
        <button type="button" className={`tab ${tab === 'experience' ? 'active' : ''}`} onClick={() => setTab('experience')}>Experience ({exps.length})</button>
      </div>

      {tab === 'experience' && (
        <div className="card">
          <h2>Work experience</h2>
          <p className="muted">Add each job the trainer has done, then attach the supporting documents (experience letter, relieving letter, salary slip and so on) to it. Photos or PDF, up to {MAX_MB} MB each. A fresher can leave this empty.</p>
          {exps.length === 0 && <p className="muted">No experience added.</p>}
          {exps.map((x) => {
            const xd = docs.filter((d) => d.experience_id === x.id)
            return (
              <div key={x.id} className="card" style={{ background: '#fafafa' }}>
                <div className="row-between">
                  <strong>{x.designation}, {x.organization}</strong>
                  {canEdit && <span><button type="button" className="link" onClick={() => editExp(x)}>Edit</button> <button type="button" className="link" onClick={() => removeExp(x)}>Remove</button></span>}
                </div>
                <p className="muted" style={{ margin: '4px 0' }}>{formatDate(x.from_date)} to {x.to_date ? formatDate(x.to_date) : 'present'}</p>
                {x.details && <p style={{ margin: '4px 0' }}>{x.details}</p>}
                {xd.length === 0 ? <p className="error-text">No document attached</p> : (
                  <table>
                    <thead><tr><th>Document</th><th>File</th><th>Uploaded on</th><th /></tr></thead>
                    <tbody>{xd.map((d) => (
                      <tr key={d.id}><td>{d.doc_name ?? '-'}</td><td><button type="button" className="link" onClick={() => openDoc(d)}>{d.file_name}</button></td><td>{formatDate(d.uploaded_at)}</td>
                        <td>{canEdit && <button type="button" className="link" onClick={() => removeDoc(d)}>Remove</button>}</td></tr>
                    ))}</tbody>
                  </table>
                )}
                {canEdit && (
                  <div className="toolbar">
                    <select value={expKind[x.id] ?? EXP_DOC_KINDS[0]} onChange={(e) => setExpKind({ ...expKind, [x.id]: e.target.value })}>{EXP_DOC_KINDS.map((k) => <option key={k}>{k}</option>)}</select>
                    <input type="file" accept="image/*,.pdf" disabled={busy} onChange={(e) => { uploadDoc('experience', e.target.files[0], expKind[x.id] ?? EXP_DOC_KINDS[0], x.id); e.target.value = '' }} />
                  </div>
                )}
              </div>
            )
          })}
          {canEdit && (
            <form onSubmit={saveExp}>
              <h3>{expEdit ? 'Edit experience' : 'Add experience'}</h3>
              <div className="grid2">
                <label>Organisation<span className="req" /><input value={expForm.organization} onChange={(e) => setExpForm({ ...expForm, organization: e.target.value })} /></label>
                <label>Designation<span className="req" /><input value={expForm.designation} onChange={(e) => setExpForm({ ...expForm, designation: e.target.value })} /></label>
                <label>Date of joining<span className="req" /><DateInput value={expForm.from_date} onChange={(e) => setExpForm({ ...expForm, from_date: e.target.value })} /></label>
                <label>Last working day (empty if still working)<DateInput value={expForm.to_date} onChange={(e) => setExpForm({ ...expForm, to_date: e.target.value })} /></label>
              </div>
              <label>Work done / trades taught<textarea rows={2} value={expForm.details} onChange={(e) => setExpForm({ ...expForm, details: e.target.value })} /></label>
              <div className="actions">
                <button type="submit" disabled={busy}>{expEdit ? 'Save changes' : 'Add experience'}</button>
                {expEdit && <button type="button" className="secondary" onClick={() => { setExpEdit(null); setExpForm({ ...BLANK_EXP }) }}>Cancel edit</button>}
              </div>
            </form>
          )}
        </div>
      )}

      {tab === 'profile' && (
      <>
      <div className="card">
        <h2>Personal details</h2>
        <div className="grid2">
          {field('Full name (as on Aadhaar)', 'full_name', { required: true })}
          {field('Father / spouse name', 'father_name', { required: true })}
          {field('Date of birth', 'dob', { type: 'date', required: true })}
          <label>Gender<span className="req" />
            <select value={form.gender ?? ''} onChange={set('gender')} disabled={dis}><option value="">Select</option><option>Male</option><option>Female</option><option>Other</option></select>
          </label>
          {field('Total experience (years)', 'experience_years', { type: 'number', min: 0, step: '0.5' })}
        </div>
      </div>

      <div className="card">
        <h2>Contact and address</h2>
        <div className="grid2">
          {field('Mobile number (10 digits)', 'mobile', { required: true, inputMode: 'numeric', maxLength: 10 })}
          {field('Alternate mobile number', 'alt_mobile', { inputMode: 'numeric', maxLength: 10 })}
          {field('Email', 'email', { type: 'email', required: true })}
          {field('Alternate email', 'alt_email', { type: 'email' })}
        </div>
        <h3>Current address</h3>
        <div className="grid2">
          {field('Address (house, street, area)', 'addr_line', { required: true })}
          {field('City / town / village', 'addr_city', { required: true })}
          {place('addr', '')}
          {field('Pincode', 'addr_pincode', { required: true, inputMode: 'numeric', maxLength: 6 })}
        </div>
        <label className="inline"><input type="checkbox" checked={Boolean(form.perm_same)} onChange={set('perm_same')} disabled={dis} /> Permanent address is the same as the current address</label>
        {!form.perm_same && (
          <>
            <h3>Permanent address</h3>
            <div className="grid2">
              {field('Address (house, street, area)', 'perm_line', { required: true })}
              {field('City / town / village', 'perm_city', { required: true })}
              {place('perm', '')}
              {field('Pincode', 'perm_pincode', { required: true, inputMode: 'numeric', maxLength: 6 })}
            </div>
          </>
        )}
      </div>

      <div className="card">
        <h2>Identity and certification</h2>
        <div className="grid2">
          {field('Aadhaar number (12 digits)', 'aadhaar_no', { required: true, inputMode: 'numeric', maxLength: 14 })}
          {field('PAN', 'pan_no', { required: true, maxLength: 10, style: { textTransform: 'uppercase' } })}
          {field('TR ID', 'tr_id', { required: true })}
          {field('TOT certificate number', 'tot_certificate_no', { required: true })}
          {field('TOT certificate date', 'tot_certificate_date', { type: 'date' })}
          {field('TOT certificate expiry date', 'tot_expiry_date', { type: 'date' })}
        </div>
        <p className="muted">The Aadhaar card and the TOT certificate must also be uploaded under Documents below. The TR ID is a number only; no document is needed for it.</p>
      </div>

      <div className="card">
        <h2>Bank details</h2>
        <div className="grid2">
          {field('Account holder name', 'bank_holder', { required: true })}
          <label>Bank name<span className="req" />
            <select value={form.bank_name ?? ''} onChange={set('bank_name')} disabled={dis}>
              <option value="">Select bank</option>
              {banks.map((x) => <option key={x} value={x}>{x}</option>)}
              {form.bank_name && !banks.includes(form.bank_name) && <option value={form.bank_name}>{form.bank_name}</option>}
            </select>
          </label>
          {field('Account number', 'bank_account_no', { required: true, inputMode: 'numeric' })}
          {field('IFSC code', 'bank_ifsc', { required: true, maxLength: 11, style: { textTransform: 'uppercase' } })}
          {field('Branch', 'bank_branch')}
        </div>
        <p className="muted">Bank not in the list? Ask the AVP of your zone to add it. Upload the passbook front page or a cancelled cheque under Documents below.</p>
      </div>

      <div className="card">
        <h2>Educational qualifications</h2>
        <p className="muted">10th and 12th are mandatory. Add any further qualification (ITI, diploma, graduation and so on) with the button below.</p>
        <table>
          <thead><tr><th>Level</th><th>Course / stream</th><th>Board / university</th><th>Passing year</th><th>Percentage</th><th /></tr></thead>
          <tbody>
            {quals.map((q, i) => {
              const fixed = ['10th', '12th'].includes(q.level)
              return (
                <tr key={q.id ?? `n${i}`}>
                  <td>{fixed ? <>{q.level}<span className="req" /></> : <select value={q.level} onChange={setQual(i, 'level')} disabled={dis}>{Object.entries(QUAL_LEVELS).filter(([k]) => !['10th', '12th'].includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>}</td>
                  <td><input value={q.course_name} onChange={setQual(i, 'course_name')} disabled={dis} /></td>
                  <td><input value={q.board_university} onChange={setQual(i, 'board_university')} disabled={dis} /></td>
                  <td><input type="number" value={q.passing_year} onChange={setQual(i, 'passing_year')} disabled={dis} style={{ width: 90 }} /></td>
                  <td><input type="number" step="any" min="0" max="100" value={q.percentage} onChange={setQual(i, 'percentage')} disabled={dis} style={{ width: 90 }} /></td>
                  <td>{!fixed && canEdit && <button type="button" className="secondary" onClick={() => setQuals(quals.filter((_, n) => n !== i))}>Remove</button>}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {canEdit && <p><button type="button" className="secondary" onClick={() => setQuals([...quals, { ...BLANK_QUAL }])}>Add another qualification</button></p>}
      </div>

      {error && <p className="error">{error}</p>}
      {canEdit && <div className="actions"><button type="button" disabled={busy} onClick={() => save()}>{busy ? 'Saving...' : 'Save details'}</button>{msg && <span className="ok-text">{msg}</span>}</div>}

      <div className="card">
        <h2>Documents</h2>
        <p className="muted">Photos or PDF, up to {MAX_MB} MB each. Documents are saved as soon as they are uploaded.</p>
        <table>
          <thead><tr><th>Mandatory document</th><th>File</th><th>Uploaded on</th><th>{canEdit ? 'Upload / replace' : ''}</th></tr></thead>
          <tbody>{MANDATORY_DOCS.map(mandatoryRow)}</tbody>
        </table>
        <h3>Other documents</h3>
        {others.length === 0 ? <p className="muted">None added.</p> : (
          <table>
            <thead><tr><th>Type</th><th>Name</th><th>File</th><th>Uploaded on</th><th /></tr></thead>
            <tbody>{others.map((d) => (
              <tr key={d.id}><td>{DOC_LABEL[d.doc_type]}</td><td>{d.doc_name ?? '-'}</td>
                <td><button type="button" className="link" onClick={() => openDoc(d)}>{d.file_name}</button></td><td>{formatDate(d.uploaded_at)}</td>
                <td>{canEdit && <button type="button" className="link" onClick={() => removeDoc(d)}>Remove</button>}</td></tr>
            ))}</tbody>
          </table>
        )}
        {canEdit && (
          <form onSubmit={addExtra} className="toolbar">
            <select value={extra.type} onChange={(e) => setExtra({ ...extra, type: e.target.value })}><option value="qualification">Other qualification document</option><option value="other">Other document</option></select>
            <input placeholder="Document name (for example B.Ed certificate)" value={extra.name} onChange={(e) => setExtra({ ...extra, name: e.target.value })} />
            <input type="file" accept="image/*,.pdf" required onChange={(e) => setExtra({ ...extra, file: e.target.files[0] ?? null })} />
            <button type="submit" disabled={busy}>Add document</button>
          </form>
        )}
      </div>

      <div className="card">
        <h2>Batches</h2>
        {myBatches.length === 0 ? <p className="muted">Not on any batch yet. A trainer is chosen for a batch when the batch is created.</p> : (
          <table>
            <thead><tr><th>Batch</th><th>Start</th><th>End</th></tr></thead>
            <tbody>{myBatches.map((b) => <tr key={b.id}><td><Link to={`/batches/${b.id}`}>{b.code}</Link></td><td>{formatDate(b.start_date)}</td><td>{formatDate(b.end_date)}</td></tr>)}</tbody>
          </table>
        )}
      </div>

      {(isOwner || canDecideMove || transfers.length > 0) && (
        <div className="card">
          <h2>Change of training centre</h2>
          {pendingMove ? (
            <>
              <p>Request to move from <strong>{pendingMove.from_tc?.name}</strong> to <strong>{pendingMove.to_tc?.name}</strong> ({formatDate(pendingMove.requested_at)}){pendingMove.reason ? `: ${pendingMove.reason}` : ''}. Waiting for the Centre Manager of {pendingMove.from_tc?.name}.</p>
              {isOwner && <button type="button" className="secondary" onClick={() => decideMove(pendingMove, 'cancelled')}>Cancel request</button>}
              {canDecideMove && !isOwner && (
                <>
                  {openBatches.length > 0 && <p className="error-text">He is on running or coming batches ({openBatches.map((b) => b.code).join(', ')}). Put another trainer on each of them (open the batch and use Change trainer) before approving.</p>}
                  <label>Reason (needed only when rejecting)<textarea rows={2} value={mv.note} onChange={(e) => setMv({ ...mv, note: e.target.value })} /></label>
                  <div className="actions">
                    <button type="button" disabled={openBatches.length > 0} onClick={() => decideMove(pendingMove, 'approved')}>Approve move</button>
                    <button type="button" className="danger" disabled={!mv.note} onClick={() => decideMove(pendingMove, 'rejected')}>Reject</button>
                  </div>
                </>
              )}
            </>
          ) : isOwner && (
            <>
              <p className="muted">To work at another centre, enter that centre's code. The Centre Manager of your present centre approves the move; the other centre does not need to. You stay at your present centre until it is approved.</p>
              <div className="toolbar">
                <input placeholder="Code of the new centre" value={mv.code} onChange={(e) => setMv({ code: e.target.value, centre: null, reason: mv.reason, note: '' })} />
                <button type="button" className="secondary" disabled={!mv.code.trim()} onClick={checkCentre}>Check code</button>
              </div>
              {mv.centre && (
                <>
                  <p className="ok-text">New centre: {mv.centre.name}</p>
                  <label>Reason<textarea rows={2} value={mv.reason} onChange={(e) => setMv({ ...mv, reason: e.target.value })} /></label>
                  <button type="button" onClick={requestMove}>Request move</button>
                </>
              )}
            </>
          )}
          {transfers.filter((x) => x.status !== 'pending').length > 0 && (
            <>
              <h3>Earlier requests</h3>
              <table>
                <thead><tr><th>Date</th><th>From</th><th>To</th><th>Result</th><th>Note</th></tr></thead>
                <tbody>{transfers.filter((x) => x.status !== 'pending').map((x) => <tr key={x.id}><td>{formatDate(x.requested_at)}</td><td>{x.from_tc?.name}</td><td>{x.to_tc?.name}</td><td>{x.status}</td><td>{x.decision_note ?? '-'}</td></tr>)}</tbody>
              </table>
            </>
          )}
        </div>
      )}

      {canEdit && ['draft', 'returned'].includes(t.status) && (
        <div className="card">
          <h2>Submit for verification</h2>
          {error && <p className="error">{error}</p>}
          {missing.length > 0 ? (
            <>
              <p>Still needed before you can submit (save your details first so the list is up to date):</p>
              <ul className="plain">{missing.map((m) => <li key={m} className="error-text">- {m}</li>)}</ul>
            </>
          ) : <p className="ok-text">Everything mandatory is filled in.</p>}
          <button type="button" disabled={busy || missing.length > 0} onClick={() => move('submitted')}>Submit to Centre Manager</button>
        </div>
      )}

      {canVerify && ['submitted', 'verified'].includes(t.status) && (
        <div className="card">
          <h2>Verification</h2>
          <p className="muted">Check the details against the uploaded documents. A trainer is verified once; after that he is not checked again.</p>
          <label>Reason (needed only when returning)<textarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="actions">
            {t.status === 'submitted' && <button type="button" onClick={() => move('verified')}>Verify trainer</button>}
            <button type="button" className="danger" disabled={!note} title={note ? '' : 'Give a reason first'} onClick={() => move('returned', { return_note: note })}>Return to trainer</button>
          </div>
        </div>
      )}
      </>
      )}
    </div>
  )
}
