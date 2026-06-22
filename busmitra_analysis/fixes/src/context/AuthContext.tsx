import { createContext, useContext, useState, useEffect, ReactNode, useRef } from 'react'
import { Session, User } from '@supabase/supabase-js'
import { supabase, isSupabaseConfigured } from '@/lib/supabase'
import { UserProfile, UserRole } from '@/types'

const DEMO_SCHOOL_ID = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11'

interface AuthContextType {
  session: Session | null
  user: User | null
  profile: UserProfile | null
  role: UserRole | null
  loading: boolean
  signIn: (email: string, password: string) => Promise<{ error: string | null }>
  signUp: (
    email: string,
    password: string,
    role: UserRole,
    fullName: string,
    schoolId?: string
  ) => Promise<{ error: string | null; needsConfirmation: boolean }>
  signOut: () => Promise<void>
  refreshProfile: () => Promise<void>
  /** Try to auto-link the current user_profile to a drivers/parents row by email or name */
  claimRoleRecord: () => Promise<{ ok: boolean; reason?: string }>
}

const AuthContext = createContext<AuthContextType>({
  session: null,
  user: null,
  profile: null,
  role: null,
  loading: true,
  signIn: async () => ({ error: null }),
  signUp: async () => ({ error: null, needsConfirmation: false }),
  signOut: async () => {},
  refreshProfile: async () => {},
  claimRoleRecord: async () => ({ ok: false }),
})

// ─── Translate Supabase raw errors into human-readable messages ────────────
function parseAuthError(message: string): string {
  const m = message.toLowerCase()
  if (m.includes('invalid login credentials') || m.includes('invalid_credentials')) {
    return 'Wrong email or password. If you do not have an account yet, click "Create account" below.'
  }
  if (m.includes('email not confirmed')) {
    return 'Your email address is not verified. Check your inbox for a confirmation link.'
  }
  if (m.includes('user already registered') || m.includes('already been registered')) {
    return 'An account with this email already exists. Please sign in instead.'
  }
  if (m.includes('user not found') || m.includes('no user found')) {
    return 'No account found with this email address. Click "Create account" to register.'
  }
  if (m.includes('password should be at least')) {
    return 'Password must be at least 6 characters.'
  }
  if (m.includes('invalid email') || m.includes('unable to validate email')) {
    return 'Please enter a valid email address.'
  }
  if (m.includes('too many requests') || m.includes('rate limit')) {
    return 'Too many attempts. Please wait a moment and try again.'
  }
  if (m.includes('network') || m.includes('failed to fetch') || m.includes('fetch')) {
    return 'Network error. Please check your connection and try again.'
  }
  if (m.includes('signup is disabled') || m.includes('signups not allowed')) {
    return 'New registrations are currently disabled. Contact your administrator.'
  }
  return message
}

