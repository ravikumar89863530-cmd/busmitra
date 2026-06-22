import { useEffect, useRef, useState } from 'react'
import { Bus, MapPin, Users, Navigation, CheckCircle, Clock, Phone, ScanLine, Radio } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { Driver, Bus as BusType, Route, Student } from '@/types'
import { BrowserMultiFormatReader } from '@zxing/browser'

interface Trip {
  id: string
  status: 'active' | 'completed' | 'cancelled'
  started_at: string
  ended_at?: string | null
}

export default function DriverDashboard() {
  const { profile, claimRoleRecord } = useAuth()
  const { toast } = useToast()

  const [driver, setDriver] = useState<Driver | null>(null)
  const [bus, setBus] = useState<BusType | null>(null)
  const [route, setRoute] = useState<Route | null>(null)
  const [students, setStudents] = useState<Student[]>([])
  const [trip, setTrip] = useState<Trip | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [claiming, setClaiming] = useState(false)
  const [coords, setCoords] = useState<{ lat: number; lng: number; speed?: number | null } | null>(null)

  // GPS state
  const watchIdRef = useRef<number | null>(null)
  const lastPushRef = useRef<number>(0)

  // QR scanner state
  const [scannerOpen, setScannerOpen] = useState(false)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const codeReaderRef = useRef<BrowserMultiFormatReader | null>(null)
  const lastScanRef = useRef<{ id: string; at: number } | null>(null)

  useEffect(() => {
    if (profile?.reference_id) fetchDriverData()
    else setLoading(false)
  }, [profile?.reference_id])

  // Resume an in-flight trip if the page reloads
  useEffect(() => {
    if (!driver) return
    supabase
      .from('trips')
      .select('id, status, started_at, ended_at')
      .eq('driver_id', driver.id)
      .eq('status', 'active')
      .order('started_at', { ascending: false })
      .limit(1)
      .then(({ data }) => {
        const t = data?.[0] as Trip | undefined
        if (t) setTrip(t)
      })
  }, [driver?.id])

  // Start/stop GPS broadcast when trip toggles
  useEffect(() => {
    if (!trip || !bus) return
    if (!('geolocation' in navigator)) {
      toast({ title: 'Geolocation not available in this browser', variant: 'destructive' })
      return
    }
    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, speed } = pos.coords
        setCoords({ lat: latitude, lng: longitude, speed })
        // Throttle DB inserts to ≥ 5s
        const now = Date.now()
        if (now - lastPushRef.current < 5000) return
        lastPushRef.current = now
        supabase.from('bus_locations').insert([{
          trip_id: trip.id,
          bus_id: bus.id,
          lat: latitude,
          lng: longitude,
          speed_kmh: speed != null ? Number(speed) * 3.6 : null,
        }]).then(({ error }) => {
          if (error) console.warn('[BusMitra] location insert error:', error.message)
        })
      },
      (err) => {
        toast({ title: 'GPS error', description: err.message, variant: 'destructive' })
      },
      { enableHighAccuracy: true, maximumAge: 2000, timeout: 15000 }
    )
    watchIdRef.current = id
    return () => {
      if (watchIdRef.current != null) navigator.geolocation.clearWatch(watchIdRef.current)
      watchIdRef.current = null
    }
  }, [trip?.id, bus?.id])

  const fetchDriverData = async () => {
    setLoading(true)
    const { data: driverData } = await supabase
      .from('drivers').select('*').eq('id', profile!.reference_id!).single()
    if (driverData) {
      setDriver(driverData)
      if (driverData.assigned_bus_id) {
        const { data: busData } = await supabase
          .from('buses').select('*').eq('id', driverData.assigned_bus_id).single()
        if (busData) {
          setBus(busData)
          if (busData.route_id) {
            const { data: routeData } = await supabase
              .from('routes').select('*').eq('id', busData.route_id).single()
            setRoute(routeData)
          }
          const { data: studentsData } = await supabase
            .from('students').select('*').eq('assigned_bus_id', busData.id)
          setStudents(studentsData || [])
        }
      }
    }
    setLoading(false)
  }

  const handleClaim = async () => {
    setClaiming(true)
    const res = await claimRoleRecord()
    setClaiming(false)
    if (res.ok) {
      toast({ title: 'Account linked!' })
    } else {
      toast({
        title: 'Could not auto-link',
        description: res.reason || 'Ask your school administrator to link you from the Drivers page.',
        variant: 'destructive',
      })
    }
  }

  const startTrip = async () => {
    if (!driver || !bus || !profile?.school_id) {
      toast({ title: 'Cannot start trip', description: 'No bus is assigned to you.', variant: 'destructive' })
      return
    }
    setBusy(true)
    const { data, error } = await supabase
      .from('trips')
      .insert([{ school_id: profile.school_id, bus_id: bus.id, driver_id: driver.id, status: 'active' }])
      .select('id, status, started_at, ended_at')
      .single()
    setBusy(false)
    if (error) {
      toast({ title: 'Error starting trip', description: error.message, variant: 'destructive' })
      return
    }
    setTrip(data as Trip)
    toast({ title: 'Trip started', description: 'GPS tracking is active.' })

    // Notify parents
    await supabase.from('notifications').insert([{
      school_id: profile.school_id,
      title: 'Bus trip started',
      message: `Bus ${bus.bus_number} has started its trip.`,
      type: 'info',
      target_role: 'parent',
    }])
  }

  const endTrip = async () => {
    if (!trip) return
    setBusy(true)
    const { error } = await supabase
      .from('trips')
      .update({ status: 'completed', ended_at: new Date().toISOString() })
      .eq('id', trip.id)
    setBusy(false)
    if (error) {
      toast({ title: 'Error ending trip', description: error.message, variant: 'destructive' })
      return
    }
    setTrip(null)
    setCoords(null)
    toast({ title: 'Trip ended' })

    if (profile?.school_id && bus) {
      await supabase.from('notifications').insert([{
        school_id: profile.school_id,
        title: 'Bus trip ended',
        message: `Bus ${bus.bus_number} has completed its trip.`,
        type: 'info',
        target_role: 'parent',
      }])
    }
  }

  // ── QR Scanner ───────────────────────────────────────────────────────────
  useEffect(() => {
    if (!scannerOpen) return
    const reader = new BrowserMultiFormatReader()
    codeReaderRef.current = reader

    let stopped = false
    ;(async () => {
      try {
        const devices = await BrowserMultiFormatReader.listVideoInputDevices()
        const back = devices.find(d => /back|rear|environment/i.test(d.label)) || devices[0]
        if (!back || !videoRef.current) {
          toast({ title: 'No camera found', variant: 'destructive' })
          setScannerOpen(false)
          return
        }
        await reader.decodeFromVideoDevice(back.deviceId, videoRef.current, (result, _err, controls) => {
          if (stopped) { controls.stop(); return }
          if (!result) return
          const text = result.getText()
          if (!text.startsWith('bm:')) return
          const studentId = text.slice(3)
          // Debounce duplicate scans for the same QR within 3s
          const now = Date.now()
          if (lastScanRef.current?.id === studentId && now - lastScanRef.current.at < 3000) return
          lastScanRef.current = { id: studentId, at: now }
          markAttendance(studentId)
        })
      } catch (e) {
        toast({ title: 'Scanner error', description: (e as Error).message, variant: 'destructive' })
        setScannerOpen(false)
      }
    })()

    return () => {
      stopped = true
      try {
        const v = videoRef.current
        const stream = v?.srcObject as MediaStream | null
        stream?.getTracks().forEach(t => t.stop())
      } catch { /* ignore */ }
    }
  }, [scannerOpen])

  const markAttendance = async (studentId: string) => {
    const student = students.find(s => s.id === studentId)
    if (!student) {
      toast({ title: 'Unknown student', description: 'This QR is not for any student on your bus.', variant: 'destructive' })
      return
    }
    const today = new Date().toISOString().slice(0, 10)
    const { error } = await supabase
      .from('attendance')
      .upsert(
        [{ school_id: profile!.school_id!, student_id: studentId, date: today, status: 'Present' }],
        { onConflict: 'school_id,student_id,date' }
      )
    if (error) {
      toast({ title: 'Attendance error', description: error.message, variant: 'destructive' })
      return
    }
    toast({ title: 'Marked present', description: student.student_name })

    // Notify parent
    if (student.parent_id) {
      const { data: parentProfile } = await supabase
        .from('user_profiles').select('user_id')
        .eq('reference_id', student.parent_id).eq('role', 'parent').maybeSingle()
      if (parentProfile?.user_id) {
        await supabase.from('notifications').insert([{
          school_id: profile!.school_id!,
          title: 'Boarded the bus',
          message: `${student.student_name} boarded bus ${bus?.bus_number} at ${new Date().toLocaleTimeString()}`,
          type: 'success',
          target_user_id: parentProfile.user_id,
        }])
      }
    }
  }

  const initial = (name?: string) => (name?.trim()?.[0] || '?').toUpperCase()

  if (loading) {
    return (
      <div className="space-y-4">
        {[...Array(3)].map((_, i) =>
          <Card key={i}><CardContent className="p-6"><div className="h-20 bg-muted animate-pulse rounded" /></CardContent></Card>
        )}
      </div>
    )
  }

  if (!profile?.reference_id) {
    return (
      <Card>
        <CardContent className="p-10 text-center">
          <Bus className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="font-medium">Driver profile not linked</p>
          <p className="text-sm text-muted-foreground mt-1 mb-4">
            Click below to auto-link by your name/email, or ask your administrator to link you on the Drivers page.
          </p>
          <Button onClick={handleClaim} disabled={claiming} data-testid="button-verify-identity">
            {claiming ? 'Verifying…' : 'Verify my identity'}
          </Button>
        </CardContent>
      </Card>
    )
  }

  if (!driver) {
    return (
      <Card>
        <CardContent className="p-10 text-center">
          <Bus className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="font-medium">Driver profile not found</p>
          <p className="text-sm text-muted-foreground mt-1">Your profile reference is set but the driver record could not be loaded.</p>
        </CardContent>
      </Card>
    )
  }

  const tripActive = !!trip

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-bold">Driver Panel</h1>
          <p className="text-muted-foreground text-sm mt-1">Welcome, {driver.driver_name}</p>
        </div>
        <Badge variant={driver.status === 'Active' ? 'success' : 'secondary'} className="text-sm px-3 py-1">{driver.status}</Badge>
      </div>

      {/* Trip control */}
      <Card className={tripActive ? 'border-emerald-300 bg-emerald-50/50' : ''}>
        <CardContent className="p-6">
          <div className="flex items-center justify-between flex-wrap gap-4">
            <div className="flex items-center gap-3">
              <div className={`w-3 h-3 rounded-full ${tripActive ? 'bg-emerald-500 animate-pulse' : 'bg-gray-300'}`} />
              <div>
                <p className="font-semibold">{tripActive ? 'Trip In Progress' : 'No Active Trip'}</p>
                <p className="text-sm text-muted-foreground">
                  {tripActive
                    ? coords
                      ? <>GPS: <span className="font-mono">{coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}</span></>
                      : 'Waiting for GPS fix…'
                    : 'Start a trip to enable tracking'}
                </p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                onClick={() => setScannerOpen(s => !s)}
                variant="outline"
                disabled={!tripActive}
                data-testid="button-toggle-scanner"
              >
                <ScanLine className="w-4 h-4 mr-2" />
                {scannerOpen ? 'Close Scanner' : 'Scan QR'}
              </Button>
              <Button
                onClick={tripActive ? endTrip : startTrip}
                disabled={busy || !bus}
                variant={tripActive ? 'destructive' : 'default'}
                data-testid="button-toggle-trip"
              >
                <Navigation className="w-4 h-4 mr-2" />
                {tripActive ? 'End Trip' : 'Start Trip'}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* QR Scanner panel */}
      {scannerOpen && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Radio size={16} className="text-emerald-600 animate-pulse" />
              QR Scanner
            </CardTitle>
          </CardHeader>
          <CardContent>
            <video ref={videoRef} className="w-full max-w-md mx-auto rounded-lg bg-black aspect-video" muted playsInline />
            <p className="text-xs text-muted-foreground text-center mt-2">
              Point the camera at a student's QR. Attendance is marked automatically.
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        {/* Driver profile */}
        <Card>
          <CardHeader><CardTitle className="text-base">My Profile</CardTitle></CardHeader>
          <CardContent className="space-y-3">
            {[
              { icon: Phone, label: 'Mobile', value: driver.mobile_number },
              { icon: CheckCircle, label: 'License', value: driver.license_number },
              { icon: Clock, label: 'Expiry', value: driver.license_expiry_date || 'N/A' },
              { icon: MapPin, label: 'Address', value: driver.address || 'N/A' },
            ].map(item => (
              <div key={item.label} className="flex items-start gap-2">
                <item.icon size={15} className="text-muted-foreground mt-0.5 flex-shrink-0" />
                <div>
                  <p className="text-xs text-muted-foreground">{item.label}</p>
                  <p className="text-sm font-medium">{item.value}</p>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        {/* Bus details */}
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><Bus size={16} />Assigned Bus</CardTitle></CardHeader>
          <CardContent>
            {bus ? (
              <div className="space-y-3">
                {[
                  { label: 'Bus Number', value: bus.bus_number },
                  { label: 'Vehicle Number', value: bus.vehicle_number },
                  { label: 'Capacity', value: `${bus.bus_capacity} seats` },
                  { label: 'Status', value: <Badge variant={bus.status === 'Active' ? 'success' : 'secondary'}>{bus.status}</Badge> },
                ].map(item => (
                  <div key={item.label} className="flex items-center justify-between py-1 border-b last:border-0">
                    <span className="text-sm text-muted-foreground">{item.label}</span>
                    <span className="text-sm font-medium">{item.value}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground py-4 text-center">No bus assigned yet.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Route */}
      {route && (
        <Card>
          <CardHeader><CardTitle className="text-base flex items-center gap-2"><MapPin size={16} />Route Details</CardTitle></CardHeader>
          <CardContent>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              {[
                { label: 'Route Name', value: route.route_name },
                { label: 'Route No.', value: route.route_number },
                { label: 'Distance', value: route.distance ? `${route.distance} km` : 'N/A' },
                { label: 'Est. Time', value: route.estimated_time || 'N/A' },
              ].map(item => (
                <div key={item.label}>
                  <p className="text-xs text-muted-foreground">{item.label}</p>
                  <p className="text-sm font-semibold mt-0.5">{item.value}</p>
                </div>
              ))}
            </div>
            {route.pickup_points && (
              <div className="mt-4 p-3 bg-muted rounded-lg">
                <p className="text-xs font-medium text-muted-foreground mb-1">Pickup Stops</p>
                <p className="text-sm">{route.pickup_points}</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {/* Student list */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Users size={16} />
            Assigned Students
            <Badge variant="secondary" className="ml-auto">{students.length}</Badge>
          </CardTitle>
        </CardHeader>
        <CardContent>
          {students.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">No students assigned to this bus.</p>
          ) : (
            <div className="space-y-2">
              {students.map(s => (
                <div key={s.id} className="flex items-center gap-3 py-2 border-b last:border-0">
                  <div className="w-7 h-7 rounded-full bg-orange-100 flex items-center justify-center text-orange-700 font-bold text-xs">
                    {initial(s.student_name)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">{s.student_name}</p>
                    <p className="text-xs text-muted-foreground">Class {s.class}{s.section ? `-${s.section}` : ''}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground">Pickup</p>
                    <p className="text-xs font-medium">{s.pickup_point || '—'}</p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
