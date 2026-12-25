import { Fragment, useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../auth/context'
import BalanceNote from '../../components/BalanceNote'
import DateInput from '../../components/DateInput'
import { DEPOSIT_STATUS, PAY_KIND, PAY_MODES, PAY_STATUS, balanceOf, openFinanceFile, uploadFinanceFile } from '../../lib/finance'
import { formatDate, formatMoney } from '../../lib/format'
import { db } from '../../lib/supabase'

// The role that has to act on a request in each status.
const STAGE_ROLE = { requested: 'ZONE_COMMANDER', approved: 'ACCOUNTS', verified: 'PAYMENT' }

export default function PaymentsPage() {
  const { roles, profile } = useAuth()
  const [tab, setTab] = useState('requests')
  const [reqs, setReqs] = useState([])
  const [deps, setDeps] = useState([])
  const [bals, setBals] = useState([])
  const [centres, setCentres] = useState([])
  const [filter, setFilter] = useState('mine')
  const [open, setOpen] = useState(null)
  const [note, setNote] = useState('')
  const [paid, setPaid] = useState({ date: '', mode: 'NEFT', utr: '' })
  const [dep, setDep] = useState({ tc_id: '', amount: '', date: '', mode: 'NEFT', reference: '', note: '', file: null })
  const [rej, setRej] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const raiser = roles.some((r) => ['TC_CM', 'ZONE_COMMANDER'].includes(r))

  const load = useCallback(async () => {
    const [r, d, b, c] = await Promise.all([
      db.from('tc_payment_requests').select('*, training_centres(code, name)').order('requested_at', { ascending: false }),
      db.from('tc_deposits').select('*, training_centres(code, name)').order('created_at', { ascending: false }),
      db.rpc('tc_balances'),
      db.from('training_centres').select('id, code, name').eq('is_active', true).order('name'),
    ])
    setReqs(r.data ?? []); setDeps(d.data ?? []); setBals(b.data ?? []); setCentres(c.data ?? [])
    setError(r.error?.message ?? null)
  }, [])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (db) load()
  }, [load])

  async function run(fn) {
    setError(null); setBusy(true)
    try { await fn() } catch (e) { setError(e.message) }
    setBusy(false); load()
  }
  const setStatus = (r, patch) => run(async () => {
    const { error: err } = await db.from('tc_payment_requests').update(patch).eq('id', r.id)
    if (err) throw err
    setNote(''); setOpen(null)
  })
  const needsMe = (r) => STAGE_ROLE[r.status] && roles.includes(STAGE_ROLE[r.status])
  const shown = reqs.filter((r) => (filter === 'mine' ? needsMe(r) : filter === 'all' ? true : r.status === filter))
  const toDo = reqs.filter(needsMe).length

  const addDeposit = (e) => {
    e.preventDefault()
    run(async () => {
      if (!dep.tc_id) throw new Error('Choose the centre')
      let proof = {}
      if (dep.file) {
        const up = await uploadFinanceFile(dep.tc_id, 'deposit', dep.file)
        if (up.error) throw new Error(up.error)
        proof = { proof_path: up.path, proof_name: dep.file.name }
      }
      const { error: err } = await db.from('tc_deposits').insert({ tc_id: dep.tc_id, amount: Number(dep.amount), deposit_date: dep.date || today, mode: dep.mode, reference: dep.reference.trim() || null, note: dep.note.trim() || null, ...proof })
      if (err) { if (proof.proof_path) await db.storage.from('finance-docs').remove([proof.proof_path]); throw err }
      setDep({ tc_id: dep.tc_id, amount: '', date: '', mode: 'NEFT', reference: '', note: '', file: null }); e.target.reset()
    })
  }
  const decideDeposit = (d, status) => run(async () => {
    const { error: err } = await db.from('tc_deposits').update({ status, reject_note: status === 'rejected' ? rej[d.id] ?? '' : null }).eq('id', d.id)
    if (err) throw err
  })
  const removeDeposit = (d) => run(async () => {
    const { error: err } = await db.from('tc_deposits').delete().eq('id', d.id)
    if (err) throw err
    if (d.proof_path) await db.storage.from('finance-docs').remove([d.proof_path])
  })
  const openFile = async (path) => { const m = await openFinanceFile(path); if (m) setError(m) }

  if (!db) return <p className="notice">Connect Supabase to use payments.</p>
  const balRows = centres.filter((c) => bals.some((b) => b.tc_id === c.id)).map((c) => ({ ...c, ...balanceOf(bals.find((b) => b.tc_id === c.id)) }))

  return (
    <div>
      <h1>Payments</h1>
      <p className="muted">Trainer retainers, rent and landlord payments of the centres. The Centre Manager raises a request, the AVP approves, Accounts verifies and the Payment team pays and enters the UTR. Payments are made from the security deposit that the centre has deposited with ICA.</p>
      <div className="tabs">
        <button type="button" className={`tab ${tab === 'requests' ? 'active' : ''}`} onClick={() => setTab('requests')}>Payment requests{toDo > 0 ? ` (${toDo} for you)` : ''}</button>
        <button type="button" className={`tab ${tab === 'deposits' ? 'active' : ''}`} onClick={() => setTab('deposits')}>Security deposits</button>
      </div>
      {error && <p className="error">{error}</p>}

      {tab === 'requests' && (
        <div className="card">
          <div className="toolbar">
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="mine">Waiting for my action</option><option value="all">All requests</option>
              {Object.entries(PAY_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          {shown.length === 0 ? <p className="muted">No requests here.</p> : (
            <table>
              <thead><tr><th>Request</th><th>Centre</th><th>For</th><th>Amount</th><th>TDS</th><th>Payee gets</th><th>Status</th><th /></tr></thead>
              <tbody>
                {shown.map((r) => {
                  const st = PAY_STATUS[r.status]
                  const isOpen = open === r.id
                  const mine = needsMe(r)
                  return (
                    <Fragment key={r.id}>
                      <tr>
                        <td>{r.code}<div className="muted">{formatDate(r.requested_at)}</div></td><td>{r.training_centres?.name}</td>
                        <td>{PAY_KIND[r.kind]}<div className="muted">{r.description}</div></td>
                        <td>{formatMoney(r.gross_amount)}</td><td>{formatMoney(r.tds_amount)} ({r.tds_percent}%)</td><td>{formatMoney(r.net_amount)}</td>
                        <td><span className={`badge ${st.cls}`}>{st.label}</span></td>
                        <td><button type="button" className="link" onClick={() => { setOpen(isOpen ? null : r.id); setNote(''); setPaid({ date: today, mode: 'NEFT', utr: '' }) }}>{isOpen ? 'Close' : mine ? 'Open to act' : 'Details'}</button></td>
                      </tr>
                      {isOpen && (
                        <tr><td colSpan={8}>
                          <div className="card" style={{ background: '#fafafa' }}>
                            <p><strong>Payee:</strong> {r.payee_name ?? '-'} | PAN {r.payee_pan ?? '-'} | {r.payee_bank_name ?? '-'} | A/c {r.payee_account_no ?? '-'} | IFSC {r.payee_ifsc ?? '-'}</p>
                            <p className="muted">Requested {formatDate(r.requested_at)}{r.request_note ? `: ${r.request_note}` : ''}{r.avp_at ? ` | AVP approved ${formatDate(r.avp_at)}` : ''}{r.accounts_at ? ` | Accounts verified ${formatDate(r.accounts_at)}` : ''}{r.paid_at ? ` | Paid ${formatDate(r.paid_date)} by ${r.paid_mode}, UTR ${r.paid_utr}` : ''}</p>
                            {r.status === 'rejected' && <p className="error-text">Rejected at the {r.rejected_stage === 'requested' ? 'AVP' : r.rejected_stage === 'approved' ? 'Accounts' : 'Payment'} stage: {r.reject_note}</p>}
                            {['requested', 'approved', 'verified'].includes(r.status) && <BalanceNote tcId={r.tc_id} amount={0} />}
                            {mine && (
                              <>
                                {r.status === 'verified' && (
                                  <div className="grid2">
                                    <label>Paid on<DateInput value={paid.date} onChange={(e) => setPaid({ ...paid, date: e.target.value })} /></label>
                                    <label>Mode<select value={paid.mode} onChange={(e) => setPaid({ ...paid, mode: e.target.value })}>{PAY_MODES.map((m) => <option key={m}>{m}</option>)}</select></label>
                                    <label>UTR / transaction reference<span className="req" /><input value={paid.utr} onChange={(e) => setPaid({ ...paid, utr: e.target.value })} /></label>
                                  </div>
                                )}
                                <label>Reason (needed only when rejecting)<input value={note} onChange={(e) => setNote(e.target.value)} /></label>
                                <div className="actions">
                                  {r.status === 'requested' && <button type="button" disabled={busy} onClick={() => setStatus(r, { status: 'approved' })}>Approve (batch / month is in order)</button>}
                                  {r.status === 'approved' && <button type="button" disabled={busy} onClick={() => setStatus(r, { status: 'verified' })}>Verify and send for payment</button>}
                                  {r.status === 'verified' && <button type="button" disabled={busy || !paid.utr.trim()} onClick={() => setStatus(r, { status: 'paid', paid_date: paid.date || today, paid_mode: paid.mode, paid_utr: paid.utr.trim() })}>Mark as paid</button>}
                                  <button type="button" className="danger" disabled={busy || !note.trim()} onClick={() => setStatus(r, { status: 'rejected', reject_note: note.trim() })}>Reject</button>
                                </div>
                              </>
                            )}
                            {r.status === 'requested' && raiser && r.requested_by === profile?.id && <button type="button" className="secondary" disabled={busy} onClick={() => setStatus(r, { status: 'cancelled' })}>Cancel this request</button>}
                          </div>
                        </td></tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {tab === 'deposits' && (
        <>
          <div className="card">
            <h2>Balance of each centre</h2>
            <p className="muted">Deposited = confirmed by Accounts. Paid includes the tax deducted. Available = deposited - paid - requests still on their way. A negative figure means the centre has to deposit more.</p>
            {balRows.length === 0 ? <p className="muted">No centres.</p> : (
              <table>
                <thead><tr><th>Centre</th><th>Deposited</th><th>Paid</th><th>In pending requests</th><th>Available</th></tr></thead>
                <tbody>{balRows.map((c) => <tr key={c.id}><td>{c.name} ({c.code})</td><td>{formatMoney(c.deposited)}</td><td>{formatMoney(c.paid)}</td><td>{formatMoney(c.committed)}</td><td className={c.available < 0 ? 'error-text' : ''}>{formatMoney(c.available)}</td></tr>)}</tbody>
              </table>
            )}
          </div>
          {raiser && (
            <form onSubmit={addDeposit} className="card">
              <h2>Record a deposit by the centre</h2>
              <div className="grid2">
                <label>Centre<span className="req" /><select required value={dep.tc_id} onChange={(e) => setDep({ ...dep, tc_id: e.target.value })}><option value="">Select</option>{centres.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}</select></label>
                <label>Amount (Rs)<span className="req" /><input type="number" required min="1" step="any" value={dep.amount} onChange={(e) => setDep({ ...dep, amount: e.target.value })} /></label>
                <label>Date of deposit<DateInput value={dep.date} onChange={(e) => setDep({ ...dep, date: e.target.value })} /></label>
                <label>Mode<select value={dep.mode} onChange={(e) => setDep({ ...dep, mode: e.target.value })}>{PAY_MODES.map((m) => <option key={m}>{m}</option>)}</select></label>
                <label>UTR / cheque number<input value={dep.reference} onChange={(e) => setDep({ ...dep, reference: e.target.value })} /></label>
                <label>Proof (bank slip or screenshot)<input type="file" accept="image/*,.pdf" onChange={(e) => setDep({ ...dep, file: e.target.files[0] ?? null })} /></label>
              </div>
              <label>Note<input value={dep.note} onChange={(e) => setDep({ ...dep, note: e.target.value })} /></label>
              <button type="submit" disabled={busy}>Record deposit</button>
            </form>
          )}
          <div className="card">
            <h2>Deposits</h2>
            {deps.length === 0 ? <p className="muted">No deposits recorded.</p> : (
              <table>
                <thead><tr><th>Date</th><th>Centre</th><th>Amount</th><th>Mode / reference</th><th>Proof</th><th>Status</th><th /></tr></thead>
                <tbody>{deps.map((d) => {
                  const st = DEPOSIT_STATUS[d.status]
                  return (
                    <tr key={d.id}><td>{formatDate(d.deposit_date)}</td><td>{d.training_centres?.name}</td><td>{formatMoney(d.amount)}</td><td>{d.mode}{d.reference ? ` / ${d.reference}` : ''}{d.note ? <div className="muted">{d.note}</div> : null}</td>
                      <td>{d.proof_path ? <button type="button" className="link" onClick={() => openFile(d.proof_path)}>{d.proof_name}</button> : '-'}</td>
                      <td><span className={`badge ${st.cls}`}>{st.label}</span>{d.status === 'rejected' && <div className="error-text">{d.reject_note}</div>}</td>
                      <td>
                        {d.status === 'recorded' && roles.includes('ACCOUNTS') && (
                          <div className="toolbar">
                            <button type="button" disabled={busy} onClick={() => decideDeposit(d, 'confirmed')}>Confirm receipt</button>
                            <input placeholder="Reason to reject" value={rej[d.id] ?? ''} onChange={(e) => setRej({ ...rej, [d.id]: e.target.value })} />
                            <button type="button" className="danger" disabled={busy || !(rej[d.id] ?? '').trim()} onClick={() => decideDeposit(d, 'rejected')}>Reject</button>
                          </div>
                        )}
                        {d.status === 'recorded' && raiser && <button type="button" className="link" onClick={() => removeDeposit(d)}>Delete</button>}
                      </td></tr>
                  )
                })}</tbody>
              </table>
            )}
          </div>
        </>
      )}
    </div>
  )
}
