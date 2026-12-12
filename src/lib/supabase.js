import { createClient } from '@supabase/supabase-js'
import { demoClient } from './demoClient'

// Only public values live here. The anon key is safe in the browser because
// every table is protected by row-level security (see database/).
const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabaseConfigured = Boolean(url && anonKey)
export const supabase = supabaseConfigured ? createClient(url, anonKey) : null

// Demo mode: dev server only, dev identity on, no Supabase keys. Screens then read and write an
// in-memory copy of the data so they can be tried before the database is connected.
export const isDemo = !supabaseConfigured && import.meta.env.DEV && import.meta.env.VITE_DEV_IDENTITY === 'true'

// Data screens use `db`: the real client, the demo client, or null when neither is available.
export const db = supabase ?? (isDemo ? demoClient : null)
