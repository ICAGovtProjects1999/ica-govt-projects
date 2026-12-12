import { NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { ROLES } from '../lib/roles'
import { isDemo } from '../lib/supabase'

export default function Layout() {
  const { modules, profile, roles, signOut } = useAuth()
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">ICA Government Projects</div>
        <nav>
          {modules.map((m) => (
            <NavLink key={m.key} to={m.path} end={m.path === '/'} className={({ isActive }) => (isActive ? 'nav active' : 'nav')}>
              {m.label}
              {m.phase > 1 && <span className="phase">Phase {m.phase}</span>}
            </NavLink>
          ))}
        </nav>
      </aside>
      <div className="main">
        <header className="topbar">
          <div>
            <strong>{profile?.full_name ?? profile?.email}</strong>
            <span className="roles">{roles.map((r) => ROLES[r]?.name ?? r).join(' · ')}</span>
          </div>
          <button type="button" onClick={signOut}>Sign out</button>
        </header>
        {isDemo && <div className="demo-bar">Demo mode: sample data held in this browser tab only. It resets when you reload. Nothing is saved to a database.</div>}
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
