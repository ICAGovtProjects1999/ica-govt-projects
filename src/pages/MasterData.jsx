import { useEffect, useState } from 'react'
import { useAuth } from '../auth/context'
import { db } from '../lib/supabase'
import BanksPanel from './BanksPanel'

const LISTS = [
  { key: 'states', label: 'States', table: 'states', noun: 'state', query: () => db.from('states').select('id, code, name, is_pilot, zone_id, zones(name)').order('name') },
  { key: 'zones', label: 'Zones', table: 'zones', noun: 'zone', query: () => db.from('zones').select('id, code, name').order('name') },
  { key: 'sectors', label: 'Sectors', table: 'sectors', noun: 'sector', query: () => db.from('sectors').select('id, code, name').order('name') },
  { key: 'trades', label: 'Job roles (trades)', table: 'trades', noun: 'job role', query: () => db.from('trades').select('id, code, name, version, sector_id, sectors(name), residential_cost_per_candidate, theory_hours, practical_hours, ojt_hours').order('name') },
  { key: 'districts', label: 'Districts', table: 'districts', noun: 'district', query: () => db.from('districts').select('id, code, name, state_id, states(name)').order('name') },
  { key: 'schemes', label: 'Schemes', table: 'schemes', noun: 'scheme', query: () => db.from('schemes').select('id, code, name, is_active').order('name') },
]

const HOURS = { theory_hours: 'Theory hours', practical_hours: 'Practical hours', ojt_hours: 'OJT hours' }

