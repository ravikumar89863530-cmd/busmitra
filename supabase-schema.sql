-- ============================================================
-- BusMitra Complete Schema — Run in Supabase SQL Editor
-- ============================================================

-- Enable UUID extension
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================================
-- SCHOOLS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS schools (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  name TEXT NOT NULL,
  address TEXT,
  phone TEXT,
  email TEXT,
  admin_user_id UUID,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- USER PROFILES TABLE (role management)
-- ============================================================
CREATE TABLE IF NOT EXISTS user_profiles (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('super_admin','school_admin','parent','driver','teacher')),
  school_id UUID REFERENCES schools(id) ON DELETE SET NULL,
  reference_id UUID,        -- FK to drivers.id / parents.id etc.
  full_name TEXT NOT NULL DEFAULT '',
  email TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- Auto-create profile on signup using metadata
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO public.user_profiles (user_id, full_name, email, role, school_id)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.email, 'User'),
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'role', 'school_admin'),
    NULLIF(NEW.raw_user_meta_data->>'school_id', '')::UUID
  )
  ON CONFLICT (user_id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================
-- STUDENTS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS students (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_name TEXT NOT NULL,
  photo_url TEXT,
  admission_number TEXT NOT NULL,
  roll_number TEXT,
  class TEXT NOT NULL,
  section TEXT,
  gender TEXT NOT NULL,
  date_of_birth DATE,
  address TEXT,
  pickup_point TEXT,
  drop_point TEXT,
  assigned_bus_id UUID,
  parent_id UUID,
  emergency_contact TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- PARENTS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS parents (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  parent_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  email TEXT,
  address TEXT,
  emergency_contact TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- DRIVERS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS drivers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  driver_name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  address TEXT,
  license_number TEXT NOT NULL,
  license_expiry_date DATE,
  aadhaar_number TEXT,
  assigned_bus_id UUID,
  status TEXT NOT NULL DEFAULT 'Active',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- ROUTES TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS routes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  route_name TEXT NOT NULL,
  route_number TEXT NOT NULL,
  pickup_points TEXT,
  drop_points TEXT,
  distance NUMERIC(6,2),
  estimated_time TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- BUSES TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS buses (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  bus_number TEXT NOT NULL,
  vehicle_number TEXT NOT NULL,
  bus_capacity INTEGER NOT NULL DEFAULT 40,
  driver_id UUID REFERENCES drivers(id) ON DELETE SET NULL,
  route_id UUID REFERENCES routes(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'Active',
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- STAFF MEMBERS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS staff_members (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  designation TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  email TEXT,
  department TEXT,
  employee_id TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- TEACHERS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS teachers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  mobile_number TEXT NOT NULL,
  email TEXT,
  subject TEXT,
  employee_id TEXT NOT NULL,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- ATTENDANCE TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS attendance (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  student_id UUID REFERENCES students(id) ON DELETE CASCADE,
  date DATE NOT NULL,
  status TEXT NOT NULL DEFAULT 'Present',
  created_at TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(school_id, student_id, date)
);

-- ============================================================
-- NOTIFICATIONS TABLE
-- ============================================================
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  type TEXT DEFAULT 'info',
  is_read BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ============================================================
-- ENABLE ROW LEVEL SECURITY
-- ============================================================
ALTER TABLE schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE user_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE students ENABLE ROW LEVEL SECURITY;
ALTER TABLE parents ENABLE ROW LEVEL SECURITY;
ALTER TABLE drivers ENABLE ROW LEVEL SECURITY;
ALTER TABLE buses ENABLE ROW LEVEL SECURITY;
ALTER TABLE routes ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE teachers ENABLE ROW LEVEL SECURITY;
ALTER TABLE attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- RLS POLICIES
-- ============================================================

-- Helper: get current user's role
CREATE OR REPLACE FUNCTION auth.user_role() RETURNS TEXT LANGUAGE SQL STABLE AS $$
  SELECT role FROM public.user_profiles WHERE user_id = auth.uid()
$$;

-- Helper: get current user's school_id
CREATE OR REPLACE FUNCTION auth.user_school_id() RETURNS UUID LANGUAGE SQL STABLE AS $$
  SELECT school_id FROM public.user_profiles WHERE user_id = auth.uid()
$$;

-- Helper: get current user's reference_id
CREATE OR REPLACE FUNCTION auth.user_reference_id() RETURNS UUID LANGUAGE SQL STABLE AS $$
  SELECT reference_id FROM public.user_profiles WHERE user_id = auth.uid()
$$;

-- ── schools ─────────────────────────────────────────────────
DROP POLICY IF EXISTS "schools_super_admin_all" ON schools;
CREATE POLICY "schools_super_admin_all" ON schools FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

DROP POLICY IF EXISTS "schools_others_read" ON schools;
CREATE POLICY "schools_others_read" ON schools FOR SELECT
  USING (auth.user_role() IN ('school_admin','parent','driver','teacher') AND id = auth.user_school_id());

-- ── user_profiles ────────────────────────────────────────────
DROP POLICY IF EXISTS "profiles_super_admin_all" ON user_profiles;
CREATE POLICY "profiles_super_admin_all" ON user_profiles FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

DROP POLICY IF EXISTS "profiles_own_read" ON user_profiles;
CREATE POLICY "profiles_own_read" ON user_profiles FOR SELECT
  USING (user_id = auth.uid());

DROP POLICY IF EXISTS "profiles_own_update" ON user_profiles;
CREATE POLICY "profiles_own_update" ON user_profiles FOR UPDATE
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- ── students ─────────────────────────────────────────────────
DROP POLICY IF EXISTS "students_school_admin" ON students;
CREATE POLICY "students_school_admin" ON students FOR ALL
  USING (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id())
  WITH CHECK (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id());

DROP POLICY IF EXISTS "students_parent_read" ON students;
CREATE POLICY "students_parent_read" ON students FOR SELECT
  USING (auth.user_role() = 'parent' AND parent_id = auth.user_reference_id());

DROP POLICY IF EXISTS "students_driver_read" ON students;
CREATE POLICY "students_driver_read" ON students FOR SELECT
  USING (
    auth.user_role() = 'driver' AND
    assigned_bus_id IN (SELECT id FROM buses WHERE driver_id = auth.user_reference_id())
  );

DROP POLICY IF EXISTS "students_teacher_read" ON students;
CREATE POLICY "students_teacher_read" ON students FOR SELECT
  USING (auth.user_role() = 'teacher' AND school_id = auth.user_school_id());

-- ── parents ──────────────────────────────────────────────────
DROP POLICY IF EXISTS "parents_school_admin" ON parents;
CREATE POLICY "parents_school_admin" ON parents FOR ALL
  USING (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id())
  WITH CHECK (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id());

DROP POLICY IF EXISTS "parents_own_read" ON parents;
CREATE POLICY "parents_own_read" ON parents FOR SELECT
  USING (auth.user_role() = 'parent' AND id = auth.user_reference_id());

-- ── drivers ──────────────────────────────────────────────────
DROP POLICY IF EXISTS "drivers_school_admin" ON drivers;
CREATE POLICY "drivers_school_admin" ON drivers FOR ALL
  USING (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id())
  WITH CHECK (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id());

DROP POLICY IF EXISTS "drivers_own_read" ON drivers;
CREATE POLICY "drivers_own_read" ON drivers FOR SELECT
  USING (auth.user_role() = 'driver' AND id = auth.user_reference_id());

-- ── buses ────────────────────────────────────────────────────
DROP POLICY IF EXISTS "buses_school_admin" ON buses;
CREATE POLICY "buses_school_admin" ON buses FOR ALL
  USING (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id())
  WITH CHECK (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id());

DROP POLICY IF EXISTS "buses_driver_read" ON buses;
CREATE POLICY "buses_driver_read" ON buses FOR SELECT
  USING (auth.user_role() = 'driver' AND driver_id = auth.user_reference_id());

DROP POLICY IF EXISTS "buses_parent_read" ON buses;
CREATE POLICY "buses_parent_read" ON buses FOR SELECT
  USING (auth.user_role() = 'parent');

-- ── routes ───────────────────────────────────────────────────
DROP POLICY IF EXISTS "routes_school_admin" ON routes;
CREATE POLICY "routes_school_admin" ON routes FOR ALL
  USING (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id())
  WITH CHECK (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id());

DROP POLICY IF EXISTS "routes_others_read" ON routes;
CREATE POLICY "routes_others_read" ON routes FOR SELECT
  USING (auth.user_role() IN ('driver','parent','teacher') AND school_id = auth.user_school_id());

-- ── staff_members ─────────────────────────────────────────────
DROP POLICY IF EXISTS "staff_school_admin" ON staff_members;
CREATE POLICY "staff_school_admin" ON staff_members FOR ALL
  USING (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id())
  WITH CHECK (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id());

-- ── teachers ─────────────────────────────────────────────────
DROP POLICY IF EXISTS "teachers_school_admin" ON teachers;
CREATE POLICY "teachers_school_admin" ON teachers FOR ALL
  USING (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id())
  WITH CHECK (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id());

DROP POLICY IF EXISTS "teachers_own_read" ON teachers;
CREATE POLICY "teachers_own_read" ON teachers FOR SELECT
  USING (auth.user_role() = 'teacher' AND id = auth.user_reference_id());

-- ── attendance ───────────────────────────────────────────────
DROP POLICY IF EXISTS "attendance_school_admin" ON attendance;
CREATE POLICY "attendance_school_admin" ON attendance FOR ALL
  USING (auth.user_role() IN ('super_admin','school_admin','teacher') AND school_id = auth.user_school_id())
  WITH CHECK (auth.user_role() IN ('super_admin','school_admin','teacher') AND school_id = auth.user_school_id());

DROP POLICY IF EXISTS "attendance_parent_read" ON attendance;
CREATE POLICY "attendance_parent_read" ON attendance FOR SELECT
  USING (
    auth.user_role() = 'parent' AND
    student_id IN (SELECT id FROM students WHERE parent_id = auth.user_reference_id())
  );

-- ── notifications ─────────────────────────────────────────────
DROP POLICY IF EXISTS "notifications_school_admin" ON notifications;
CREATE POLICY "notifications_school_admin" ON notifications FOR ALL
  USING (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id())
  WITH CHECK (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id());

DROP POLICY IF EXISTS "notifications_others_read" ON notifications;
CREATE POLICY "notifications_others_read" ON notifications FOR SELECT
  USING (school_id = auth.user_school_id());

-- ============================================================
-- SUPER ADMIN OVERRIDE — allows super_admin to see everything
-- ============================================================
DROP POLICY IF EXISTS "super_admin_students" ON students;
CREATE POLICY "super_admin_students" ON students FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

DROP POLICY IF EXISTS "super_admin_buses" ON buses;
CREATE POLICY "super_admin_buses" ON buses FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

DROP POLICY IF EXISTS "super_admin_drivers" ON drivers;
CREATE POLICY "super_admin_drivers" ON drivers FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

DROP POLICY IF EXISTS "super_admin_routes" ON routes;
CREATE POLICY "super_admin_routes" ON routes FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

DROP POLICY IF EXISTS "super_admin_staff" ON staff_members;
CREATE POLICY "super_admin_staff" ON staff_members FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

DROP POLICY IF EXISTS "super_admin_teachers" ON teachers;
CREATE POLICY "super_admin_teachers" ON teachers FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

DROP POLICY IF EXISTS "super_admin_attendance" ON attendance;
CREATE POLICY "super_admin_attendance" ON attendance FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

DROP POLICY IF EXISTS "super_admin_notifications" ON notifications;
CREATE POLICY "super_admin_notifications" ON notifications FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

-- ============================================================
-- ALLOW USERS TO INSERT THEIR OWN PROFILE
-- Needed as a fallback when the trigger-based auto-creation
-- is slow or the user self-registers via the app.
-- ============================================================
DROP POLICY IF EXISTS "profiles_own_insert" ON user_profiles;
CREATE POLICY "profiles_own_insert" ON user_profiles FOR INSERT
  WITH CHECK (user_id = auth.uid());

-- ============================================================
-- ensure_user_profile — SECURITY DEFINER RPC
-- Called by the app as a fallback after sign-up/sign-in
-- when the trigger-created profile is not yet visible.
-- Runs with elevated privileges to bypass RLS.
-- ============================================================
CREATE OR REPLACE FUNCTION public.ensure_user_profile(
  p_role TEXT DEFAULT 'school_admin',
  p_full_name TEXT DEFAULT '',
  p_school_id UUID DEFAULT NULL
) RETURNS json
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_email   TEXT;
  v_profile json;
BEGIN
  -- Resolve the caller's email from auth.users
  SELECT email INTO v_email FROM auth.users WHERE id = v_user_id;

  -- Insert profile if it does not already exist
  INSERT INTO public.user_profiles (user_id, role, full_name, email, school_id)
  VALUES (
    v_user_id,
    p_role,
    COALESCE(NULLIF(TRIM(p_full_name), ''), v_email, 'User'),
    v_email,
    p_school_id
  )
  ON CONFLICT (user_id) DO NOTHING;

  -- Return the profile row (whether newly created or already existing)
  SELECT row_to_json(up.*)
  INTO v_profile
  FROM public.user_profiles up
  WHERE up.user_id = v_user_id;

  RETURN v_profile;
END;
$$;

-- Allow any authenticated user to call this function
GRANT EXECUTE ON FUNCTION public.ensure_user_profile TO authenticated;

-- ============================================================
-- SAMPLE DATA — demo school (idempotent)
-- ============================================================
INSERT INTO schools (id, name, address, phone, email)
VALUES ('a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', 'Demo School', '123 School Street', '+91 9876543210', 'admin@demo.school')
ON CONFLICT (id) DO NOTHING;

-- ============================================================
-- HOW USERS ARE CREATED (updated — no dashboard needed)
-- ============================================================
-- Users can now self-register directly from the app login page.
-- The app passes role + full_name + school_id as metadata so the
-- trigger auto-creates the user_profiles row on signup.
--
-- If you still need to create users manually via the dashboard:
-- 1. Go to Supabase Dashboard → Authentication → Users → "Add user"
-- 2. Set email + password
-- 3. In "User Metadata" (raw_user_meta_data), add:
--    { "role": "super_admin", "full_name": "Super Admin" }
--    { "role": "school_admin", "full_name": "School Admin", "school_id": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11" }
--    { "role": "parent",       "full_name": "Parent Name",  "school_id": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11" }
--    { "role": "driver",       "full_name": "Driver Name",  "school_id": "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11" }
-- 4. The trigger auto-creates the user_profiles row.
--
-- IMPORTANT: After updating this schema file, run the NEW sections
-- in your Supabase SQL Editor to apply the ensure_user_profile RPC
-- and the additional super_admin + INSERT policies.
