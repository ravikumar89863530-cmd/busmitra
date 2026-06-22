import { useState, useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '@/lib/supabase'
import { useSchool } from '@/context/SchoolContext'
import { useToast } from '@/hooks/use-toast'
import { Route } from '@/types'
import DataTable from '@/components/DataTable'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// distance arrives from a number input — coerce ''/undefined to undefined,
// any positive number passes through; non-numeric stays as undefined.
const distanceField = z
  .union([z.string(), z.number()])
  .optional()
  .transform(v => {
    if (v === undefined || v === '' || v === null) return undefined
    const n = typeof v === 'number' ? v : Number(v)
    return Number.isFinite(n) && n >= 0 ? n : undefined
  })

const schema = z.object({
  route_name: z.string().min(2, 'Route name required'),
  route_number: z.string().min(1, 'Route number required'),
  pickup_points: z.string().optional(),
  drop_points: z.string().optional(),
  distance: distanceField,
  estimated_time: z.string().optional(),
})

type FormData = z.infer<typeof schema>

export default function Routes() {
  const { schoolId } = useSchool()
  const { toast } = useToast()
  const [routes, setRoutes] = useState<Route[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Route | null>(null)
  const [saving, setSaving] = useState(false)

  const form = useForm<FormData>({ resolver: zodResolver(schema) })

  useEffect(() => { if (schoolId) fetchAll(); else setLoading(false) }, [schoolId])

  const fetchAll = async () => {
    setLoading(true)
    const { data } = await supabase.from('routes').select('*').eq('school_id', schoolId).order('route_name')
    setRoutes(data || [])
    setLoading(false)
  }

  const openAdd = () => {
    setEditTarget(null)
    form.reset({ route_name: '', route_number: '', pickup_points: '', drop_points: '', distance: undefined, estimated_time: '' })
    setDialogOpen(true)
  }

  const openEdit = (row: Route) => {
    setEditTarget(row)
    form.reset({
      route_name: row.route_name,
      route_number: row.route_number,
      pickup_points: row.pickup_points || '',
      drop_points: row.drop_points || '',
      distance: row.distance ?? undefined,
      estimated_time: row.estimated_time || '',
    })
    setDialogOpen(true)
  }

  const onSubmit = async (data: FormData) => {
    setSaving(true)
    try {
      const payload = {
        route_name: data.route_name,
        route_number: data.route_number,
        pickup_points: data.pickup_points || null,
        drop_points: data.drop_points || null,
        distance: data.distance ?? null,
        estimated_time: data.estimated_time || null,
        school_id: schoolId,
      }
      if (editTarget) {
        const { error } = await supabase.from('routes').update(payload).eq('id', editTarget.id)
        if (error) throw error
        toast({ title: 'Route updated' })
      } else {
        const { error } = await supabase.from('routes').insert([payload])
        if (error) throw error
        toast({ title: 'Route added' })
      }
      setDialogOpen(false)
      fetchAll()
    } catch (e: unknown) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async (row: Route) => {
    const { error } = await supabase.from('routes').delete().eq('id', row.id)
    if (error) toast({ title: 'Error', description: error.message, variant: 'destructive' })
    else { toast({ title: 'Route deleted' }); fetchAll() }
  }

  const columns = [
    { key: 'route_number', label: 'Route No.' },
    { key: 'route_name', label: 'Route Name' },
    { key: 'pickup_points', label: 'Pickup Points', render: (row: Route) => row.pickup_points || '—' },
    { key: 'drop_points', label: 'Drop Points', render: (row: Route) => row.drop_points || '—' },
    { key: 'distance', label: 'Distance', render: (row: Route) => row.distance ? `${row.distance} km` : '—' },
    { key: 'estimated_time', label: 'Est. Time', render: (row: Route) => row.estimated_time || '—' },
  ]

  return (
    <>
      <DataTable
        title="Routes"
        description="Manage school bus routes and stops"
        data={routes}
        columns={columns}
        loading={loading}
        onAdd={openAdd}
        onEdit={openEdit}
        onDelete={onDelete}
        onRefresh={fetchAll}
        searchPlaceholder="Search by route name or number..."
        searchKeys={['route_name', 'route_number']}
        getRowId={(r) => r.id}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editTarget ? 'Edit Route' : 'Add Route'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Route Name *</Label>
                <Input {...form.register('route_name')} data-testid="input-route-name" className="mt-1" />
                {form.formState.errors.route_name && <p className="text-xs text-destructive mt-1">{form.formState.errors.route_name.message}</p>}
              </div>
              <div>
                <Label>Route Number *</Label>
                <Input {...form.register('route_number')} data-testid="input-route-number" className="mt-1" />
                {form.formState.errors.route_number && <p className="text-xs text-destructive mt-1">{form.formState.errors.route_number.message}</p>}
              </div>
              <div>
                <Label>Distance (km)</Label>
                <Input type="number" step="0.1" {...form.register('distance')} data-testid="input-distance" className="mt-1" />
              </div>
              <div>
                <Label>Estimated Time</Label>
                <Input {...form.register('estimated_time')} placeholder="e.g. 45 mins" data-testid="input-estimated-time" className="mt-1" />
              </div>
              <div className="sm:col-span-2">
                <Label>Pickup Points</Label>
                <Input {...form.register('pickup_points')} placeholder="Comma-separated stops" data-testid="input-pickup-points" className="mt-1" />
              </div>
              <div className="sm:col-span-2">
                <Label>Drop Points</Label>
                <Input {...form.register('drop_points')} placeholder="Comma-separated stops" data-testid="input-drop-points" className="mt-1" />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving} data-testid="button-save-route">
                {saving ? 'Saving...' : editTarget ? 'Update' : 'Add Route'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
