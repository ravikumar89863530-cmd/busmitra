import { useState, useEffect } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { supabase } from '@/lib/supabase'
import { useSchool } from '@/context/SchoolContext'
import { useToast } from '@/hooks/use-toast'
import { Parent } from '@/types'
import DataTable from '@/components/DataTable'
import LinkUserDialog from '@/components/LinkUserDialog'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Link as LinkIcon } from 'lucide-react'

const schema = z.object({
  parent_name: z.string().min(2, 'Name required'),
  mobile_number: z.string().min(10, 'Valid mobile number required'),
  email: z.string().email('Invalid email').optional().or(z.literal('')),
  address: z.string().optional(),
  emergency_contact: z.string().optional(),
})

type FormData = z.infer<typeof schema>

export default function Parents() {
  const { schoolId } = useSchool()
  const { toast } = useToast()
  const [parents, setParents] = useState<Parent[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Parent | null>(null)
  const [saving, setSaving] = useState(false)

  // Link-user dialog state
  const [linkTarget, setLinkTarget] = useState<Parent | null>(null)

  const form = useForm<FormData>({ resolver: zodResolver(schema) })

  useEffect(() => { if (schoolId) fetchAll(); else setLoading(false) }, [schoolId])

  const fetchAll = async () => {
    setLoading(true)
    const { data } = await supabase.from('parents').select('*').eq('school_id', schoolId).order('parent_name')
    setParents(data || [])
    setLoading(false)
  }

  const openAdd = () => {
    setEditTarget(null)
    form.reset({ parent_name: '', mobile_number: '', email: '', address: '', emergency_contact: '' })
    setDialogOpen(true)
  }

  const openEdit = (row: Parent) => {
    setEditTarget(row)
    form.reset({
      parent_name: row.parent_name,
      mobile_number: row.mobile_number,
      email: row.email || '',
      address: row.address || '',
      emergency_contact: row.emergency_contact || '',
    })
    setDialogOpen(true)
  }

  const onSubmit = async (data: FormData) => {
    setSaving(true)
    try {
      const payload = { ...data, school_id: schoolId, email: data.email || null }
      if (editTarget) {
        const { error } = await supabase.from('parents').update(payload).eq('id', editTarget.id)
        if (error) throw error
        toast({ title: 'Parent updated' })
      } else {
        const { error } = await supabase.from('parents').insert([payload])
        if (error) throw error
        toast({ title: 'Parent added' })
      }
      setDialogOpen(false)
      fetchAll()
    } catch (e: unknown) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async (row: Parent) => {
    const { error } = await supabase.from('parents').delete().eq('id', row.id)
    if (error) toast({ title: 'Error', description: error.message, variant: 'destructive' })
    else { toast({ title: 'Parent deleted' }); fetchAll() }
  }

  const columns = [
    { key: 'parent_name', label: 'Name' },
    { key: 'mobile_number', label: 'Mobile' },
    { key: 'email', label: 'Email', render: (row: Parent) => row.email || '—' },
    { key: 'address', label: 'Address', render: (row: Parent) => row.address || '—' },
    { key: 'emergency_contact', label: 'Emergency' },
    { key: '_link', label: 'Account', render: (row: Parent) => (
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

  return (
    <>
      <DataTable
        title="Parents"
        description="Manage parent/guardian information"
        data={parents}
        columns={columns}
        loading={loading}
        onAdd={openAdd}
        onEdit={openEdit}
        onDelete={onDelete}
        onRefresh={fetchAll}
        searchPlaceholder="Search by name or mobile..."
        searchKeys={['parent_name', 'mobile_number', 'email']}
        getRowId={(r) => r.id}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{editTarget ? 'Edit Parent' : 'Add Parent'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <Label>Parent Name *</Label>
                <Input {...form.register('parent_name')} data-testid="input-parent-name" className="mt-1" />
                {form.formState.errors.parent_name && (
                  <p className="text-xs text-destructive mt-1">{form.formState.errors.parent_name.message}</p>
                )}
              </div>
              <div>
                <Label>Mobile Number *</Label>
                <Input {...form.register('mobile_number')} data-testid="input-mobile" className="mt-1" />
                {form.formState.errors.mobile_number && (
                  <p className="text-xs text-destructive mt-1">{form.formState.errors.mobile_number.message}</p>
                )}
              </div>
              <div>
                <Label>Email</Label>
                <Input {...form.register('email')} type="email" data-testid="input-email" className="mt-1" />
                {form.formState.errors.email && (
                  <p className="text-xs text-destructive mt-1">{form.formState.errors.email.message}</p>
                )}
              </div>
              <div className="sm:col-span-2">
                <Label>Address</Label>
                <Input {...form.register('address')} data-testid="input-address" className="mt-1" />
              </div>
              <div className="sm:col-span-2">
                <Label>Emergency Contact</Label>
                <Input {...form.register('emergency_contact')} data-testid="input-emergency" className="mt-1" />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving} data-testid="button-save-parent">
                {saving ? 'Saving...' : editTarget ? 'Update' : 'Add Parent'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <LinkUserDialog
        open={!!linkTarget}
        onOpenChange={(o) => { if (!o) setLinkTarget(null) }}
        role="parent"
        referenceId={linkTarget?.id || ''}
        referenceLabel={linkTarget?.parent_name || ''}
        onLinked={fetchAll}
      />
    </>
  )
}
