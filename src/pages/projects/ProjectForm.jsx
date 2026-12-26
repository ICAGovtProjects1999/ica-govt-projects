import ExcelUpload from './ExcelUpload'
import { norm, toNumber, toYesNo } from '../../lib/excel'
import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { formatMoney } from '../../lib/format'
import { MILESTONES, SPLITS, STAY_TYPES, costPerCandidate, hasResidential, missingItems, payableHours, roleValue, round2, totalHours, trainingDays } from '../../lib/projects'
import { db } from '../../lib/supabase'
import BillingPreview from './BillingPreview'
import DateInput from '../../components/DateInput'

const EMPTY = {
  tender_id: '', name: '', scheme_id: '', department: '', master_target: '', project_value: '', work_order_no: '', work_order_date: '',
  start_date: '', end_date: '', payment_terms: '', stay_type: 'non_residential', hours_per_day: 8,
  tp_id: '', billing_dept_name: '', billing_account_no: '', billing_pan: '', billing_tan: '', billing_gst: '',
}
const NUMERIC = ['master_target', 'project_value', 'hours_per_day']
const BLANK_ROLE = { sector_id: '', version: '', residential_cost_per_candidate: '', trade_id: '', target: '', theory_hours: '', practical_hours: '', ojt_hours: '', ojt_paid: false, rate_per_hour: '', holiday_days: '' }
const num = (v) => Number(v || 0)
const sum = (rows, key = 'target') => rows.reduce((a, r) => a + num(r[key]), 0)

function Progress({ label, total, master }) {
  if (!master) return <span className="muted">{label}: {total}</span>
  const ok = total === master
  return <span className={ok ? 'ok-text' : 'error-text'}>{label}: {total} of {master}{ok ? ' - complete' : total > master ? ` - ${total - master} too many` : ` - ${master - total} still to allocate`}</span>
}

