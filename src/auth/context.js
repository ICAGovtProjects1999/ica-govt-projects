import { createContext, useContext } from 'react'

// Dev identity lets the screens be previewed without Supabase. It works only
// in the Vite dev server (import.meta.env.DEV), never in a production build.
export const DEV_IDENTITY = import.meta.env.DEV && import.meta.env.VITE_DEV_IDENTITY === 'true'

export const AuthContext = createContext(null)

export function useAuth() {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider')
  return ctx
}
