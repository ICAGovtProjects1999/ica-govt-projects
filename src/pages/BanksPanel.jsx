import { useEffect, useState } from 'react'
import { useAuth } from '../auth/context'
import { db } from '../lib/supabase'

// The list of banks offered in the trainer profile. An AVP or the Head can add a bank; only the Head can rename or delete one.
export default function BanksPanel() {
  const { isAdmin, roles } = useAuth()
  const canAdd = isAdmin || roles.includes('ZONE_COMMANDER')
  const [rows, setRows] = useState([])
  const [name, setName] = useState('')
  const [q, setQ] = useState('')
  const [editId, setEditId] = useState(null)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState(null)
  const [tick, setTick] = useState(0)

  useEffect(() => {
    let cancelled = false
    db.from('banks').select('id, name').order('name').then(({ data, error: err }) => {
      if (cancelled) return
      setRows(data ?? []); setError(err?.message ?? null)
    })
    return () => { cancelled = true }
  }, [tick])

  async function add(e) {
    e.preventDefault()
    setError(null)
    const { error: err } = await db.from('banks').insert({ name: name.trim() })
    if (err) setError(err.code === '23505' ? 'This bank is already in the list' : err.message)
    else { setName(''); setTick((x) => x + 1) }
  }
  async function save(r) {
    setError(null)
    const { error: err } = await db.from('banks').update({ name: draft.trim() }).eq('id', r.id)
    if (err) setError(err.code === '23505' ? 'This bank is already in the list' : err.message)
    else { setEditId(null); setTick((x) => x + 1) }
  }
  async function remove(r) {
    if (!window.confirm(`Delete the bank "${r.name}" from the list? Trainers who already chose it keep their entry.`)) return
    const { error: err } = await db.from('banks').delete().eq('id', r.id)
    if (err) setError(err.message); else setTick((x) => x + 1)
  }
  const shown = rows.filter((r) => r.name.toLowerCase().includes(q.trim().toLowerCase()))

  return (
    <div>
      <p className="muted">These banks appear in the bank dropdown of the trainer profile. {canAdd ? 'If a trainer\'s bank is missing, add it here.' : 'Ask an AVP to add a bank that is missing.'}</p>
      {canAdd && (
        <form onSubmit={add} className="card">
          <strong>Add a bank</strong>
          <label>Bank name<input required value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name of the bank" /></label>
          <button type="submit">Add bank</button>
        </form>
      )}
      {error && <p className="error">{error}</p>}
      <div className="toolbar"><input placeholder="Search banks" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <table>
        <thead><tr><th>Bank</th>{isAdmin && <th />}</tr></thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.id}>
              <td>{editId === r.id ? <input value={draft} onChange={(e) => setDraft(e.target.value)} /> : r.name}</td>
              {isAdmin && (
                <td>{editId === r.id
                  ? <><button type="button" onClick={() => save(r)}>Save</button> <button type="button" className="secondary" onClick={() => setEditId(null)}>Cancel</button></>
                  : <><button type="button" className="link" onClick={() => { setEditId(r.id); setDraft(r.name) }}>Edit</button> <button type="button" className="link" onClick={() => remove(r)}>Delete</button></>}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">{rows.length} banks</p>
    </div>
  )
}