// ─── Ensure user profile exists (calls DB function or direct insert) ────
async function ensureProfile(
  userId: string,
  role: UserRole,
  fullName: string,
  schoolId: string | null
): Promise<void> {
  // First try the SECURITY DEFINER RPC (bypasses RLS, most reliable)
  const { error: rpcError } = await supabase.rpc('ensure_user_profile', {
    p_role: role,
    p_full_name: fullName,
    p_school_id: schoolId,
  })
  if (!rpcError) return

  // Fallback: direct upsert (requires INSERT policy on user_profiles)
  await supabase.from('user_profiles').upsert(
    { user_id: userId, role, full_name: fullName, school_id: schoolId },
    { onConflict: 'user_id' }
  )
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<UserProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const claimAttemptedRef = useRef<Set<string>>(new Set())

  // ─── Fetch user profile from user_profiles table ──────────────────────
  const fetchProfile = async (userId: string): Promise<UserProfile | null> => {
    try {
      const { data, error } = await supabase
        .from('user_profiles')
        .select('*')
        .eq('user_id', userId)
        .single()

      if (error) {
        if (error.code === 'PGRST116') return null
        console.warn('[BusMitra] fetchProfile error:', error.message)
        setProfile(null)
        return null
      }

      const prof = data as UserProfile
      setProfile(prof)
      return prof
    } catch (e) {
      console.warn('[BusMitra] fetchProfile exception:', e)
      setProfile(null)
      return null
    }
  }

  const fetchProfileWithRetry = async (
    userId: string,
    retries = 3,
    delayMs = 800
  ): Promise<UserProfile | null> => {
    for (let i = 0; i < retries; i++) {
      const prof = await fetchProfile(userId)
      if (prof) return prof
      if (i < retries - 1) await new Promise(r => setTimeout(r, delayMs))
    }
    return null
  }

  const refreshProfile = async () => {
    if (user) await fetchProfile(user.id)
  }

  /**
   * Auto-link the current user to a drivers/parents row.
   * Calls the SECURITY DEFINER RPC `claim_role_record` defined in the fix migration.
   */
  const claimRoleRecord = async (): Promise<{ ok: boolean; reason?: string }> => {
    if (!user) return { ok: false, reason: 'not authenticated' }
    try {
      const { data, error } = await supabase.rpc('claim_role_record')
      if (error) return { ok: false, reason: error.message }
      // Refresh local profile so reference_id is reflected
      await fetchProfile(user.id)
      const result = data as { ok: boolean; reason?: string } | null
      return result ?? { ok: false, reason: 'empty response' }
    } catch (e) {
      return { ok: false, reason: (e as Error).message }
    }
  }

  /**
   * After every profile load, if this is a parent/driver with no reference_id yet,
   * attempt a one-time auto-claim. Tracked in a ref so we don't loop.
   */
  const maybeAutoClaim = async (prof: UserProfile | null) => {
    if (!prof) return
    if (prof.reference_id) return
    if (prof.role !== 'parent' && prof.role !== 'driver') return
    if (claimAttemptedRef.current.has(prof.user_id)) return
    claimAttemptedRef.current.add(prof.user_id)
    await claimRoleRecord()
  }

  // ─── Bootstrap: restore session on mount ─────────────────────────────
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false)
      return
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (session?.user) {
        fetchProfile(session.user.id)
          .then(prof => maybeAutoClaim(prof))
          .finally(() => setLoading(false))
      } else {
        setLoading(false)
      }
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session)
      setUser(session?.user ?? null)
      if (session?.user) {
        fetchProfile(session.user.id).then(prof => maybeAutoClaim(prof))
      } else {
        setProfile(null)
        claimAttemptedRef.current.clear()
      }
    })

    return () => subscription.unsubscribe()
  }, [])

  // ─── Sign In ──────────────────────────────────────────────────────────
  const signIn = async (email: string, password: string): Promise<{ error: string | null }> => {
    if (!isSupabaseConfigured) {
      return {
        error: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to Secrets, then restart the app.',
      }
    }
    if (!email || !email.includes('@')) return { error: 'Please enter a valid email address.' }
    if (!password || password.length < 6) return { error: 'Password must be at least 6 characters.' }

    try {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: email.trim().toLowerCase(),
        password,
      })

      if (error) return { error: parseAuthError(error.message) }
      if (!data.user) return { error: 'Login failed. No user returned from server.' }

      let prof = await fetchProfileWithRetry(data.user.id, 3)

      if (!prof) {
        const meta = data.user.user_metadata ?? {}
        const role = (meta.role as UserRole) || 'school_admin'
        const fullName = meta.full_name || data.user.email || 'User'
        const schoolId = meta.school_id || (role !== 'super_admin' ? DEMO_SCHOOL_ID : null)

        await ensureProfile(data.user.id, role, fullName, schoolId)
        prof = await fetchProfile(data.user.id)
      }

      if (!prof) {
        return {
          error:
            'Account verified, but your user profile could not be found or created. ' +
            'Run the latest supabase-schema.sql in your Supabase SQL Editor, then try again.',
        }
      }

      await maybeAutoClaim(prof)
      return { error: null }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      return { error: parseAuthError(msg) }
    }
  }

  // ─── Sign Up ──────────────────────────────────────────────────────────
  const signUp = async (
    email: string,
    password: string,
    role: UserRole,
    fullName: string,
    schoolId?: string
  ): Promise<{ error: string | null; needsConfirmation: boolean }> => {
    if (!isSupabaseConfigured) {
      return {
        error: 'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to Secrets.',
        needsConfirmation: false,
      }
    }
    if (!email || !email.includes('@')) return { error: 'Please enter a valid email address.', needsConfirmation: false }
    if (!password || password.length < 6) return { error: 'Password must be at least 6 characters.', needsConfirmation: false }
    if (!fullName.trim()) return { error: 'Please enter your full name.', needsConfirmation: false }

    const effectiveSchoolId = role === 'super_admin'
      ? null
      : (schoolId?.trim() || DEMO_SCHOOL_ID)

    try {
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            role,
            full_name: fullName.trim(),
            school_id: effectiveSchoolId,
          },
        },
      })

      if (error) return { error: parseAuthError(error.message), needsConfirmation: false }

      if (data.user && !data.session) {
        return { error: null, needsConfirmation: true }
      }

      if (data.user && data.session) {
        let prof = await fetchProfileWithRetry(data.user.id, 4, 600)

        if (!prof) {
          await ensureProfile(data.user.id, role, fullName.trim(), effectiveSchoolId)
          prof = await fetchProfile(data.user.id)
        }

        await maybeAutoClaim(prof)
        return { error: null, needsConfirmation: false }
      }

      return { error: 'Sign up failed. Please try again.', needsConfirmation: false }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e)
      return { error: parseAuthError(msg), needsConfirmation: false }
    }
  }

  // ─── Sign Out ─────────────────────────────────────────────────────────
  const signOut = async () => {
    try {
      await supabase.auth.signOut()
    } catch {
      // ignore
    }
    setProfile(null)
    setSession(null)
    setUser(null)
    claimAttemptedRef.current.clear()
  }

  return (
    <AuthContext.Provider value={{
      session, user, profile,
      role: profile?.role ?? null,
      loading, signIn, signUp, signOut, refreshProfile, claimRoleRecord,
    }}>
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)
