import { Fragment, useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../auth/context'
import { db } from '../../lib/supabase'

const EMPTY = {
  name: '', short_code: '', legal_name: '', authorised_signatory: '', address: '', city: '', state_name: '', pincode: '', email: '', phone: '',
  pan: '', gst: '', tan: '', cin: '',
  bank_account_holder: '', bank_name: '', bank_branch: '', bank_address: '', bank_account_no: '', bank_account_type: 'current', bank_ifsc: '', bank_micr: '', bank_swift: '', bank_upi: '',
}
const UPPER = ['short_code', 'pan', 'gst', 'tan', 'cin', 'bank_ifsc', 'bank_swift']

// The three ICA entities (ICA Edu Skills, ICA Foundation, Rojgar Vikas) that run projects and raise invoices.
export default function PartnerList() {
  const { isAdmin } = useAuth()
  const [rows, setRows] = useState([])
  const [form, setForm] = useState(EMPTY)
  const [open, setOpen] = useState(null)
  const [editId, setEditId] = useState(null)
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))

  const load = useCallback(async () => {
    const { data, error: err } = await db.from('training_partners').select('*').order('name')
    setRows(data ?? [])
    setError(err ? err.message : null)
    setLoading(false)
  }, [])
  useEffect(() => {
    if (!db) return
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load()
  }, [load])

  if (!db) return <p className="notice">Connect Supabase to view training partners.</p>
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }))
  const text = (k, label, props = {}, req = false) => <label key={k}><span className={req ? 'req' : undefined}>{label}</span><input required={req} value={form[k]} onChange={set(k)} {...props} /></label>

  function startEdit(r) {
    setForm(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, r[k] ?? (k === 'bank_account_type' ? 'current' : '')])))
    setEditId(r.id); setError(null)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  async function toggleActive(r) {
    const { error: err } = await db.from('training_partners').update({ is_active: !r.is_active }).eq('id', r.id)
    if (err) setError(err.message); else load()
  }

  async function add(e) {
    e.preventDefault()
    setError(null)
    const payload = Object.fromEntries(Object.entries(form).map(([k, v]) => [k, v.trim() === '' ? null : UPPER.includes(k) ? v.trim().toUpperCase() : v.trim()]))
    const { error: err } = editId ? await db.from('training_partners').update(payload).eq('id', editId) : await db.from('training_partners').insert(payload)
    if (err) setError(err.message.includes('tp_pan_format') ? 'PAN format is not valid (example AAAPL1234C)' : err.message.includes('tp_gst_format') ? 'GST format is not valid' : err.message.includes('ifsc') ? 'IFSC format is not valid (example HDFC0001234)' : err.message)
    else { setForm(EMPTY); setEditId(null); load() }
  }

  return (
    <div>
      <h1>Training partners (ICA entities)</h1>
      <p className="muted">Each project is run and invoiced by one ICA entity. Its address, GST and bank details are printed on the invoices the system generates.</p>
      {isAdmin && (
        <form onSubmit={add} className="card">
          <strong>{editId ? 'Edit training partner' : 'Add a training partner'}</strong>
          <p className="muted">Only Head - Govt Projects creates and edits training partners. Changes apply to invoices generated from now on; invoices already generated keep the details they were made with.</p>
          <h3>Entity</h3>
          <div className="grid2">
            {text('name', 'Name', {}, true)}
            {text('short_code', 'Short code (used in invoice numbers, e.g. ICAES)', { maxLength: 8 }, true)}
            {text('legal_name', 'Legal name (as on invoice)')}
            {text('authorised_signatory', 'Authorised signatory')}
            {text('address', 'Address')}
            {text('city', 'City')}
            {text('state_name', 'State')}
            {text('pincode', 'Pincode')}
            {text('email', 'Email', { type: 'email' })}
            {text('phone', 'Phone')}
          </div>
          <h3>Tax details</h3>
          <div className="grid2">
            {text('pan', 'PAN')}
            {text('gst', 'GST number')}
            {text('tan', 'TAN')}
            {text('cin', 'CIN')}
          </div>
          <h3>Bank details (for billing)</h3>
          <div className="grid2">
            {text('bank_account_holder', 'Account holder name')}
            {text('bank_name', 'Bank name')}
            {text('bank_branch', 'Branch')}
            {text('bank_address', 'Branch address')}
            {text('bank_account_no', 'Account number')}
            <label>Account type
              <select value={form.bank_account_type} onChange={set('bank_account_type')}>
                <option value="current">Current</option><option value="savings">Savings</option><option value="cash_credit">Cash credit</option>
              </select>
            </label>
            {text('bank_ifsc', 'IFSC code', { placeholder: 'HDFC0001234' })}
            {text('bank_micr', 'MICR code')}
            {text('bank_swift', 'SWIFT code')}
            {text('bank_upi', 'UPI ID')}
          </div>
          {error && <p className="error">{error}</p>}
          <button type="submit">{editId ? 'Save changes' : 'Add training partner'}</button>{editId && <button type="button" className="secondary" onClick={() => { setEditId(null); setForm(EMPTY); setError(null) }}>Cancel edit</button>}
        </form>
      )}
      {!isAdmin && error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Loading...</p> : rows.length === 0 ? <p className="muted">No training partners yet.</p> : (
        <table>
          <thead><tr><th>Name</th><th>Code</th><th>PAN</th><th>GST</th><th>Bank</th><th>Account no.</th><th>IFSC</th><th>Active</th></tr></thead>
          <tbody>{rows.map((r) => (
            <Fragment key={r.id}>
              <tr className="clickable" onClick={() => setOpen(open === r.id ? null : r.id)}>
                <td>{r.name}</td><td>{r.short_code ?? '-'}</td><td>{r.pan ?? '-'}</td><td>{r.gst ?? '-'}</td><td>{r.bank_name ?? '-'}</td><td>{r.bank_account_no ?? '-'}</td><td>{r.bank_ifsc ?? '-'}</td><td>{r.is_active ? 'Yes' : 'No'}</td>
              </tr>
              {open === r.id && (
                <tr><td colSpan={8}>
                  <dl className="facts">
                    {[['Legal name', r.legal_name], ['Signatory', r.authorised_signatory], ['Address', [r.address, r.city, r.state_name, r.pincode].filter(Boolean).join(', ')], ['Email / phone', [r.email, r.phone].filter(Boolean).join(' / ')],
                      ['TAN / CIN', [r.tan, r.cin].filter(Boolean).join(' / ')], ['Account holder', r.bank_account_holder], ['Branch', [r.bank_branch, r.bank_address].filter(Boolean).join(', ')],
                      ['Account type', r.bank_account_type], ['MICR / SWIFT / UPI', [r.bank_micr, r.bank_swift, r.bank_upi].filter(Boolean).join(' / ')]].map(([k, v]) => <div key={k} style={{ display: 'contents' }}><dt>{k}</dt><dd>{v || '-'}</dd></div>)}
                  </dl>
                  {isAdmin && <div className="actions"><button type="button" onClick={() => startEdit(r)}>Edit</button><button type="button" className="secondary" onClick={() => toggleActive(r)}>{r.is_active ? 'Mark inactive' : 'Mark active'}</button></div>}
                </td></tr>
              )}
            </Fragment>
          ))}</tbody>
        </table>
      )}
    </div>
  )
}
