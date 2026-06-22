import { useEffect, useState } from 'react'
import { Users, CheckSquare, User, CalendarCheck, Bell } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { useToast } from '@/hooks/use-toast'
import { Student } from '@/types'

interface NotificationRow {
  id: string
  title: string
  message: string
  is_read: boolean
  created_at: string
}

export default function TeacherDashboard() {
  const { profile } = useAuth()
  const { toast } = useToast()
  const [students, setStudents] = useState<Student[]>([])
  const [attendance, setAttendance] = useState<Record<string, 'Present' | 'Absent'>>({})
  const [notifications, setNotifications] = useState<NotificationRow[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [todayDate] = useState(new Date().toISOString().split('T')[0])

  useEffect(() => {
    if (profile?.school_id) {
      fetchStudents()
      fetchNotifications()
    } else {
      setLoading(false)
    }
  }, [profile?.school_id])

  const fetchStudents = async () => {
    setLoading(true)
    const { data } = await supabase
      .from('students')
      .select('*')
      .eq('school_id', profile!.school_id!)
      .order('student_name')
    setStudents(data || [])

    const { data: attData } = await supabase
      .from('attendance')
      .select('*')
      .eq('school_id', profile!.school_id!)
      .eq('date', todayDate)

    const attMap: Record<string, 'Present' | 'Absent'> = {}
    attData?.forEach(a => { attMap[a.student_id] = a.status })
    setAttendance(attMap)
    setLoading(false)
  }

  const fetchNotifications = async () => {
    const { data } = await supabase
      .from('notifications')
      .select('id, title, message, is_read, created_at')
      .eq('school_id', profile!.school_id!)
      .order('created_at', { ascending: false })
      .limit(10)
    setNotifications((data as NotificationRow[]) || [])
  }

  const toggleAttendance = (studentId: string) => {
    setAttendance(prev => ({
      ...prev,
      [studentId]: prev[studentId] === 'Present' ? 'Absent' : 'Present',
    }))
  }

  const saveAttendance = async () => {
    setSaving(true)
    try {
      const records = students.map(s => ({
        school_id: profile!.school_id!,
        student_id: s.id,
        date: todayDate,
        status: attendance[s.id] || 'Present',
      }))
      const { error } = await supabase
        .from('attendance')
        .upsert(records, { onConflict: 'school_id,student_id,date' })
      if (error) throw error
      toast({ title: 'Attendance saved', description: `Saved for ${records.length} students on ${todayDate}` })
    } catch (e: unknown) {
      toast({ title: 'Error saving attendance', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setSaving(false)
    }
  }

  const initial = (name?: string) => (name?.trim()?.[0] || '?').toUpperCase()

  const presentCount = students.filter(s => (attendance[s.id] || 'Present') === 'Present').length
  const absentCount = students.length - presentCount

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Teacher Panel</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Welcome, {profile?.full_name}. Manage attendance and students.
        </p>
      </div>

      {!profile?.school_id && (
        <Card>
          <CardContent className="p-10 text-center">
            <User className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
            <p className="font-medium">School not configured</p>
            <p className="text-sm text-muted-foreground mt-1">
              Your account isn't linked to a school yet. Contact your administrator.
            </p>
          </CardContent>
        </Card>
      )}

      <div className="grid grid-cols-3 gap-4">
        {[
          { label: 'Total Students', value: students.length, icon: Users, color: 'text-blue-600', bg: 'bg-blue-50' },
          { label: 'Present Today', value: presentCount, icon: CheckSquare, color: 'text-emerald-600', bg: 'bg-emerald-50' },
          { label: 'Absent Today', value: absentCount, icon: User, color: 'text-rose-600', bg: 'bg-rose-50' },
        ].map(stat => (
          <Card key={stat.label}>
            <CardContent className="p-4">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-xs text-muted-foreground">{stat.label}</p>
                  <p className="text-2xl font-bold mt-0.5">{stat.value}</p>
                </div>
                <div className={`w-9 h-9 rounded-lg ${stat.bg} flex items-center justify-center`}>
                  <stat.icon size={18} className={stat.color} />
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between flex-wrap gap-3">
            <CardTitle className="text-base flex items-center gap-2">
              <CalendarCheck size={16} />
              Attendance — {todayDate}
            </CardTitle>
            <Button onClick={saveAttendance} disabled={saving || students.length === 0} size="sm" data-testid="button-save-attendance">
              {saving ? 'Saving...' : 'Save Attendance'}
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {loading ? (
            <div className="space-y-3">{[...Array(5)].map((_, i) => <div key={i} className="h-12 bg-muted animate-pulse rounded" />)}</div>
          ) : students.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-8">No students found. Check your school configuration.</p>
          ) : (
            <div className="space-y-2">
              {students.map(student => {
                const status = attendance[student.id] || 'Present'
                return (
                  <div
                    key={student.id}
                    className="flex items-center gap-3 p-3 rounded-lg border cursor-pointer hover:bg-muted/30 transition-colors"
                    onClick={() => toggleAttendance(student.id)}
                    data-testid={`attendance-row-${student.id}`}
                  >
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm ${status === 'Present' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'}`}>
                      {initial(student.student_name)}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{student.student_name}</p>
                      <p className="text-xs text-muted-foreground">
                        Class {student.class}{student.section ? `-${student.section}` : ''} ·
                        {student.roll_number || student.admission_number}
                      </p>
                    </div>
                    <Badge
                      variant={status === 'Present' ? 'success' : 'destructive'}
                      className="cursor-pointer select-none"
                      data-testid={`badge-attendance-${student.id}`}
                    >
                      {status}
                    </Badge>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>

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
                  <span className="text-xs text-muted-foreground">
                    {new Date(n.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
