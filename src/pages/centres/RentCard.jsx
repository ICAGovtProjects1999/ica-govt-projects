import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../../auth/context'
import BalanceNote from '../../components/BalanceNote'
import DateInput from '../../components/DateInput'
import { downloadRentAgreement } from '../../lib/agreementDocs'
import { PAY_KIND, PAY_STATUS, RENT_STATUS, monthsOf, num, openFinanceFile, rentForMonth, tdsSplit, uploadFinanceFile } from '../../lib/finance'
import { formatDate, formatMoney } from '../../lib/format'
import { db } from '../../lib/supabase'

const RAISE = ['TC_CM', 'TC_ADMIN_MIS', 'ZONE_COMMANDER']
const BLANK = {
  landlord_name: '', landlord_address: '', landlord_pan: '', landlord_mobile: '', landlord_bank_holder: '', landlord_bank_name: '', landlord_account_no: '', landlord_ifsc: '',
  tenant_name: 'ICA Edu Skills Pvt. Ltd.', tenant_address: '', premises_address: '', area_sqft: '', purpose: 'Skill training centre',
  start_date: '', end_date: '', monthly_rent: '', rent_due_day: 5, escalation_percent: 0, lockin_months: 0, notice_months: 1, security_deposit: 0, advance_rent: 0, tds_percent: 10,
}
const TEXT = ['landlord_address', 'landlord_pan', 'landlord_mobile', 'landlord_bank_holder', 'landlord_bank_name', 'landlord_account_no', 'landlord_ifsc', 'tenant_address', 'area_sqft']

