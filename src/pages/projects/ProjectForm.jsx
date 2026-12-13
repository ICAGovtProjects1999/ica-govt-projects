import { useEffect, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { milestoneAmount } from '../../lib/projects'
import { formatMoney } from '../../lib/format'
import { db } from '../../lib/supabase'

const EMPTY = {
  tender_id: '', name: '', scheme_id: '', department: '', project_value: '', work_order_no: '', work_order_date: '',
  start_date: '', end_date: '', payment_terms: '',
}
const REQUIRED = ['name', 'scheme_id']

export default function ProjectForm() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [form, setForm] = useState(EMPTY)
  const [targets, setTargets] = useState([{ state_id: '', target: '' }])
  const [milestones, setMilestones] = useState([{ name: '', percent: '', expected_invoice_date: '' }])
  const [partnerIds, setPartnerIds] = useState([])
  const [states, setStates] = useState([])
  const [schemes, setSchemes] = useState([])
  const [partners, setPartners] = useState([])
  const [wonTenders, setWonTenders] = useState([])
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    Promise.all([
      db.from('states').select('id, name').order('name'),
      db.from('schemes').select('id, name').eq('is_active', true).order('name'),
      db.from('training_partners').select('id, name').eq('is_active', true).order('name'),
      db.from('tenders').select('id, tender_ref, title, department, scheme_id, state_id, project_value, payment_terms').eq('status', 'won'),
      db.from('projects').select('tender_id'),
      id ? db.from('projects').select('*').eq('id', id).maybeSingle() : Promise.resolve({ data: null }),
      id ? db.from('project_states').select('state_id, target').eq('project_id', id) : Promise.resolve({ data: [] }),
      id ? db.from('project_milestones').select('name, percent, expected_invoice_date, seq').eq('project_id', id).order('seq') : Promise.resolve({ data: [] }),
      id ? db.from('project_tps').select('tp_id').eq('project_id', id) : Promise.resolve({ data: [] }),
    ]).then(([st, sc, tp, wt, used, p, ps, pm, pt]) => {
      if (cancelled) return
      setStates(st.data ?? [])
      setSchemes(sc.data ?? [])
      setPartners(tp.data ?? [])
      const taken = new Set((used.data ?? []).map((r) => r.tender_id).filter(Boolean))
      const available = (wt.data ?? []).filter((t) => !taken.has(t.id) || t.id === p.data?.tender_id)
      setWonTenders(available)
      if (p.data) {
        const next = { ...EMPTY }
        for (const k of Object.keys(EMPTY)) next[k] = p.data[k] ?? ''
        setForm(next)
        if (ps.data?.length) setTargets(ps.data.map((r) => ({ state_id: r.state_id, target: r.target ?? '' })))
        if (pm.data?.length) setMilestones(pm.data.map((r) => ({ name: r.name, percent: r.percent, expected_invoice_date: r.expected_invoice_date ?? '' })))
        setPartnerIds((pt.data ?? []).map((r) => r.tp_id))
      } else if (params.get('tender')) {
        const t = available.find((x) => x.id === params.get('tender'))
        if (t) fillFromTender(t)
      }
      const err = [st, sc, tp, wt, used, p, ps, pm, pt].find((r) => r.error)
      if (err) setError(err.error.message)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (!db) return <p className="notice">Connect Supabase to create projects.</p>

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  function fillFromTender(t) {
    setForm((f) => ({
      ...f, tender_id: t.id, name: t.title ?? '', scheme_id: t.scheme_id ?? '', department: t.department ?? '',
      project_value: t.project_value ?? '', payment_terms: t.payment_terms ?? '',
    }))
    if (t.state_id) setTargets([{ state_id: t.state_id, target: '' }])
  }
  function pickTender(e) {
    const tid = e.target.value
    if (!tid) { setForm((f) => ({ ...f, tender_id: '' })); return }
    fillFromTender(wonTenders.find((x) => x.id === tid))
  }

  const total = milestones.reduce((a, m) => a + Number(m.percent || 0), 0)
  const editRow = (list, setList, i, key) => (e) => setList(list.map((r, n) => (n === i ? { ...r, [key]: e.target.value } : r)))

  async function save(e) {
    e.preventDefault()
    setError(null)
    if (form.start_date && form.end_date && form.end_date < form.start_date) { setError('End date cannot be before the start date'); return }
    const t = targets.filter((r) => r.state_id)
    if (new Set(t.map((r) => r.state_id)).size !== t.length) { setError('A state is listed twice in the targets'); return }
    const m = milestones.filter((r) => r.name || r.percent)
    if (m.some((r) => !r.name || !(Number(r.percent) > 0 && Number(r.percent) <= 100))) { setError('Each billing milestone needs a name and a percentage between 1 and 100'); return }
    if (total > 100) { setError('Billing milestones add up to more than 100 percent'); return }
    setSaving(true)
    const payload = {}
    for (const [k, v] of Object.entries(form)) payload[k] = v === '' ? null : k === 'project_value' ? Number(v) : v
    const res = id
      ? await db.from('projects').update(payload).eq('id', id).select('id').single()
      : await db.from('projects').insert(payload).select('id').single()
    if (res.error) {
      setSaving(false)
      setError(res.error.code === '23505' ? 'A project already exists for this tender.' : res.error.message)
      return
    }
    const pid = res.data.id
    const steps = [
      ['project_states', t.map((r) => ({ project_id: pid, state_id: r.state_id, target: r.target === '' ? null : Number(r.target) }))],
      ['project_milestones', m.map((r, i) => ({ project_id: pid, seq: i + 1, name: r.name, percent: Number(r.percent), expected_invoice_date: r.expected_invoice_date || null }))],
      ['project_tps', partnerIds.map((tp) => ({ project_id: pid, tp_id: tp }))],
    ]
    for (const [table, rows] of steps) {
      const del = await db.from(table).delete().eq('project_id', pid)
      if (del.error) { setSaving(false); setError(del.error.message); return }
      if (rows.length) {
        const ins = await db.from(table).insert(rows)
        if (ins.error) { setSaving(false); setError(ins.error.message); return }
      }
    }
    setSaving(false)
    navigate(`/projects/${pid}`)
  }

  const field = (key, label, props = {}) => (
    <label>
      <span className={REQUIRED.includes(key) ? 'req' : undefined}>{label}</span>
      <input value={form[key]} onChange={set(key)} required={REQUIRED.includes(key)} {...props} />
    </label>
  )

  return (
    <form onSubmit={save} className="card">
      <h1>{id ? 'Edit project' : 'New project'}</h1>
      <p className="muted">Save as a draft first. The project goes to Head Office for approval only when you press Submit on the project page, and only when everything below is complete.</p>
      {error && <p className="error">{error}</p>}

      {!id && (
        <label>
          Create from a won tender
          <select value={form.tender_id} onChange={pickTender}>
            <option value="">No tender - direct work order</option>
            {wonTenders.map((t) => <option key={t.id} value={t.id}>{t.tender_ref} - {t.title}</option>)}
          </select>
        </label>
      )}
      {!id && wonTenders.length === 0 && <p className="muted">There is no won tender waiting for a project right now.</p>}

      <div className="grid2">
        {field('name', 'Project name')}
        <label>
          <span className="req">Scheme</span>
          <select value={form.scheme_id} onChange={set('scheme_id')} required>
            <option value="">Select a scheme</option>
            {schemes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {field('department', 'Department / client')}
        {field('project_value', 'Project value (Rs)', { type: 'number', min: 0, step: 'any' })}
        {field('work_order_no', 'Work order number')}
        {field('work_order_date', 'Work order date', { type: 'date' })}
        {field('start_date', 'Project start date', { type: 'date' })}
        {field('end_date', 'Project end date', { type: 'date' })}
      </div>
      <label>Payment terms<textarea rows={2} value={form.payment_terms} onChange={set('payment_terms')} /></label>

      <h2>Targets per state</h2>
      <table>
        <thead><tr><th>State</th><th>Target (trainees)</th><th /></tr></thead>
        <tbody>
          {targets.map((r, i) => (
            <tr key={i}>
              <td>
                <select value={r.state_id} onChange={editRow(targets, setTargets, i, 'state_id')}>
                  <option value="">Select a state</option>
                  {states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </td>
              <td><input type="number" min="1" value={r.target} onChange={editRow(targets, setTargets, i, 'target')} /></td>
              <td><button type="button" className="secondary" onClick={() => setTargets(targets.filter((_, n) => n !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <button type="button" className="secondary" onClick={() => setTargets([...targets, { state_id: '', target: '' }])}>Add state</button>{' '}
        <span className="muted">Total target: {targets.reduce((a, r) => a + Number(r.target || 0), 0)}</span>
      </p>

      <h2>Billing milestones</h2>
      <p className="muted">Each milestone is a share of the project value. Later, an invoice is expected on its date: Accounts and the AVP are flagged amber after 7 days and red after 15 days if it is not raised, and again at 30 and 90 days if the payment is not received after the invoice.</p>
      <table>
        <thead><tr><th>Milestone</th><th>% of value</th><th>Amount</th><th>Expected invoice date</th><th /></tr></thead>
        <tbody>
          {milestones.map((r, i) => (
            <tr key={i}>
              <td><input value={r.name} placeholder="e.g. Training completion" onChange={editRow(milestones, setMilestones, i, 'name')} /></td>
              <td><input type="number" min="0" max="100" step="any" value={r.percent} onChange={editRow(milestones, setMilestones, i, 'percent')} /></td>
              <td>{formatMoney(milestoneAmount(r.percent, form.project_value))}</td>
              <td><input type="date" value={r.expected_invoice_date} onChange={editRow(milestones, setMilestones, i, 'expected_invoice_date')} /></td>
              <td><button type="button" className="secondary" onClick={() => setMilestones(milestones.filter((_, n) => n !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <button type="button" className="secondary" onClick={() => setMilestones([...milestones, { name: '', percent: '', expected_invoice_date: '' }])}>Add milestone</button>{' '}
        <span className={Math.round(total * 100) === 10000 ? 'muted' : 'error-text'}>Total: {Math.round(total * 100) / 100}% (must be 100% to submit)</span>
      </p>

      <h2>Training partners</h2>
      {partners.length === 0 ? <p className="muted">No training partners yet. Head Office adds them in the training partners module.</p> : (
        <div className="checklist">
          {partners.map((p) => (
            <label key={p.id} className="inline">
              <input
                type="checkbox"
                checked={partnerIds.includes(p.id)}
                onChange={(e) => setPartnerIds(e.target.checked ? [...partnerIds, p.id] : partnerIds.filter((x) => x !== p.id))}
              />
              {p.name}
            </label>
          ))}
        </div>
      )}

      <div className="actions">
        <button type="submit" disabled={saving}>{saving ? 'Saving...' : 'Save draft'}</button>
        <button type="button" className="secondary" onClick={() => navigate(id ? `/projects/${id}` : '/projects')}>Cancel</button>
      </div>
    </form>
  )
}
