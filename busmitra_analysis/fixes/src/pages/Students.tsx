import { useState, useEffect, useRef } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import QRCode from 'qrcode'
import { supabase } from '@/lib/supabase'
import { useSchool } from '@/context/SchoolContext'
import { useToast } from '@/hooks/use-toast'
import { Student, Bus, Parent } from '@/types'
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
import Papa from 'papaparse'
import { QrCode } from 'lucide-react'

// Sentinel for "no selection" in Radix Select (empty string is not allowed)
const NONE = '__none__'

const nullableUuid = (v: string | undefined | null): string | null => {
  if (!v) return null
  if (v === NONE) return null
  // crude UUID v4 sanity check; reject anything else (e.g. literal "none")
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  return uuid.test(v) ? v : null
}

const schema = z.object({
  student_name: z.string().min(2, 'Name must be at least 2 characters'),
  admission_number: z.string().min(1, 'Admission number required'),
  roll_number: z.string().optional(),
  class: z.string().min(1, 'Class required'),
  section: z.string().optional(),
  gender: z.string().min(1, 'Gender required'),
  date_of_birth: z.string().optional(),
  address: z.string().optional(),
  pickup_point: z.string().optional(),
  drop_point: z.string().optional(),
  assigned_bus_id: z.string().optional(),
  parent_id: z.string().optional(),
  emergency_contact: z.string().optional(),
})

type FormData = z.infer<typeof schema>

