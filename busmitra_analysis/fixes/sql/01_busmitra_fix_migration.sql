-- =====================================================================
-- BusMitra Fix Migration (idempotent)
-- Run ONCE in Supabase SQL Editor on top of supabase-schema.sql
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Add missing FK constraints --------------------------------------------------
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='students_assigned_bus_fk') THEN
    ALTER TABLE public.students
      ADD CONSTRAINT students_assigned_bus_fk
      FOREIGN KEY (assigned_bus_id) REFERENCES public.buses(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='students_parent_fk') THEN
    ALTER TABLE public.students
      ADD CONSTRAINT students_parent_fk
      FOREIGN KEY (parent_id) REFERENCES public.parents(id) ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='drivers_assigned_bus_fk') THEN
    ALTER TABLE public.drivers
      ADD CONSTRAINT drivers_assigned_bus_fk
      FOREIGN KEY (assigned_bus_id) REFERENCES public.buses(id) ON DELETE SET NULL;
  END IF;
END $$;

-- 2. Partial unique index: a driver can only drive one bus ------------------------
CREATE UNIQUE INDEX IF NOT EXISTS buses_driver_id_unique
  ON public.buses (driver_id) WHERE driver_id IS NOT NULL;

-- 3. Driver<->Bus bidirectional sync trigger -------------------------------------
CREATE OR REPLACE FUNCTION public.sync_bus_driver_assignment()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  IF TG_TABLE_NAME = 'buses' THEN
    -- bus.driver_id changed -> mirror on drivers.assigned_bus_id
    IF NEW.driver_id IS DISTINCT FROM OLD.driver_id THEN
      IF OLD.driver_id IS NOT NULL THEN
        UPDATE public.drivers SET assigned_bus_id = NULL WHERE id = OLD.driver_id;
      END IF;
      IF NEW.driver_id IS NOT NULL THEN
        UPDATE public.drivers SET assigned_bus_id = NEW.id WHERE id = NEW.driver_id;
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'drivers' THEN
    -- driver.assigned_bus_id changed -> mirror on buses.driver_id
    IF NEW.assigned_bus_id IS DISTINCT FROM OLD.assigned_bus_id THEN
      IF OLD.assigned_bus_id IS NOT NULL THEN
        UPDATE public.buses SET driver_id = NULL
          WHERE id = OLD.assigned_bus_id AND driver_id = NEW.id;
      END IF;
      IF NEW.assigned_bus_id IS NOT NULL THEN
        UPDATE public.buses SET driver_id = NEW.id WHERE id = NEW.assigned_bus_id;
      END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_sync_bus_assignment ON public.buses;
CREATE TRIGGER trg_sync_bus_assignment
  AFTER UPDATE OF driver_id ON public.buses
  FOR EACH ROW EXECUTE FUNCTION public.sync_bus_driver_assignment();

DROP TRIGGER IF EXISTS trg_sync_driver_assignment ON public.drivers;
CREATE TRIGGER trg_sync_driver_assignment
  AFTER UPDATE OF assigned_bus_id ON public.drivers
  FOR EACH ROW EXECUTE FUNCTION public.sync_bus_driver_assignment();

-- 4. Fix overly-broad parent buses policy ----------------------------------------
DROP POLICY IF EXISTS "buses_parent_read" ON public.buses;
CREATE POLICY "buses_parent_read" ON public.buses FOR SELECT
  USING (auth.user_role() = 'parent' AND school_id = auth.user_school_id());

-- 5. RPC: link an auth user to a driver/parent record ----------------------------
CREATE OR REPLACE FUNCTION public.link_user_to_record(
  p_user_id UUID,
  p_role TEXT,
  p_reference_id UUID
) RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_caller_role TEXT;
BEGIN
  -- only school_admin or super_admin can link
  SELECT role INTO v_caller_role FROM user_profiles WHERE user_id = auth.uid();
  IF v_caller_role NOT IN ('school_admin','super_admin') THEN
    RAISE EXCEPTION 'Only school_admin or super_admin can link user records';
  END IF;

  UPDATE public.user_profiles
     SET reference_id = p_reference_id, role = p_role
   WHERE user_id = p_user_id;

  RETURN json_build_object('ok', true, 'user_id', p_user_id, 'reference_id', p_reference_id);
END $$;
GRANT EXECUTE ON FUNCTION public.link_user_to_record TO authenticated;

-- 6. RPC: self-claim record by email/mobile (for parent/driver on first login) ----
CREATE OR REPLACE FUNCTION public.claim_role_record()
RETURNS json
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_email TEXT;
  v_profile user_profiles%ROWTYPE;
  v_ref UUID;
BEGIN
  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
  SELECT * INTO v_profile FROM user_profiles WHERE user_id = v_uid;

  IF v_profile.reference_id IS NOT NULL THEN
    RETURN json_build_object('ok', true, 'already_linked', true,
                             'reference_id', v_profile.reference_id);
  END IF;

  IF v_profile.role = 'parent' THEN
    SELECT id INTO v_ref FROM parents
     WHERE school_id = v_profile.school_id AND lower(email) = lower(v_email)
     LIMIT 1;
  ELSIF v_profile.role = 'driver' THEN
    -- match by driver_name OR by mobile contained in email local part
    SELECT id INTO v_ref FROM drivers
     WHERE school_id = v_profile.school_id
       AND (lower(replace(driver_name,' ','')) = lower(split_part(v_email,'@',1)))
     LIMIT 1;
  END IF;

  IF v_ref IS NULL THEN
    RETURN json_build_object('ok', false, 'reason', 'no matching record');
  END IF;

  UPDATE user_profiles SET reference_id = v_ref WHERE user_id = v_uid;
  RETURN json_build_object('ok', true, 'reference_id', v_ref);
