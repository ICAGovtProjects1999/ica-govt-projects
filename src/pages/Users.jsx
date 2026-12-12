import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { ROLES } from '../lib/roles'

export default function Users() {
  const [users, setUsers] = useState([])
  const [error, setError] = useState(null)
  const [loading, setLoading] = useState(Boolean(supabase))

  useEffect(() => {
    if (!supabase) return undefined
    let cancelled = false
    Promise.all([
      supabase.from('profiles').select('id, full_name, email, is_active').order('full_name'),
      supabase.from('user_scopes').select('user_id, role_code, scope_type'),
    ]).then(([p, s]) => {
      if (cancelled) return
      const err = p.error || s.error
      setError(err ? err.message : null)
      const byUser = new Map()
      for (const sc of s.data ?? []) byUser.set(sc.user_id, [...(byUser.get(sc.user_id) ?? []), sc])
      setUsers((p.data ?? []).map((u) => ({ ...u, scopes: byUser.get(u.id) ?? [] })))
      setLoading(false)
    })
    return () => {
      cancelled = true
    }
  }, [])

  if (!supabase) return <p className="notice">Connect Supabase to view users.</p>

  return (
    <div>
      <h1>Users and roles</h1>
      <p className="muted">Read-only in Phase 1. Roles and scopes are assigned in Supabase until the admin screens are built.</p>
      {error && <p className="error">{error}</p>}
      {loading ? (
        <p className="muted">Loading...</p>
      ) : (
        <table>
          <thead>
            <tr><th>Name</th><th>Email</th><th>Active</th><th>Roles</th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.full_name}</td>
                <td>{u.email}</td>
                <td>{u.is_active ? 'Yes' : 'No'}</td>
                <td>{u.scopes.map((s) => `${ROLES[s.role_code]?.name ?? s.role_code} (${s.scope_type})`).join(', ')}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
