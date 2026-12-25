import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import BalanceNote from '../../components/BalanceNote'
import DateInput from '../../components/DateInput'
import { downloadRetainerAgreement } from '../../lib/agreementDocs'
import { AGR_STATUS, PAY_STATUS, num, openFinanceFile, uploadFinanceFile } from '../../lib/finance'
import { formatDate, formatMoney } from '../../lib/format'
import { db } from '../../lib/supabase'

const MANAGE = ['TC_CM', 'TC_ADMIN_MIS', 'ZONE_COMMANDER']
const RAISE = ['TC_CM', 'ZONE_COMMANDER']

// Retainership agreement(s) of the trainer(s) of a PM Vishwakarma batch, and the request for the trainer's payment.
export default function RetainerCard({ batch }) {
  const { roles } = useAuth()
  const [agrs, setAgrs] = useState([])
  const [reqs, setReqs] = useState([])
  const [edit, setEdit] = useState({})
  const [pay, setPay] = useState({})
  const [signFile, setSignFile] = useState({})
  const [signDate, setSignDate] = useState({})
  const [note, setNote] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const canManage = roles.some((r) => MANAGE.includes(r))
  const canRaise = roles.some((r) => RAISE.includes(r))
  const isAvp = roles.includes('ZONE_COMMANDER')

  const load = useCallback(async () => {
    const { data } = await db.from('trainer_agreements').select('*, trainers(id, code, full_name)').eq('batch_id', batch.id).order('created_at', { ascending: false })
    const list = data ?? []
    setAgrs(list)
    if (list.length) {
      const r = await db.from('tc_payment_requests').select('*').in('agreement_id', list.map((x) => x.id)).order('requested_at', { ascending: false })
      setReqs(r.data ?? [])
    }
  }, [batch.id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  async function run(fn) {
    setError(null); setBusy(true)
    try { await fn() } catch (e) { setError(e.message) }
    setBusy(false); load()
  }
  const upd = (a, patch) => run(async () => { const { error: err } = await db.from('trainer_agreements').update(patch).eq('id', a.id); if (err) throw err })
  const val = (a, k) => edit[a.id]?.[k] ?? a[k] ?? ''
  const setVal = (a, k) => (e) => setEdit({ ...edit, [a.id]: { ...edit[a.id], [k]: e.target.value } })
  const draftPatch = (a) => ({ amount: val(a, 'amount') === '' ? null : Number(val(a, 'amount')), tds_percent: Number(val(a, 'tds_percent') || 0), terms: String(val(a, 'terms')).trim() || null })

  async function download(a) {
    setError(null)
    const { data: trainer } = await db.from('trainers').select('*').eq('id', a.trainer_id).maybeSingle()
    if (!trainer) { setError('Trainer details could not be read'); return }
    await downloadRetainerAgreement(a, {
      trainer,
      batch: { code: batch.code, start_date: batch.start_date, end_date: batch.end_date, jobRole: batch.project_job_roles?.trades?.name, projectName: batch.projects?.name },
      tc: { name: batch.training_centres?.name, code: batch.training_centres?.code ?? '' },
    })
  }
  const sign = (a) => run(async () => {
    const f = signFile[a.id]
    if (!f) throw new Error('Choose the signed agreement file')
    const up = await uploadFinanceFile(a.tc_id, 'retainer', f)
    if (up.error) throw new Error(up.error)
    const { error: err } = await db.from('trainer_agreements').update({ status: 'signed', signed_path: up.path, signed_file_name: f.name, signed_on: signDate[a.id] || today }).eq('id', a.id)
    if (err) { await db.storage.from('finance-docs').remove([up.path]); throw err }
    setSignFile({ ...signFile, [a.id]: null })
  })
  const raise = (a) => run(async () => {
    const p = pay[a.id] ?? {}
    const gross = Number(p.amount ?? a.amount)
    if (!(gross > 0)) throw new Error('Enter the amount')
    const { error: err } = await db.from('tc_payment_requests').insert({ tc_id: a.tc_id, kind: 'trainer_retainer', agreement_id: a.id, gross_amount: gross, tds_percent: Number(p.tds ?? a.tds_percent), request_note: String(p.note ?? '').trim() || null })
    if (err) throw err
  })

  return (
    <div className="card">
      <h2>Trainer retainership agreement (PM Vishwakarma)</h2>
      <p className="muted">A retainership agreement is created for every trainer put on this batch. The Centre Manager enters the retainer amount, the AVP approves it, the agreement is downloaded, signed and uploaded, and after the batch is completed the payment is requested here and goes through the AVP, Accounts and the Payment team.</p>
      {error && <p className="error">{error}</p>}
      {agrs.length === 0 && <p className="muted">No agreement yet. It appears as soon as a trainer is put on the batch.</p>}
      {agrs.map((a) => {
        const st = AGR_STATUS[a.status]
        const mine = reqs.filter((r) => r.agreement_id === a.id)
        const active = mine.find((r) => !['rejected', 'cancelled'].includes(r.status))
        const ended = batch.end_date <= today
        const payable = !active && (a.status === 'signed' || (a.status === 'terminated' && a.approved_at))
        const p = pay[a.id] ?? {}
        return (
          <div key={a.id} className="card" style={{ background: '#fafafa' }}>
            <div className="row-between">
              <strong>{a.code} - {a.trainers?.full_name} ({a.trainers?.code})</strong>
              <span className={`badge ${st.cls}`}>{st.label}</span>
            </div>
            {a.status === 'terminated' && <p className="muted">Closed on {formatDate(a.terminated_on)}: {a.termination_reason}</p>}
            {a.return_note && a.status === 'draft' && <p className="error-text">Returned by the AVP: {a.return_note}</p>}

            {a.status === 'draft' && (
              <>
                <div className="grid2">
                  <label>Retainer amount for this batch (Rs)<input type="number" min="1" step="any" disabled={!canManage} value={val(a, 'amount')} onChange={setVal(a, 'amount')} /></label>
                  <label>TDS to be deducted (%)<input type="number" min="0" max="100" step="any" disabled={!canManage} value={val(a, 'tds_percent')} onChange={setVal(a, 'tds_percent')} /></label>
                </div>
                <label>Additional terms (optional)<textarea rows={2} disabled={!canManage} value={val(a, 'terms')} onChange={setVal(a, 'terms')} /></label>
                {canManage && <div className="actions">
                  <button type="button" className="secondary" disabled={busy} onClick={() => upd(a, draftPatch(a))}>Save</button>
                  <button type="button" disabled={busy || val(a, 'amount') === ''} onClick={() => upd(a, { ...draftPatch(a), status: 'submitted' })}>Send to AVP for approval</button>
                </div>}
              </>
            )}
            {a.status !== 'draft' && <p>Retainer amount: <strong>{formatMoney(a.amount)}</strong>, TDS {a.tds_percent}%.{a.terms ? ` Additional terms: ${a.terms}` : ''}</p>}

            {a.status === 'submitted' && (isAvp ? (
              <>
                <label>Reason (needed only when returning)<input value={note[a.id] ?? ''} onChange={(e) => setNote({ ...note, [a.id]: e.target.value })} /></label>
                <div className="actions">
                  <button type="button" disabled={busy} onClick={() => upd(a, { status: 'approved' })}>Approve amount</button>
                  <button type="button" className="danger" disabled={busy || !note[a.id]} onClick={() => upd(a, { status: 'draft', return_note: note[a.id] })}>Return to Centre Manager</button>
                </div>
              </>
            ) : <p className="muted">Waiting for the AVP to approve the amount.</p>)}

            {['approved', 'signed', 'terminated'].includes(a.status) && a.approved_at && (
              <p><button type="button" className="secondary" onClick={() => download(a)}>Download agreement (Word)</button>
                {a.signed_path && <> <button type="button" className="link" onClick={async () => { const m = await openFinanceFile(a.signed_path); if (m) setError(m) }}>Signed copy: {a.signed_file_name}</button> (signed {formatDate(a.signed_on)})</>}</p>
            )}
            {a.status === 'approved' && canManage && (
              <div className="toolbar">
                <input type="file" accept="image/*,.pdf" onChange={(e) => setSignFile({ ...signFile, [a.id]: e.target.files[0] ?? null })} />
                <label className="inline">Signed on <DateInput value={signDate[a.id] ?? today} onChange={(e) => setSignDate({ ...signDate, [a.id]: e.target.value })} /></label>
                <button type="button" disabled={busy || !signFile[a.id]} onClick={() => sign(a)}>Upload signed agreement</button>
              </div>
            )}

            {payable && (
              <div>
                <h3>Payment of the retainer</h3>
                {a.status === 'signed' && !ended ? <p className="muted">The payment can be requested after the batch end date ({formatDate(batch.end_date)}).</p> : canRaise ? (
                  <>
                    {a.status === 'terminated' && <p className="muted">The trainer left before the batch ended. Enter the amount that is payable for the days taught (not more than {formatMoney(a.amount)}).</p>}
                    <div className="grid2">
                      <label>Amount (Rs)<input type="number" min="1" max={a.amount} step="any" value={p.amount ?? a.amount} onChange={(e) => setPay({ ...pay, [a.id]: { ...p, amount: e.target.value } })} /></label>
                      <label>TDS (%)<input type="number" min="0" max="100" step="any" value={p.tds ?? a.tds_percent} onChange={(e) => setPay({ ...pay, [a.id]: { ...p, tds: e.target.value } })} /></label>
                    </div>
                    <p className="muted">Trainer receives {formatMoney(num(p.amount ?? a.amount) - Math.round(num(p.amount ?? a.amount) * num(p.tds ?? a.tds_percent)) / 100)} after TDS.</p>
                    <label>Note (optional)<input value={p.note ?? ''} onChange={(e) => setPay({ ...pay, [a.id]: { ...p, note: e.target.value } })} /></label>
                    <BalanceNote tcId={a.tc_id} amount={p.amount ?? a.amount} />
                    <button type="button" disabled={busy} onClick={() => raise(a)}>Raise payment request to AVP</button>
                  </>
                ) : <p className="muted">The Centre Manager raises the payment request after the batch is completed.</p>}
              </div>
            )}
            {mine.length > 0 && (
              <table>
                <thead><tr><th>Request</th><th>Amount</th><th>After TDS</th><th>Status</th><th /></tr></thead>
                <tbody>{mine.map((r) => (
                  <tr key={r.id}><td>{r.code}</td><td>{formatMoney(r.gross_amount)}</td><td>{formatMoney(r.net_amount)}</td>
                    <td><span className={`badge ${PAY_STATUS[r.status].cls}`}>{PAY_STATUS[r.status].label}</span>{r.status === 'rejected' && <div className="error-text">{r.reject_note}</div>}{r.status === 'paid' && <div className="muted">UTR {r.paid_utr}, {formatDate(r.paid_date)}</div>}</td>
                    <td><Link to="/payments">Open payments</Link></td></tr>
                ))}</tbody>
              </table>
            )}
          </div>
        )
      })}
    </div>
  )
}
