import { useState } from 'react'
import { useLocation } from 'wouter'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import {
  Bus, Shield, Truck, Users, Eye, EyeOff,
  AlertCircle, ArrowLeft, MapPin, CheckCircle2, Mail,
} from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import type { UserRole } from '@/types'

// ─── Schemas ─────────────────────────────────────────────────────────────────
const signInSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().optional(),
})

const signUpSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  fullName: z.string().min(2, 'Please enter your full name (at least 2 characters)'),
})

type SignInData = z.infer<typeof signInSchema>
type SignUpData = z.infer<typeof signUpSchema>

// ─── Role card config ─────────────────────────────────────────────────────────
interface RoleCard {
  role: UserRole
  label: string
  description: string
  icon: React.ElementType
  accent: string
  accentBg: string
  accentBorder: string
  accentText: string
}

const roleCards: RoleCard[] = [
  {
    role: 'school_admin',
    label: 'Admin',
    description: 'Manage School Operations',
    icon: Shield,
    accent: '#2563eb',
    accentBg: '#eff6ff',
    accentBorder: '#93c5fd',
    accentText: '#1d4ed8',
  },
  {
    role: 'driver',
    label: 'Driver',
    description: 'Track Bus & Attendance',
    icon: Truck,
    accent: '#d97706',
    accentBg: '#fffbeb',
    accentBorder: '#fcd34d',
    accentText: '#b45309',
  },
  {
    role: 'parent',
    label: 'Parent',
    description: 'Track Child & Bus',
    icon: Users,
    accent: '#059669',
    accentBg: '#ecfdf5',
    accentBorder: '#6ee7b7',
    accentText: '#047857',
  },
]

// Brand colour used on sign-in (since role is decided server-side from
// user_profiles.role, the sign-in button must not pretend to choose a role).
const BRAND = '#2563eb'