END $$;
GRANT EXECUTE ON FUNCTION public.claim_role_record TO authenticated;

-- 7. Trips & live bus locations --------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trips (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES public.schools(id) ON DELETE CASCADE,
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  driver_id UUID NOT NULL REFERENCES public.drivers(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled')),
  started_at TIMESTAMPTZ DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);
ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "trips_admin_all"  ON public.trips;
CREATE POLICY "trips_admin_all" ON public.trips FOR ALL
  USING (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id())
  WITH CHECK (auth.user_role() IN ('super_admin','school_admin') AND school_id = auth.user_school_id());

DROP POLICY IF EXISTS "trips_driver_own" ON public.trips;
CREATE POLICY "trips_driver_own" ON public.trips FOR ALL
  USING (auth.user_role() = 'driver' AND driver_id = auth.user_reference_id())
  WITH CHECK (auth.user_role() = 'driver' AND driver_id = auth.user_reference_id());

DROP POLICY IF EXISTS "trips_parent_read" ON public.trips;
CREATE POLICY "trips_parent_read" ON public.trips FOR SELECT
  USING (
    auth.user_role() = 'parent' AND
    bus_id IN (
      SELECT assigned_bus_id FROM students
       WHERE parent_id = auth.user_reference_id()
    )
  );

CREATE TABLE IF NOT EXISTS public.bus_locations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trip_id UUID NOT NULL REFERENCES public.trips(id) ON DELETE CASCADE,
  bus_id UUID NOT NULL REFERENCES public.buses(id) ON DELETE CASCADE,
  lat NUMERIC(9,6) NOT NULL,
  lng NUMERIC(9,6) NOT NULL,
  speed_kmh NUMERIC(5,2),
  recorded_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS bus_locations_trip_idx
  ON public.bus_locations (trip_id, recorded_at DESC);

ALTER TABLE public.bus_locations ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "bus_locations_driver_insert" ON public.bus_locations;
CREATE POLICY "bus_locations_driver_insert" ON public.bus_locations FOR INSERT
  WITH CHECK (
    auth.user_role() = 'driver' AND
    trip_id IN (SELECT id FROM trips WHERE driver_id = auth.user_reference_id() AND status = 'active')
  );

DROP POLICY IF EXISTS "bus_locations_admin_read" ON public.bus_locations;
CREATE POLICY "bus_locations_admin_read" ON public.bus_locations FOR SELECT
  USING (
    auth.user_role() IN ('super_admin','school_admin') AND
    bus_id IN (SELECT id FROM buses WHERE school_id = auth.user_school_id())
  );

DROP POLICY IF EXISTS "bus_locations_parent_read" ON public.bus_locations;
CREATE POLICY "bus_locations_parent_read" ON public.bus_locations FOR SELECT
  USING (
    auth.user_role() = 'parent' AND
    bus_id IN (
      SELECT assigned_bus_id FROM students WHERE parent_id = auth.user_reference_id()
    )
  );

DROP POLICY IF EXISTS "bus_locations_driver_read" ON public.bus_locations;
CREATE POLICY "bus_locations_driver_read" ON public.bus_locations FOR SELECT
  USING (
    auth.user_role() = 'driver' AND
    bus_id IN (SELECT id FROM buses WHERE driver_id = auth.user_reference_id())
  );

-- Enable Realtime broadcasts on bus_locations
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname='supabase_realtime' AND schemaname='public' AND tablename='bus_locations'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.bus_locations;
  END IF;
END $$;

-- 8. Notifications: per-user targeting -------------------------------------------
ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS target_user_id UUID REFERENCES auth.users(id) ON DELETE CASCADE,
  ADD COLUMN IF NOT EXISTS target_role TEXT;
CREATE INDEX IF NOT EXISTS notifications_target_user_idx
  ON public.notifications (target_user_id);

DROP POLICY IF EXISTS "notifications_others_read" ON public.notifications;
CREATE POLICY "notifications_user_read" ON public.notifications FOR SELECT
  USING (
    school_id = auth.user_school_id()
    AND (
      target_user_id IS NULL
      OR target_user_id = auth.uid()
      OR target_role = auth.user_role()
    )
  );

-- 9. Sanity: super admin bypass for trips/locations -------------------------------
DROP POLICY IF EXISTS "super_admin_trips" ON public.trips;
CREATE POLICY "super_admin_trips" ON public.trips FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

DROP POLICY IF EXISTS "super_admin_bus_locations" ON public.bus_locations;
CREATE POLICY "super_admin_bus_locations" ON public.bus_locations FOR ALL
  USING (auth.user_role() = 'super_admin') WITH CHECK (auth.user_role() = 'super_admin');

-- =====================================================================
-- DONE. After running, restart the React dev server and re-test:
--  1. Create school in Setup wizard
--  2. Add Parent + Student (link via dropdown) — verify in students.parent_id
--  3. Add Bus + Driver (link via either side) — verify both columns sync
--  4. Sign up Driver + Parent, then admin clicks "Link User" on their rows
--  5. Driver "Start Trip" -> trips row created -> bus_locations stream begins
-- =====================================================================
