import { useEffect, useState } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/context'
import { ROLES } from '../lib/roles'
import { db, isDemo } from '../lib/supabase'

export default function Layout() {
  const { modules, profile, roles, signOut, openPasswordChange } = useAuth()
  const location = useLocation()
  const [unread, setUnread] = useState(0)
  const [flags, setFlags] = useState(0)

  // Raise the flags that are due (the server runs it at most once an hour for everybody)
  useEffect(() => {
    if (db) db.rpc('run_flag_scan').then(() => window.dispatchEvent(new Event('notifications-changed')))
  }, [])

  // Count of unread notifications: refreshed on every page change, when the list changes, and every 20 seconds.
  useEffect(() => {
    if (!db) return undefined
    let cancelled = false
    const refresh = () => db.from('notifications').select('id, kind').is('read_at', null).then(({ data }) => {
      if (cancelled) return
      setUnread((data ?? []).length)
      setFlags((data ?? []).filter((n) => n.kind === 'flag').length)
    })
    refresh()
    const timer = setInterval(refresh, 20000)
    window.addEventListener('notifications-changed', refresh)
    return () => {
      cancelled = true
      clearInterval(timer)
      window.removeEventListener('notifications-changed', refresh)
    }
  }, [location.pathname])
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">ICA Government Projects</div>
        <nav>
          {modules.map((m) => (
            <NavLink key={m.key} to={m.path} end={m.path === '/'} className={({ isActive }) => (isActive ? 'nav active' : 'nav')}>
              {m.label}
              {m.phase > 1 && !['tenders','projects','partners','centres','batches','billing','trainers','myprofile','trainees','attendance','assessments','certificates','payments'].includes(m.key) && <span className="phase">Phase {m.phase}</span>}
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
          <div>
            <Link to="/notifications"><button type="button" className={flags > 0 ? 'bell flagged' : 'bell'}>Notifications{unread > 0 && <span className="count">{unread}</span>}{flags > 0 && <span className="count flagcount">{flags} flag{flags > 1 ? 's' : ''}</span>}</button></Link>
            <button type="button" className="secondary" onClick={openPasswordChange}>Change password</button>
            <button type="button" onClick={signOut}>Sign out</button>
          </div>
        </header>
        {isDemo && <div className="demo-bar">Demo mode: sample data held in this browser tab only. It resets when you reload. Nothing is saved to a database.</div>}
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  )
}