// ─── Component ────────────────────────────────────────────────────────────────
export default function Login() {
  const [, setLocation] = useLocation()
  const { signIn, signUp } = useAuth()

  const [mode, setMode] = useState<'signin' | 'signup'>('signin')
  const [selectedRole, setSelectedRole] = useState<UserRole>('school_admin')
  const [showPassword, setShowPassword] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [confirmed, setConfirmed] = useState(false)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<SignUpData>({
    resolver: zodResolver(mode === 'signup' ? signUpSchema : signInSchema),
  })

  const switchMode = (next: 'signin' | 'signup') => {
    setMode(next)
    setAuthError(null)
    setConfirmed(false)
    reset()
  }

  const onSubmit = async (data: SignUpData | SignInData) => {
    setLoading(true)
    setAuthError(null)

    if (mode === 'signup') {
      const { error, needsConfirmation } = await signUp(
        data.email,
        data.password,
        selectedRole,
        (data as SignUpData).fullName,
      )
      if (error) {
        setAuthError(error)
        setLoading(false)
        return
      }
      if (needsConfirmation) {
        setConfirmed(true)
        setLoading(false)
        return
      }
    } else {
      const { error } = await signIn(data.email, data.password)
      if (error) {
        setAuthError(error)
        setLoading(false)
        return
      }
    }
  }

  const active = roleCards.find(r => r.role === selectedRole)!
  // Sign-in button always uses brand colour. Sign-up uses the chosen role's colour.
  const buttonAccent = mode === 'signup' ? active.accent : BRAND
  const buttonLabel = mode === 'signup'
    ? `Create ${active.label} Account`
    : 'Sign in'

  // ── Email confirmation pending screen ──────────────────────────────────
  if (confirmed) {
    return (
      <div
        className="min-h-screen flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden"
        style={{ background: 'linear-gradient(160deg, #f0f4ff 0%, #e8effe 50%, #dbeafe 100%)' }}
      >
        <div className="absolute inset-0 pointer-events-none opacity-30" style={{
          backgroundImage: `radial-gradient(circle at 2px 2px, #c7d9f8 2px, transparent 0)`,
          backgroundSize: '32px 32px',
        }} />
        <div className="relative z-10 w-full max-w-md">
          <div className="bg-white rounded-3xl shadow-2xl overflow-hidden text-center p-10 relative" style={{ boxShadow: '0 25px 60px rgba(37,99,235,0.15)' }}>
            <div className="h-1.5 w-full absolute top-0 left-0" style={{ background: 'linear-gradient(90deg, #2563eb 0%, #7c3aed 50%, #2563eb 100%)' }} />
            <div className="w-16 h-16 rounded-full bg-blue-50 flex items-center justify-center mx-auto mb-5">
              <Mail className="w-8 h-8 text-blue-600" />
            </div>
            <h2 className="text-xl font-black text-slate-800 mb-2">Check your inbox</h2>
            <p className="text-sm text-slate-500 mb-6 leading-relaxed">
              We sent a confirmation link to your email address. Click the link in the email to activate your account, then come back here to sign in.
            </p>
            <button
              onClick={() => switchMode('signin')}
              className="w-full h-12 rounded-2xl text-white font-bold text-sm"
              style={{ background: 'linear-gradient(135deg, #2563eb 0%, #1d4ed8 100%)' }}
            >
              Back to Sign In
            </button>
          </div>
        </div>
      </div>
    )
  }

  // ── Main login / signup card ───────────────────────────────────────────
  return (
    <div
      className="min-h-screen flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden"
      style={{ background: 'linear-gradient(160deg, #f0f4ff 0%, #e8effe 50%, #dbeafe 100%)' }}
    >
      <div className="absolute inset-0 pointer-events-none opacity-30" style={{
        backgroundImage: `radial-gradient(circle at 2px 2px, #c7d9f8 2px, transparent 0)`,
        backgroundSize: '32px 32px',
      }} />

      <button
        onClick={() => setLocation('/')}
        className="absolute top-5 left-5 flex items-center gap-1.5 text-slate-500 hover:text-slate-700 text-sm font-medium transition-colors z-10"
      >
        <ArrowLeft className="w-4 h-4" />
        Back
      </button>

      <div className="relative z-10 w-full max-w-md">
        <div className="bg-white rounded-3xl shadow-2xl overflow-hidden" style={{ boxShadow: '0 25px 60px rgba(37,99,235,0.15)' }}>
          <div className="h-1.5 w-full" style={{ background: 'linear-gradient(90deg, #2563eb 0%, #7c3aed 50%, #2563eb 100%)' }} />

          <div className="p-8">

            <div className="flex flex-col items-center gap-3 mb-6">
              <div className="relative">
                <div className="w-14 h-14 rounded-2xl flex items-center justify-center shadow-lg" style={{ background: 'linear-gradient(135deg, #2563eb 0%, #1e40af 100%)' }}>
                  <Bus className="w-7 h-7 text-white" />
                </div>
                <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-white flex items-center justify-center shadow">
                  <MapPin className="w-3 h-3 text-blue-600" />
                </div>
              </div>
              <div className="text-center">
                <h1 className="text-2xl font-black tracking-tight">
                  <span className="text-slate-800">Bus</span>
                  <span className="text-blue-600">Mitra</span>
                </h1>
                <p className="text-xs text-slate-500 font-medium mt-0.5">Smart School Transport Management System</p>
              </div>
            </div>

            {/* Mode tabs */}
            <div className="flex rounded-xl bg-slate-100 p-1 mb-5">
              {(['signin', 'signup'] as const).map(m => (
                <button
                  key={m}
                  type="button"
                  onClick={() => switchMode(m)}
                  className={cn(
                    'flex-1 py-2 rounded-lg text-sm font-semibold transition-all duration-200',
                    mode === m
                      ? 'bg-white text-slate-800 shadow-sm'
                      : 'text-slate-500 hover:text-slate-700'
                  )}
                  data-testid={`tab-${m}`}
                >
                  {m === 'signin' ? 'Sign In' : 'Create Account'}
                </button>
              ))}
            </div>

            <form onSubmit={handleSubmit(onSubmit)} className="space-y-3.5 mb-5">
              {mode === 'signup' && (
                <div>
                  <Label className="text-sm font-semibold text-slate-700">Full Name</Label>
                  <Input
                    {...register('fullName')}
                    type="text"
                    placeholder="e.g. Ramesh Kumar"
                    className="mt-1.5 h-11 rounded-xl border-slate-200 bg-slate-50 focus:bg-white text-sm"
                    autoComplete="name"
                    data-testid="input-fullname"
                  />
                  {errors.fullName && (
                    <p className="text-xs text-red-500 mt-1 flex items-center gap-1">
                      <AlertCircle className="w-3 h-3" />{errors.fullName.message}
                    </p>
                  )}
                </div>
              )}

              <div>
                <Label className="text-sm font-semibold text-slate-700">Email Address</Label>
                <Input
                  {...register('email')}
                  type="email"
                  placeholder="you@school.edu"
                  className="mt-1.5 h-11 rounded-xl border-slate-200 bg-slate-50 focus:bg-white text-sm"
                  autoComplete="email"
                  data-testid="input-email"
                />
                {errors.email && (
                  <p className="text-xs text-red-500 mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />{errors.email.message}
                  </p>
                )}
              </div>

              <div>
                <Label className="text-sm font-semibold text-slate-700">Password</Label>
                <div className="relative mt-1.5">
                  <Input
                    {...register('password')}
                    type={showPassword ? 'text' : 'password'}
                    placeholder="••••••••"
                    className="h-11 rounded-xl border-slate-200 bg-slate-50 focus:bg-white text-sm pr-10"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    data-testid="input-password"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                    tabIndex={-1}
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
                {errors.password && (
                  <p className="text-xs text-red-500 mt-1 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3" />{errors.password.message}
                  </p>
                )}
              </div>
            </form>

            {/* Role selector — ONLY in sign-up mode.
                Role is determined server-side from user_profiles.role
                during sign-in, so showing role pills there is misleading. */}
            {mode === 'signup' && (
              <div className="mb-5">
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-widest mb-3">
                  I am a…
                </p>
                <div className="grid grid-cols-3 gap-2.5">
                  {roleCards.map(card => {
                    const Icon = card.icon
                    const isSelected = selectedRole === card.role
                    return (
                      <button
                        key={card.role}
                        type="button"
                        onClick={() => { setSelectedRole(card.role); setAuthError(null) }}
                        className={cn(
                          'relative flex flex-col items-center gap-2 p-3.5 rounded-2xl border-2 transition-all duration-200 cursor-pointer',
                          'hover:scale-[1.03] hover:shadow-md active:scale-[0.98]',
                          isSelected ? 'shadow-lg scale-[1.03]' : 'border-slate-200 bg-white hover:border-slate-300'
                        )}
                        style={isSelected ? {
                          borderColor: card.accentBorder,
                          backgroundColor: card.accentBg,
                          boxShadow: `0 8px 24px ${card.accent}25`,
                        } : {}}
                        data-testid={`role-card-${card.role}`}
                      >
                        {isSelected && (
                          <div className="absolute top-2 right-2 w-2 h-2 rounded-full" style={{ backgroundColor: card.accent }} />
                        )}
                        <div
                          className="w-9 h-9 rounded-xl flex items-center justify-center transition-all"
                          style={isSelected ? { backgroundColor: card.accent } : { backgroundColor: '#f1f5f9' }}
                        >
                          <Icon size={18} className={isSelected ? 'text-white' : 'text-slate-500'} />
                        </div>
                        <div className="text-center">
                          <p className="text-xs font-bold leading-none" style={{ color: isSelected ? card.accentText : '#374151' }}>
                            {card.label}
                          </p>
                          <p className="text-[9px] text-slate-500 mt-0.5 leading-tight">{card.description}</p>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {authError && (
              <div className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-xl px-4 py-3 mb-4">
                <AlertCircle className="w-4 h-4 text-red-500 mt-0.5 shrink-0" />
                <p className="text-sm text-red-600" data-testid="auth-error">{authError}</p>
              </div>
            )}

            <button
              type="button"
              onClick={handleSubmit(onSubmit)}
              disabled={loading}
              className="w-full rounded-2xl text-white font-bold text-base transition-all duration-200 hover:scale-[1.01] active:scale-[0.99] disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2 shadow-lg"
              style={{
                height: '52px',
                background: loading ? '#94a3b8' : `linear-gradient(135deg, ${buttonAccent} 0%, ${buttonAccent}cc 100%)`,
                boxShadow: loading ? 'none' : `0 8px 24px ${buttonAccent}40`,
              }}
              data-testid="button-submit"
            >
              {loading ? (
                <>
                  <svg className="animate-spin w-4 h-4" viewBox="0 0 24 24" fill="none">
                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
                  </svg>
                  {mode === 'signup' ? 'Creating account…' : 'Signing in…'}
                </>
              ) : mode === 'signup' ? (
                <>
                  <CheckCircle2 size={18} />
                  {buttonLabel}
                </>
              ) : (
                buttonLabel
              )}
            </button>

            <p className="text-center text-xs text-slate-400 mt-4">
              {mode === 'signin' ? (
                <>
                  New to BusMitra?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signup')}
                    className="text-blue-500 font-semibold hover:text-blue-700 transition-colors"
                  >
                    Create an account
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="text-blue-500 font-semibold hover:text-blue-700 transition-colors"
                  >
                    Sign in
                  </button>
                </>
              )}
            </p>

          </div>
        </div>
      </div>
    </div>
  )
}
