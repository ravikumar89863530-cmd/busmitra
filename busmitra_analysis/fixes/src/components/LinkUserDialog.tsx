import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useToast } from '@/hooks/use-toast'
import { useSchool } from '@/context/SchoolContext'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Loader2, Link as LinkIcon, UserCheck } from 'lucide-react'

interface ProfileRow {
  user_id: string
  full_name: string
  email?: string
  role: string
  school_id?: string
  reference_id?: string
}

interface LinkUserDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 'driver' | 'parent' — restricts which user_profiles rows are shown */
  role: 'driver' | 'parent'
  /** id of the drivers/parents row we want to link */
  referenceId: string
  /** Friendly label of the record, shown in the dialog header */
  referenceLabel: string
  /** Called after a successful link so the parent table can refresh */
  onLinked?: () => void
}

export default function LinkUserDialog({
  open, onOpenChange, role, referenceId, referenceLabel, onLinked,
}: LinkUserDialogProps) {
  const { toast } = useToast()
  const { schoolId } = useSchool()
  const [profiles, setProfiles] = useState<ProfileRow[]>([])
  const [loading, setLoading] = useState(false)
  const [linking, setLinking] = useState<string | null>(null)

  useEffect(() => {
    if (!open || !schoolId) return
    setLoading(true)
    supabase
      .from('user_profiles')
      .select('user_id, full_name, email, role, school_id, reference_id')
      .eq('role', role)
      .eq('school_id', schoolId)
      .is('reference_id', null)
      .then(({ data }) => {
        setProfiles((data as ProfileRow[]) || [])
        setLoading(false)
      })
  }, [open, role, schoolId])

  const link = async (userId: string) => {
    setLinking(userId)
    try {
      const { error } = await supabase.rpc('link_user_to_record', {
        p_user_id: userId,
        p_role: role,
        p_reference_id: referenceId,
      })
      if (error) throw error
      toast({ title: 'User linked successfully' })
      onLinked?.()
      onOpenChange(false)
    } catch (e) {
      toast({ title: 'Error linking user', description: (e as Error).message, variant: 'destructive' })
    } finally {
      setLinking(null)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LinkIcon className="w-4 h-4" />
            Link User Account — {referenceLabel}
          </DialogTitle>
        </DialogHeader>
        <div className="space-y-2 max-h-80 overflow-y-auto py-2">
          {loading ? (
            <div className="flex justify-center py-8 text-muted-foreground">
              <Loader2 className="w-5 h-5 animate-spin" />
            </div>
          ) : profiles.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">
              No unlinked <strong>{role}</strong> accounts found. Ask the user to sign up first
              (selecting "{role}" as their role on the signup page).
            </p>
          ) : (
            profiles.map(p => (
              <div key={p.user_id}
                className="flex items-center gap-3 p-3 border rounded-lg hover:bg-accent transition-colors">
                <div className="w-9 h-9 rounded-full bg-primary/10 flex items-center justify-center text-primary font-bold text-xs">
                  {(p.full_name?.[0] || '?').toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-medium truncate">{p.full_name || '(no name)'}</p>
                  <p className="text-xs text-muted-foreground truncate">{p.email || p.user_id}</p>
                </div>
                <Button
                  size="sm"
                  onClick={() => link(p.user_id)}
                  disabled={!!linking}
                  data-testid={`button-link-${p.user_id}`}
                >
                  {linking === p.user_id ? <Loader2 className="w-3 h-3 animate-spin" />
                    : <><UserCheck className="w-3 h-3 mr-1" />Link</>}
                </Button>
              </div>
            ))
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
