import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { setDemoRole } from '../lib/demoClient'
import { ROLES, modulesForRoles } from '../lib/roles'
import { AuthContext, DEV_IDENTITY } from './context'

async function loadAccess(userId) {
  const [profileRes, scopesRes] = await Promise.all([
    supabase.from('profiles').select('id, full_name, email, is_active').eq('id', userId).maybeSingle(),
    supabase.from('user_scopes').select('id, role_code, scope_type, scope_id').eq('user_id', userId),
  ])
  if (profileRes.error) throw profileRes.error
  if (scopesRes.error) throw scopesRes.error
  return { profile: profileRes.data, scopes: scopesRes.data ?? [] }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [access, setAccess] = useState({ profile: null, scopes: [] })
  const [devRole, setDevRole] = useState(null)
  const [devZone, setDevZone] = useState(null)
  const [loading, setLoading] = useState(Boolean(supabase))
  const [error, setError] = useState(null)
  const [passwordMode, setPasswordMode] = useState(null) // null | 'recovery' | 'change'

  useEffect(() => {
    if (!supabase) return undefined
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      if (!data.session) setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setPasswordMode('recovery')
      setSession(next)
      if (!next) {
        setAccess({ profile: null, scopes: [] })
        setLoading(false)
      }
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const userId = session?.user?.id
  useEffect(() => {
    if (!supabase || !userId) return undefined
    let cancelled = false
    loadAccess(userId)
      .then((next) => {
        if (!cancelled) {
          setAccess(next)
          setError(null)
        }
      })
      .catch((e) => {
        if (!cancelled) setError(e.message)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [userId])

  const signIn = useCallback(async (email, password) => {
    if (!supabase) throw new Error('Supabase is not configured')
    setError(null)
    const { error: err } = await supabase.auth.signInWithPassword({ email, password })
    if (err) throw err
  }, [])

  const signOut = useCallback(async () => {
    setDevRole(null)
    if (supabase) await supabase.auth.signOut()
  }, [])

  const value = useMemo(() => {
    const devActive = DEV_IDENTITY && devRole
    const scopes = devActive ? [{ id: 'dev', role_code: devRole, scope_type: ROLES[devRole].scope, scope_id: devRole === 'ZONE_COMMANDER' && devZone ? devZone.toLowerCase() : null }] : access.scopes
    const profile = devActive ? { full_name: 'Dev user', email: 'dev@local', is_active: true } : access.profile
    const roles = [...new Set(scopes.map((s) => s.role_code))]
    const signedIn = Boolean(devActive || session)
    const active = devActive ? true : profile?.is_active !== false
    return {
      signedIn,
      profile,
      scopes,
      roles,
      loading,
      error,
      isAdmin: roles.includes('HO_ADMIN'),
      hasAccess: signedIn && active && roles.length > 0,
      modules: modulesForRoles(roles),
      canView: (key) => modulesForRoles(roles).some((m) => m.key === key),
      signIn,
      signOut,
      passwordMode,
      openPasswordChange: () => setPasswordMode('change'),
      closePasswordForm: () => setPasswordMode(null),
      devSignIn: (role, zone) => { setDemoRole(role, zone); setDevRole(role); setDevZone(zone ?? null) },
    }
  }, [session, access, devRole, devZone, loading, error, signIn, signOut, passwordMode])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
