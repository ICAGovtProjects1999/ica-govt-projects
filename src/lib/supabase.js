import { createClient } from '@supabase/supabase-js'

// Only public values live here. The anon key is safe in the browser because
// every table is protected by row-level security (see database/).
const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

export const supabaseConfigured = Boolean(url && anonKey)
export const supabase = supabaseConfigured ? createClient(url, anonKey) : null
