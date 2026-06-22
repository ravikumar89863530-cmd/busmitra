import { useEffect, useState } from 'react'
import { Link } from 'wouter'
import { Users, UserCheck, UserCog, Bus, Map, Briefcase, TrendingUp, AlertCircle, Settings } from 'lucide-react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { supabase } from '@/lib/supabase'
import { useSchool } from '@/context/SchoolContext'
import { DashboardStats } from '@/types'
import SetupBanner from '@/components/SetupBanner'

interface StatCardProps {
  title: string
  value: number
  icon: React.ElementType
  color: string
  bgColor: string
}

function StatCard({ title, value, icon: Icon, color, bgColor }: StatCardProps) {
  return (
    <Card className="border border-border hover:shadow-md transition-shadow">
      <CardContent className="p-6">
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-muted-foreground">{title}</p>
            <p className="text-3xl font-bold text-foreground mt-1">{value.toLocaleString()}</p>
          </div>
          <div className={`w-12 h-12 rounded-xl ${bgColor} flex items-center justify-center`}>
            <Icon className={`w-6 h-6 ${color}`} />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

interface ActivityItem {
  type: string
  name: string
  timestamp: number // unix ms — sortable
  display: string   // user-facing date string
}

export default function Dashboard() {
  const { schoolId } = useSchool()
  const [stats, setStats] = useState<DashboardStats>({
    totalStudents: 0, totalParents: 0, totalDrivers: 0,
    totalBuses: 0, totalRoutes: 0, totalStaff: 0,
  })
  const [loading, setLoading] = useState(true)
  const [recentActivity, setRecentActivity] = useState<ActivityItem[]>([])

  useEffect(() => {
    if (!schoolId) {
      setLoading(false)
      return
    }
    fetchStats()
  }, [schoolId])

  const fetchStats = async () => {
    setLoading(true)
    try {
      const [students, parents, drivers, buses, routes, staff] = await Promise.all([
        supabase.from('students').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase.from('parents').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase.from('drivers').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase.from('buses').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase.from('routes').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
        supabase.from('staff_members').select('id', { count: 'exact', head: true }).eq('school_id', schoolId),
      ])

      setStats({
        totalStudents: students.count ?? 0,
        totalParents: parents.count ?? 0,
        totalDrivers: drivers.count ?? 0,
        totalBuses: buses.count ?? 0,
        totalRoutes: routes.count ?? 0,
        totalStaff: staff.count ?? 0,
      })

      const recentStudents = await supabase
        .from('students')
        .select('student_name, created_at')
        .eq('school_id', schoolId)
        .order('created_at', { ascending: false })
        .limit(3)

      const recentDrivers = await supabase
        .from('drivers')
        .select('driver_name, created_at')
        .eq('school_id', schoolId)
        .order('created_at', { ascending: false })
        .limit(2)

      const activities: ActivityItem[] = [
        ...(recentStudents.data || []).map(s => ({
          type: 'Student',
          name: s.student_name,
          timestamp: new Date(s.created_at).getTime(),
          display: new Date(s.created_at).toLocaleDateString(),
        })),
        ...(recentDrivers.data || []).map(d => ({
          type: 'Driver',
          name: d.driver_name,
          timestamp: new Date(d.created_at).getTime(),
          display: new Date(d.created_at).toLocaleDateString(),
        })),
      ].sort((a, b) => b.timestamp - a.timestamp)

      setRecentActivity(activities.slice(0, 5))
    } catch (err) {
      console.error('Error fetching stats:', err)
    } finally {
      setLoading(false)
    }
  }

  const statCards = [
    { title: 'Total Students', value: stats.totalStudents, icon: Users, color: 'text-blue-600', bgColor: 'bg-blue-50' },
    { title: 'Total Parents', value: stats.totalParents, icon: UserCheck, color: 'text-emerald-600', bgColor: 'bg-emerald-50' },
    { title: 'Total Drivers', value: stats.totalDrivers, icon: UserCog, color: 'text-purple-600', bgColor: 'bg-purple-50' },
    { title: 'Total Buses', value: stats.totalBuses, icon: Bus, color: 'text-orange-600', bgColor: 'bg-orange-50' },
    { title: 'Total Routes', value: stats.totalRoutes, icon: Map, color: 'text-rose-600', bgColor: 'bg-rose-50' },
    { title: 'Total Staff', value: stats.totalStaff, icon: Briefcase, color: 'text-teal-600', bgColor: 'bg-teal-50' },
  ]

  return (
    <div className="space-y-6">
      <SetupBanner />

      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Dashboard</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Overview of your school transport management
          </p>
        </div>
        <Badge variant="outline" className="text-xs">
          <TrendingUp className="w-3 h-3 mr-1" />
          Live Data
        </Badge>
      </div>

      {!schoolId && (
        <Card className="border-amber-200 bg-amber-50">
          <CardContent className="p-6 flex items-start gap-3">
            <AlertCircle className="w-5 h-5 text-amber-600 mt-0.5 flex-shrink-0" />
            <div className="flex-1">
              <p className="font-semibold text-amber-800">No school selected</p>
              <p className="text-sm text-amber-700 mt-1">
                You haven't picked a school yet — that's why every count is zero.
                Go to <strong>Setup</strong> to create or select your school.
              </p>
            </div>
            <Link href="/setup">
              <Button size="sm" data-testid="button-goto-setup">
                <Settings className="w-4 h-4 mr-1" />
                Open Setup
              </Button>
            </Link>
          </CardContent>
        </Card>
      )}

      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(6)].map((_, i) => (
            <Card key={i} className="border border-border">
              <CardContent className="p-6">
                <div className="animate-pulse">
                  <div className="h-4 bg-muted rounded w-24 mb-3"></div>
                  <div className="h-8 bg-muted rounded w-16"></div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {statCards.map((card) => (
            <StatCard key={card.title} {...card} />
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">Recent Activity</CardTitle>
          </CardHeader>
          <CardContent>
            {recentActivity.length === 0 ? (
              <p className="text-sm text-muted-foreground text-center py-8">
                No recent activity. Start by adding students, drivers, or buses.
              </p>
            ) : (
              <div className="space-y-3">
                {recentActivity.map((activity, idx) => (
                  <div key={idx} className="flex items-center gap-3 py-2 border-b last:border-0">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold
                      ${activity.type === 'Student' ? 'bg-blue-100 text-blue-700' : 'bg-purple-100 text-purple-700'}`}>
                      {activity.type[0]}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium truncate">{activity.name}</p>
                      <p className="text-xs text-muted-foreground">{activity.type} added</p>
                    </div>
                    <span className="text-xs text-muted-foreground">{activity.display}</span>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base font-semibold">Quick Stats</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {[
                { label: 'Student-to-Bus Ratio', value: stats.totalBuses > 0 ? `${Math.round(stats.totalStudents / stats.totalBuses)} : 1` : 'N/A' },
                { label: 'Routes per Bus', value: stats.totalBuses > 0 ? `${(stats.totalRoutes / stats.totalBuses).toFixed(1)}` : 'N/A' },
                { label: 'Parent Coverage', value: stats.totalStudents > 0 ? `${Math.round((stats.totalParents / stats.totalStudents) * 100)}%` : 'N/A' },
                { label: 'Driver Coverage', value: stats.totalBuses > 0 ? `${Math.round((stats.totalDrivers / stats.totalBuses) * 100)}%` : 'N/A' },
              ].map((stat) => (
                <div key={stat.label} className="flex items-center justify-between py-2 border-b last:border-0">
                  <span className="text-sm text-muted-foreground">{stat.label}</span>
                  <span className="text-sm font-semibold text-foreground">{stat.value}</span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
