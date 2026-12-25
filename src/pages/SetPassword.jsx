import { useState } from 'react'
import { useAuth } from '../auth/context'
import { supabase } from '../lib/supabase'

// Set a new password: after the reset link in the email, or from the "Change password" button.
export default function SetPassword() {
  const { passwordMode, closePasswordForm, signOut } = useAuth()
  const [pw, setPw] = useState('')
  const [pw2, setPw2] = useState('')
  const [error, setError] = useState(null)
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  async function submit(e) {
    e.preventDefault()
    setError(null)
    if (pw.length < 8) { setError('The password must have at least 8 characters'); return }
    if (pw !== pw2) { setError('The two passwords are not the same'); return }
    setBusy(true)
    const { error: err } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (err) setError(err.message); else setDone(true)
  }

  return (
    <div className="login">
      <h1>ICA Government Projects</h1>
      {done ? (
        <div>
          <p className="ok-text"><strong>Your password has been changed successfully.</strong></p>
          <button type="button" onClick={closePasswordForm}>Continue</button>
        </div>
      ) : (
        <form onSubmit={submit}>
          <h2>{passwordMode === 'recovery' ? 'Set a new password' : 'Change password'}</h2>
          <label>New password (at least 8 characters)<input type="password" value={pw} onChange={(e) => setPw(e.target.value)} required autoComplete="new-password" /></label>
          <label>Type the new password again<input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} required autoComplete="new-password" /></label>
          {error && <p className="error">{error}</p>}
          <div className="actions">
            <button type="submit" disabled={busy}>{busy ? 'Saving...' : 'Save password'}</button>
            {passwordMode === 'change' ? <button type="button" className="secondary" onClick={closePasswordForm}>Cancel</button> : <button type="button" className="secondary" onClick={signOut}>Cancel and sign out</button>}
          </div>
        </form>
      )}
    </div>
  )
}
