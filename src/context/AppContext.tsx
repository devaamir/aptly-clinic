import type { FC, ReactNode } from 'react'
import { createContext, useContext, useState, useEffect, useCallback } from 'react'
import type { UserContext, UserMedicalCenter, Speciality, MedicalSystem, Qualification, SwitchContextResponse } from '../services/types'
import { getSpecialties, getMedicalSystems, getQualifications } from '../services/api'
import type { DashboardData } from '../services/api'
import { resolvePrintSettings } from '../utils/prescriptionPrint'

export type TodayDoctor = DashboardData['todayDoctors'][number]

// Today's active doctors, as loaded by the Dashboard. Tagged with clinic + date
// so consumers can tell if it is stale (clinic switched or day rolled over).
export interface TodayDoctorsCache {
  medicalCenterId: string
  date: string
  doctors: TodayDoctor[]
}

export const getTodayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

interface AuthUser {
  id: string
  name: string
  phoneNumber: string
  emailAddress: string
  role: string
  medicalCenterId: string
}

type ActiveDoctor = SwitchContextResponse['data']['doctor']

interface AppContextValue {
  user: AuthUser | null
  setUser: (u: AuthUser | null) => void
  accessToken: string | null
  refreshToken: string | null
  setTokens: (access: string, refresh: string) => void
  contexts: UserContext[]
  setContexts: (c: UserContext[]) => void
  activeContext: UserContext | null
  setActiveContext: (c: UserContext) => void
  activeDoctor: ActiveDoctor
  setActiveDoctor: (d: ActiveDoctor) => void
  logout: () => void
  specialties: Speciality[]
  medicalSystems: MedicalSystem[]
  qualifications: Qualification[]
  todayDoctors: TodayDoctorsCache | null
  setTodayDoctors: (medicalCenterId: string, doctors: TodayDoctor[]) => void
}

const AppContext = createContext<AppContextValue>(null!)

export const AppProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null)
  const [accessToken, setAccessToken] = useState<string | null>(localStorage.getItem('accessToken'))
  const [refreshToken, setRefreshToken] = useState<string | null>(localStorage.getItem('refreshToken'))
  const [contexts, setContexts] = useState<UserContext[]>([])
  const [specialties, setSpecialties] = useState<Speciality[]>([])
  const [medicalSystems, setMedicalSystems] = useState<MedicalSystem[]>([])
  const [qualifications, setQualifications] = useState<Qualification[]>([])
  const [todayDoctors, setTodayDoctorsState] = useState<TodayDoctorsCache | null>(null)
  const setTodayDoctors = useCallback((medicalCenterId: string, doctors: TodayDoctor[]) => {
    setTodayDoctorsState({ medicalCenterId, date: getTodayIST(), doctors })
  }, [])
  const [activeDoctor, setActiveDoctor] = useState<ActiveDoctor>(() => {
    const stored = localStorage.getItem('activeDoctor')
    try { return stored ? JSON.parse(stored) : null } catch { return null }
  })
  const [activeContext, setActiveContextState] = useState<UserContext | null>(() => {
    const stored = localStorage.getItem('selectedClinic')
    const role = localStorage.getItem('selectedRole')
    if (stored && role) {
      try { return { role, medicalCenter: JSON.parse(stored) as UserMedicalCenter } } catch { return null }
    }
    return null
  })

  useEffect(() => {
    if (!accessToken) return
    getSpecialties().then(r => { if (r.success) setSpecialties(r.data) }).catch(() => {})
    getMedicalSystems().then(r => { if (r.success) setMedicalSystems(r.data) }).catch(() => {})
    getQualifications().then(r => { if (r.success) setQualifications(r.data) }).catch(() => {})
  }, [accessToken])

  // After a manager logs in or switches clinic, upload this browser's old print settings
  // once if the clinic has none on the server yet (see resolvePrintSettings)
  const activeClinicId = activeContext?.medicalCenter?.id
  const activeRole = activeContext?.role
  useEffect(() => {
    if (!accessToken || !activeClinicId || activeRole !== 'medical-center-manager') return
    resolvePrintSettings(activeClinicId, true).catch(() => {})
  }, [accessToken, activeClinicId, activeRole])

  const setTokens = (access: string, refresh: string) => {
    setAccessToken(access)
    setRefreshToken(refresh)
    localStorage.setItem('accessToken', access)
    localStorage.setItem('refreshToken', refresh)
  }

  const setActiveContext = (ctx: UserContext) => {
    setActiveContextState(ctx)
    localStorage.setItem('selectedRole', ctx.role)
    localStorage.setItem('selectedClinic', JSON.stringify(ctx.medicalCenter))
  }

  const setActiveDoctorAndStore = (d: ActiveDoctor) => {
    setActiveDoctor(d)
    if (d) localStorage.setItem('activeDoctor', JSON.stringify(d))
    else localStorage.removeItem('activeDoctor')
  }

  const logout = () => {
    setUser(null)
    setAccessToken(null)
    setRefreshToken(null)
    setContexts([])
    setSpecialties([])
    setMedicalSystems([])
    setQualifications([])
    setTodayDoctorsState(null)
    setActiveContextState(null)
    setActiveDoctor(null)
    localStorage.removeItem('accessToken')
    localStorage.removeItem('refreshToken')
    localStorage.removeItem('selectedRole')
    localStorage.removeItem('selectedClinic')
    localStorage.removeItem('activeDoctor')
    localStorage.removeItem('selectedContextId')
  }

  return (
    <AppContext.Provider value={{ user, setUser, accessToken, refreshToken, setTokens, contexts, setContexts, activeContext, setActiveContext, activeDoctor, setActiveDoctor: setActiveDoctorAndStore, logout, specialties, medicalSystems, qualifications, todayDoctors, setTodayDoctors }}>
      {children}
    </AppContext.Provider>
  )
}

export const useAppContext = () => useContext(AppContext)
