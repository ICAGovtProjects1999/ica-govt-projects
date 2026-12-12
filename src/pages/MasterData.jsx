import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const LISTS = [
  { key: 'states', label: 'States', query: () => supabase.from('states').select('code, name, is_pilot, zones(name)').order('name') },
  { key: 'zones', label: 'Zones', query: () => supabase.from('zones').select('code, name').order('name') },
  { key: 'schemes', label: 'Schemes', query: () => supabase.from('schemes').select('code, name, is_active').order('name') },
]

export default function MasterData() {
  const [active, setActive] = useState('states')
  const [rows, setRows] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(supabase))

  useEffect(() => {
    if (!supabase) return undefined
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
  }, [active])

  if (!supabase) return <p className="notice">Connect Supabase to view master data.</p>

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
      {loading ? (
        <p className="muted">Loading...</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Code</th><th>Name</th>
              {active === 'states' && (<><th>Zone</th><th>Pilot</th></>)}
              {active === 'schemes' && <th>Active</th>}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code}>
                <td>{r.code}</td>
                <td>{r.name}</td>
                {active === 'states' && (<><td>{r.zones?.name ?? 'Not assigned'}</td><td>{r.is_pilot ? 'Yes' : ''}</td></>)}
                {active === 'schemes' && <td>{r.is_active ? 'Yes' : 'No'}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {!loading && rows.length === 0 && !error && <p className="muted">Nothing here yet.</p>}
    </div>
  )
}
