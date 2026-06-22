import { useState, useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '@/lib/supabase'
import { useSchool } from '@/context/SchoolContext'
import { useToast } from '@/hooks/use-toast'
import { Bus, Driver, Route } from '@/types'
import DataTable from '@/components/DataTable'
import { Badge } from '@/components/ui/badge'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'

const NONE = '__none__'

const nullableUuid = (v: string | undefined | null): string | null => {
  if (!v || v === NONE) return null
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  return uuid.test(v) ? v : null
}

const schema = z.object({
  bus_number: z.string().min(1, 'Bus number required'),
  vehicle_number: z.string().min(1, 'Vehicle number required'),
  bus_capacity: z.number({ coerce: true }).min(1, 'Capacity must be at least 1'),
  driver_id: z.string().optional(),
  route_id: z.string().optional(),
  status: z.string().min(1, 'Status required'),
})

type FormData = z.infer<typeof schema>

export default function Buses() {
  const { schoolId } = useSchool()
  const { toast } = useToast()
  const [buses, setBuses] = useState<Bus[]>([])
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [routes, setRoutes] = useState<Route[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Bus | null>(null)
  const [saving, setSaving] = useState(false)

  const form = useForm<FormData>({ resolver: zodResolver(schema), defaultValues: { status: 'Active', bus_capacity: 40 } })

  useEffect(() => { if (schoolId) fetchAll(); else setLoading(false) }, [schoolId])

  const fetchAll = async () => {
    setLoading(true)
    const [b, d, r] = await Promise.all([
      supabase.from('buses').select('*').eq('school_id', schoolId).order('bus_number'),
      supabase.from('drivers').select('*').eq('school_id', schoolId),
      supabase.from('routes').select('*').eq('school_id', schoolId),
    ])
    setBuses(b.data || [])
    setDrivers(d.data || [])
    setRoutes(r.data || [])
    setLoading(false)
  }

  const openAdd = () => {
    setEditTarget(null)
    form.reset({ bus_number: '', vehicle_number: '', bus_capacity: 40, driver_id: NONE, route_id: NONE, status: 'Active' })
    setDialogOpen(true)
  }

  const openEdit = (row: Bus) => {
    setEditTarget(row)
    form.reset({
      bus_number: row.bus_number,
      vehicle_number: row.vehicle_number,
      bus_capacity: row.bus_capacity,
      driver_id: row.driver_id || NONE,
      route_id: row.route_id || NONE,
      status: row.status,
    })
    setDialogOpen(true)
  }

  const onSubmit = async (data: FormData) => {
    setSaving(true)
    try {
      const newDriverId = nullableUuid(data.driver_id)
      const newRouteId = nullableUuid(data.route_id)
      const payload = {
        bus_number: data.bus_number,
        vehicle_number: data.vehicle_number,
        bus_capacity: data.bus_capacity,
        status: data.status,
        school_id: schoolId,
        driver_id: newDriverId,
        route_id: newRouteId,
      }

      let savedId: string
      if (editTarget) {
        const { error } = await supabase.from('buses').update(payload).eq('id', editTarget.id)
        if (error) throw error
        savedId = editTarget.id
        toast({ title: 'Bus updated' })
      } else {
        const { data: ins, error } = await supabase.from('buses').insert([payload]).select('id').single()
        if (error) throw error
        savedId = ins!.id
        toast({ title: 'Bus added' })
      }

      // Defensive bilateral sync (DB trigger does this too).
      // 1) Clear this bus from any driver previously holding it
      await supabase.from('drivers').update({ assigned_bus_id: null })
        .eq('assigned_bus_id', savedId)
        .neq('id', newDriverId || '00000000-0000-0000-0000-000000000000')

      // 2) Set this bus on the newly selected driver (if any)
      if (newDriverId) {
        await supabase.from('drivers').update({ assigned_bus_id: savedId }).eq('id', newDriverId)
      }

      setDialogOpen(false)
      fetchAll()
    } catch (e: unknown) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async (row: Bus) => {
    const { error } = await supabase.from('buses').delete().eq('id', row.id)
    if (error) toast({ title: 'Error', description: error.message, variant: 'destructive' })
    else { toast({ title: 'Bus deleted' }); fetchAll() }
  }

  const getDriverName = (driverId?: string) => {
    if (!driverId) return '—'
    return drivers.find(d => d.id === driverId)?.driver_name || '—'
  }

  const getRouteName = (routeId?: string) => {
    if (!routeId) return '—'
    return routes.find(r => r.id === routeId)?.route_name || '—'
  }

  const columns = [
    { key: 'bus_number', label: 'Bus No.' },
    { key: 'vehicle_number', label: 'Vehicle No.' },
    { key: 'bus_capacity', label: 'Capacity', render: (row: Bus) => `${row.bus_capacity} seats` },
    { key: 'driver_id', label: 'Driver', render: (row: Bus) => getDriverName(row.driver_id) },
    { key: 'route_id', label: 'Route', render: (row: Bus) => getRouteName(row.route_id) },
    { key: 'status', label: 'Status', render: (row: Bus) => (
      <Badge variant={row.status === 'Active' ? 'success' : 'secondary'}>{row.status}</Badge>
    )},
  ]

  // Drivers already assigned to a different bus shouldn't be re-pickable here.
  const availableDrivers = drivers.filter(d =>
    !d.assigned_bus_id || d.assigned_bus_id === editTarget?.id
  )

  return (
    <>
      <DataTable
        title="Buses"
        description="Manage the school bus fleet"
        data={buses}
        columns={columns}
        loading={loading}
        onAdd={openAdd}
        onEdit={openEdit}
        onDelete={onDelete}
        onRefresh={fetchAll}
        searchPlaceholder="Search by bus or vehicle number..."
        searchKeys={['bus_number', 'vehicle_number']}
        getRowId={(r) => r.id}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editTarget ? 'Edit Bus' : 'Add Bus'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Bus Number *</Label>
                <Input {...form.register('bus_number')} data-testid="input-bus-number" className="mt-1" />
                {form.formState.errors.bus_number && <p className="text-xs text-destructive mt-1">{form.formState.errors.bus_number.message}</p>}
              </div>
              <div>
                <Label>Vehicle Number *</Label>
                <Input {...form.register('vehicle_number')} placeholder="e.g. MH-12-AB-1234" data-testid="input-vehicle-number" className="mt-1" />
                {form.formState.errors.vehicle_number && <p className="text-xs text-destructive mt-1">{form.formState.errors.vehicle_number.message}</p>}
              </div>
              <div>
                <Label>Bus Capacity *</Label>
                <Input type="number" {...form.register('bus_capacity', { valueAsNumber: true })} data-testid="input-capacity" className="mt-1" />
                {form.formState.errors.bus_capacity && <p className="text-xs text-destructive mt-1">{form.formState.errors.bus_capacity.message}</p>}
              </div>
              <div>
                <Label>Status *</Label>
                <Select value={form.watch('status')} onValueChange={(v) => form.setValue('status', v)}>
                  <SelectTrigger data-testid="select-status" className="mt-1">
                    <SelectValue placeholder="Select status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Active">Active</SelectItem>
                    <SelectItem value="Inactive">Inactive</SelectItem>
                    <SelectItem value="Maintenance">Maintenance</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Assigned Driver</Label>
                <Select
                  value={form.watch('driver_id') || NONE}
                  onValueChange={(v) => form.setValue('driver_id', v)}
                >
                  <SelectTrigger data-testid="select-driver" className="mt-1">
                    <SelectValue placeholder="Select driver" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>None</SelectItem>
                    {availableDrivers.map(d => (
                      <SelectItem key={d.id} value={d.id}>{d.driver_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Assigned Route</Label>
                <Select
                  value={form.watch('route_id') || NONE}
                  onValueChange={(v) => form.setValue('route_id', v)}
                >
                  <SelectTrigger data-testid="select-route" className="mt-1">
                    <SelectValue placeholder="Select route" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>None</SelectItem>
                    {routes.map(r => (
                      <SelectItem key={r.id} value={r.id}>{r.route_name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving} data-testid="button-save-bus">
                {saving ? 'Saving...' : editTarget ? 'Update' : 'Add Bus'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
