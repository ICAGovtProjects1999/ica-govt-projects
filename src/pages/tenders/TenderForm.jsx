import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { db } from '../../lib/supabase'
import DateInput from '../../components/DateInput'

const EMPTY = {
  tender_ref: '', title: '', department: '', state_id: '', scheme_id: '', published_date: '', last_date: '', extended_date: '',
  submission_time: '', project_value: '', emd_amount: '', tender_fee: '', pbg_percent: '', pbg_amount: '', payment_mode: '', submission_mode: '',
  payment_terms: '', corrigendum: '', source_url: '', notes: '', assigned_to: '',
}
// Fields the BD team must fill before a tender can be saved.
const REQUIRED = ['tender_ref', 'title', 'department', 'state_id', 'scheme_id', 'assigned_to', 'published_date', 'last_date', 'submission_time', 'submission_mode', 'payment_terms']
const NUMBERS = ['project_value', 'emd_amount', 'tender_fee', 'pbg_percent', 'pbg_amount']

function clean(form) {
  const out = {}
  for (const [k, v] of Object.entries(form)) {
    if (k === 'state_id' && v === 'PAN') out[k] = null
    else if (v === '') out[k] = null
    else out[k] = NUMBERS.includes(k) ? Number(v) : v
  }
  return out
}

export default function TenderForm() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [form, setForm] = useState(EMPTY)
  const [states, setStates] = useState([])
  const [schemes, setSchemes] = useState([])
  const [avps, setAvps] = useState([])
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    Promise.all([
      db.from('states').select('id, name').order('name'),
      db.from('schemes').select('id, name').eq('is_active', true).order('name'),
      db.rpc('list_avps'),
      id ? db.from('tenders').select('*').eq('id', id).maybeSingle() : Promise.resolve({ data: null }),
    ]).then(([s, sc, a, t]) => {
      if (cancelled) return
      setStates(s.data ?? [])
      setSchemes(sc.data ?? [])
      setAvps(a.data ?? [])
      if (t.data) {
        const next = { ...EMPTY }
        for (const k of Object.keys(EMPTY)) next[k] = t.data[k] ?? ''
        if (t.data.state_id === null) next.state_id = 'PAN'
        setForm(next)
      }
      const err = s.error || sc.error || a.error || t.error
      if (err) setError(err.message)
    })
    return () => {
      cancelled = true
    }
  }, [id])

  if (!db) return <p className="notice">Connect Supabase to enter tenders.</p>

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  // PBG can be given as a percentage, an amount, or both: each fills the other when the project value is known.
  const round = (n, d) => String(Math.round(n * 10 ** d) / 10 ** d)
  const setPbgPercent = (e) => {
    const percent = e.target.value
    setForm((f) => {
      const value = Number(f.project_value)
      const next = { ...f, pbg_percent: percent }
      if (percent !== '' && value > 0) next.pbg_amount = round((value * Number(percent)) / 100, 0)
      return next
    })
  }
  const setPbgAmount = (e) => {
    const amount = e.target.value
    setForm((f) => {
      const value = Number(f.project_value)
      const next = { ...f, pbg_amount: amount }
      if (amount !== '' && value > 0) next.pbg_percent = round((Number(amount) / value) * 100, 2)
      return next
    })
  }
  const field = (key, label, props = {}) => (
    <label>
      <span className={REQUIRED.includes(key) ? 'req' : undefined}>{label}</span>
      {props.type === 'date' ? <DateInput value={form[key]} onChange={set(key)} required={REQUIRED.includes(key)} /> : <input value={form[key]} onChange={set(key)} required={REQUIRED.includes(key)} {...props} />}
    </label>
  )

  async function save(e) {
    e.preventDefault()
    setError(null)
    if (form.published_date && form.last_date && form.last_date < form.published_date) {
      setError('Last date cannot be before the start date')
      return
    }
    if (form.extended_date && form.last_date && form.extended_date < form.last_date) {
      setError('Extended date cannot be before the last date')
      return
    }
    setSaving(true)
    const payload = clean(form)
    const res = id
      ? await db.from('tenders').update(payload).eq('id', id).select('id').single()
      : await db.from('tenders').insert(payload).select('id').single()
    setSaving(false)
    if (res.error) {
      setError(res.error.code === '23505' ? 'A tender with this Tender ID already exists for this department.' : res.error.message)
      return
    }
    navigate(`/tenders/${res.data.id}`)
  }

  return (
    <form onSubmit={save} className="card">
      <h1>{id ? 'Edit tender' : 'New tender'}</h1>
      <p className="muted">Fields marked with a red star are mandatory.</p>
      {error && <p className="error">{error}</p>}
      <div className="grid2">
        {field('tender_ref', 'Tender ID')}
        {field('title', 'Tender name')}
        {field('department', 'Department')}
        <label>
          <span className="req">State</span>
          <select value={form.state_id} onChange={set('state_id')} required>
            <option value="">Select a state</option>
            <option value="PAN">Pan-India / multiple states</option>
            {states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>
          <span className="req">Scheme</span>
          <select value={form.scheme_id} onChange={set('scheme_id')} required>
            <option value="">Select a scheme</option>
            {schemes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        <label>
          <span className="req">AVP to decide</span>
          <select value={form.assigned_to} onChange={set('assigned_to')} required>
            <option value="">Select the AVP</option>
            {avps.map((a) => <option key={a.id} value={a.id}>{a.full_name}</option>)}
          </select>
        </label>
        {field('published_date', 'Start date', { type: 'date' })}
        {field('last_date', 'Last date', { type: 'date' })}
        {field('extended_date', 'Extended date (if any)', { type: 'date' })}
        {field('submission_time', 'Submission time', { placeholder: 'e.g. 3:00 PM' })}
        {field('project_value', 'Project value (Rs)', { type: 'number', min: 0, step: 'any' })}
        {field('emd_amount', 'EMD (Rs)', { type: 'number', min: 0, step: 'any' })}
        {field('tender_fee', 'Tender fee (Rs)', { type: 'number', min: 0, step: 'any' })}
        <label>
          PBG (%)
          <input type="number" min="0" max="100" step="any" value={form.pbg_percent} onChange={setPbgPercent} />
        </label>
        <label>
          PBG amount (Rs)
          <input type="number" min="0" step="any" value={form.pbg_amount} onChange={setPbgAmount} />
        </label>
        {field('payment_mode', 'Mode of payment (fee / EMD)', { placeholder: 'e.g. Online, DD, BG' })}
        <label>
          <span className="req">Submission mode</span>
          <select value={form.submission_mode} onChange={set('submission_mode')} required>
            <option value="">Select</option>
            <option value="online">Online</option>
            <option value="offline">Offline</option>
          </select>
        </label>
        {field('source_url', 'Tender link', { type: 'url' })}
      </div>
      <label><span className="req">Payment terms</span><textarea rows={2} required value={form.payment_terms} onChange={set('payment_terms')} /></label>
      <label>Corrigendum<textarea rows={2} value={form.corrigendum} onChange={set('corrigendum')} /></label>
      <label>Notes<textarea rows={2} value={form.notes} onChange={set('notes')} /></label>
      <div className="actions">
        <button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save tender'}</button>
        <button type="button" className="secondary" onClick={() => navigate(id ? `/tenders/${id}` : '/tenders')}>Cancel</button>
      </div>
    </form>
  )
}
