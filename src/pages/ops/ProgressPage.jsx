import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { formatDate } from '../../lib/format'
import { openBatchFile, safeName, todayIST } from '../../lib/ops'
import { db } from '../../lib/supabase'

const MAX_MB = 15
const MODES = {
  assessment: { title: 'Assessment', back: '/assessments', backLabel: 'Assessments', sheet: 'Assessment attendance sheet', col: 'Assessed', field: 'assessed' },
  certification: { title: 'Certification', back: '/certificates', backLabel: 'Certificates', sheet: 'Result sheet', col: 'Certified', field: 'certified' },
}

// Assessment or certification of one running batch: tick the candidates and upload the sheet.
export default function ProgressPage({ mode }) {
  const m = MODES[mode]
  const { id } = useParams()
  const { roles, profile } = useAuth()
  const [batch, setBatch] = useState(null)
  const [people, setPeople] = useState([])
  const [prog, setProg] = useState({})
  const [sheets, setSheets] = useState([])
  const [error, setError] = useState(null)
  const [msg, setMsg] = useState(null)
  const [busy, setBusy] = useState(false)
  const [tick, setTick] = useState(0)
  const [today] = useState(todayIST)

  useEffect(() => {
    if (!db) return undefined
    let dead = false
    Promise.all([
      db.from('batches').select('id, code, tc_id, start_date, end_date, batch_stage, trainers(user_id, full_name), training_centres(name), project_job_roles(trades(name))').eq('id', id).maybeSingle(),
      db.from('batch_candidates').select('candidate_id, candidates(code, full_name)').eq('batch_id', id),
      db.from('candidate_progress').select('*').eq('batch_id', id),
      db.from('batch_sheets').select('*').eq('batch_id', id).eq('kind', mode).order('uploaded_at', { ascending: false }),
    ]).then(([b, c, p, s]) => {
      if (dead) return
      setBatch(b.data)
      setPeople((c.data ?? []).sort((x, y) => x.candidates.full_name.localeCompare(y.candidates.full_name)))
      setProg(Object.fromEntries((p.data ?? []).map((r) => [r.candidate_id, r])))
      setSheets(s.data ?? [])
      setError(b.error?.message ?? null)
    })
    return () => { dead = true }
  }, [id, mode, tick])

  if (!db) return <p className="notice">Connect Supabase to use this page.</p>
  if (!batch) return <p className="muted">Loading...</p>
  const canEdit = (batch.trainers?.user_id && batch.trainers.user_id === profile?.id) || roles.some((r) => ['TC_CM', 'TC_ADMIN_MIS', 'ZONE_COMMANDER'].includes(r))
  const started = batch.batch_stage === 'live' && batch.end_date < today
  const n = (f) => Object.values(prog).filter((r) => r[f]).length

  async function setOne(cid, patch) {
    setBusy(true); setError(null); setMsg(null)
    const cur = prog[cid] ?? { assessed: false, certified: false }
    const row = { batch_id: id, candidate_id: cid, assessed: cur.assessed, certified: cur.certified, ...patch }
    const { error: err } = await db.from('candidate_progress').upsert(row, { onConflict: 'batch_id,candidate_id' })
    setBusy(false)
    if (err) setError(err.message); else setTick((x) => x + 1)
  }
  async function setAll(value) {
    setBusy(true); setError(null); setMsg(null)
    const rows = people.map((p) => {
      const cur = prog[p.candidate_id] ?? { assessed: false, certified: false }
      return mode === 'assessment' ? { batch_id: id, candidate_id: p.candidate_id, assessed: value, certified: value ? cur.certified : false } : { batch_id: id, candidate_id: p.candidate_id, assessed: cur.assessed, certified: cur.assessed ? value : false }
    })
    const { error: err } = await db.from('candidate_progress').upsert(rows, { onConflict: 'batch_id,candidate_id' })
    setBusy(false)
    if (err) setError(err.message); else { setMsg(`${m.col} marked successfully`); setTick((x) => x + 1) }
  }
  async function upload(file) {
    if (!file) return
    if (file.size > MAX_MB * 1024 * 1024) { setError(`File is larger than ${MAX_MB} MB`); return }
    setBusy(true); setError(null); setMsg(null)
    const path = `${batch.tc_id}/${id}/${mode}-${Date.now()}-${safeName(file.name)}`
    const up = await db.storage.from('batch-media').upload(path, file, { upsert: false })
    if (up.error) { setBusy(false); setError(up.error.message); return }
    const { error: err } = await db.from('batch_sheets').insert({ batch_id: id, kind: mode, file_name: file.name, storage_path: path })
    if (err) await db.storage.from('batch-media').remove([path])
    setBusy(false)
    if (err) setError(err.message); else { setMsg(`${m.sheet} uploaded successfully`); setTick((x) => x + 1) }
  }
  async function removeSheet(s) {
    const { error: err } = await db.from('batch_sheets').delete().eq('id', s.id)
    if (err) { setError(err.message); return }
    await db.storage.from('batch-media').remove([s.storage_path]); setTick((x) => x + 1)
  }

  return (
    <div>
      <p><Link to={m.back}>{m.backLabel}</Link> / {batch.code}</p>
      <h1>{batch.code} - {m.title.toLowerCase()}</h1>
      <p className="muted">{batch.training_centres?.name}, {batch.project_job_roles?.trades?.name}. Trainer: {batch.trainers?.full_name ?? 'not assigned'}.</p>
      {error && <p className="error">{error}</p>}
      {msg && <p className="ok-text"><strong>{msg}</strong></p>}
      {!started && <p className="notice">This batch is not completed yet. Assessment and certification open after its end date ({formatDate(batch.end_date)}).</p>}
      <div className="card">
        <h2>Candidates ({n(m.field)} of {people.length} {m.col.toLowerCase()})</h2>
        <table>
          <thead><tr><th>#</th><th>Candidate</th><th>{m.col}</th>{mode === 'certification' && <th>Assessed</th>}<th>Date</th></tr></thead>
          <tbody>
            {people.map((p, i) => {
              const r = prog[p.candidate_id]
              const blocked = mode === 'certification' && !r?.assessed
              return (
                <tr key={p.candidate_id}>
                  <td>{i + 1}</td><td>{p.candidates.full_name} <span className="muted">({p.candidates.code})</span></td>
                  <td><input type="checkbox" style={{ width: 'auto' }} checked={Boolean(r?.[m.field])} disabled={!canEdit || !started || busy || blocked} title={blocked ? 'Assess the candidate first' : ''}
                    onChange={(e) => setOne(p.candidate_id, mode === 'assessment' ? { assessed: e.target.checked, ...(e.target.checked ? {} : { certified: false }) } : { certified: e.target.checked })} /></td>
                  {mode === 'certification' && <td>{r?.assessed ? 'Yes' : <span className="muted">No</span>}</td>}
                  <td>{r?.[`${m.field}_at`] ? formatDate(r[`${m.field}_at`].slice(0, 10)) : '-'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
        {canEdit && started && people.length > 0 && <div className="actions"><button type="button" className="secondary" disabled={busy} onClick={() => setAll(true)}>{mode === 'assessment' ? 'Mark all assessed' : 'Certify all assessed candidates'}</button><button type="button" className="secondary" disabled={busy} onClick={() => setAll(false)}>Clear all</button></div>}
      </div>
      <div className="card">
        <h2>{m.sheet}</h2>
        {sheets.length === 0 ? <p className="error-text">Not uploaded yet</p> : (
          <table>
            <thead><tr><th>File</th><th>Uploaded</th><th /></tr></thead>
            <tbody>{sheets.map((s) => <tr key={s.id}><td><button type="button" className="link" onClick={() => openBatchFile(db, s.storage_path).catch((e) => setError(e.message))}>{s.file_name}</button></td><td>{formatDate(s.uploaded_at.slice(0, 10))}</td><td>{canEdit && <button type="button" className="link" onClick={() => removeSheet(s)}>Remove</button>}</td></tr>)}</tbody>
          </table>
        )}
        {canEdit && started && <label>Upload the sheet (PDF, image or Excel, up to {MAX_MB} MB)<input type="file" accept=".pdf,.png,.jpg,.jpeg,.xlsx,.xls,.csv" disabled={busy} onChange={(e) => { upload(e.target.files[0]); e.target.value = '' }} /></label>}
      </div>
    </div>
  )
}
