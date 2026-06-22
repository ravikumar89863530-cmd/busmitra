// ─── BusMitra type definitions ────────────────────────────────────────────
// Updated to cover new tables (trips, bus_locations) and notification targeting.

export type UserRole = 'super_admin' | 'school_admin' | 'parent' | 'driver' | 'teacher'

export interface UserProfile {
  id: string
  user_id: string
  role: UserRole
  school_id?: string
  reference_id?: string
  full_name: string
  email?: string
  created_at: string
}

export interface School {
  id: string
  name: string
  address: string
  phone: string
  email: string
  admin_user_id?: string
  created_at: string
}

export interface Student {
  id: string
  school_id: string
  student_name: string
  photo_url?: string
  admission_number: string
  roll_number?: string
  class: string
  section?: string
  gender: string
  date_of_birth?: string
  address?: string
  pickup_point?: string
  drop_point?: string
  assigned_bus_id?: string
  parent_id?: string
  emergency_contact?: string
  created_at: string
}

export interface Parent {
  id: string
  school_id: string
  parent_name: string
  mobile_number: string
  email?: string
  address?: string
  emergency_contact?: string
  created_at: string
}

export interface Driver {
  id: string
  school_id: string
  driver_name: string
  mobile_number: string
  address?: string
  license_number: string
  license_expiry_date?: string
  aadhaar_number?: string
  assigned_bus_id?: string
  status: string
  created_at: string
}

export interface Bus {
  id: string
  school_id: string
  bus_number: string
  vehicle_number: string
  bus_capacity: number
  driver_id?: string
  route_id?: string
  status: string
  created_at: string
}

export interface Route {
  id: string
  school_id: string
  route_name: string
  route_number: string
  pickup_points?: string
  drop_points?: string
  distance?: number
  estimated_time?: string
  created_at: string
}

export interface StaffMember {
  id: string
  school_id: string
  name: string
  designation: string
  mobile_number: string
  email?: string
  department?: string
  employee_id: string
  created_at: string
}

export interface Teacher {
  id: string
  school_id: string
  name: string
  mobile_number: string
  email?: string
  subject?: string
  employee_id: string
  created_at: string
}

// ─── NEW: live tracking ────────────────────────────────────────────────────
export type TripStatus = 'active' | 'completed' | 'cancelled'

export interface Trip {
  id: string
  school_id: string
  bus_id: string
  driver_id: string
  status: TripStatus
  started_at: string
  ended_at?: string | null
}

export interface BusLocation {
  id: string
  trip_id: string
  bus_id: string
  lat: number
  lng: number
  speed_kmh?: number | null
  recorded_at: string
}

// ─── NEW: notification targeting ───────────────────────────────────────────
export type NotificationType = 'info' | 'success' | 'warning' | 'error'

export interface Notification {
  id: string
  school_id: string
  title: string
  message: string
  type: NotificationType
  is_read: boolean
  target_user_id?: string | null
  target_role?: UserRole | null
  created_at: string
}

// ─── NEW: attendance ──────────────────────────────────────────────────────
export type AttendanceStatus = 'Present' | 'Absent' | 'Late'

export interface AttendanceRecord {
  id: string
  school_id: string
  student_id: string
  date: string  // ISO YYYY-MM-DD
  status: AttendanceStatus
  created_at: string
}

// ─── Dashboard stats ──────────────────────────────────────────────────────
export interface DashboardStats {
  totalStudents: number
  totalParents: number
  totalDrivers: number
  totalBuses: number
  totalRoutes: number
  totalStaff: number
}