export default function MasterData() {
  const { isAdmin } = useAuth()
  const [active, setActive] = useState('states')
  const [reload, setReload] = useState(0)
  const [newName, setNewName] = useState('')
  const [newCode, setNewCode] = useState('')
  const [newState, setNewState] = useState('')
  const [newZone, setNewZone] = useState('')
  const [sectorList, setSectorList] = useState([])
  const [newSector, setNewSector] = useState('')
  const [newVersion, setNewVersion] = useState('')
  const [newResCost, setNewResCost] = useState('')
  const [newHours, setNewHours] = useState({ theory_hours: '', practical_hours: '', ojt_hours: '' })
  const [stateList, setStateList] = useState([])
  const [zoneList, setZoneList] = useState([])
  const [formError, setFormError] = useState(null)
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))
  const [editId, setEditId] = useState(null)
  const [draft, setDraft] = useState({})

  const list = LISTS.find((l) => l.key === active) ?? LISTS[0]

  useEffect(() => {
    if (!db || active === 'banks') return undefined
    let cancelled = false
    list.query().then(({ data, error: err }) => {
      if (cancelled) return
      setRows(data ?? [])
      setError(err ? err.message : null)
      setLoading(false)
    })
    return () => { cancelled = true }
  }, [active, reload]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!db) return
    db.from('states').select('id, name').order('name').then(({ data }) => setStateList(data ?? []))
    db.from('zones').select('id, name').order('name').then(({ data }) => setZoneList(data ?? []))
    db.from('sectors').select('id, name').order('name').then(({ data }) => setSectorList(data ?? []))
  }, [reload])

  if (!db) return <p className="notice">Connect Supabase to view master data.</p>

  const makeCode = () => (newCode || newName).toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 30)

  async function add(e) {
    e.preventDefault()
    setFormError(null)
    const code = makeCode()
    if (!code) { setFormError('Give it a name'); return }
    const row = { code, name: newName.trim() }
    if (active === 'districts') {
      if (!newState) { setFormError('Choose the state'); return }
      row.state_id = newState
    }
    if (active === 'states') row.zone_id = newZone || null
    if (active === 'schemes') row.is_active = true
    if (active === 'trades') {
      for (const k of Object.keys(newHours)) row[k] = Number(newHours[k] || 0)
      row.sector_id = newSector || null
      row.version = newVersion.trim() || null
      row.residential_cost_per_candidate = Number(newResCost || 0)
    }
    const { error: err } = await db.from(list.table).insert(row)
    if (err) setFormError(err.code === '23505' ? 'This code already exists. Change the short code.' : err.message)
    else { setNewName(''); setNewCode(''); setNewState(''); setNewZone(''); setNewHours({ theory_hours: '', practical_hours: '', ojt_hours: '' }); setNewSector(''); setNewVersion(''); setNewResCost(''); setReload((n) => n + 1) }
  }

  function startEdit(r) {
    setFormError(null)
    setEditId(r.id)
    setDraft({ name: r.name, sector_id: r.sector_id ?? '', version: r.version ?? '', residential_cost_per_candidate: r.residential_cost_per_candidate ?? 0, theory_hours: r.theory_hours ?? 0, practical_hours: r.practical_hours ?? 0, ojt_hours: r.ojt_hours ?? 0, zone_id: r.zone_id ?? '', is_pilot: Boolean(r.is_pilot), state_id: r.state_id ?? '' })
  }

  async function saveEdit(r) {
    setFormError(null)
    if (!draft.name?.trim()) { setFormError('The name cannot be empty'); return }
    const patch = { name: draft.name.trim() }
    if (active === 'states') { patch.zone_id = draft.zone_id || null; patch.is_pilot = draft.is_pilot }
    if (active === 'districts') patch.state_id = draft.state_id
    if (active === 'trades') { patch.sector_id = draft.sector_id || null; patch.version = draft.version?.trim() || null; patch.residential_cost_per_candidate = Number(draft.residential_cost_per_candidate || 0) }
    if (active === 'trades') for (const k of ['theory_hours', 'practical_hours', 'ojt_hours']) patch[k] = Number(draft[k] || 0)
    const { error: err } = await db.from(list.table).update(patch).eq('id', r.id)
    if (err) setFormError(err.message)
    else { setEditId(null); setReload((n) => n + 1) }
  }

  async function remove(r) {
    setFormError(null)
    if (!window.confirm(`Delete the ${list.noun} "${r.name}"? This cannot be undone.`)) return
    const { error: err } = await db.from(list.table).delete().eq('id', r.id)
    if (err) setFormError(err.code === '23503' ? `"${r.name}" is already in use, so it cannot be deleted. ${active === 'schemes' ? 'Deactivate it instead.' : 'Rename it instead.'}` : err.message)
    else setReload((n) => n + 1)
  }

  async function toggleScheme(r) {
    const { error: err } = await db.from('schemes').update({ is_active: !r.is_active }).eq('id', r.id)
    if (err) setFormError(err.message)
    else setReload((n) => n + 1)
  }

  return (
    <div>
      <h1>Master data</h1>
      <div className="tabs">
        {LISTS.map((l) => (
          <button
            type="button"
            key={l.key}
            className={l.key === active ? 'tab active' : 'tab'}
            onClick={() => { setLoading(true); setFormError(null); setEditId(null); setActive(l.key) }}
          >
            {l.label}
          </button>
        ))}
        <button type="button" className={active === 'banks' ? 'tab active' : 'tab'} onClick={() => { setFormError(null); setEditId(null); setActive('banks') }}>Banks</button>
      </div>
      {active === 'banks' ? <BanksPanel /> : (<>
      {error && <p className="error">{error}</p>}
      {isAdmin && (
        <form onSubmit={add} className="card">
          <strong>Add a {list.noun}</strong>
          <div className="grid2">
            {active === 'trades' && (
              <label>Sector
                <select value={newSector} onChange={(e) => setNewSector(e.target.value)}>
                  <option value="">Select a sector</option>
                  {sectorList.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              </label>
            )}
            <label>Name<input required value={newName} onChange={(e) => setNewName(e.target.value)} /></label>
            <label>Short code (optional)<input value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="made from the name if empty" /></label>
            {active === 'districts' && (
              <label>State
                <select required value={newState} onChange={(e) => setNewState(e.target.value)}>
                  <option value="">Select a state</option>
                  {stateList.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
                </select>
              </label>
            )}
            {active === 'trades' && <label>Residential cost per candidate (Rs)<input type="number" min="0" step="any" value={newResCost} onChange={(e) => setNewResCost(e.target.value)} placeholder="0 if none" /></label>}
            {active === 'trades' && <label>Version<input value={newVersion} onChange={(e) => setNewVersion(e.target.value)} placeholder="e.g. 1.0" /></label>}
            {active === 'trades' && ['theory_hours', 'practical_hours', 'ojt_hours'].map((k) => (
              <label key={k}>{HOURS[k]}
                <input type="number" min="0" step="any" value={newHours[k]} onChange={(e) => setNewHours({ ...newHours, [k]: e.target.value })} />
              </label>
            ))}
            {active === 'states' && (
              <label>Zone
                <select value={newZone} onChange={(e) => setNewZone(e.target.value)}>
                  <option value="">Not assigned</option>
                  {zoneList.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                </select>
              </label>
            )}
          </div>
          <button type="submit">Add {list.noun}</button>
        </form>
      )}
      {formError && <p className="error">{formError}</p>}
      {loading ? (
        <p className="muted">Loading...</p>
      ) : (
        <table>
          <thead>
            <tr>
              {active === 'trades' && <th>Sector</th>}<th>Code</th><th>Name</th>{active === 'trades' && <th>Version</th>}
              {active === 'states' && (<><th>Zone</th><th>Pilot</th></>)}
              {active === 'districts' && <th>State</th>}
              {active === 'trades' && <><th>Theory hrs</th><th>Practical hrs</th><th>OJT hrs</th><th>Residential cost</th></>}
              {active === 'schemes' && <th>Active</th>}
              {isAdmin && <th></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const editing = editId === r.id
              return (
                <tr key={r.id ?? r.code}>
                  {active === 'trades' && (
                    <td>
                      {editing ? (
                        <select value={draft.sector_id} onChange={(e) => setDraft({ ...draft, sector_id: e.target.value })}>
                          <option value="">No sector</option>
                          {sectorList.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                        </select>
                      ) : (r.sectors?.name ?? '')}
                    </td>
                  )}
                  <td>{r.code}</td>
                  <td>{editing ? <input value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /> : r.name}</td>
                  {active === 'trades' && <td>{editing ? <input style={{ width: 80 }} value={draft.version} onChange={(e) => setDraft({ ...draft, version: e.target.value })} /> : (r.version ?? '')}</td>}
                  {active === 'states' && (
                    <>
                      <td>
                        {editing ? (
                          <select value={draft.zone_id} onChange={(e) => setDraft({ ...draft, zone_id: e.target.value })}>
                            <option value="">Not assigned</option>
                            {zoneList.map((z) => <option key={z.id} value={z.id}>{z.name}</option>)}
                          </select>
                        ) : (r.zones?.name ?? 'Not assigned')}
                      </td>
                      <td>
                        {editing ? <input type="checkbox" checked={draft.is_pilot} onChange={(e) => setDraft({ ...draft, is_pilot: e.target.checked })} /> : (r.is_pilot ? 'Yes' : '')}
                      </td>
                    </>
                  )}
                  {active === 'districts' && (
                    <td>
                      {editing ? (
                        <select value={draft.state_id} onChange={(e) => setDraft({ ...draft, state_id: e.target.value })}>
                          {stateList.map((st) => <option key={st.id} value={st.id}>{st.name}</option>)}
                        </select>
                      ) : r.states?.name}
                    </td>
                  )}
                  {active === 'trades' && ['theory_hours', 'practical_hours', 'ojt_hours'].map((k) => (
                    <td key={k}>{editing ? <input type="number" min="0" step="any" style={{ width: 80 }} value={draft[k]} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} /> : Number(r[k] ?? 0)}</td>
                  ))}
                  {active === 'trades' && <td>{editing ? <input type="number" min="0" step="any" style={{ width: 100 }} value={draft.residential_cost_per_candidate} onChange={(e) => setDraft({ ...draft, residential_cost_per_candidate: e.target.value })} /> : Number(r.residential_cost_per_candidate ?? 0)}</td>}
                  {active === 'schemes' && <td>{r.is_active ? 'Yes' : 'No'}</td>}
                  {isAdmin && (
                    <td>
                      {editing ? (
                        <>
                          <button type="button" onClick={() => saveEdit(r)}>Save</button>{' '}
                          <button type="button" className="secondary" onClick={() => setEditId(null)}>Cancel</button>
                        </>
                      ) : (
                        <>
                          <button type="button" className="secondary" onClick={() => startEdit(r)}>Edit</button>{' '}
                          {active === 'schemes' && <><button type="button" className="secondary" onClick={() => toggleScheme(r)}>{r.is_active ? 'Deactivate' : 'Activate'}</button>{' '}</>}
                          <button type="button" className="secondary" onClick={() => remove(r)}>Delete</button>
                        </>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {!loading && rows.length === 0 && !error && <p className="muted">Nothing here yet.</p>}
      </>)}
    </div>
  )
}
