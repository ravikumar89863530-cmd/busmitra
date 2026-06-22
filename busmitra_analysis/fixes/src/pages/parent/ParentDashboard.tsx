import { useEffect, useState } from 'react'
import { MapPin, Bus, Clock, Phone, User, BookOpen, Bell, Radio, ShieldCheck } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { Student, Bus as BusType, Route } from '@/types'

interface BusLocation {
  bus_id: string
  lat: number
  lng: number
  speed_kmh?: number | null
  recorded_at: string
}

interface Notification {
  id: string
  title: string
  message: string
  type: string
  is_read: boolean
  created_at: string
}

export default function ParentDashboard() {
  const { profile, claimRoleRecord } = useAuth()
  const { toast } = useToast()

  const [children, setChildren] = useState<Student[]>([])
  const [busMap, setBusMap] = useState<Record<string, BusType>>({})
  const [routeMap, setRouteMap] = useState<Record<string, Route>>({})
  const [locations, setLocations] = useState<Record<string, BusLocation>>({})
  const [notifications, setNotifications] = useState<Notification[]>([])
  const [loading, setLoading] = useState(true)
  const [claiming, setClaiming] = useState(false)

  useEffect(() => {
    if (profile?.reference_id) {
      fetchChildren()
      fetchNotifications()
    } else {
      // No fallback to school-wide students (privacy bug). Show empty state.
      setLoading(false)
    }
  }, [profile?.reference_id])

  // ── Subscribe to live bus locations once we know the bus ids ─────────────
  useEffect(() => {
    const busIds = Object.keys(busMap)
    if (busIds.length === 0) return

    // Initial fetch of latest known location per bus
    supabase
      .from('bus_locations')
      .select('bus_id, lat, lng, speed_kmh, recorded_at')
      .in('bus_id', busIds)
      .order('recorded_at', { ascending: false })
      .limit(busIds.length * 5)
      .then(({ data }) => {
        if (!data) return
        const latest: Record<string, BusLocation> = {}
        for (const row of data as BusLocation[]) {
          if (!latest[row.bus_id]) latest[row.bus_id] = row
        }
        setLocations(prev => ({ ...prev, ...latest }))
      })

    const channel = supabase
      .channel(`bus-locations-${busIds.join('-')}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'bus_locations' },
        (payload) => {
          const row = payload.new as BusLocation
          if (busIds.includes(row.bus_id)) {
            setLocations(prev => ({ ...prev, [row.bus_id]: row }))
          }
        }
      )
      .subscribe()

    return () => { supabase.removeChannel(channel) }
  }, [Object.keys(busMap).join(',')])

  const fetchChildren = async () => {
    setLoading(true)
    const { data: studentData } = await supabase
      .from('students')
      .select('*')
      .eq('parent_id', profile!.reference_id!)

    setChildren(studentData || [])

    if (studentData && studentData.length > 0) {
      const busIds = [...new Set(studentData.map(s => s.assigned_bus_id).filter(Boolean))] as string[]
      if (busIds.length > 0) {
        const { data: busData } = await supabase.from('buses').select('*').in('id', busIds)
        const bm: Record<string, BusType> = {}
        busData?.forEach(b => { bm[b.id] = b })
        setBusMap(bm)

        const routeIds = [...new Set(busData?.map(b => b.route_id).filter(Boolean))] as string[]
        if (routeIds.length > 0) {
          const { data: routeData } = await supabase.from('routes').select('*').in('id', routeIds)
          const rm: Record<string, Route> = {}
          routeData?.forEach(r => { rm[r.id] = r })
          setRouteMap(rm)
        }
      }
    }
    setLoading(false)
  }

  const fetchNotifications = async () => {
    if (!profile?.school_id) return
    const { data } = await supabase
      .from('notifications')
      .select('*')
      .eq('school_id', profile.school_id)
      .order('created_at', { ascending: false })
      .limit(10)
    setNotifications((data as Notification[]) || [])
  }

  const handleClaim = async () => {
    setClaiming(true)
    const res = await claimRoleRecord()
    setClaiming(false)
    if (res.ok) {
      toast({ title: 'Account linked!', description: 'Loading your children…' })
    } else {
      toast({
        title: 'Could not auto-link',
        description: res.reason || 'Please ask your school administrator to link your account from the Parents page.',
        variant: 'destructive',
      })
    }
  }

  const initial = (name?: string) => (name?.trim()?.[0] || '?').toUpperCase()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Parent Portal</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Welcome, {profile?.full_name}. Track your child's transport.
        </p>
      </div>

      {loading ? (
        <div className="grid gap-4">
          {[...Array(2)].map((_, i) => (
            <Card key={i}><CardContent className="p-6"><div className="h-24 bg-muted animate-pulse rounded" /></CardContent></Card>
          ))}
        </div>
      ) : !profile?.reference_id ? (
        <Card>
          <CardContent className="p-10 text-center">
            <User className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="font-medium text-foreground">No children linked to your account</p>
            <p className="text-sm text-muted-foreground mt-1 mb-4 max-w-md mx-auto">
              Your account isn't connected to a parent record yet. Click below to try auto-linking
              by your email, or ask your school administrator to link you from the Parents page.
            </p>
            <Button onClick={handleClaim} disabled={claiming} data-testid="button-verify-identity">
              <ShieldCheck className="w-4 h-4 mr-2" />
              {claiming ? 'Verifying…' : 'Verify my identity'}
            </Button>
          </CardContent>
        </Card>
      ) : children.length === 0 ? (
        <Card>
          <CardContent className="p-10 text-center">
            <User className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="font-medium text-foreground">No students under your account</p>
            <p className="text-sm text-muted-foreground mt-1">
              Your account is linked but no students point to your parent record yet.
              Contact your school administrator.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {children.map(child => {
            const bus = child.assigned_bus_id ? busMap[child.assigned_bus_id] : null
            const route = bus?.route_id ? routeMap[bus.route_id] : null
            const live = bus ? locations[bus.id] : null
            return (
              <Card key={child.id} className="border-border hover:shadow-md transition-shadow">
                <CardHeader className="pb-3">
                  <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center font-bold text-emerald-700 text-lg">
                      {initial(child.student_name)}
                    </div>
                    <div>
                      <CardTitle className="text-base">{child.student_name}</CardTitle>
                      <p className="text-xs text-muted-foreground">
                        Class {child.class}{child.section ? `-${child.section}` : ''} &bull; Adm: {child.admission_number}
                      </p>
                    </div>
                    <Badge variant={child.gender === 'Male' ? 'default' : 'secondary'} className="ml-auto">{child.gender}</Badge>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-emerald-600 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">Pickup Point</p>
                        <p className="text-sm">{child.pickup_point || 'Not assigned'}</p>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <MapPin className="w-4 h-4 text-rose-600 mt-0.5 flex-shrink-0" />
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">Drop Point</p>
                        <p className="text-sm">{child.drop_point || 'Not assigned'}</p>
                      </div>
                    </div>
                    {bus && (
                      <div className="flex items-start gap-2">
                        <Bus className="w-4 h-4 text-blue-600 mt-0.5 flex-shrink-0" />
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">Assigned Bus</p>
                          <p className="text-sm">{bus.bus_number} ({bus.vehicle_number})</p>
                          <Badge variant={bus.status === 'Active' ? 'success' : 'secondary'} className="mt-0.5">{bus.status}</Badge>
                        </div>
                      </div>
                    )}
                    {route && (
                      <div className="flex items-start gap-2">
                        <Clock className="w-4 h-4 text-orange-600 mt-0.5 flex-shrink-0" />
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">Route</p>
                          <p className="text-sm">{route.route_name}</p>
                          {route.estimated_time && <p className="text-xs text-muted-foreground">ETA: {route.estimated_time}</p>}
                        </div>
                      </div>
                    )}
                    {child.emergency_contact && (
                      <div className="flex items-start gap-2">
                        <Phone className="w-4 h-4 text-purple-600 mt-0.5 flex-shrink-0" />
                        <div>
                          <p className="text-xs font-medium text-muted-foreground">Emergency Contact</p>
                          <p className="text-sm">{child.emergency_contact}</p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Live tracking */}
                  {bus && (
                    <div className={`rounded-lg border p-3 ${live ? 'bg-emerald-50 border-emerald-200' : 'bg-muted border-border'}`}>
                      <div className="flex items-center gap-2 mb-1">
                        <Radio className={`w-4 h-4 ${live ? 'text-emerald-600 animate-pulse' : 'text-muted-foreground'}`} />
                        <p className="text-xs font-medium">
                          {live ? 'Bus is live' : 'Bus offline (no trip active)'}
                        </p>
                      </div>
                      {live && (
                        <p className="text-xs text-muted-foreground">
                          Lat <span className="font-mono">{Number(live.lat).toFixed(5)}</span> &nbsp;·&nbsp;
                          Lng <span className="font-mono">{Number(live.lng).toFixed(5)}</span>
                          {live.speed_kmh != null && <> &nbsp;·&nbsp; {Number(live.speed_kmh).toFixed(0)} km/h</>}
                          <br />
                          Updated {new Date(live.recorded_at).toLocaleTimeString()}
                        </p>
                      )}
                    </div>
                  )}
                </CardContent>
              </Card>
            )
          })}
        </div>
      )}

      <Card>
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><Bell size={16} />Notifications</CardTitle></CardHeader>
        <CardContent>
          {notifications.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">No new notifications.</p>
          ) : (
            <div className="space-y-2">
              {notifications.map(n => (
                <div key={n.id} className="flex items-start gap-3 py-2 border-b last:border-0">
                  <div className={`w-2 h-2 rounded-full mt-1.5 ${n.is_read ? 'bg-muted' : 'bg-emerald-500'}`} />
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">{n.title}</p>
                    <p className="text-xs text-muted-foreground">{n.message}</p>
                  </div>
                  <span className="text-xs text-muted-foreground">{new Date(n.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-base flex items-center gap-2"><BookOpen size={16} />Attendance Summary</CardTitle></CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground text-center py-6">
            Attendance records will appear here once the driver scans your child's QR.
          </p>
        </CardContent>
      </Card>
    </div>
  )
}