// Rent agreement of a centre: details, Word draft, signed copy, and the rent / deposit payment requests that follow from it.
export default function RentCard({ tc }) {
  const { roles } = useAuth()
  const [agrs, setAgrs] = useState([])
  const [reqs, setReqs] = useState([])
  const [banks, setBanks] = useState([])
  const [form, setForm] = useState(null)
  const [editId, setEditId] = useState(null)
  const [signFile, setSignFile] = useState({})
  const [signDate, setSignDate] = useState({})
  const [pay, setPay] = useState({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [today] = useState(() => new Date().toISOString().slice(0, 10))
  const canRaise = roles.some((r) => RAISE.includes(r))
  const isAvp = roles.includes('ZONE_COMMANDER')

  const load = useCallback(async () => {
    const { data } = await db.from('tc_rent_agreements').select('*').eq('tc_id', tc.id).order('created_at', { ascending: false })
    const list = data ?? []
    setAgrs(list)
    if (list.length) {
      const r = await db.from('tc_payment_requests').select('*').in('rent_agreement_id', list.map((x) => x.id)).order('requested_at', { ascending: false })
      setReqs(r.data ?? [])
    }
  }, [tc.id])
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
    db.from('banks').select('name').order('name').then(({ data }) => setBanks((data ?? []).map((b) => b.name)))
  }, [load])

  async function run(fn) {
    setError(null); setBusy(true)
    try { await fn() } catch (e) { setError(e.message) }
    setBusy(false); load()
  }
  const f = (k) => (e) => setForm({ ...form, [k]: e.target.value })
  const startNew = () => { setEditId(null); setError(null); setForm({ ...BLANK, premises_address: tc.address ?? '' }) }
  const startEdit = (a) => { setEditId(a.id); setError(null); setForm(Object.fromEntries(Object.keys(BLANK).map((k) => [k, a[k] ?? '']))) }

  function save(e) {
    e.preventDefault()
    run(async () => {
      const need = [['landlord_name', 'landlord name'], ['tenant_name', 'company (tenant) name'], ['premises_address', 'premises address'], ['start_date', 'start date'], ['end_date', 'end date'], ['monthly_rent', 'monthly rent']]
      for (const [k, l] of need) if (!String(form[k]).trim()) throw new Error(`Enter the ${l}`)
      if (form.end_date <= form.start_date) throw new Error('The end date must be after the start date')
      if (form.landlord_pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(form.landlord_pan.trim().toUpperCase())) throw new Error('Landlord PAN looks wrong (for example ABCDE1234F)')
      if (form.landlord_ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(form.landlord_ifsc.trim().toUpperCase())) throw new Error('IFSC looks wrong (for example SBIN0001234)')
      const row = { ...form }
      TEXT.forEach((k) => { row[k] = String(form[k]).trim() || null })
      row.landlord_pan = row.landlord_pan?.toUpperCase() ?? null
      row.landlord_ifsc = row.landlord_ifsc?.toUpperCase() ?? null
      row.area_sqft = row.area_sqft ? Number(row.area_sqft) : null
      for (const k of ['monthly_rent', 'rent_due_day', 'escalation_percent', 'lockin_months', 'notice_months', 'security_deposit', 'advance_rent', 'tds_percent']) row[k] = Number(form[k] || 0)
      const res = editId ? await db.from('tc_rent_agreements').update(row).eq('id', editId) : await db.from('tc_rent_agreements').insert({ ...row, tc_id: tc.id })
      if (res.error) throw res.error
      setForm(null); setEditId(null)
    })
  }
  const remove = (a) => run(async () => { if (!window.confirm('Delete this draft agreement?')) return; const { error: err } = await db.from('tc_rent_agreements').delete().eq('id', a.id); if (err) throw err })
  const sign = (a) => run(async () => {
    const file = signFile[a.id]
    if (!file) throw new Error('Choose the signed agreement file')
    const up = await uploadFinanceFile(tc.id, 'rent', file)
    if (up.error) throw new Error(up.error)
    const { error: err } = await db.from('tc_rent_agreements').update({ status: 'signed', signed_path: up.path, signed_file_name: file.name, signed_on: signDate[a.id] || today }).eq('id', a.id)
    if (err) { await db.storage.from('finance-docs').remove([up.path]); throw err }
  })
  const close = (a) => run(async () => { if (!window.confirm('Close this agreement? No further rent can be requested against it.')) return; const { error: err } = await db.from('tc_rent_agreements').update({ status: 'terminated' }).eq('id', a.id); if (err) throw err })
  const raise = (a, kind) => run(async () => {
    const p = pay[a.id] ?? {}
    let gross, tds, month = null
    if (kind === 'rent') {
      month = p.month || monthsOf(a).find((m) => !reqs.some((r) => r.rent_agreement_id === a.id && r.kind === 'rent' && r.rent_month === m && !['rejected', 'cancelled'].includes(r.status)))
      gross = Number(p.amount || rentForMonth(a, month)); tds = Number(p.tds ?? a.tds_percent)
    } else {
      gross = Number(kind === 'landlord_deposit' ? a.security_deposit : a.advance_rent); tds = kind === 'landlord_advance' ? Number(a.tds_percent) : 0
    }
    if (!(gross > 0)) throw new Error('Enter the amount')
    const { error: err } = await db.from('tc_payment_requests').insert({ tc_id: tc.id, kind, rent_agreement_id: a.id, rent_month: month, gross_amount: gross, tds_percent: tds })
    if (err) throw err
  })

  const inp = (label, k, props = {}) => <label>{label}{props.req ? <span className="req" /> : null}<input value={form[k] ?? ''} onChange={f(k)} {...props} req={undefined} /></label>
  return (
    <div className="card">
      <div className="row-between"><h2>Rent agreement</h2>{canRaise && !form && <button type="button" onClick={startNew}>Create rent agreement</button>}</div>
      <p className="muted">Enter the landlord, rent and validity, download the draft in Word, get it signed with the landlord and upload the signed copy. The centre can be created and used without it; rent can be requested for payment only after the signed copy is uploaded.</p>
      {error && <p className="error">{error}</p>}
      {agrs.length === 0 && !form && <p className="notice">No rent agreement yet for this centre.</p>}

      {form && (
        <form onSubmit={save} className="card">
          <h3>{editId ? 'Edit rent agreement' : 'New rent agreement'}</h3>
          <div className="grid2">
            {inp('Landlord name', 'landlord_name', { req: true })}
            {inp('Landlord mobile', 'landlord_mobile', { inputMode: 'numeric' })}
            {inp('Landlord address', 'landlord_address')}
            {inp('Landlord PAN', 'landlord_pan', { maxLength: 10 })}
            {inp('Company / tenant name', 'tenant_name', { req: true })}
            {inp('Company / tenant address', 'tenant_address')}
            {inp('Premises address', 'premises_address', { req: true })}
            {inp('Area (sq. ft.)', 'area_sqft', { type: 'number', min: 0, step: 'any' })}
            {inp('Purpose of use', 'purpose')}
            <span />
            <label>Rent valid from<span className="req" /><DateInput value={form.start_date} onChange={f('start_date')} /></label>
            <label>Rent valid till<span className="req" /><DateInput value={form.end_date} onChange={f('end_date')} /></label>
            {inp('Monthly rent (Rs)', 'monthly_rent', { req: true, type: 'number', min: 1, step: 'any' })}
            {inp('Rent due by day of month', 'rent_due_day', { type: 'number', min: 1, max: 28 })}
            {inp('Yearly increase in rent (%)', 'escalation_percent', { type: 'number', min: 0, max: 100, step: 'any' })}
            {inp('TDS on rent (%)', 'tds_percent', { type: 'number', min: 0, max: 100, step: 'any' })}
            {inp('Lock-in period (months)', 'lockin_months', { type: 'number', min: 0 })}
            {inp('Notice period (months)', 'notice_months', { type: 'number', min: 0 })}
            {inp('Security deposit to landlord (Rs)', 'security_deposit', { type: 'number', min: 0, step: 'any' })}
            {inp('Advance rent to landlord (Rs)', 'advance_rent', { type: 'number', min: 0, step: 'any' })}
          </div>
          <h3>Landlord bank account (for payment)</h3>
          <div className="grid2">
            {inp('Account holder name', 'landlord_bank_holder')}
            <label>Bank<input list="rent-banks" value={form.landlord_bank_name} onChange={f('landlord_bank_name')} /><datalist id="rent-banks">{banks.map((b) => <option key={b} value={b} />)}</datalist></label>
            {inp('Account number', 'landlord_account_no', { inputMode: 'numeric' })}
            {inp('IFSC', 'landlord_ifsc', { maxLength: 11 })}
          </div>
          <div className="actions"><button type="submit" disabled={busy}>Save agreement</button><button type="button" className="secondary" onClick={() => setForm(null)}>Cancel</button></div>
        </form>
      )}

      {agrs.map((a) => {
        const st = RENT_STATUS[a.status]
        const mine = reqs.filter((r) => r.rent_agreement_id === a.id)
        const live = (kind) => mine.some((r) => r.kind === kind && !['rejected', 'cancelled'].includes(r.status))
        const months = monthsOf(a).filter((m) => !mine.some((r) => r.kind === 'rent' && r.rent_month === m && !['rejected', 'cancelled'].includes(r.status)))
        const p = pay[a.id] ?? {}
        const month = p.month || months[0]
        const gross = Number(p.amount || rentForMonth(a, month))
        const tds = p.tds ?? a.tds_percent
        return (
          <div key={a.id} className="card" style={{ background: '#fafafa' }}>
            <div className="row-between"><strong>{a.code} - {a.landlord_name}</strong><span className={`badge ${st.cls}`}>{st.label}</span></div>
            <p className="muted" style={{ margin: '4px 0' }}>{formatDate(a.start_date)} to {formatDate(a.end_date)} | rent {formatMoney(a.monthly_rent)} per month{num(a.escalation_percent) > 0 ? `, +${a.escalation_percent}% yearly` : ''} | deposit {formatMoney(a.security_deposit)} | advance {formatMoney(a.advance_rent)} | lock-in {a.lockin_months} month(s)</p>
            <p style={{ margin: '4px 0' }}><button type="button" className="secondary" onClick={() => downloadRentAgreement(a, tc)}>Download draft (Word)</button>
              {a.signed_path && <> <button type="button" className="link" onClick={async () => { const m = await openFinanceFile(a.signed_path); if (m) setError(m) }}>Signed copy: {a.signed_file_name}</button> (signed {formatDate(a.signed_on)})</>}
              {a.status === 'draft' && canRaise && <> <button type="button" className="link" onClick={() => startEdit(a)}>Edit</button> <button type="button" className="link" onClick={() => remove(a)}>Delete</button></>}
              {a.status === 'signed' && isAvp && <> <button type="button" className="link" onClick={() => close(a)}>Close agreement</button></>}</p>
            {a.status === 'draft' && canRaise && (
              <div className="toolbar">
                <input type="file" accept="image/*,.pdf" onChange={(e) => setSignFile({ ...signFile, [a.id]: e.target.files[0] ?? null })} />
                <label className="inline">Signed on <DateInput value={signDate[a.id] ?? today} onChange={(e) => setSignDate({ ...signDate, [a.id]: e.target.value })} /></label>
                <button type="button" disabled={busy || !signFile[a.id]} onClick={() => sign(a)}>Upload signed agreement</button>
              </div>
            )}
            {a.status === 'signed' && canRaise && (
              <div>
                <h3>Payment requests</h3>
                {months.length > 0 ? (
                  <>
                    <div className="grid2">
                      <label>Rent for the month<select value={month} onChange={(e) => setPay({ ...pay, [a.id]: { ...p, month: e.target.value, amount: '' } })}>{months.map((m) => <option key={m} value={m}>{new Date(`${m}T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })}</option>)}</select></label>
                      <label>Amount (Rs)<input type="number" min="1" step="any" value={p.amount || gross} onChange={(e) => setPay({ ...pay, [a.id]: { ...p, month, amount: e.target.value } })} /></label>
                      <label>TDS (%)<input type="number" min="0" max="100" step="any" value={tds} onChange={(e) => setPay({ ...pay, [a.id]: { ...p, month, tds: e.target.value } })} /></label>
                    </div>
                    <p className="muted">Landlord receives {formatMoney(tdsSplit(p.amount || gross, tds).net)} after TDS.</p>
                    <BalanceNote tcId={tc.id} amount={p.amount || gross} />
                    <button type="button" disabled={busy} onClick={() => raise(a, 'rent')}>Request rent for the month</button>
                  </>
                ) : <p className="muted">Rent has been requested for every month of this agreement.</p>}
                <p>
                  {num(a.security_deposit) > 0 && !live('landlord_deposit') && <button type="button" className="secondary" disabled={busy} onClick={() => raise(a, 'landlord_deposit')}>Request landlord security deposit ({formatMoney(a.security_deposit)})</button>}{' '}
                  {num(a.advance_rent) > 0 && !live('landlord_advance') && <button type="button" className="secondary" disabled={busy} onClick={() => raise(a, 'landlord_advance')}>Request advance rent ({formatMoney(a.advance_rent)})</button>}
                </p>
              </div>
            )}
            {mine.length > 0 && (
              <table>
                <thead><tr><th>Request</th><th>For</th><th>Amount</th><th>After TDS</th><th>Status</th></tr></thead>
                <tbody>{mine.map((r) => (
                  <tr key={r.id}><td><Link to="/payments">{r.code}</Link></td><td>{PAY_KIND[r.kind]}{r.rent_month ? ` - ${new Date(`${r.rent_month}T00:00:00`).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' })}` : ''}</td><td>{formatMoney(r.gross_amount)}</td><td>{formatMoney(r.net_amount)}</td>
                    <td><span className={`badge ${PAY_STATUS[r.status].cls}`}>{PAY_STATUS[r.status].label}</span>{r.status === 'rejected' && <div className="error-text">{r.reject_note}</div>}{r.status === 'paid' && <div className="muted">UTR {r.paid_utr}</div>}</td></tr>
                ))}</tbody>
              </table>
            )}
          </div>
        )
      })}
    </div>
  )
}
