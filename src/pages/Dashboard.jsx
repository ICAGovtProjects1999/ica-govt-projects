import { useAuth } from '../auth/context'
import { ROLES } from '../lib/roles'

export default function Dashboard() {
  const { profile, scopes } = useAuth()
  return (
    <div>
      <h1>Welcome, {profile?.full_name ?? profile?.email}</h1>
      <p className="muted">
        Phase 1 (foundation) is in place: sign-in, roles, scopes and master data. Tender, project, centre and batch
        screens arrive in Phase 2.
      </p>
      <h2>Your access</h2>
      <table>
        <thead>
          <tr><th>Role</th><th>Scope</th></tr>
        </thead>
        <tbody>
          {scopes.map((s) => (
            <tr key={s.id}>
              <td>{ROLES[s.role_code]?.name ?? s.role_code}</td>
              <td>{s.scope_type === 'global' ? 'All' : `${s.scope_type} ${s.scope_id ?? ''}`}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
