import { useState } from 'react'
// Vite raw import — single source of truth for the schema. Drop your
// canonical supabase-schema.sql at the project root and Vite serves it
// as a string at build time.
import SQL_SCHEMA from '../../supabase-schema.sql?raw'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { useSchool } from '@/context/SchoolContext'
import { useToast } from '@/hooks/use-toast'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { CheckCircle, Circle, Loader2, Database, School, Copy, ExternalLink } from 'lucide-react'

export default function Setup() {
  const { user, refreshProfile } = useAuth()
  const { schoolId, setSchoolId, school } = useSchool()
  const { toast } = useToast()

  const [tablesOk, setTablesOk] = useState<boolean | null>(null)
  const [checkingTables, setCheckingTables] = useState(false)

  const [schoolName, setSchoolName] = useState('')
  const [schoolAddress, setSchoolAddress] = useState('')
  const [schoolPhone, setSchoolPhone] = useState('')
  const [schoolEmail, setSchoolEmail] = useState('')
  const [creatingSchool, setCreatingSchool] = useState(false)
  const [schools, setSchools] = useState<Array<{ id: string; name: string }>>([])

  const [schoolIdInput, setSchoolIdInput] = useState(schoolId)
  const [copiedSql, setCopiedSql] = useState(false)

  const checkTables = async () => {
    setCheckingTables(true)
    try {
      // Probe a few critical tables to make sure the FULL schema was applied
      const probes = await Promise.all([
        supabase.from('schools').select('id').limit(1),
        supabase.from('user_profiles').select('user_id').limit(1),
        supabase.from('buses').select('id').limit(1),
        supabase.from('trips').select('id').limit(1),
      ])
      const missing = probes.some(p => p.error && /relation .* does not exist/i.test(p.error.message))
      setTablesOk(!missing)

      if (!missing) {
        const { data } = await supabase.from('schools').select('id, name').order('name')
        setSchools(data || [])
      }
    } catch {
      setTablesOk(false)
    } finally {
      setCheckingTables(false)
    }
  }

  const createSchool = async () => {
    if (!schoolName.trim()) return
    setCreatingSchool(true)
    try {
      const { data, error } = await supabase
        .from('schools')
        .insert([{
          name: schoolName,
          address: schoolAddress || null,
          phone: schoolPhone || null,
          email: schoolEmail || null,
          // Stamp the creator so getCurrentSchoolId() helpers work
          admin_user_id: user?.id ?? null,
        }])
        .select()
        .single()
      if (error) throw error

      toast({ title: 'School created!', description: `School ID: ${data.id}` })

      // Activate the new school for this session
      setSchoolId(data.id)
      setSchoolIdInput(data.id)
      setSchools(prev => [...prev, { id: data.id, name: data.name }])

      // Also update the creator's user_profiles.school_id so the dashboard
      // picks it up on the next render and across reloads.
      if (user?.id) {
        await supabase.from('user_profiles').update({ school_id: data.id }).eq('user_id', user.id)
        await refreshProfile()
      }

      setSchoolName('')
      setSchoolAddress('')
      setSchoolPhone('')
      setSchoolEmail('')
    } catch (e: unknown) {
      toast({ title: 'Error creating school', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setCreatingSchool(false)
    }
  }

  const applySchoolId = async () => {
    setSchoolId(schoolIdInput)
    if (user?.id && schoolIdInput) {
      await supabase.from('user_profiles').update({ school_id: schoolIdInput }).eq('user_id', user.id)
      await refreshProfile()
    }
    toast({ title: 'School ID saved', description: 'The dashboard will now show data for this school.' })
  }

  const copySql = () => {
    navigator.clipboard.writeText(SQL_SCHEMA)
    setCopiedSql(true)
    setTimeout(() => setCopiedSql(false), 2000)
  }

  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string
  const projectRef = supabaseUrl?.match(/https:\/\/([^.]+)\.supabase\.co/)?.[1]
  const sqlEditorUrl = projectRef
    ? `https://supabase.com/dashboard/project/${projectRef}/sql/new`
    : 'https://supabase.com/dashboard'

  const steps = [
    { label: 'Supabase connected', done: true },
    { label: 'Database tables created', done: tablesOk === true },
    { label: 'School configured', done: !!schoolId },
  ]

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-foreground">Setup Wizard</h1>
        <p className="text-muted-foreground text-sm mt-1">
          Complete these steps to activate BusMitra for your school
        </p>
      </div>

      {/* Progress steps */}
      <Card>
        <CardContent className="p-6">
          <div className="space-y-3">
            {steps.map((step, i) => (
              <div key={i} className="flex items-center gap-3">
                {step.done
                  ? <CheckCircle className="w-5 h-5 text-emerald-500 flex-shrink-0" />
                  : <Circle className="w-5 h-5 text-muted-foreground flex-shrink-0" />}
                <span className={`text-sm font-medium ${step.done ? 'text-foreground' : 'text-muted-foreground'}`}>
                  {step.label}
                </span>
                {step.done && <Badge variant="success" className="ml-auto text-xs">Done</Badge>}
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Step 1: already done */}
      <Card className="border-emerald-200 bg-emerald-50/40">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-5 h-5 text-emerald-500" />
            <CardTitle className="text-base">Step 1: Supabase Connected</CardTitle>
          </div>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">
            Your Supabase credentials are configured. The app is connected to your project.
          </p>
        </CardContent>
      </Card>

      {/* Step 2: Create tables */}
      <Card className={tablesOk === true ? 'border-emerald-200 bg-emerald-50/40' : ''}>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            {tablesOk === true
              ? <CheckCircle className="w-5 h-5 text-emerald-500" />
              : <Database className="w-5 h-5 text-primary" />}
            <CardTitle className="text-base">Step 2: Create Database Tables</CardTitle>
          </div>
          <CardDescription>
            Run the SQL schema in your Supabase SQL Editor to create all required tables, RLS policies,
            triggers, RPCs and the trips / bus_locations live-tracking tables.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={checkTables}
              disabled={checkingTables}
              data-testid="button-check-tables"
            >
              {checkingTables && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              Check Tables
            </Button>
            {tablesOk === false && (
              <span className="text-sm text-destructive self-center">Tables missing — run the SQL below</span>
            )}
            {tablesOk === true && (
              <span className="text-sm text-emerald-600 font-medium self-center">✓ All required tables exist</span>
            )}
          </div>

          {tablesOk !== true && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-foreground">SQL Schema</p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" onClick={copySql} data-testid="button-copy-sql">
                    <Copy className="w-3.5 h-3.5 mr-1.5" />
                    {copiedSql ? 'Copied!' : 'Copy SQL'}
                  </Button>
                  <Button variant="outline" size="sm" asChild>
                    <a href={sqlEditorUrl} target="_blank" rel="noopener noreferrer" data-testid="link-sql-editor">
                      <ExternalLink className="w-3.5 h-3.5 mr-1.5" />
                      Open SQL Editor
                    </a>
                  </Button>
                </div>
              </div>
              <pre className="bg-muted rounded-lg p-3 text-xs overflow-x-auto max-h-48 overflow-y-auto border">
                <code>{SQL_SCHEMA.slice(0, 700)}...</code>
              </pre>
              <p className="text-xs text-muted-foreground">
                1. Click <strong>Copy SQL</strong> &nbsp;→&nbsp;
                2. Click <strong>Open SQL Editor</strong> &nbsp;→&nbsp;
                3. Paste &amp; <strong>Run</strong> &nbsp;→&nbsp;
                4. Come back and click <strong>Check Tables</strong>.<br />
                Also run <code className="text-[10px]">01_busmitra_fix_migration.sql</code> afterwards
                to add FKs, triggers, and live-tracking tables.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Step 3: Configure school */}
      <Card className={schoolId ? 'border-emerald-200 bg-emerald-50/40' : ''}>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            {schoolId
              ? <CheckCircle className="w-5 h-5 text-emerald-500" />
              : <School className="w-5 h-5 text-primary" />}
            <CardTitle className="text-base">Step 3: Configure Your School</CardTitle>
          </div>
          <CardDescription>
            Create a new school or select an existing one to use across the app.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {schoolId && (
            <div className="flex items-center gap-2 text-sm text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              <CheckCircle className="w-4 h-4 flex-shrink-0" />
              <span>Active school: <strong>{school?.name || schoolId}</strong></span>
            </div>
          )}

          {schools.length > 0 && (
            <div className="space-y-2">
              <p className="text-sm font-medium">Select existing school:</p>
              <div className="space-y-1.5">
                {schools.map(s => (
                  <button
                    key={s.id}
                    onClick={async () => {
                      setSchoolId(s.id)
                      setSchoolIdInput(s.id)
                      if (user?.id) {
                        await supabase.from('user_profiles').update({ school_id: s.id }).eq('user_id', user.id)
                        await refreshProfile()
                      }
                      toast({ title: `Switched to ${s.name}` })
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-sm transition-colors ${schoolId === s.id ? 'border-primary bg-primary/5 text-primary font-medium' : 'border-border hover:bg-accent'}`}
                    data-testid={`button-select-school-${s.id}`}
                  >
                    <span>{s.name}</span>
                    {schoolId === s.id && <Badge variant="default" className="text-xs">Active</Badge>}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="space-y-3 pt-2 border-t">
            <p className="text-sm font-medium">Create new school:</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <Label className="text-xs">School Name *</Label>
                <Input
                  value={schoolName}
                  onChange={e => setSchoolName(e.target.value)}
                  placeholder="e.g. Springfield High School"
                  className="mt-1"
                  data-testid="input-school-name"
                />
              </div>
              <div>
                <Label className="text-xs">Phone</Label>
                <Input value={schoolPhone} onChange={e => setSchoolPhone(e.target.value)} placeholder="+91 9876543210" className="mt-1" data-testid="input-school-phone" />
              </div>
              <div>
                <Label className="text-xs">Email</Label>
                <Input value={schoolEmail} onChange={e => setSchoolEmail(e.target.value)} placeholder="admin@school.edu" className="mt-1" data-testid="input-school-email" />
              </div>
              <div className="sm:col-span-2">
                <Label className="text-xs">Address</Label>
                <Input value={schoolAddress} onChange={e => setSchoolAddress(e.target.value)} className="mt-1" data-testid="input-school-address" />
              </div>
            </div>
            <Button
              onClick={createSchool}
              disabled={!schoolName.trim() || creatingSchool || tablesOk !== true}
              className="w-full"
              data-testid="button-create-school"
            >
              {creatingSchool && <Loader2 className="w-4 h-4 mr-2 animate-spin" />}
              {tablesOk !== true ? 'Complete Step 2 First' : 'Create School & Activate'}
            </Button>
          </div>

          <div className="space-y-2 pt-2 border-t">
            <p className="text-sm font-medium text-muted-foreground">Or enter school ID manually:</p>
            <div className="flex gap-2">
              <Input
                value={schoolIdInput}
                onChange={e => setSchoolIdInput(e.target.value)}
                placeholder="UUID from schools table"
                className="font-mono text-xs"
                data-testid="input-school-id-manual"
              />
              <Button variant="outline" onClick={applySchoolId} disabled={!schoolIdInput} data-testid="button-apply-school-id">
                Apply
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
