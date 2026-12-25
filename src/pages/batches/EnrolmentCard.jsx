import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { missingDocs } from '../../lib/candidates'
import { formatDate } from '../../lib/format'
import { db } from '../../lib/supabase'

const MANAGE = ['TC_ADMIN_MIS']
const APPROVE = ['TC_CM']
const REOPEN = ['TC_CM', 'TC_ADMIN_MIS']
const STAGE = { enrolment: { label: 'Enrolment open', cls: 'draft' }, submitted: { label: 'Submitted - waiting for approval', cls: 'requested' }, live: { label: 'Approved - live', cls: 'verified' } }

// Candidates of a batch: tick them in one by one, submit the batch, approve it. Edits stop when the batch starts.
export default function EnrolmentCard({ batch, onChanged }) {
  const { roles } = useAuth()
  const [enrolled, setEnrolled] = useState([])
  const [pool, setPool] = useState([])
  const [picked, setPicked] = useState({})
  const [q, setQ] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const canManage = roles.some((r) => MANAGE.includes(r))
  const canApprove = roles.some((r) => APPROVE.includes(r))
  const canReopen = roles.some((r) => REOPEN.includes(r))
  const stage = batch.batch_stage ?? 'enrolment'
  const started = stage === 'live' && batch.start_date <= today
  const stay = batch.projects?.stay_type
  const resOk = stay === 'both' && batch.training_centres?.offers_residential
  const open = stage === 'enrolment' && canManage

  const load = useCallback(async () => {
    const [e, p] = await Promise.all([
      db.from('batch_candidates').select('id, residential, candidates(id, code, full_name, mobile, caste_category, gender, candidate_documents(doc_type))').eq('batch_id', batch.id).order('enrolled_at'),
      stage === 'enrolment' ? db.from('candidates').select('id, code, full_name, mobile, residential_opted, candidate_documents(doc_type), batch_candidates(batch_id, batches(code, end_date))').eq('tc_id', batch.tc_id).order('full_name').limit(2000) : Promise.resolve({ data: [] }),
    ])
    setEnrolled(e.data ?? [])
    setPool(p.data ?? [])
  }, [batch.id, batch.tc_id, stage])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  async function run(fn) {
    setError(null); setBusy(true)
    try { await fn() } catch (e) { setError(e.message) }
    setBusy(false); load(); onChanged?.()
  }
  const free = useMemo(() => {
    const s = q.trim().toLowerCase()
    return pool.filter((c) => !enrolled.some((x) => x.candidates.id === c.id) && (!s || [c.full_name, c.mobile, c.code].some((v) => String(v ?? '').toLowerCase().includes(s))))
      .map((c) => {
        const busyIn = (c.batch_candidates ?? []).find((b) => b.batch_id !== batch.id && b.batches && b.batches.end_date >= today)
        const miss = missingDocs(c.candidate_documents ?? [])
        return { ...c, miss, busyIn: busyIn?.batches?.code, ok: miss.length === 0 && !busyIn }
      })
  }, [pool, enrolled, q, batch.id, today])
  const chosen = free.filter((c) => picked[c.id])

  const add = () => run(async () => {
    const { error: err } = await db.from('batch_candidates').insert(chosen.map((c) => ({ batch_id: batch.id, candidate_id: c.id, residential: Boolean(c.residential_opted) })))
    if (err) throw err
    setPicked({})
  })
  const remove = (x) => run(async () => { const { error: err } = await db.from('batch_candidates').delete().eq('id', x.id); if (err) throw err })
  const toggleRes = (x) => run(async () => { const { error: err } = await db.from('batch_candidates').update({ residential: !x.residential }).eq('id', x.id); if (err) throw err })
  const rpc = (fn, args) => run(async () => { const { error: err } = await db.rpc(fn, args); if (err) throw err; setNote('') })

  const st = STAGE[stage]
  return (
    <div className="card">
      <div className="row-between"><h2>Candidates of the batch</h2><span className={`badge ${st.cls}`}>{st.label}</span></div>
      <p><strong>{enrolled.length}</strong> candidates enrolled{stage === 'enrolment' ? ` (planned ${batch.candidates})` : ''}{enrolled.some((x) => x.residential) || resOk || stay === 'residential' ? `, ${enrolled.filter((x) => x.residential).length} residential` : ''}. Daily timing {batch.start_time ? batch.start_time.slice(0, 5) : '-'} to {batch.end_time ? batch.end_time.slice(0, 5) : '-'}.</p>
      {error && <p className="error">{error}</p>}
      {batch.return_note && stage === 'enrolment' && <p className="error-text">Returned by the Centre Manager: {batch.return_note}</p>}
      {started && <p className="notice">The batch has started. Its candidates and details can no longer be changed.</p>}
      {stage === 'live' && !started && <p className="notice">The batch is approved and goes live on {formatDate(batch.start_date)}. It can be reopened for editing until then.</p>}

      {enrolled.length > 0 && (
        <table>
          <thead><tr><th>#</th><th>Candidate</th><th>Mobile</th><th>Category</th><th>Residential</th><th /></tr></thead>
          <tbody>{enrolled.map((x, i) => (
            <tr key={x.id}><td>{i + 1}</td><td><Link to={`/candidates/${x.candidates.id}`}>{x.candidates.full_name}</Link> <span className="muted">{x.candidates.code}</span></td><td>{x.candidates.mobile}</td><td>{x.candidates.caste_category}</td>
              <td>{stay === 'residential' ? 'Yes' : resOk && open ? <input type="checkbox" style={{ width: 'auto' }} checked={x.residential} disabled={busy} onChange={() => toggleRes(x)} /> : x.residential ? 'Yes' : 'No'}</td>
              <td>{open && <button type="button" className="link" disabled={busy} onClick={() => remove(x)}>Remove</button>}</td></tr>
          ))}</tbody>
        </table>
      )}

      {open && (
        <div>
          <h3>Add candidates</h3>
          <p className="muted">Tick the candidates of this centre to enrol. A candidate can be enrolled only after photo, Aadhaar card and highest qualification marksheet are uploaded, and only if not already in another running batch. <Link to="/candidates/new">Add a new candidate</Link> or <Link to="/candidates/upload">upload an Excel file</Link> first if the candidate is not in the list.</p>
          <div className="toolbar"><input placeholder="Search name, mobile or code" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {free.length === 0 ? <p className="muted">No candidates available at this centre.</p> : (
            <table>
              <thead><tr><th /><th>Candidate</th><th>Mobile</th><th>Status</th></tr></thead>
              <tbody>{free.slice(0, 300).map((c) => (
                <tr key={c.id}><td><input type="checkbox" style={{ width: 'auto' }} disabled={!c.ok} checked={Boolean(picked[c.id])} onChange={(e) => setPicked({ ...picked, [c.id]: e.target.checked })} /></td>
                  <td><Link to={`/candidates/${c.id}`}>{c.full_name}</Link> <span className="muted">{c.code}</span></td><td>{c.mobile}</td>
                  <td>{c.busyIn ? <span className="badge amber">In batch {c.busyIn}</span> : c.miss.length ? <span className="badge amber">Missing: {c.miss.join(', ')}</span> : <span className="badge verified">Ready</span>}{c.residential_opted && <> <span className="badge">Residential</span></>}</td></tr>
              ))}</tbody>
            </table>
          )}
          <button type="button" disabled={busy || chosen.length === 0} onClick={add}>Enrol {chosen.length || ''} selected</button>
        </div>
      )}

      {open && enrolled.length > 0 && (
        <div>
          <p className={enrolled.length === batch.candidates ? 'ok-text' : 'muted'}>{enrolled.length === batch.candidates ? `All ${batch.candidates} planned candidates are enrolled.` : `${enrolled.length} enrolled against ${batch.candidates} planned.`} When you submit, the number of candidates of the batch is set to {enrolled.length}{resOk || stay === 'residential' ? ` and the residential candidates to ${enrolled.filter((x) => x.residential).length}` : ''}.</p>
          <button type="button" disabled={busy} onClick={() => rpc('submit_batch', { p_batch: batch.id })}>Submit batch with {enrolled.length} candidates</button>
        </div>
      )}
      {stage === 'submitted' && (canApprove ? (
        <div>
          <label>Reason (needed only when returning)<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <div className="actions">
            <button type="button" disabled={busy} onClick={() => rpc('approve_batch', { p_batch: batch.id })}>Approve batch</button>
            <button type="button" className="danger" disabled={busy || !note.trim()} onClick={() => rpc('return_batch', { p_batch: batch.id, p_note: note })}>Return to admin</button>
          </div>
        </div>
      ) : <p className="muted">Waiting for the Centre Manager to approve the batch.</p>)}
      {stage !== 'enrolment' && !started && canReopen && <p><button type="button" className="secondary" disabled={busy} onClick={() => rpc('reopen_batch', { p_batch: batch.id })}>Reopen for editing</button></p>}
    </div>
  )
}
