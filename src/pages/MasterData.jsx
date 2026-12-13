import { useEffect, useState } from 'react'
import { useAuth } from '../auth/context'
import { db } from '../lib/supabase'

const LISTS = [
  { key: 'states', label: 'States', query: () => db.from('states').select('code, name, is_pilot, zones(name)').order('name') },
  { key: 'zones', label: 'Zones', query: () => db.from('zones').select('code, name').order('name') },
  { key: 'schemes', label: 'Schemes', query: () => db.from('schemes').select('id, code, name, is_active').order('name') },
]

export default function MasterData() {
  const { isAdmin } = useAuth()
  const [active, setActive] = useState('states')
  const [reload, setReload] = useState(0)
  const [newName, setNewName] = useState('')
  const [newCode, setNewCode] = useState('')
  const [formError, setFormError] = useState(null)
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(db))

  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    LISTS.find((l) => l.key === active)
      .query()
      .then(({ data, error: err }) => {
        if (cancelled) return
        setRows(data ?? [])
        setError(err ? err.message : null)
        setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [active, reload])

  if (!db) return <p className="notice">Connect Supabase to view master data.</p>

  async function addScheme(e) {
    e.preventDefault()
    setFormError(null)
    const code = (newCode || newName).toUpperCase().replace(/[^A-Z0-9]+/g, '').slice(0, 12)
    if (!code) { setFormError('Give the scheme a name'); return }
    const { error: err } = await db.from('schemes').insert({ code, name: newName.trim(), is_active: true })
    if (err) setFormError(err.code === '23505' ? 'A scheme with this code already exists. Change the short code.' : err.message)
    else { setNewName(''); setNewCode(''); setReload((n) => n + 1) }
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
            onClick={() => {
              setLoading(true)
              setActive(l.key)
            }}
          >
            {l.label}
          </button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {active === 'schemes' && isAdmin && (
        <form onSubmit={addScheme} className="card">
          <strong>Add a scheme</strong>
          {formError && <p className="error">{formError}</p>}
          <div className="grid2">
            <label>Scheme name<input required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. PM YASASVI" /></label>
            <label>Short code (optional)<input value={newCode} onChange={(e) => setNewCode(e.target.value)} placeholder="made from the name if empty" /></label>
          </div>
          <button type="submit">Add scheme</button>
        </form>
      )}
      {loading ? (
        <p className="muted">Loading...</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Code</th><th>Name</th>
              {active === 'states' && (<><th>Zone</th><th>Pilot</th></>)}
              {active === 'schemes' && <th>Active</th>}
              {active === 'schemes' && isAdmin && <th></th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code}>
                <td>{r.code}</td>
                <td>{r.name}</td>
                {active === 'states' && (<><td>{r.zones?.name ?? 'Not assigned'}</td><td>{r.is_pilot ? 'Yes' : ''}</td></>)}
                {active === 'schemes' && <td>{r.is_active ? 'Yes' : 'No'}</td>}
                {active === 'schemes' && isAdmin && <td><button type="button" className="secondary" onClick={() => toggleScheme(r)}>{r.is_active ? 'Deactivate' : 'Activate'}</button></td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!loading && rows.length === 0 && !error && <p className="muted">Nothing here yet.</p>}
    </div>
  )
}
