import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import { INVOICE_STATUS, invoiceFlag } from '../../lib/billing'
import { BATCH_STATUS_STYLE, batchStatus, billingStatus } from '../../lib/batches'
import { formatDate, formatMoney } from '../../lib/format'
import { db } from '../../lib/supabase'
import EnrolmentCard from './EnrolmentCard'
import RetainerCard from './RetainerCard'
import OpsCard from './OpsCard'
import DateInput from '../../components/DateInput'

const DATES = [
  ['start_date', 'Batch start date'], ['end_date', 'Batch end date'], ['assessment_date', 'Assessment date'], ['certification_date', 'Certification date'],
  ['placement_submission_date', 'Placement submission date'], ['handholding_submission_date', 'Handholding submission date'],
]

export default function BatchDetail() {
  const { id } = useParams()
  const { roles } = useAuth()
  const canEdit = ['TC_CM', 'TC_ADMIN_MIS', 'ZONE_COMMANDER'].some((r) => roles.includes(r))
  const [batch, setBatch] = useState(null)
  const [invoices, setInvoices] = useState([])
  const [form, setForm] = useState({})
  const [error, setError] = useState(null)
  const [saved, setSaved] = useState(false)
  const [onHold, setOnHold] = useState(false)
  const [loading, setLoading] = useState(true)
  const [history, setHistory] = useState([])
  const [pool, setPool] = useState([])
  const [swap, setSwap] = useState({ trainer_id: '', reason: '' })
  const [today] = useState(() => new Date().toISOString().slice(0, 10))

  const load = useCallback(async () => {
    const [b, i, h] = await Promise.all([
      db.from('batches').select('*, projects(code, name, stay_type, schemes(code)), training_centres(code, name, location, offers_residential), project_job_roles(trades(name)), trainers(id, code, full_name, mobile)').eq('id', id).maybeSingle(),
      db.from('batch_invoices').select('*').eq('batch_id', id).order('bill_no'),
      db.from('batch_trainers').select('*, trainers(code, full_name)').eq('batch_id', id).order('assigned_on', { ascending: false }),
    ])
    setHistory(h.data ?? [])
    if (b.data) db.from('trainers').select('id, code, full_name').eq('tc_id', b.data.tc_id).eq('status', 'verified').order('full_name').then(({ data }) => setPool(data ?? []))
    setBatch(b.data)
    setInvoices(i.data ?? [])
    if (b.data) setOnHold(Boolean(b.data.on_hold))
    if (b.data) setForm(Object.fromEntries(['candidates', 'residential_candidates', 'start_time', 'end_time', ...DATES.map(([k]) => k)].map((k) => [k, (k.endsWith('_time') ? (b.data[k] ?? '').slice(0, 5) : b.data[k] ?? '')])))
    setError(b.error?.message ?? null)
    setLoading(false)
  }, [id])
  useEffect(() => {
    if (!db) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  if (!db) return <p className="notice">Connect Supabase to view batches.</p>
  if (loading) return <p className="muted">Loading...</p>
  if (!batch) return <div><p className="muted">Batch not found, or you do not have access to it.</p><Link to="/batches">Back to batches</Link></div>

  const locked = batch.batch_stage === 'live' && batch.start_date <= today
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  async function changeTrainer(e) {
    e.preventDefault()
    setError(null)
    const { error: err } = await db.rpc('assign_batch_trainer', { p_batch: id, p_trainer: swap.trainer_id, p_reason: swap.reason })
    if (err) setError(err.message); else { setSwap({ trainer_id: '', reason: '' }); load() }
  }
  async function save(e) {
    e.preventDefault()
    setError(null); setSaved(false)
    const payload = {
      on_hold: onHold, candidates: Number(form.candidates), residential_candidates: Number(form.residential_candidates || 0),
      start_time: form.start_time || null, end_time: form.end_time || null,
      ...Object.fromEntries(DATES.map(([k]) => [k, form[k] || null])),
    }
    const { error: err } = await db.from('batches').update(payload).eq('id', id)
    if (err) setError(err.message)
    else { setSaved(true); load() }
  }

  return (
    <div>
      <p><Link to="/batches">Batches</Link> / {batch.code}</p>
      <h1>{batch.code} <span className={`badge ${BATCH_STATUS_STYLE[batchStatus(batch)]}`}>{batchStatus(batch)}</span> {billingStatus(invoices).map((c) => <span key={c.text} className={`badge ${c.level}`}>{c.text} </span>)}</h1>
      <p className="muted">{batch.projects?.code} - {batch.projects?.name} | {batch.training_centres?.name} ({batch.training_centres?.location ?? 'no location'}) | {batch.project_job_roles?.trades?.name}</p>
      {error && <p className="error">{error}</p>}
      <form onSubmit={save} className="card">
        <h2>Batch details and milestone dates</h2>
        <p className="muted">Record each date as it happens. Each payment tranche tied to that event gets its due date (the date plus the days set in the project), and the AVP is flagged when it falls due. The batch status (Running, Completed, Assessed, Certified, Placed) follows from these dates; Hold is the only one set by hand. Billed and Payment received follow the billing steps.</p>
        <div className="grid2">
          <label>Candidates (planned; set to the enrolled number when the batch is submitted)<input type="number" min="1" disabled={!canEdit || batch.batch_stage !== 'enrolment'} value={form.candidates} onChange={set('candidates')} /></label>
          <label>Residential candidates (follows the residential ticks when the batch is submitted)<input type="number" min="0" disabled value={form.residential_candidates} /></label>
          <label>Daily start time<input type="time" disabled={!canEdit || locked} value={form.start_time ?? ''} onChange={set('start_time')} /></label>
          <label>Daily end time<input type="time" disabled={!canEdit || locked} value={form.end_time ?? ''} onChange={set('end_time')} /></label>
          {DATES.map(([k, label]) => <label key={k}>{label}<DateInput disabled={!canEdit || (locked && ['start_date', 'end_date'].includes(k))} value={form[k]} onChange={set(k)} /></label>)}
        </div>
        <label className="check"><input type="checkbox" style={{ width: 'auto' }} disabled={!canEdit} checked={onHold} onChange={(e) => setOnHold(e.target.checked)} /> Batch on hold</label>
        {canEdit && <div className="actions"><button type="submit">Save</button>{saved && <span className="ok-text">Saved</span>}</div>}
      </form>
      <EnrolmentCard batch={batch} onChanged={load} />
      <div className="card">
        <h2>Trainer</h2>
        {batch.trainers ? <p><Link to={`/trainers/${batch.trainers.id}`}>{batch.trainers.full_name}</Link> ({batch.trainers.code}){batch.trainers.mobile ? `, ${batch.trainers.mobile}` : ''}</p> : <p className="error-text">No trainer is on this batch. Choose a verified trainer below.</p>}
        {canEdit && (
          <form onSubmit={changeTrainer} className="toolbar">
            <select required value={swap.trainer_id} onChange={(e) => setSwap({ ...swap, trainer_id: e.target.value })}>
              <option value="">{batch.trainers ? 'Put another trainer on the batch' : 'Choose a trainer'}</option>
              {pool.filter((x) => x.id !== batch.trainer_id).map((x) => <option key={x.id} value={x.id}>{x.full_name} ({x.code})</option>)}
            </select>
            <input placeholder={batch.trainers ? 'Reason (for example: trainer left the centre)' : 'Note (optional)'} required={Boolean(batch.trainers)} value={swap.reason} onChange={(e) => setSwap({ ...swap, reason: e.target.value })} style={{ minWidth: 280 }} />
            <button type="submit">{batch.trainers ? 'Change trainer' : 'Assign trainer'}</button>
          </form>
        )}
        {history.length > 0 && (
          <table>
            <thead><tr><th>Trainer</th><th>From</th><th>To</th><th>Reason</th></tr></thead>
            <tbody>{history.map((h) => <tr key={h.id}><td>{h.trainers?.full_name} ({h.trainers?.code})</td><td>{formatDate(h.assigned_on)}</td><td>{h.released_on ? formatDate(h.released_on) : 'Present'}</td><td>{h.reason ?? '-'}</td></tr>)}</tbody>
          </table>
        )}
      </div>
      <OpsCard batch={batch} />
      {batch.projects?.schemes?.code === 'PMV' && <RetainerCard key={batch.trainer_id} batch={batch} />}
      {invoices.length > 0 && (
        <div className="card">
          <h2>Payment schedule of this batch</h2>
          <table>
            <thead><tr><th>Tranche</th><th>Training</th><th>Residential</th><th>Total</th><th>Milestone</th><th>Due date</th><th>Status</th></tr></thead>
            <tbody>
              {invoices.map((i) => {
                const flag = invoiceFlag(i)
                return (
                  <tr key={i.id}>
                    <td><Link to={`/billing/${i.id}`}>{i.tranche_name}</Link></td><td>{formatMoney(i.training_amount)}</td><td>{i.residential_percent > 0 ? (i.residential_amount === null ? 'Rate missing' : formatMoney(i.residential_amount)) : '-'}</td><td>{i.amount === null ? 'Rate missing' : formatMoney(i.amount)}</td>
                    <td>{i.milestone ? `${i.milestone}${i.offset_days > 0 ? ` + ${i.offset_days} days` : ''}` : '-'}</td>
                    <td>{i.due_date ? formatDate(i.due_date) : 'Waiting for the date'}</td>
                    <td><span className="badge">{INVOICE_STATUS[i.status].label}</span>{flag?.text && <> <span className={`badge ${flag.level}`}>{flag.text}</span></>}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
