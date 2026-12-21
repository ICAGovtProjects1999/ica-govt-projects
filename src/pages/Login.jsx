import { useState } from 'react'
import { DEV_IDENTITY, useAuth } from '../auth/context'
import { supabaseConfigured } from '../lib/supabase'
import { ROLES } from '../lib/roles'

export default function Login() {
  const { signIn, devSignIn, error } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  async function onSubmit(e) {
    e.preventDefault()
    setBusy(true)
    setMessage('')
    try {
      await signIn(email, password)
    } catch (err) {
      setMessage(err.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login">
      <h1>ICA Government Projects</h1>
      <p className="muted">Sign in to continue</p>

      {supabaseConfigured ? (
        <form onSubmit={onSubmit}>
          <label>
            Email
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="username" />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
          </label>
          <button type="submit" disabled={busy}>{busy ? 'Signing in...' : 'Sign in'}</button>
        </form>
      ) : (
        <p className="notice">
          Supabase is not configured. Copy <code>.env.example</code> to <code>.env</code> and fill in the project URL and anon key.
        </p>
      )}

      {(message || error) && <p className="error">{message || error}</p>}

      {DEV_IDENTITY && (
        <section className="dev">
          <h2>Dev identity (local preview only)</h2>
          <p className="muted">Pick a role to preview its menu. Data pages still need Supabase.</p>
          <div className="role-grid">
            {Object.entries(ROLES).flatMap(([code, r]) => (code === 'ZONE_COMMANDER'
              ? [['Z1', 'GS - West, South, Delhi'], ['Z2', 'AS - North'], ['Z3', 'SP - East, North-East']].map(([z, label]) => (
                <button type="button" key={z} onClick={() => devSignIn(code, z)}>AVP {label}</button>
              ))
              : [<button type="button" key={code} onClick={() => devSignIn(code)}>{r.name}</button>]))}
          </div>
        </section>
      )}
    </div>
  )
}