export default function Students() {
  const { schoolId } = useSchool()
  const { toast } = useToast()
  const [students, setStudents] = useState<Student[]>([])
  const [buses, setBuses] = useState<Bus[]>([])
  const [parents, setParents] = useState<Parent[]>([])
  const [loading, setLoading] = useState(true)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editTarget, setEditTarget] = useState<Student | null>(null)
  const [saving, setSaving] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // QR state
  const [qrStudent, setQrStudent] = useState<Student | null>(null)
  const [qrDataUrl, setQrDataUrl] = useState<string>('')

  const form = useForm<FormData>({ resolver: zodResolver(schema) })

  useEffect(() => {
    if (schoolId) fetchAll()
    else setLoading(false)
  }, [schoolId])

  const fetchAll = async () => {
    setLoading(true)
    const [s, b, p] = await Promise.all([
      supabase.from('students').select('*').eq('school_id', schoolId).order('student_name'),
      supabase.from('buses').select('*').eq('school_id', schoolId),
      supabase.from('parents').select('*').eq('school_id', schoolId),
    ])
    setStudents(s.data || [])
    setBuses(b.data || [])
    setParents(p.data || [])
    setLoading(false)
  }

  const openAdd = () => {
    setEditTarget(null)
    form.reset({
      student_name: '', admission_number: '', roll_number: '', class: '',
      section: '', gender: '', date_of_birth: '', address: '',
      pickup_point: '', drop_point: '', assigned_bus_id: NONE, parent_id: NONE, emergency_contact: '',
    })
    setDialogOpen(true)
  }

  const openEdit = (row: Student) => {
    setEditTarget(row)
    form.reset({
      student_name: row.student_name,
      admission_number: row.admission_number,
      roll_number: row.roll_number || '',
      class: row.class,
      section: row.section || '',
      gender: row.gender,
      date_of_birth: row.date_of_birth || '',
      address: row.address || '',
      pickup_point: row.pickup_point || '',
      drop_point: row.drop_point || '',
      assigned_bus_id: row.assigned_bus_id || NONE,
      parent_id: row.parent_id || NONE,
      emergency_contact: row.emergency_contact || '',
    })
    setDialogOpen(true)
  }

  const onSubmit = async (data: FormData) => {
    setSaving(true)
    try {
      const payload = {
        student_name: data.student_name,
        admission_number: data.admission_number,
        roll_number: data.roll_number || null,
        class: data.class,
        section: data.section || null,
        gender: data.gender,
        date_of_birth: data.date_of_birth || null,
        address: data.address || null,
        pickup_point: data.pickup_point || null,
        drop_point: data.drop_point || null,
        emergency_contact: data.emergency_contact || null,
        school_id: schoolId,
        assigned_bus_id: nullableUuid(data.assigned_bus_id),
        parent_id: nullableUuid(data.parent_id),
      }
      if (editTarget) {
        const { error } = await supabase.from('students').update(payload).eq('id', editTarget.id)
        if (error) throw error
        toast({ title: 'Student updated' })
      } else {
        const { error } = await supabase.from('students').insert([payload])
        if (error) throw error
        toast({ title: 'Student added' })
      }
      setDialogOpen(false)
      fetchAll()
    } catch (e: unknown) {
      toast({ title: 'Error', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const onDelete = async (row: Student) => {
    const { error } = await supabase.from('students').delete().eq('id', row.id)
    if (error) {
      toast({ title: 'Error', description: error.message, variant: 'destructive' })
    } else {
      toast({ title: 'Student deleted' })
      fetchAll()
    }
  }

  const handleImport = () => fileInputRef.current?.click()

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: async (results) => {
        const rows = (results.data as Record<string, string>[]).map(row => ({
          school_id: schoolId,
          student_name: row['student_name'] || row['name'] || '',
          admission_number: row['admission_number'] || row['admission'] || '',
          roll_number: row['roll_number'] || null,
          class: row['class'] || '',
          section: row['section'] || null,
          gender: row['gender'] || '',
          date_of_birth: row['date_of_birth'] || null,
          address: row['address'] || null,
          pickup_point: row['pickup_point'] || null,
          drop_point: row['drop_point'] || null,
          emergency_contact: row['emergency_contact'] || null,
          // FK-safe: blank cells become null, garbage strings become null
          assigned_bus_id: nullableUuid(row['assigned_bus_id']),
          parent_id: nullableUuid(row['parent_id']),
        })).filter(r => r.student_name && r.admission_number)

        if (rows.length === 0) {
          toast({ title: 'No valid rows found in CSV', variant: 'destructive' })
          return
        }

        const { error } = await supabase.from('students').insert(rows)
        if (error) {
          toast({ title: 'Import error', description: error.message, variant: 'destructive' })
        } else {
          toast({ title: `${rows.length} students imported successfully` })
          fetchAll()
        }
      },
    })
    e.target.value = ''
  }

  const showQr = async (row: Student) => {
    setQrStudent(row)
    try {
      const url = await QRCode.toDataURL(`bm:${row.id}`, { width: 260, margin: 1 })
      setQrDataUrl(url)
    } catch {
      setQrDataUrl('')
    }
  }

  const columns = [
    { key: 'student_name', label: 'Name' },
    { key: 'admission_number', label: 'Admission No.' },
    { key: 'class', label: 'Class', render: (row: Student) => `${row.class}${row.section ? `-${row.section}` : ''}` },
    { key: 'gender', label: 'Gender', render: (row: Student) => (
      <Badge variant={row.gender === 'Male' ? 'default' : 'secondary'}>{row.gender}</Badge>
    )},
    { key: 'pickup_point', label: 'Pickup' },
    { key: 'parent_id', label: 'Parent', render: (row: Student) => {
      const p = parents.find(x => x.id === row.parent_id)
      return p ? p.parent_name : '—'
    }},
    { key: 'assigned_bus_id', label: 'Bus', render: (row: Student) => {
      const b = buses.find(x => x.id === row.assigned_bus_id)
      return b ? b.bus_number : '—'
    }},
    { key: '_qr', label: 'QR', render: (row: Student) => (
      <Button variant="ghost" size="sm" onClick={() => showQr(row)} data-testid={`button-qr-${row.id}`}>
        <QrCode className="w-4 h-4" />
      </Button>
    )},
  ]

  return (
    <>
      <input ref={fileInputRef} type="file" accept=".csv" className="hidden" onChange={handleFileChange} />
      <DataTable
        title="Students"
        description="Manage all students enrolled in the transport system"
        data={students}
        columns={columns}
        loading={loading}
        onAdd={openAdd}
        onEdit={openEdit}
        onDelete={onDelete}
        onImport={handleImport}
        onRefresh={fetchAll}
        searchPlaceholder="Search by name or admission number..."
        searchKeys={['student_name', 'admission_number', 'class']}
        getRowId={(r) => r.id}
      />

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editTarget ? 'Edit Student' : 'Add Student'}</DialogTitle>
          </DialogHeader>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <Label>Student Name *</Label>
                <Input {...form.register('student_name')} data-testid="input-student-name" className="mt-1" />
                {form.formState.errors.student_name && (
                  <p className="text-xs text-destructive mt-1">{form.formState.errors.student_name.message}</p>
                )}
              </div>
              <div>
                <Label>Admission Number *</Label>
                <Input {...form.register('admission_number')} data-testid="input-admission-number" className="mt-1" />
                {form.formState.errors.admission_number && (
                  <p className="text-xs text-destructive mt-1">{form.formState.errors.admission_number.message}</p>
                )}
              </div>
              <div>
                <Label>Roll Number</Label>
                <Input {...form.register('roll_number')} data-testid="input-roll-number" className="mt-1" />
              </div>
              <div>
                <Label>Class *</Label>
                <Input {...form.register('class')} placeholder="e.g. 6, 7, 10" data-testid="input-class" className="mt-1" />
                {form.formState.errors.class && (
                  <p className="text-xs text-destructive mt-1">{form.formState.errors.class.message}</p>
                )}
              </div>
              <div>
                <Label>Section</Label>
                <Input {...form.register('section')} placeholder="e.g. A, B" data-testid="input-section" className="mt-1" />
              </div>
              <div>
                <Label>Gender *</Label>
                <Select
                  value={form.watch('gender')}
                  onValueChange={(v) => form.setValue('gender', v)}
                >
                  <SelectTrigger data-testid="select-gender" className="mt-1">
                    <SelectValue placeholder="Select gender" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Male">Male</SelectItem>
                    <SelectItem value="Female">Female</SelectItem>
                    <SelectItem value="Other">Other</SelectItem>
                  </SelectContent>
                </Select>
                {form.formState.errors.gender && (
                  <p className="text-xs text-destructive mt-1">{form.formState.errors.gender.message}</p>
                )}
              </div>
              <div>
                <Label>Date of Birth</Label>
                <Input type="date" {...form.register('date_of_birth')} data-testid="input-dob" className="mt-1" />
              </div>
              <div>
                <Label>Emergency Contact</Label>
                <Input {...form.register('emergency_contact')} data-testid="input-emergency-contact" className="mt-1" />
              </div>
              <div className="sm:col-span-2">
                <Label>Address</Label>
                <Input {...form.register('address')} data-testid="input-address" className="mt-1" />
              </div>
              <div>
                <Label>Pickup Point</Label>
                <Input {...form.register('pickup_point')} data-testid="input-pickup-point" className="mt-1" />
              </div>
              <div>
                <Label>Drop Point</Label>
                <Input {...form.register('drop_point')} data-testid="input-drop-point" className="mt-1" />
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
                    {buses.map(b => (
                      <SelectItem key={b.id} value={b.id}>{b.bus_number} - {b.vehicle_number}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Parent</Label>
                <Select
                  value={form.watch('parent_id') || NONE}
                  onValueChange={(v) => form.setValue('parent_id', v)}
                >
                  <SelectTrigger data-testid="select-parent" className="mt-1">
                    <SelectValue placeholder="Select parent" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NONE}>None</SelectItem>
                    {parents.map(p => (
                      <SelectItem key={p.id} value={p.id}>{p.parent_name} - {p.mobile_number}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={saving} data-testid="button-save-student">
                {saving ? 'Saving...' : editTarget ? 'Update Student' : 'Add Student'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* QR Dialog */}
      <Dialog open={!!qrStudent} onOpenChange={(o) => { if (!o) { setQrStudent(null); setQrDataUrl('') } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Attendance QR — {qrStudent?.student_name}</DialogTitle>
          </DialogHeader>
          <div className="flex flex-col items-center gap-3 py-4">
            {qrDataUrl ? (
              <img src={qrDataUrl} alt="Student QR" className="w-64 h-64" />
            ) : (
              <p className="text-sm text-muted-foreground">Generating QR…</p>
            )}
            <p className="text-xs text-muted-foreground text-center">
              Driver scans this QR to mark attendance.<br />
              Payload: <code className="text-[10px]">bm:{qrStudent?.id}</code>
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => { setQrStudent(null); setQrDataUrl('') }}>Close</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
