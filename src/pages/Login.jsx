import { useState } from 'react'
import { DEV_IDENTITY, useAuth } from '../auth/context'
import { supabase, supabaseConfigured } from '../lib/supabase'
import { ROLES } from '../lib/roles'

export default function Login() {
  const { signIn, devSignIn, error } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState('signin')
  const [info, setInfo] = useState('')
  const [reg, setReg] = useState({ name: '', phone: '', email: '', password: '', code: '' })
  const setR = (k) => (e) => setReg({ ...reg, [k]: e.target.value })

  async function onRegister(e) {
    e.preventDefault()
    setMessage('')
    if (!/^[0-9]{10}$/.test(reg.phone)) { setMessage('Mobile number must be 10 digits'); return }
    if (reg.password.length < 8) { setMessage('Password must have at least 8 characters'); return }
    setBusy(true)
    try {
      const { data: centre, error: ce } = await supabase.rpc('centre_for_code', { p_code: reg.code })
      if (ce) throw ce
      if (!centre) throw new Error('This centre code is not correct. Ask your Centre Manager for the code.')
      const { data, error: se } = await supabase.auth.signUp({
        email: reg.email.trim(), password: reg.password,
        options: { data: { full_name: reg.name.trim(), phone: reg.phone, trainer_tc_code: reg.code.trim() } },
      })
      if (se) throw se
      if (!data.session) {
        setMode('signin'); setEmail(reg.email.trim())
        setMessage('Registration done. Open the email we sent you to confirm your address, then sign in.')
      }
    } catch (err) {
      setMessage(err.message)
    } finally {
      setBusy(false)
    }
  }

  async function onForgot() {
    setMessage(''); setInfo('')
    if (!email.trim()) { setMessage('Type your email above first, then press "Forgot password?"'); return }
    setBusy(true)
    const { error: err } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    setBusy(false)
    if (err) setMessage(err.message); else setInfo('A password reset link has been sent to your email. Open it to set a new password.')
  }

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

      {supabaseConfigured && mode === 'register' ? (
        <form onSubmit={onRegister}>
          <h2>Trainer registration</h2>
          <p className="muted">Your Centre Manager gives you the centre code. After registering you fill in your profile and documents; the Centre Manager verifies them once.</p>
          <label>Full name<input value={reg.name} onChange={setR('name')} required /></label>
          <label>Mobile number<input value={reg.phone} onChange={setR('phone')} required inputMode="numeric" maxLength={10} /></label>
          <label>Email<input type="email" value={reg.email} onChange={setR('email')} required autoComplete="username" /></label>
          <label>Password (at least 8 characters)<input type="password" value={reg.password} onChange={setR('password')} required autoComplete="new-password" /></label>
          <label>Centre code<input value={reg.code} onChange={setR('code')} required placeholder="for example ICA-PMV-GJ-0001" /></label>
          <button type="submit" disabled={busy}>{busy ? 'Registering...' : 'Register'}</button>
          <p><button type="button" className="link" onClick={() => { setMode('signin'); setMessage('') }}>Already registered? Sign in</button></p>
        </form>
      ) : supabaseConfigured ? (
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
          <p><button type="button" className="link" onClick={onForgot}>Forgot password?</button></p>
          <p><button type="button" className="link" onClick={() => { setMode('register'); setMessage('') }}>New trainer? Register here</button></p>
        </form>
      ) : (
        <p className="notice">
          Supabase is not configured. Copy <code>.env.example</code> to <code>.env</code> and fill in the project URL and anon key.
        </p>
      )}

      {info && <p className="ok-text">{info}</p>}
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
