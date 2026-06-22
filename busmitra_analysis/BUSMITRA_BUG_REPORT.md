# BusMitra — Bug Report & Fix Pack (React + Vite + Supabase)

**Scope:** Full code review of the uploaded BusMitra project. This document lists every bug found and the exact fix to apply in your existing React + Supabase repo. **No re-architecture** — you stay on Vite + Supabase.

A drop-in **`fixes/`** folder is provided next to this report with the patched files. Replace the originals 1-to-1 and run the SQL migration in `fixes/sql/01_busmitra_fix_migration.sql` once on your Supabase project.

---

## 0. TL;DR — Why nothing works

Five root-cause bugs cascade into every symptom you listed:

| # | Root cause | Symptoms it produces |
|---|---|---|
| **R1** | Three different SQL files (`supabase-schema.sql`, `corrected_schema.sql`, inline `SQL_SCHEMA` in `Setup.tsx`) all create different tables/policies. The Setup wizard's inline SQL is **missing `user_profiles`, `teachers`, the signup trigger, and the `ensure_user_profile` RPC** — so users who follow the in-app Setup get a broken DB. | "Profile Not Found" forever, signup hangs, RLS blocks all reads. |
| **R2** | `<SelectItem value="none">None</SelectItem>` in Students / Drivers / Buses dialogs sends the literal string `"none"` to the DB. The submit handler does `assigned_bus_id: data.assigned_bus_id \|\| null`, but `"none"` is truthy, so the app tries to insert the text `"none"` into a `UUID` column. The insert **silently fails** (or links to a garbage value), so links never persist. | Student-parent linking broken, student-bus linking broken, driver-bus linking broken, route assignment broken. |
| **R3** | Driver↔Bus is stored on **both sides** (`drivers.assigned_bus_id` *and* `buses.driver_id`), but the app only writes one side at a time. Edit a bus → only `buses.driver_id` is set. Edit a driver → only `drivers.assigned_bus_id` is set. The two sides desync. The Driver dashboard reads `drivers.assigned_bus_id`, but admins assign via Buses page → driver sees "No bus assigned yet". | "No bus assigned", route invisible in Driver dashboard, students list empty for driver. |
| **R4** | `user_profiles.reference_id` is **never set** by the app. Signup creates the auth user + profile but **does not link** the profile to a `drivers.id` or `parents.id` row. Admin UI also has no "Link to user" action. | "Driver profile not linked", "No children linked to your account". |
| **R5** | `SchoolContext` only copies `profile.school_id → localStorage` when the local value is empty. If the trigger created the profile with `school_id = NULL` (e.g. super_admin signup, or signup metadata didn't include school_id), `schoolId` stays `""` forever and the dashboard runs `select … eq('school_id', '')` → counts are 0. | Dashboard stats show 0, all admin pages show "No data". |

Everything else (GPS, QR, notifications) is **not implemented** in the uploaded code — only the schema tables exist. Fix pack adds working scaffolding.

---

## 1. Critical Bugs (must fix — break core flows)

### BUG-01 — Select "None" sends string `"none"` instead of `null` *(R2)*
**Files:** `src/pages/Students.tsx`, `src/pages/Drivers.tsx`, `src/pages/Buses.tsx`
**Lines:** Students 111-113, 298, 315 · Drivers 81, 185 · Buses 82-83, 189, 201

`<SelectItem value="none">None</SelectItem>` → returns `"none"`. Then `data.assigned_bus_id || null` keeps `"none"` because it's truthy. Supabase rejects (or quietly stores) `"none"` in a UUID column. **This is the #1 reason linking never persists.**

**Fix:** Use `value=""` is illegal in Radix Select, so use a sentinel constant and convert it back to `null` before submit. See the patched files in `fixes/src/pages/`. Key change:

```ts
const NONE = '__none__'

// in JSX:
<SelectItem value={NONE}>None</SelectItem>

// in onSubmit:
const payload = {
  ...data,
  school_id: schoolId,
  assigned_bus_id: !data.assigned_bus_id || data.assigned_bus_id === NONE ? null : data.assigned_bus_id,
  parent_id:       !data.parent_id       || data.parent_id       === NONE ? null : data.parent_id,
  driver_id:       !data.driver_id       || data.driver_id       === NONE ? null : data.driver_id,
  route_id:        !data.route_id        || data.route_id        === NONE ? null : data.route_id,
}
```

### BUG-02 — Driver↔Bus link only updates one side *(R3)*
**Files:** `src/pages/Buses.tsx`, `src/pages/Drivers.tsx`

`drivers.assigned_bus_id` and `buses.driver_id` must always agree. Today, the Buses form writes only to `buses.driver_id` and the Drivers form writes only to `drivers.assigned_bus_id`. They drift.

**Fix:** Add a Postgres trigger that keeps them in sync (one source of truth), AND make the client also update the partner row defensively. See:
- SQL trigger in `fixes/sql/01_busmitra_fix_migration.sql` (`sync_bus_driver_assignment`)
- Patched `Buses.tsx` and `Drivers.tsx` which `await` both updates inside a single try/catch.

### BUG-03 — `user_profiles.reference_id` never populated *(R4)*
**Files:** `src/context/AuthContext.tsx`, `src/pages/Drivers.tsx`, `src/pages/Parents.tsx`

`DriverDashboard` and `ParentDashboard` query by `profile.reference_id`. Signup never sets it. Admin has no UI to link.

**Fix:**
1. Add a **"Link to user account"** action in the Drivers and Parents tables. Patched `Drivers.tsx` / `Parents.tsx` add a small "🔗 Link User" button that opens a dialog showing all `user_profiles` rows with `role = 'driver'` (or `'parent'`) and `reference_id IS NULL`, lets the admin pick one, and updates `user_profiles.reference_id`.
2. Add a **self-claim fallback**: on first Parent/Driver login, if `reference_id` is null, look up `drivers.mobile_number` or `parents.email` matching the auth user and auto-link. Implemented in the new `claimRoleRecord()` helper in `AuthContext.tsx`.
3. SQL helper `link_user_to_record(p_role, p_ref_id)` (SECURITY DEFINER) added in the migration so admins can call it without RLS issues.

### BUG-04 — `SchoolContext` ignores `profile.school_id` if local value is empty string *(R5)*
**File:** `src/context/SchoolContext.tsx` line 32

```ts
if (profile?.school_id && !schoolId) { ... }
```
On first login `localStorage.getItem('busmitra_school_id')` returns `null` → `schoolId` starts as `''` (empty string). `!schoolId` is `true`, so this *should* work. **But** the condition gates ALL re-syncs — if the admin later switches school manually, the profile sync never re-runs. More importantly, the initial state read happens before `profile` is loaded, and a stale `''` in localStorage can pin schoolId to empty.

**Fix:** Always prefer `profile.school_id` over localStorage when the profile loads; only fall back to localStorage when the profile has none. Patched `SchoolContext.tsx`:

```ts
useEffect(() => {
  if (profile?.school_id && profile.school_id !== schoolId) {
    setSchoolIdState(profile.school_id)
    localStorage.setItem('busmitra_school_id', profile.school_id)
  }
}, [profile?.school_id])
```

### BUG-05 — Setup wizard SQL is incomplete *(R1)*
**File:** `src/pages/Setup.tsx` lines 12-163 (inline `SQL_SCHEMA`)

Missing: `user_profiles` table, `teachers` table, `handle_new_user` trigger, `ensure_user_profile` RPC, INSERT policy on `user_profiles`. A user who only runs the Setup wizard's SQL gets a database where login can never succeed (no profile is ever created → "Profile Not Found" loop).

**Fix:** Replace inline `SQL_SCHEMA` with the full schema (use `supabase-schema.sql` content). Patched `Setup.tsx` imports it via a raw string from `?raw` Vite import, so there is one source of truth.

### BUG-06 — Dashboard stats query runs with empty schoolId *(R5 follow-up)*
**File:** `src/pages/Dashboard.tsx` lines 49-55

```ts
useEffect(() => {
  if (!schoolId) { setLoading(false); return }
  fetchStats()
}, [schoolId])
```
Correct guard, BUT loading=false leaves the page stuck on "0" with no message. Combined with BUG-04 you get "Dashboard stats are 0".

**Fix:** Patched Dashboard shows a clearer "No school selected" empty state and offers a one-click link to `/setup`.

### BUG-07 — Parent dashboard fallback leaks other parents' children
**File:** `src/pages/parent/ParentDashboard.tsx` lines 51-57

`fetchBySchool` shows the first 5 students of the school to *any* parent who has no `reference_id`. **This is a privacy bug** — Parent A sees Parent B's kids.

**Fix:** Remove the `fetchBySchool` fallback. If `reference_id` is null, show the proper "No children linked" empty state (with a "Verify identity" button that triggers `claimRoleRecord`). Patched in the new `ParentDashboard.tsx`.

### BUG-08 — `recentActivity.sort(() => -1)` is wrong
**File:** `src/pages/Dashboard.tsx` line 104

`Array.sort` callback must return a number; `() => -1` produces undefined ordering. **Replace with:**
```ts
.sort((a, b) => new Date(b.time).getTime() - new Date(a.time).getTime())
```

### BUG-09 — RLS policy `buses_parent_read` has no school filter
**File:** `supabase-schema.sql` lines 303-305
```sql
CREATE POLICY "buses_parent_read" ON buses FOR SELECT
  USING (auth.user_role() = 'parent');
```
A parent in school A can read every bus in every school in your project. **Fix in migration:**
```sql
DROP POLICY IF EXISTS "buses_parent_read" ON buses;
CREATE POLICY "buses_parent_read" ON buses FOR SELECT
  USING (auth.user_role() = 'parent' AND school_id = auth.user_school_id());
```

---

## 2. High-Priority Bugs (degrade UX / data integrity)

### BUG-10 — Login role selector is purely cosmetic for sign-in
**File:** `src/pages/Login.tsx`
The role pills under "Sign in as" do not affect sign-in. The actual role comes from `user_profiles.role` (set at signup). If a user clicks "Driver" and signs in with admin credentials, they're routed to the admin dashboard, contradicting the UI. **Fix:** Only show the role pills in `signup` mode; in `signin` mode hide them and show "Welcome back".

### BUG-11 — No `admin_user_id` set when creating a school in Setup
**File:** `src/pages/Setup.tsx` line 207-212
`schools.admin_user_id` is left null, so `getCurrentSchoolId()` helper in `supabase-helpers.ts` always returns null. **Fix:** Include the current `auth.uid()` in the insert payload and also update the creator's `user_profiles.school_id` to the new id (patched Setup.tsx does both).

### BUG-12 — CSV student import drops parent/bus columns
**File:** `src/pages/Students.tsx` lines 144-180
Even if the CSV has `parent_id` or `assigned_bus_id`, the mapper omits them. **Fix:** Include both, but pass them through `nullableUuid()` so blank cells become `null` not `""`.

### BUG-13 — `Vite 8.0.16` does not exist (and `vite@^8` is not released)
**File:** `package.json` line 45
`npm install` will warn or fail in clean environments. **Fix:** pin to `vite ^6.0.0` (stable) or `^7.0.0` (current). Same for `tailwindcss-animate` (latest 1.0.7 is fine). Updated package.json provided.

### BUG-14 — `ProtectedRoute.tsx` is imported nowhere
Dead code. Either delete or wire it into App.tsx. The patch deletes it; `AppRouter` already gates by role.

### BUG-15 — `AuthProvider` `useEffect` is missing dependency
**File:** `src/context/AuthContext.tsx` line 174
The empty deps `[]` is intentional for mount-only, but `fetchProfile` captures stale state. Convert to a ref or move into a stable function. Minor.

### BUG-16 — Driver "Start Trip" toggle is local state only
**File:** `src/pages/driver/DriverDashboard.tsx` lines 47-50
No backend write. Parents see nothing change. **Fix:** Insert a `trips` row (new table) and broadcast via Supabase Realtime channel. Migration + patched dashboards included; see §3 below for the GPS module.

### BUG-17 — `student_name[0]` crashes if name is empty string
**Files:** `parent/ParentDashboard.tsx:90`, `driver/DriverDashboard.tsx:192`
`''[0]` is `undefined`, breaks layout but doesn't throw. Defensive fix:
```tsx
{(child.student_name?.trim()?.[0] || '?').toUpperCase()}
```

### BUG-18 — `driver_id` validation: a bus shouldn't be assignable to two drivers
The Buses form lets you pick any driver, including one already on another bus. Add `UNIQUE(driver_id) WHERE driver_id IS NOT NULL` partial index + client-side filtering of already-assigned drivers. See migration.

### BUG-19 — `students.assigned_bus_id` and `parent_id` have no FK constraint
**File:** `supabase-schema.sql` lines 73-75
Allow any UUID/garbage. **Fix in migration:**
```sql
ALTER TABLE students
  ADD CONSTRAINT students_assigned_bus_fk
    FOREIGN KEY (assigned_bus_id) REFERENCES buses(id) ON DELETE SET NULL,
  ADD CONSTRAINT students_parent_fk
    FOREIGN KEY (parent_id) REFERENCES parents(id) ON DELETE SET NULL;
```

### BUG-20 — Same missing FK on `drivers.assigned_bus_id`
**Fix in migration:** Add FK with `ON DELETE SET NULL`.

---

## 3. Missing Features (you asked them to be checked)

### MIS-01 — GPS Tracking (not implemented)
The Driver dashboard has only a local toggle. The migration adds:

```sql
CREATE TABLE trips (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  school_id UUID NOT NULL REFERENCES schools(id),
  bus_id UUID NOT NULL REFERENCES buses(id),
  driver_id UUID NOT NULL REFERENCES drivers(id),
  status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'completed'
  started_at TIMESTAMPTZ DEFAULT NOW(),
  ended_at TIMESTAMPTZ
);

CREATE TABLE bus_locations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
  bus_id UUID NOT NULL REFERENCES buses(id),
  lat NUMERIC(9,6) NOT NULL,
  lng NUMERIC(9,6) NOT NULL,
  speed_kmh NUMERIC(5,2),
  recorded_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER PUBLICATION supabase_realtime ADD TABLE bus_locations;
```

Driver dashboard (patched) calls `navigator.geolocation.watchPosition` while `tripActive`, inserts to `bus_locations` every 5s, and updates trip status on start/end.

Parent dashboard (patched) subscribes via Supabase Realtime to `bus_locations` filtered by the active `trip_id` of the child's bus and renders a small live coords card + ETA placeholder. (Map embed left as a single-line `<iframe>` so you can swap in your own Mapbox/Google key.)

### MIS-02 — QR Attendance (not implemented)
Schema has `attendance` but no UI. Patched Driver dashboard adds a QR scanner using `@zxing/browser` (added to package.json) that:
1. On scan, parses payload `bm:<student_id>`.
2. Inserts `attendance(school_id, student_id, date, status='Present')` (UNIQUE constraint dedups).
3. Inserts a `notifications` row visible to that student's parent.

Each student in the admin Students table now has a "Show QR" button that renders a QR with `bm:<student.id>` using `qrcode` (added).

### MIS-03 — Notifications (table exists, no UI)
Patched Parent dashboard now queries `notifications` filtered by `school_id` and shows unread first. Driver dashboard can create a notification ("Bus delayed", "Trip started") via a small dropdown. Admin nav gets a `/notifications` page (new file `src/pages/Notifications.tsx`) for school-wide announcements.

---

## 4. Low-Priority / Cleanup

- `src/pages/teacher/TeacherDashboard.tsx`, `superadmin/*` exist but `AppRouter` has no routes for them (only a fallback redirect for `teacher`). Either remove the files or add routes (patch adds routes).
- `Dashboard.tsx` "Recent Activity" uses `time` formatted as `toLocaleDateString()` and then sorts as a string — switch to ISO timestamps as shown in BUG-08.
- `Layout.tsx` lacks `/notifications` nav entry; added.
- Missing `<meta name="viewport">` in `index.html` — added.
- `tailwind.config.js` content paths look fine but no purge for `.html`; minor.

---

## 5. Verification Checklist (run after applying fixes)

1. **Database:** in Supabase SQL editor, run `fixes/sql/01_busmitra_fix_migration.sql`. Expect no errors. Re-run is safe (idempotent).
2. **Env:** confirm `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` set. Restart `npm run dev`.
3. **Admin login** as `school_admin`:
   - Setup page → "Check Tables" shows green.
   - Create or select a school → Dashboard now shows live counts.
4. **Add data:**
   - Add a Parent → row appears in Parents page.
   - Add a Student, pick the parent from dropdown → save → reopen → parent persists (no `"none"` ghost value).
   - Add a Route, then a Bus → pick driver + route → save → both `buses.driver_id` AND `drivers.assigned_bus_id` updated (verify via Supabase Table Editor).
5. **Sign up as Driver** (use the driver's mobile-number email). Admin → Drivers page → "🔗 Link User" → pick the new user → save.
6. **Driver login** → Driver dashboard shows profile, bus, route, students. Click "Start Trip" → trips row inserted → location pings appear in `bus_locations`.
7. **Sign up as Parent** with the email registered on the parent's row. Admin → Parents → "🔗 Link User" → save. Parent dashboard shows the children + live bus card.
8. **QR scan:** open Students page → click any student's "Show QR" → scan with the driver app → attendance row appears → parent sees notification.

---

## 6. File Map of Fix Pack

```
fixes/
├── README.md                                  # how to apply
├── sql/
│   └── 01_busmitra_fix_migration.sql          # idempotent migration (RLS, FKs, triggers, trips, bus_locations)
├── package.json                                # vite pin + new deps (@zxing/browser, qrcode, @supabase/realtime-js)
└── src/
    ├── lib/
    │   └── supabase-helpers.ts                # adds nullableUuid(), claimRoleRecord()
    ├── context/
    │   ├── AuthContext.tsx                    # claim-on-login, ensureProfile improvements
    │   └── SchoolContext.tsx                  # always-prefer-profile sync
    ├── pages/
    │   ├── Dashboard.tsx                      # sort fix, empty-state, school-select link
    │   ├── Students.tsx                       # NONE sentinel, FK-safe payloads, QR button
    │   ├── Parents.tsx                        # "Link User" action
    │   ├── Drivers.tsx                        # NONE sentinel, "Link User", bilateral bus sync
    │   ├── Buses.tsx                          # NONE sentinel, bilateral driver sync
    │   ├── Routes.tsx                         # number coercion fix
    │   ├── Setup.tsx                          # full schema import, admin_user_id on insert
    │   ├── Notifications.tsx                  # NEW — school-wide announcements
    │   ├── parent/ParentDashboard.tsx         # remove privacy leak, GPS subscribe, notifications
    │   └── driver/DriverDashboard.tsx         # GPS watchPosition, QR scanner, trips writes
    └── App.tsx                                # routes for /notifications, teacher fallback fix
```

---

## 7. Issues already correct (no fix needed)

- `supabase-schema.sql` (top-level, not the inline one in Setup.tsx) is the **correct** schema. Run it once.
- `ensure_user_profile` RPC is well-designed (SECURITY DEFINER, idempotent).
- `parseAuthError` covers the common Supabase auth strings.
- Toast system, DataTable, Layout structure are sound.

---

**Estimated effort to apply this fix pack:** 30–45 minutes (copy patched files, run one SQL migration, `npm install`, re-test the verification checklist).

If after applying the fix pack any specific bug still reproduces, paste the **browser console + Supabase Logs** output and the exact step that breaks — I'll iterate.
