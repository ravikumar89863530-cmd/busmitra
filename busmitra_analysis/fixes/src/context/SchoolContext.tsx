import { createContext, useContext, useState, useEffect, ReactNode } from 'react'
import { supabase } from '@/lib/supabase'
import { useAuth } from '@/context/AuthContext'
import { School } from '@/types'

interface SchoolContextType {
  school: School | null
  schoolId: string
  setSchoolId: (id: string) => void
  loading: boolean
}

const SchoolContext = createContext<SchoolContextType>({
  school: null,
  schoolId: '',
  setSchoolId: () => {},
  loading: true,
})

const STORAGE_KEY = 'busmitra_school_id'

export function SchoolProvider({ children }: { children: ReactNode }) {
  const { profile } = useAuth()

  const [schoolId, setSchoolIdState] = useState<string>(() => {
    return localStorage.getItem(STORAGE_KEY) || ''
  })
  const [school, setSchool] = useState<School | null>(null)
  const [loading, setLoading] = useState(true)

  // ── ALWAYS prefer profile.school_id once available (fixes Dashboard 0 stats) ──
  useEffect(() => {
    if (profile?.school_id && profile.school_id !== schoolId) {
      setSchoolIdState(profile.school_id)
      localStorage.setItem(STORAGE_KEY, profile.school_id)
    }
    // If the profile has no school_id (e.g. super_admin), keep whatever the user
    // selected manually via Setup wizard.
  }, [profile?.school_id])

  const setSchoolId = (id: string) => {
    localStorage.setItem(STORAGE_KEY, id)
    setSchoolIdState(id)
  }

  useEffect(() => {
    if (!schoolId) {
      setSchool(null)
      setLoading(false)
      return
    }
    setLoading(true)
    supabase
      .from('schools')
      .select('*')
      .eq('id', schoolId)
      .single()
      .then(({ data }) => {
        setSchool(data)
        setLoading(false)
      })
  }, [schoolId])

  return (
    <SchoolContext.Provider value={{ school, schoolId, setSchoolId, loading }}>
      {children}
    </SchoolContext.Provider>
  )
}

export const useSchool = () => useContext(SchoolContext)
