import { Route, Switch, useLocation, Redirect } from 'wouter'
import { useEffect } from 'react'
import { AuthProvider, useAuth } from '@/context/AuthContext'
import { SchoolProvider } from '@/context/SchoolContext'
import { Toaster } from '@/components/ui/toaster'
import { Bus } from 'lucide-react'

// Layouts
import Layout from '@/components/Layout'
import RoleLayout from '@/components/layouts/RoleLayout'

// Pages
import Landing from '@/pages/Landing'
import Login from '@/pages/Login'
import AccessDenied from '@/pages/AccessDenied'

// Admin pages (school_admin)
import Dashboard from '@/pages/Dashboard'
import Students from '@/pages/Students'
import Parents from '@/pages/Parents'
import Drivers from '@/pages/Drivers'
import Buses from '@/pages/Buses'
import Routes from '@/pages/Routes'
import Staff from '@/pages/Staff'
import Setup from '@/pages/Setup'
import Notifications from '@/pages/Notifications'

// Teacher dashboard
import TeacherDashboard from '@/pages/teacher/TeacherDashboard'

// Role dashboards
import ParentDashboard from '@/pages/parent/ParentDashboard'
import DriverDashboard from '@/pages/driver/DriverDashboard'

import { LayoutDashboard, Users, Home, Navigation, UserCheck, Bell } from 'lucide-react'

const parentNav = [
  { href: '/parent', label: 'My Children', icon: Home },
  { href: '/parent/notifications', label: 'Notifications', icon: Bell },
]

const driverNav = [
  { href: '/driver', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/driver/trip', label: 'Trip Control', icon: Navigation },
  { href: '/driver/students', label: 'My Students', icon: Users },
]

const teacherNav = [
  { href: '/teacher', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/teacher/students', label: 'Students', icon: UserCheck },
]

// ─── Loading screen ──────────────────────────────────────────
function LoadingScreen() {
  return (
    <div className="min-h-screen bg-background flex items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="w-12 h-12 rounded-2xl bg-primary flex items-center justify-center animate-pulse">
          <Bus className="w-6 h-6 text-white" />
        </div>
        <p className="text-sm text-muted-foreground">Loading BusMitra…</p>
      </div>
    </div>
  )
}

// ─── No-profile screen ───────────────────────────────────────
function NoProfileScreen() {
  const { signOut } = useAuth()
  return (
    <div className="min-h-screen flex items-center justify-center p-6">
      <div className="text-center max-w-sm">
        <div className="w-14 h-14 rounded-2xl bg-amber-100 flex items-center justify-center mx-auto mb-4">
          <Bus className="w-7 h-7 text-amber-600" />
        </div>
        <h2 className="font-bold text-lg text-foreground mb-2">Profile Not Found</h2>
        <p className="text-sm text-muted-foreground mb-4">
          Your account exists but no user profile was found. Ask your administrator to
          run <code className="px-1 bg-muted rounded text-xs">supabase-schema.sql</code> and create your user record.
        </p>
        <button onClick={signOut} className="text-sm text-blue-600 underline hover:text-blue-800">
          Sign out and try again
        </button>
      </div>
    </div>
  )
}

// ─── App router ──────────────────────────────────────────────
function AppRouter() {
  const { role, loading, session } = useAuth()
  const [location, setLocation] = useLocation()

  // Once authenticated, redirect away from landing/login to the role dashboard
  useEffect(() => {
    if (loading || !session || !role) return
    if (location === '/' || location === '/login') {
      if (role === 'school_admin' || role === 'super_admin') setLocation('/dashboard')
      else if (role === 'parent') setLocation('/parent')
      else if (role === 'driver') setLocation('/driver')
      else if (role === 'teacher') setLocation('/teacher')
    }
  }, [loading, session, role, location])

  if (loading) return <LoadingScreen />

  // ── Not authenticated ────────────────────────────────────
  if (!session) {
    if (location === '/login') return <Login />
    return <Landing />
  }

  // ── Authenticated but no profile ─────────────────────────
  if (!role) return <NoProfileScreen />

  // ── ADMIN (school_admin or super_admin) ──────────────────
  if (role === 'school_admin' || role === 'super_admin') {
    return (
      <SchoolProvider>
        <Layout>
          <Switch>
            <Route path="/dashboard" component={Dashboard} />
            <Route path="/students" component={Students} />
            <Route path="/parents" component={Parents} />
            <Route path="/drivers" component={Drivers} />
            <Route path="/buses" component={Buses} />
            <Route path="/routes" component={Routes} />
            <Route path="/staff" component={Staff} />
            <Route path="/notifications" component={Notifications} />
            <Route path="/setup" component={Setup} />
            {/* Block cross-role paths */}
            <Route path="/parent"><AccessDenied /></Route>
            <Route path="/driver"><AccessDenied /></Route>
            <Route path="/teacher"><AccessDenied /></Route>
            {/* Any other path → dashboard */}
            <Route><Redirect to="/dashboard" /></Route>
          </Switch>
        </Layout>
      </SchoolProvider>
    )
  }

  // ── PARENT ───────────────────────────────────────────────
  if (role === 'parent') {
    return (
      <RoleLayout navItems={parentNav} roleName="Parent Portal" roleColor="#059669" sectionLabel="Parent">
        <Switch>
          <Route path="/parent" component={ParentDashboard} />
          <Route path="/parent/notifications" component={ParentDashboard} />
          <Route path="/dashboard"><AccessDenied /></Route>
          <Route path="/driver"><AccessDenied /></Route>
          <Route path="/teacher"><AccessDenied /></Route>
          <Route><Redirect to="/parent" /></Route>
        </Switch>
      </RoleLayout>
    )
  }

  // ── DRIVER ───────────────────────────────────────────────
  if (role === 'driver') {
    return (
      <RoleLayout navItems={driverNav} roleName="Driver Panel" roleColor="#ea580c" sectionLabel="Driver">
        <Switch>
          <Route path="/driver" component={DriverDashboard} />
          <Route path="/driver/trip" component={DriverDashboard} />
          <Route path="/driver/students" component={DriverDashboard} />
          <Route path="/dashboard"><AccessDenied /></Route>
          <Route path="/parent"><AccessDenied /></Route>
          <Route path="/teacher"><AccessDenied /></Route>
          <Route><Redirect to="/driver" /></Route>
        </Switch>
      </RoleLayout>
    )
  }

  // ── TEACHER ──────────────────────────────────────────────
  if (role === 'teacher') {
    return (
      <RoleLayout navItems={teacherNav} roleName="Teacher Portal" roleColor="#7c3aed" sectionLabel="Teacher">
        <Switch>
          <Route path="/teacher" component={TeacherDashboard} />
          <Route path="/teacher/students" component={TeacherDashboard} />
          <Route path="/dashboard"><AccessDenied /></Route>
          <Route path="/parent"><AccessDenied /></Route>
          <Route path="/driver"><AccessDenied /></Route>
          <Route><Redirect to="/teacher" /></Route>
        </Switch>
      </RoleLayout>
    )
  }

  return <Landing />
}

// ─── Root ────────────────────────────────────────────────────
export default function App() {
  return (
    <AuthProvider>
      <AppRouter />
      <Toaster />
    </AuthProvider>
  )
}
