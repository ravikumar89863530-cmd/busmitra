import { useState, useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '@/lib/supabase'
import { useSchool } from '@/context/SchoolContext'
import { useToast } from '@/hooks/use-toast'
import { Driver, Bus } from '@/types'
import DataTable from '@/components/DataTable'
import LinkUserDialog from '@/components/LinkUserDialog'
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
import { Link as LinkIcon } from 'lucide-react'

const NONE = '__none__'

const nullableUuid = (v: string | undefined | null): string | null => {
  if (!v || v === NONE) return null
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  return uuid.test(v) ? v : null
}

const schema = z.object({
  driver_name: z.string().min(2, 'Name required'),
  mobile_number: z.string().min(10, 'Valid mobile required'),
  address: z.string().optional(),
  license_number: z.string().min(1, 'License number required'),
  license_expiry_date: z.string().optional(),
  aadhaar_number: z.string().optional(),
  assigned_bus_id: z.string().optional(),
  status: z.string().min(1, 'Status required'),
})

type FormData = z.infer<typeof schema>

export default function Drivers() {
  const { schoolId } = useSchool()
  const { toast } = useToast()
  const [drivers, setDrivers] = useState<Driver[]>([])
  const [buses, setBuses] = useState<Bus[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Driver | null>(null)
  const [saving, setSaving] = useState(false)

  // Link-user dialog
  const [linkTarget, setLinkTarget] = useState<Driver | null>(null)

  const form = useForm<FormData>({ resolver: zodResolver(schema), defaultValues: { status: 'Active' } })

  useEffect(() => { if (schoolId) fetchAll(); else setLoading(false) }, [schoolId])

  const fetchAll = async () => {
    setLoading(true)
    const [d, b] = await Promise.all([
      supabase.from('drivers').select('*').eq('school_id', schoolId).order('driver_name'),
      supabase.from('buses').select('*').eq('school_id', schoolId),
    ])
    setDrivers(d.data || [])
    setBuses(b.data || [])
    setLoading(false)
  }

  const openAdd = () => {
    setEditTarget(null)
    form.reset({
      driver_name: '', mobile_number: '', address: '', license_number: '',
      license_expiry_date: '', aadhaar_number: '', assigned_bus_id: NONE, status: 'Active',
    })
    setDialogOpen(true)
  }

  const openEdit = (row: Driver) => {
    setEditTarget(row)
    form.reset({
      driver_name: row.driver_name,
      mobile_number: row.mobile_number,
      address: row.address || '',
      license_number: row.license_number,
      license_expiry_date: row.license_expiry_date || '',
      aadhaar_number: row.aadhaar_number || '',
      assigned_bus_id: row.assigned_bus_id || NONE,
      status: row.status,
    })
    setDialogOpen(true)
  }

  const onSubmit = async (data: FormData) => {
    setSaving(true)
    try {
      const newBusId = nullableUuid(data.assigned_bus_id)
      const payload = {
        driver_name: data.driver_name,
        mobile_number: data.mobile_number,
        address: data.address || null,
        license_number: data.license_number,
        license_expiry_date: data.license_expiry_date || null,
        aadhaar_number: data.aadhaar_number || null,
        status: data.status,
        school_id: schoolId,
        assigned_bus_id: newBusId,
      }

      let savedId: string
      if (editTarget) {
        const { error } = await supabase.from('drivers').update(payload).eq('id', editTarget.id)
        if (error) throw error
        savedId = editTarget.id
        toast({ title: 'Driver updated' })
      } else {
        const { data: ins, error } = await supabase.from('drivers').insert([payload]).select('id').single()
        if (error) throw error
        savedId = ins!.id
        toast({ title: 'Driver added' })
      }

      // Defensive bilateral sync — the DB trigger will also do this, but
      // updating the client-side bus row here avoids a stale UI on next fetch.
      // 1) Clear this driver from any bus that previously had them
      await supabase.from('buses').update({ driver_id: null })
        .eq('driver_id', savedId)
        .neq('id', newBusId || '00000000-0000-0000-0000-000000000000')

      // 2) Set this driver on the newly selected bus (if any)
      if (newBusId) {
        await supabase.from('buses').update({ driver_id: savedId }).eq('id', newBusId)
      }

      setDialogOpen(false)
      fetchAll()
    } catch (e: unknown) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async (row: Driver) => {
    const { error } = await supabase.from('drivers').delete().eq('id', row.id)
    if (error) toast({ title: 'Error', description: error.message, variant: 'destructive' })
    else { toast({ title: 'Driver deleted' }); fetchAll() }
  }

  const isExpiringSoon = (dateStr?: string) => {
    if (!dateStr) return false
    const days = Math.ceil((new Date(dateStr).getTime() - Date.now()) / (1000 * 60 * 60 * 24))
    return days < 30 && days > 0
  }

  const columns = [
    { key: 'driver_name', label: 'Name' },
    { key: 'mobile_number', label: 'Mobile' },
    { key: 'license_number', label: 'License No.' },
    { key: 'license_expiry_date', label: 'License Expiry', render: (row: Driver) => (
      <span className={isExpiringSoon(row.license_expiry_date) ? 'text-amber-600 font-medium' : ''}>
        {row.license_expiry_date || '—'}
        {isExpiringSoon(row.license_expiry_date) && ' ⚠️'}
      </span>
    )},
    { key: 'assigned_bus_id', label: 'Bus', render: (row: Driver) => {
      const b = buses.find(x => x.id === row.assigned_bus_id)
      return b ? `${b.bus_number}` : '—'
    }},
    { key: 'status', label: 'Status', render: (row: Driver) => (
      <Badge variant={row.status === 'Active' ? 'success' : 'secondary'}>{row.status}</Badge>
    )},
    { key: '_link', label: 'Account', render: (row: Driver) => (
      <Button
        variant="ghost"
        size="sm"
        onClick={() => setLinkTarget(row)}
        data-testid={`button-link-user-${row.id}`}
      >
        <LinkIcon className="w-4 h-4 mr-1" />
        Link User
      </Button>
    )},
  ]

  // Drivers can only be linked to buses that don't already have another driver.
  const assignableBuses = (currentBusId?: string) =>
    buses.filter(b => !b.driver_id || b.driver_id === editTarget?.id || b.id === currentBusId)

  return (
    <>
      <DataTable
        title="Drivers"
        description="Manage bus drivers and their license information"
        data={drivers}
        columns={columns}
        loading={loading}
        onAdd={openAdd}
        onEdit={openEdit}
        onDelete={onDelete}
        onRefresh={fetchAll}
        searchPlaceholder="Search by name or license..."
        searchKeys={['driver_name', 'mobile_number', 'license_number']}
        getRowId={(r) => r.id}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editTarget ? 'Edit Driver' : 'Add Driver'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <Label>Driver Name *</Label>
                <Input {...form.register('driver_name')} data-testid="input-driver-name" className="mt-1" />
                {form.formState.errors.driver_name && <p className="text-xs text-destructive mt-1">{form.formState.errors.driver_name.message}</p>}
              </div>
              <div>
                <Label>Mobile Number *</Label>
                <Input {...form.register('mobile_number')} data-testid="input-mobile" className="mt-1" />
                {form.formState.errors.mobile_number && <p className="text-xs text-destructive mt-1">{form.formState.errors.mobile_number.message}</p>}
              </div>
              <div>
                <Label>License Number *</Label>
                <Input {...form.register('license_number')} data-testid="input-license" className="mt-1" />
                {form.formState.errors.license_number && <p className="text-xs text-destructive mt-1">{form.formState.errors.license_number.message}</p>}
              </div>
              <div>
                <Label>License Expiry Date</Label>
                <Input type="date" {...form.register('license_expiry_date')} data-testid="input-license-expiry" className="mt-1" />
              </div>
              <div>
                <Label>Aadhaar Number</Label>
                <Input {...form.register('aadhaar_number')} data-testid="input-aadhaar" className="mt-1" />
              </div>
              <div className="sm:col-span-2">
                <Label>Address</Label>
                <Input {...form.register('address')} data-testid="input-address" className="mt-1" />
              </div>
              <div>
                <Label>Assigned Bus</Label>
                <Select
                  value={form.watch('assigned_bus_id') || NONE}
                  onValueChange={(v) => form.setValue('assigned_bus_id', v)}
                >
                  <SelectTrigger data-testid="select-bus" className="mt-1">
                    <SelectValue placeholder="Select bus" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>None</SelectItem>
                    {assignableBuses(editTarget?.assigned_bus_id).map(b => (
                      <SelectItem key={b.id} value={b.id}>{b.bus_number} - {b.vehicle_number}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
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
                    <SelectItem value="On Leave">On Leave</SelectItem>
                  </SelectContent>
                </Select>
                {form.formState.errors.status && <p className="text-xs text-destructive mt-1">{form.formState.errors.status.message}</p>}
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving} data-testid="button-save-driver">
                {saving ? 'Saving...' : editTarget ? 'Update' : 'Add Driver'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <LinkUserDialog
        open={!!linkTarget}
        onOpenChange={(o) => { if (!o) setLinkTarget(null) }}
        role="driver"
        referenceId={linkTarget?.id || ''}
        referenceLabel={linkTarget?.driver_name || ''}
        onLinked={fetchAll}
      />
    </>
  )
}