export default function ProjectForm() {
  const { id } = useParams()
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const [form, setForm] = useState(EMPTY)
  const [status, setStatus] = useState('draft')
  const [stateRows, setStateRows] = useState([{ state_id: '', target: '' }])
  const [districtRows, setDistrictRows] = useState([])
  const [splits, setSplits] = useState({ gender: {}, caste: {}, poverty: {}, residential: {} })
  const [jobRoles, setJobRoles] = useState([{ ...BLANK_ROLE }])
  const [tranches, setTranches] = useState([{ name: 'Tranche 1', percent: '', milestone: '', offset_days: '' }])
  const [resTranches, setResTranches] = useState([{ name: 'Residential tranche 1', percent: '', milestone: '', offset_days: '' }])
  const [rates, setRates] = useState([{ category: 'Category 1', location: '', rate_per_day: '' }])
  const [notice, setNotice] = useState(null)
  const [lists, setLists] = useState({ states: [], schemes: [], partners: [], trades: [], districts: [], sectors: [] })
  const [wonTenders, setWonTenders] = useState([])
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    const empty = Promise.resolve({ data: [] })
    Promise.all([
      db.from('states').select('id, name').order('name'),
      db.from('schemes').select('id, name').eq('is_active', true).order('name'),
      db.from('training_partners').select('id, name').eq('is_active', true).order('name'),
      db.from('trades').select('id, name, sector_id, version, residential_cost_per_candidate, theory_hours, practical_hours, ojt_hours').order('name'),
      db.from('districts').select('id, name, state_id, states(name)').order('name'),
      db.from('tenders').select('id, tender_ref, title, department, scheme_id, state_id, project_value, payment_terms').eq('status', 'won'),
      db.from('projects').select('tender_id'),
      id ? db.from('projects').select('*').eq('id', id).maybeSingle() : Promise.resolve({ data: null }),
      id ? db.from('project_states').select('state_id, target').eq('project_id', id) : empty,
      id ? db.from('project_allocations').select('dimension, district_id, category, target').eq('project_id', id) : empty,
      id ? db.from('project_job_roles').select('*').eq('project_id', id) : empty,
      id ? db.from('project_tranches').select('name, percent, seq, component, milestone, offset_days').eq('project_id', id).order('seq') : empty,
      id ? db.from('project_residential_rates').select('category, location, rate_per_day').eq('project_id', id) : empty,
      db.from('sectors').select('id, name').order('name'),
    ]).then(([st, sc, tp, tr, di, wt, used, p, ps, pa, pj, pt, rr, sec]) => {
      if (cancelled) return
      setLists({ states: st.data ?? [], schemes: sc.data ?? [], partners: tp.data ?? [], trades: tr.data ?? [], districts: di.data ?? [], sectors: sec.data ?? [] })
      const taken = new Set((used.data ?? []).map((r) => r.tender_id).filter(Boolean))
      const available = (wt.data ?? []).filter((t) => !taken.has(t.id) || t.id === p.data?.tender_id)
      setWonTenders(available)
      if (p.data) {
        const next = { ...EMPTY }
        for (const k of Object.keys(EMPTY)) next[k] = p.data[k] ?? (k === 'stay_type' ? 'non_residential' : k === 'hours_per_day' ? 8 : '')
        setForm(next)
        setStatus(p.data.status)
        if (ps.data?.length) setStateRows(ps.data.map((r) => ({ state_id: r.state_id, target: r.target ?? '' })))
        setDistrictRows((pa.data ?? []).filter((r) => r.dimension === 'district').map((r) => ({ district_id: r.district_id, target: r.target })))
        const sp = { gender: {}, caste: {}, poverty: {}, residential: {} }
        for (const r of pa.data ?? []) if (sp[r.dimension]) sp[r.dimension][r.category] = r.target
        setSplits(sp)
        if (pj.data?.length) setJobRoles(pj.data.map((r) => ({ ...BLANK_ROLE, ...r })))
        const trRows = (c) => (pt.data ?? []).filter((r) => (r.component ?? 'training') === c).map((r) => ({ name: r.name, percent: r.percent, milestone: r.milestone ?? '', offset_days: r.offset_days ?? 0 }))
        if (trRows('training').length) setTranches(trRows('training'))
        if (trRows('residential').length) setResTranches(trRows('residential'))
        if (rr.data?.length) setRates(rr.data.map((r) => ({ category: r.category, location: r.location, rate_per_day: r.rate_per_day })))
      } else if (params.get('tender')) {
        const t = available.find((x) => x.id === params.get('tender'))
        if (t) fillFromTender(t)
      }
      const err = [st, sc, tp, tr, di, wt, used, p, ps, pa, pj, pt, rr].find((r) => r.error)
      if (err) setError(err.error.message)
    })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const master = num(form.master_target)
  const withRes = hasResidential(form)
  const computedValue = useMemo(() => jobRoles.reduce((a, r) => a + roleValue(r), 0), [jobRoles])
  const tradeName = (r) => lists.trades.find((t) => t.id === r.trade_id)?.name ?? 'Job role'

  if (!db) return <p className="notice">Connect Supabase to create projects.</p>

  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }))

  function fillFromTender(t) {
    setForm((f) => ({
      ...f, tender_id: t.id, name: t.title ?? '', scheme_id: t.scheme_id ?? '', department: t.department ?? '',
      project_value: t.project_value ?? '', payment_terms: t.payment_terms ?? '',
    }))
    if (t.state_id) setStateRows([{ state_id: t.state_id, target: '' }])
  }
  function pickTender(e) {
    const tid = e.target.value
    if (!tid) { setForm((f) => ({ ...f, tender_id: '' })); return }
    fillFromTender(wonTenders.find((x) => x.id === tid))
  }


  // ---- Excel upload: each handler checks every row and loads nothing unless all rows are valid.
  function numberOrError(v, label, row, errors) {
    const n = toNumber(v)
    if (n === null || Number.isNaN(n)) { errors.push(`Row ${row}: ${label} must be a number, zero or more`); return 0 }
    return n
  }
  function loadStates(rows) {
    const errors = []
    const out = rows.map((r) => {
      const st = lists.states.find((x) => norm(x.name) === norm(r.state))
      if (!st) errors.push(`Row ${r.__row}: state "${r.state ?? ''}" is not in Master data`)
      return { state_id: st?.id ?? '', target: String(numberOrError(r.target, 'Target', r.__row, errors)) }
    })
    if (new Set(out.map((r) => r.state_id)).size !== out.length && !errors.length) errors.push('A state appears more than once in the file')
    if (!errors.length) setStateRows(out)
    return errors
  }
  function loadDistricts(rows) {
    const errors = []
    const out = rows.map((r) => {
      const matches = lists.districts.filter((x) => norm(x.name) === norm(r.district) && (!r.state || norm(x.states?.name) === norm(r.state)))
      if (matches.length === 0) errors.push(`Row ${r.__row}: district "${r.district ?? ''}"${r.state ? ` in ${r.state}` : ''} is not in Master data`)
      else if (matches.length > 1) errors.push(`Row ${r.__row}: "${r.district}" exists in more than one state. Fill the State column`)
      return { district_id: matches.length === 1 ? matches[0].id : '', target: String(numberOrError(r.target, 'Target', r.__row, errors)) }
    })
    if (!errors.length) setDistrictRows(out)
    return errors
  }
  function loadJobRoles(rows) {
    const errors = []
    const out = rows.map((r) => {
      const matches = lists.trades.filter((t) => norm(t.name) === norm(r['job role']) && (!r.sector || norm(lists.sectors.find((x) => x.id === t.sector_id)?.name) === norm(r.sector)))
      if (matches.length === 0) errors.push(`Row ${r.__row}: job role "${r['job role'] ?? ''}"${r.sector ? ` in sector ${r.sector}` : ''} is not in Master data`)
      else if (matches.length > 1) errors.push(`Row ${r.__row}: "${r['job role']}" exists in more than one sector. Fill the Sector column`)
      const t = matches.length === 1 ? matches[0] : null
      const hrs = (col, std) => (r[col] === '' || r[col] == null ? (Number(std) > 0 ? String(std) : '') : String(numberOrError(r[col], col, r.__row, errors)))
      return {
        ...BLANK_ROLE,
        sector_id: t?.sector_id ?? '', trade_id: t?.id ?? '',
        version: r.version ? String(r.version) : (t?.version ?? ''),
        target: String(numberOrError(r.target, 'Target', r.__row, errors)),
        theory_hours: hrs('theory hours', t?.theory_hours), practical_hours: hrs('practical hours', t?.practical_hours), ojt_hours: hrs('ojt hours', t?.ojt_hours),
        ojt_paid: toYesNo(r['ojt paid']),
        rate_per_hour: r['rate per hour'] === '' || r['rate per hour'] == null ? '' : String(numberOrError(r['rate per hour'], 'Rate per hour', r.__row, errors)),
        residential_cost_per_candidate: r['residential cost'] === '' || r['residential cost'] == null ? (Number(t?.residential_cost_per_candidate) > 0 ? String(t.residential_cost_per_candidate) : '') : String(numberOrError(r['residential cost'], 'Residential cost', r.__row, errors)),
        holiday_days: r.holidays === '' || r.holidays == null ? '' : String(numberOrError(r.holidays, 'Holidays', r.__row, errors)),
      }
    })
    if (!errors.length) setJobRoles(out)
    return errors
  }

  const editRow = (list, setList, i, key) => (e) => {
    const value = e.target.type === 'checkbox' ? e.target.checked : e.target.value
    setList(list.map((r, n) => (n === i ? { ...r, [key]: value } : r)))
  }
  // A split can never go above the master target: a value that would push the total over is cut down to what is left.
  function capped(value, others) {
    if (value === '') return ''
    if (master <= 0) { setNotice('Enter the master target first.'); return '' }
    const room = master - others
    if (num(value) > room) { setNotice(`Not allowed: this total cannot be more than the master target (${master}). Only ${Math.max(room, 0)} is left to allocate here.`); return String(Math.max(room, 0)) }
    setNotice(null)
    return value
  }
  const setSplit = (dim, cat) => (e) => setSplits((s) => {
    const others = sum(Object.entries(s[dim]).filter(([c]) => c !== cat).map(([, target]) => ({ target })))
    return { ...s, [dim]: { ...s[dim], [cat]: capped(e.target.value, others) } }
  })
  const editCapped = (list, setList, i, key = 'target') => (e) => {
    const others = sum(list.filter((_, n) => n !== i).filter((r) => (list === jobRoles ? r.trade_id : list === stateRows ? r.state_id : r.district_id)))
    const value = capped(e.target.value, others)
    setList(list.map((r, n) => (n === i ? { ...r, [key]: value } : r)))
  }
  // The master target can be retyped freely, but while a split is larger than it the project cannot be saved.
  const splitTotals = [
    ['State-wise', sum(stateRows.filter((r) => r.state_id))], ['Job role', sum(jobRoles.filter((r) => r.trade_id))],
    ['District-wise', sum(districtRows.filter((r) => r.district_id))],
    ...SPLITS.filter((sp) => !sp.onlyBoth || form.stay_type === 'both').map((sp) => [sp.label, sum(Object.values(splits[sp.key]).map((target) => ({ target })))]),
  ]
  const overMaster = master > 0 ? splitTotals.filter(([, t]) => t > master) : []
  const setMaster = (e) => setForm((f) => ({ ...f, master_target: e.target.value }))

  // Tranche percentages in a set can never add up to more than 100.
  const editPercent = (rows, setRows, i) => (e) => {
    const others = sum(rows.filter((_, n) => n !== i), 'percent')
    let value = e.target.value
    if (value !== '' && num(value) + others > 100) {
      value = String(round2(Math.max(100 - others, 0)))
      setNotice(`Not allowed: payment tranches cannot add up to more than 100%. Only ${value}% is left.`)
    } else setNotice(null)
    setRows(rows.map((r, n) => (n === i ? { ...r, percent: value } : r)))
  }

  // The same completeness check the database makes when the AVP submits.
  const allocations = [
    ...districtRows.filter((r) => r.district_id).map((r) => ({ dimension: 'district', target: r.target })),
    ...SPLITS.flatMap((sp) => Object.values(splits[sp.key]).map((t) => ({ dimension: sp.key, target: t }))),
  ]
  const tranchePct = round2(sum(tranches, 'percent'))
  const resPct = round2(sum(resTranches, 'percent'))
  const gaps = missingItems(
    { ...form },
    {
      states: stateRows.filter((r) => r.state_id), jobRoles: jobRoles.filter((r) => r.trade_id), allocations,
      rates: withRes ? rates.filter((r) => r.location) : [],
      tranches: [...tranches.filter((t) => t.name || t.percent).map((t) => ({ ...t, component: 'training' })), ...(withRes ? resTranches.filter((t) => t.name || t.percent).map((t) => ({ ...t, component: 'residential' })) : [])],
    },
  )

  async function save(e) {
    e.preventDefault()
    setError(null)
    if (overMaster.length) { setError(`Not allowed: ${overMaster.map(([l, t]) => `${l} total ${t}`).join(', ')} is more than the master target (${master}). Reduce it first.`); return }
    if (form.start_date && form.end_date && form.end_date < form.start_date) { setError('End date cannot be before the start date'); return }
    const sr = stateRows.filter((r) => r.state_id)
    if (new Set(sr.map((r) => r.state_id)).size !== sr.length) { setError('A state is listed twice'); return }
    const dr = districtRows.filter((r) => r.district_id)
    if (new Set(dr.map((r) => r.district_id)).size !== dr.length) { setError('A district is listed twice'); return }
    const jr = jobRoles.filter((r) => r.trade_id)
    if (new Set(jr.map((r) => r.trade_id)).size !== jr.length) { setError('A job role is listed twice'); return }
    const tr = [
      ...tranches.filter((t) => t.name || t.percent).map((t) => ({ ...t, component: 'training' })),
      ...(withRes ? resTranches.filter((t) => t.name || t.percent).map((t) => ({ ...t, component: 'residential' })) : []),
    ]
    if (tr.some((t) => !t.name || !(num(t.percent) > 0 && num(t.percent) <= 100))) { setError('Each tranche needs a name and a percentage between 1 and 100'); return }
    if (tranchePct > 100 || (withRes && resPct > 100)) { setError('Payment tranches add up to more than 100 percent'); return }
    setSaving(true)
    const payload = {}
    for (const [k, v] of Object.entries(form)) payload[k] = v === '' ? null : NUMERIC.includes(k) ? Number(v) : v
    if (withRes && rates.some((r) => r.location && !(num(r.rate_per_day) > 0))) { setSaving(false); setError('Give a rate per day for every residential location'); return }
    if (payload.project_value === null && computedValue > 0) payload.project_value = computedValue
    const res = id
      ? await db.from('projects').update(payload).eq('id', id).select('id').single()
      : await db.from('projects').insert(payload).select('id').single()
    if (res.error) {
      setSaving(false)
      setError(res.error.code === '23505' ? 'A project already exists for this tender.' : res.error.message)
      return
    }
    const pid = res.data.id
    const alloc = [
      ...dr.map((r) => ({ project_id: pid, dimension: 'district', district_id: r.district_id, target: num(r.target) })),
      ...SPLITS.flatMap((sp) => Object.entries(splits[sp.key]).filter(([, v]) => v !== '' && v !== undefined)
        .map(([cat, v]) => ({ project_id: pid, dimension: sp.key, category: cat, target: num(v) }))),
    ]
    const steps = [
      ['project_states', sr.map((r) => ({ project_id: pid, state_id: r.state_id, target: num(r.target) }))],
      ['project_allocations', alloc],
      ['project_job_roles', jr.map((r) => ({
        project_id: pid, trade_id: r.trade_id, target: num(r.target), theory_hours: num(r.theory_hours), practical_hours: num(r.practical_hours),
        version: (r.version || '').trim() || null, residential_cost_per_candidate: num(r.residential_cost_per_candidate), ojt_hours: num(r.ojt_hours), ojt_paid: Boolean(r.ojt_paid), rate_per_hour: num(r.rate_per_hour), holiday_days: num(r.holiday_days),
      }))],
      ['project_tranches', tr.map((t, i) => ({ project_id: pid, seq: i + 1, name: t.name, percent: num(t.percent), component: t.component, milestone: t.milestone || null, offset_days: t.milestone ? num(t.offset_days) : 0 }))],
      ['project_residential_rates', withRes ? rates.filter((r) => r.location).map((r) => ({ project_id: pid, category: r.category || 'Category 1', location: r.location.trim(), rate_per_day: num(r.rate_per_day) })) : []],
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

  const field = (key, label, props = {}, required = false) => (
    <label>
      <span className={required ? 'req' : undefined}>{label}</span>
      {props.type === 'date' ? <DateInput value={form[key]} onChange={set(key)} required={required} /> : <input value={form[key]} onChange={set(key)} required={required} {...props} />}
    </label>
  )
  const afterApproval = id && status !== 'draft'
  
  return (
    <form onSubmit={save} className="card">
      <h1>{id ? 'Edit project' : 'New project'}</h1>
      {afterApproval ? (
        <p className="notice">This approved project is on hold while you prepare changes. Save your changes here, then press Submit changes on the project page. Head - Govt Projects must approve them before the project resumes. Batches, attendance and training carry on meanwhile.</p>
      ) : (
        <p className="muted">Save as a draft first. The project goes to Head - Govt Projects for approval only when you press Submit on the project page, and only when everything below is complete.</p>
      )}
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

      <h2>Project type</h2>
      <div className="tabs">
        {Object.entries(STAY_TYPES).map(([k, v]) => (
          <button type="button" key={k} className={form.stay_type === k ? 'tab active' : 'tab'} onClick={() => setForm((f) => ({ ...f, stay_type: k }))}>{v.label}</button>
        ))}
      </div>
      <p className="muted">{STAY_TYPES[form.stay_type].note}</p>

      <h2>Work order</h2>
      <div className="grid2">
        {field('name', 'Project name', {}, true)}
        <label>
          <span className="req">Scheme</span>
          <select value={form.scheme_id} onChange={set('scheme_id')} required>
            <option value="">Select a scheme</option>
            {lists.schemes.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {field('department', 'Department / client')}
        {field('work_order_no', 'Work order number')}
        {field('work_order_date', 'Work order date', { type: 'date' })}
        {field('start_date', 'Project start date', { type: 'date' })}
        {field('end_date', 'Project end date', { type: 'date' })}
        <label>
          <span>Master target (total candidates in the work order)</span>
          <input type="number" min="1" step="1" value={form.master_target} onChange={setMaster} />
        </label>
        {field('hours_per_day', 'Training hours per day', { type: 'number', min: 1, step: 'any' })}
        {field('project_value', 'Project value (Rs)', { type: 'number', min: 0, step: 'any', placeholder: computedValue > 0 ? `worked out from job roles: ${Math.round(computedValue)}` : '' })}
      </div>
      {computedValue > 0 && <p className="muted">Training value worked out from the job roles below (target x cost per candidate): {formatMoney(computedValue)}. If you leave the project value empty, this figure is used.</p>}
      <h2>Billing details of the department</h2>
      <p className="muted">Sent to the Accounts team with every billing request. Needed before the first invoice can be sent to Accounts; you can add them later.</p>
      <div className="grid2">
        {field('billing_dept_name', 'Department name (as on invoice)')}
        {field('billing_account_no', 'Account number')}
        {field('billing_pan', 'PAN')}
        {field('billing_tan', 'TAN')}
        {field('billing_gst', 'GST number')}
      </div>
      <label>Payment terms<textarea rows={2} value={form.payment_terms} onChange={set('payment_terms')} /></label>

      <h2>Allocation of the master target</h2>
      <p className="muted">The work order gives one master target, for example 5,000 candidates. Split it state-wise and job-role-wise (both required). District, gender, caste category and BPL / APL splits are optional, but each split you use must add up to the master target.</p>
      {master <= 0 && <p className="error-text">Enter the master target above first.</p>}
      {notice && <p className="error">{notice}</p>}
      {overMaster.length > 0 && <p className="error">The master target is {master}, but {overMaster.map(([l, t]) => `${l} is ${t}`).join(' and ')}. A split cannot be more than the master target. Reduce it before saving.</p>}

      <h3>State-wise</h3>
      <ExcelUpload fileName="State_targets_template.xlsx" headers={['State', 'Target']} example={[[lists.states[0]?.name ?? 'Gujarat', 100]]} allowed={{ title: 'States', values: lists.states.map((x) => x.name) }} onRows={loadStates} />
      <table>
        <thead><tr><th>State</th><th>Target</th><th /></tr></thead>
        <tbody>
          {stateRows.map((r, i) => (
            <tr key={i}>
              <td>
                <select value={r.state_id} onChange={editRow(stateRows, setStateRows, i, 'state_id')}>
                  <option value="">Select a state</option>
                  {lists.states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </td>
              <td><input type="number" min="0" value={r.target} onChange={editCapped(stateRows, setStateRows, i)} /></td>
              <td><button type="button" className="secondary" onClick={() => setStateRows(stateRows.filter((_, n) => n !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <button type="button" className="secondary" onClick={() => setStateRows([...stateRows, { state_id: '', target: '' }])}>Add state</button>{' '}
        <Progress label="State-wise total" total={sum(stateRows.filter((r) => r.state_id))} master={master} />
      </p>

      <h3>District-wise (optional)</h3>
      <ExcelUpload fileName="District_targets_template.xlsx" headers={['District', 'State', 'Target']} example={[[lists.districts[0]?.name ?? 'Ahmedabad', lists.districts[0]?.states?.name ?? 'Gujarat', 50]]} allowed={{ title: 'District (State)', values: lists.districts.map((d) => `${d.name} (${d.states?.name})`) }} onRows={loadDistricts} disabled={lists.districts.length === 0} />
      {lists.districts.length === 0 && <p className="muted">No districts in master data yet. Head - Govt Projects adds them under Master data.</p>}
      {districtRows.length > 0 && (
        <table>
          <thead><tr><th>District</th><th>Target</th><th /></tr></thead>
          <tbody>
            {districtRows.map((r, i) => (
              <tr key={i}>
                <td>
                  <select value={r.district_id} onChange={editRow(districtRows, setDistrictRows, i, 'district_id')}>
                    <option value="">Select a district</option>
                    {lists.districts.map((d) => <option key={d.id} value={d.id}>{d.name} ({d.states?.name})</option>)}
                  </select>
                </td>
                <td><input type="number" min="0" value={r.target} onChange={editCapped(districtRows, setDistrictRows, i)} /></td>
                <td><button type="button" className="secondary" onClick={() => setDistrictRows(districtRows.filter((_, n) => n !== i))}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p>
        <button type="button" className="secondary" disabled={lists.districts.length === 0} onClick={() => setDistrictRows([...districtRows, { district_id: '', target: '' }])}>Add district</button>{' '}
        {districtRows.length > 0 && <Progress label="District-wise total" total={sum(districtRows.filter((r) => r.district_id))} master={master} />}
      </p>

      {SPLITS.filter((sp) => !sp.onlyBoth || form.stay_type === 'both').map((sp) => (
        <div key={sp.key}>
          <h3>{sp.label} (optional)</h3>
          <div className="checklist">
            {sp.categories.map((cat) => (
              <label key={cat} className="inline">
                {cat}{' '}
                <input type="number" min="0" style={{ width: 100 }} value={splits[sp.key][cat] ?? ''} onChange={setSplit(sp.key, cat)} />
              </label>
            ))}
          </div>
          {sum(Object.values(splits[sp.key]).map((target) => ({ target }))) > 0 && (
            <p><Progress label={`${sp.label} total`} total={sum(Object.values(splits[sp.key]).map((target) => ({ target })))} master={master} /></p>
          )}
        </div>
      ))}

      <h2>Job roles and training hours</h2>
      <ExcelUpload fileName="Job_roles_template.xlsx" headers={['Sector', 'Job role', 'Version', 'Target', 'Theory hours', 'Practical hours', 'OJT hours', 'OJT paid', 'Rate per hour', 'Residential cost', 'Holidays']}
        example={[[lists.sectors.find((x) => x.id === lists.trades[0]?.sector_id)?.name ?? '', lists.trades[0]?.name ?? 'Tailor', lists.trades[0]?.version ?? '', 100, '', '', '', 'No', 30, '', 0]]}
        allowed={{ title: 'Sector / Job role', values: lists.trades.map((t) => `${lists.sectors.find((x) => x.id === t.sector_id)?.name ?? ''} / ${t.name}`) }} onRows={loadJobRoles} />
      <p className="muted">Job role and trade mean the same. Pick the sector first, then the job role and its version. Each job role has its own training hours; choosing a job role fills the standard hours from Master data, and you can change them for this project. Tick "OJT paid" only when the scheme pays for on-the-job training. Cost per candidate = payable hours x rate per hour. The job role targets must add up to the master target.</p>
      {lists.trades.length === 0 && <p className="muted">No job roles in master data yet. Head - Govt Projects adds them under Master data.</p>}
      <table>
        <thead>
          <tr><th>Sector</th><th>Job role</th><th>Version</th><th>Target</th><th>Theory hrs</th><th>Practical hrs</th><th>OJT hrs</th><th>OJT paid</th><th>Rate / hour (Rs)</th><th>Payable hrs</th><th>Cost per candidate</th>{withRes && <><th>Residential cost / candidate (Rs)</th><th>Holidays (days)</th><th>Training days</th></>}<th /></tr>
        </thead>
        <tbody>
          {jobRoles.map((r, i) => (
            <tr key={i}>
              <td>
                <select value={r.sector_id || lists.trades.find((x) => x.id === r.trade_id)?.sector_id || ''} onChange={(e) => setJobRoles(jobRoles.map((row, n) => (n === i ? { ...row, sector_id: e.target.value, trade_id: '', version: '' } : row)))}>
                  <option value="">Select sector</option>
                  {lists.sectors.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </td>
              <td>
                <select value={r.trade_id} onChange={(e) => {
                  const t = lists.trades.find((x) => x.id === e.target.value)
                  const hrs = (v) => (Number(v) > 0 ? v : '')
                  setJobRoles(jobRoles.map((row, n) => (n === i ? { ...row, trade_id: e.target.value, ...(t ? { sector_id: t.sector_id || row.sector_id, version: t.version || '', residential_cost_per_candidate: Number(t.residential_cost_per_candidate) > 0 ? t.residential_cost_per_candidate : '', theory_hours: hrs(t.theory_hours), practical_hours: hrs(t.practical_hours), ojt_hours: hrs(t.ojt_hours) } : {}) } : row)))
                }}>
                  <option value="">Select</option>
                  {lists.trades
                    .filter((t) => { const sec = r.sector_id || lists.trades.find((x) => x.id === r.trade_id)?.sector_id; return !sec || t.sector_id === sec })
                    .map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </td>
              <td><input value={r.version || ''} onChange={editRow(jobRoles, setJobRoles, i, 'version')} style={{ width: 70 }} placeholder="e.g. 1.0" /></td>
              <td><input type="number" min="0" value={r.target} onChange={editCapped(jobRoles, setJobRoles, i)} style={{ width: 80 }} /></td>
              <td><input type="number" min="0" step="any" value={r.theory_hours} onChange={editRow(jobRoles, setJobRoles, i, 'theory_hours')} style={{ width: 80 }} /></td>
              <td><input type="number" min="0" step="any" value={r.practical_hours} onChange={editRow(jobRoles, setJobRoles, i, 'practical_hours')} style={{ width: 80 }} /></td>
              <td><input type="number" min="0" step="any" value={r.ojt_hours} onChange={editRow(jobRoles, setJobRoles, i, 'ojt_hours')} style={{ width: 80 }} /></td>
              <td><input type="checkbox" checked={Boolean(r.ojt_paid)} onChange={editRow(jobRoles, setJobRoles, i, 'ojt_paid')} /></td>
              <td><input type="number" min="0" step="any" value={r.rate_per_hour} onChange={editRow(jobRoles, setJobRoles, i, 'rate_per_hour')} style={{ width: 90 }} /></td>
              <td>{payableHours(r)}</td>
              <td>{formatMoney(costPerCandidate(r))}</td>
              {withRes && (
                <>
                  <td><input type="number" min="0" step="any" value={r.residential_cost_per_candidate ?? ''} onChange={editRow(jobRoles, setJobRoles, i, 'residential_cost_per_candidate')} style={{ width: 100 }} placeholder="from master" /></td>
                  <td><input type="number" min="0" value={r.holiday_days} onChange={editRow(jobRoles, setJobRoles, i, 'holiday_days')} style={{ width: 70 }} /></td>
                  <td title={`${totalHours(r)} hours / ${form.hours_per_day || 8} per day, rounded up, plus holidays`}>{trainingDays(r, form.hours_per_day)}</td>
                </>
              )}
              <td><button type="button" className="secondary" onClick={() => setJobRoles(jobRoles.filter((_, n) => n !== i))}>Remove</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <button type="button" className="secondary" onClick={() => setJobRoles([...jobRoles, { ...BLANK_ROLE }])}>Add job role</button>{' '}
        <Progress label="Job role total" total={sum(jobRoles.filter((r) => r.trade_id))} master={master} />
      </p>

      {withRes && (
        <>
          <h2>Residential rate per day (only for job roles without a fixed residential cost)</h2>
          <p className="muted">A job role with a residential cost per candidate above uses that fixed amount and needs no rate per day. For the other job roles: training days for residential = total hours (theory + practical + OJT) divided by the training hours per day, rounded up, plus the holidays you enter against each job role above. Give the residential rate per candidate per day for each location or category; a training centre uses the rate of its location. Residential cost per candidate = training days x rate per day.</p>
          <table>
            <thead><tr><th>Category</th><th>Location (city / town)</th><th>Rate per candidate per day (Rs)</th><th /></tr></thead>
            <tbody>
              {rates.map((r, i) => (
                <tr key={i}>
                  <td><input value={r.category} placeholder="Category 1" onChange={editRow(rates, setRates, i, 'category')} /></td>
                  <td><input value={r.location} placeholder="e.g. Ahmedabad" onChange={editRow(rates, setRates, i, 'location')} /></td>
                  <td><input type="number" min="0" step="any" value={r.rate_per_day} onChange={editRow(rates, setRates, i, 'rate_per_day')} /></td>
                  <td><button type="button" className="secondary" onClick={() => setRates(rates.filter((_, n) => n !== i))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p><button type="button" className="secondary" onClick={() => setRates([...rates, { category: `Category ${rates.length + 1}`, location: '', rate_per_day: '' }])}>Add location rate</button></p>
        </>
      )}

      <h2>Payment tranches and milestones</h2>
      <p className="muted">Batch billing = candidates in the batch x cost per candidate. It is paid in tranches, each a percentage of the batch billing, for example Tranche 1 at 30%. Add as many as the work order has; each set must add up to 100%. Tick "Payment milestone" on a tranche, choose the event that makes it due (batch start date, batch end date, certification date, placement submission date or handholding submission date; the same choices for training and residential) and how many days after that event, for example batch start date + 10 days. When the training centre records that date for a batch, the due date is worked out for that batch and the tranche is raised in Billing. Later, Accounts and the AVP are flagged amber after 7 days and red after 15 days if an invoice is not raised, and again at 30 and 90 days if the payment is not received.</p>
      {[
        { title: 'Training payment tranches', rows: tranches, set: setTranches, pct: tranchePct, label: 'Tranche', show: true },
        { title: 'Residential payment tranches', rows: resTranches, set: setResTranches, pct: resPct, label: 'Residential tranche', show: withRes },
      ].filter((g) => g.show).map((g) => (
        <div key={g.title}>
          <h3>{g.title}</h3>
          <table>
            <thead><tr><th>Tranche</th><th>% of batch billing</th><th>Payment milestone</th><th>Due after event</th><th>Days after the event</th><th /></tr></thead>
            <tbody>
              {g.rows.map((t, i) => (
                <tr key={i}>
                  <td><input value={t.name} placeholder={`${g.label} ${i + 1}`} onChange={editRow(g.rows, g.set, i, 'name')} /></td>
                  <td><input type="number" min="0" max="100" step="any" value={t.percent} onChange={editPercent(g.rows, g.set, i)} /></td>
                  <td><input type="checkbox" checked={t.milestone !== ''} aria-label="Payment milestone" onChange={(e) => g.set(g.rows.map((r, n) => (n === i ? { ...r, milestone: e.target.checked ? 'Batch start date' : '', offset_days: '' } : r)))} /></td>
                  <td>{t.milestone !== '' && <select value={t.milestone} onChange={editRow(g.rows, g.set, i, 'milestone')}>
                      {[...MILESTONES, ...(MILESTONES.includes(t.milestone) ? [] : [t.milestone])].map((m) => <option key={m} value={m}>{m}</option>)}
                    </select>}</td>
                  <td>{t.milestone !== '' && <input type="number" min="0" style={{ width: 80 }} value={t.offset_days} onChange={editRow(g.rows, g.set, i, 'offset_days')} />}</td>
                  <td><button type="button" className="secondary" onClick={() => g.set(g.rows.filter((_, n) => n !== i))}>Remove</button></td>
                </tr>
              ))}
            </tbody>
          </table>
          <p>
            <button type="button" className="secondary" onClick={() => g.set([...g.rows, { name: `${g.label} ${g.rows.length + 1}`, percent: '', milestone: '', offset_days: '' }])}>Add tranche</button>{' '}
            <span className={g.pct === 100 ? 'ok-text' : 'error-text'}>Total: {g.pct}% (must be 100% to submit)</span>
          </p>
        </div>
      ))}
      <h3>Billing worked out</h3>
      <BillingPreview project={form} jobRoles={jobRoles.filter((r) => r.trade_id)} tranches={tranches} nameOf={tradeName} rates={withRes ? rates.filter((r) => r.location && num(r.rate_per_day) > 0) : []} residentialTranches={resTranches} />

      <h2>Training partner (ICA entity)</h2>
      <p className="muted">The one ICA entity that runs this project and raises its invoices. Its address, PAN, GST and bank details come from the training partner master.</p>
      <label><span className="req">ICA entity</span>
        <select value={form.tp_id} onChange={(e) => setForm((f) => ({ ...f, tp_id: e.target.value }))}>
          <option value="">Select</option>
          {lists.partners.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </label>

      {gaps.length > 0 && (
        <div className="card flagbox">
          <strong>{status === 'draft' ? 'Still needed before you can submit' : 'Not complete'}</strong>
          <ul>{gaps.map((g) => <li key={g}>{g}</li>)}</ul>
        </div>
      )}

      <div className="actions">
        <button type="submit" disabled={saving}>{saving ? 'Saving...' : afterApproval ? 'Save changes' : 'Save draft'}</button>
        <button type="button" className="secondary" onClick={() => navigate(id ? `/projects/${id}` : '/projects')}>Cancel</button>
      </div>
    </form>
  )
}
