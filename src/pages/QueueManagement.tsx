import type { FC } from 'react'
import { useState, useEffect, useRef, useCallback } from 'react'
import PatientModal from '../components/PatientModal'
import Modal from '../components/Modal'
import PageHeader from '../components/PageHeader'
import InstantPauseModal from '../components/InstantPauseModal'
import ScheduledPauseModal from '../components/ScheduledPauseModal'
import ScheduleAppointmentModal from '../components/ScheduleAppointmentModal'
import PrintOpSheetModal from '../components/PrintOpSheetModal'
import EditPatientModal from '../components/EditPatientModal'
import PaymentToggle from '../components/PaymentToggle'
import CancelPaidTokenModal from '../components/CancelPaidTokenModal'
import { usePaymentPermission } from '../hooks/usePaymentPermission'
import { useFeatures } from '../context/FeaturesContext'
import { isPaid, cancelledToast, needsRefundDecision, pickPayment, isFreeFollowUp } from '../utils/payment'
import FollowUpTag from '../components/FollowUpTag'
import MoveTag from '../components/MoveTag'
import RescheduleModal from '../components/RescheduleModal'
import { canMoveToken, movedToast } from '../utils/move'
import { ageFromDob, canEditPatient } from '../utils/patient'
import type { Patient as ApiPatient, PaymentInfo, PaymentSummary, FollowUpInfo, MoveInfo } from '../services/types'
import type { OpSheetData } from '../utils/prescriptionPrint'
import { getDashboard, getDoctorSchedule, searchPatients, subscribeQueue, updateAppointmentStatus, pauseSchedule, cancelSchedulePause, openQueueSession, closeQueueSession } from '../services/api'
import type { DoctorSchedule, QueueSSEData, DoctorScheduleSession, QueueScreenState, SessionStatus } from '../services/types'
import { useAppContext, getTodayIST } from '../context/AppContext'
import type { TodayDoctor } from '../context/AppContext'
import verifyTickGreen from '../assets/icons/verify-tick-green.svg'
import infoIconBlue from '../assets/icons/info-icon-blue.svg'
import Toast from '../components/Toast'
import searchIcon from '../assets/icons/search-icon.svg'
import upDownArrow from '../assets/icons/up-down-arrow.svg'
import sortIcon from '../assets/icons/sort-icon.svg'
import settingsIconsIcon from '../assets/icons/settings-icons.svg'
import reloadIcon from '../assets/icons/reload-icon.svg'
import listIcon from '../assets/icons/list-icon.svg'
import gridIcon from '../assets/icons/grid-icon.svg'
import instantPauseIcon from '../assets/icons/instant-pause.svg'
import scheduledPauseIcon from '../assets/icons/scheduled-pause.svg'
import skipIcon from '../assets/icons/skip-icon.svg'
import rightArrow from '../assets/icons/right-arrow.svg'
import phoneIcon from '../assets/icons/phone-icon.svg'
import dotsIcon from '../assets/icons/3dots-icon.svg'
import addIcon from '../assets/icons/add-icon-white.svg'
import Badge from '../components/Badge'
import './QueueManagement.css'
import doctorProfileImg from '../assets/images/doctor-profile.png'
import userProfileImg from '../assets/images/user-profile.png'
import folderIcon from '../assets/images/folder-icon.png'
import { firstSpecialtyName } from '../utils/doctor'

const parseMinutes = (time: string): number => {
  const t = time.toLowerCase().replace(/\s/g, '')
  const isPM = t.includes('pm')
  const [h, m] = t.replace(/[apm]/g, '').split(':').map(Number)
  return ((isPM && h !== 12 ? h + 12 : (!isPM && h === 12 ? 0 : h)) * 60) + (m || 0)
}

const formatTime = (mins: number): string => {
  const h = Math.floor(mins / 60) % 24
  const m = mins % 60
  const ampm = h >= 12 ? 'PM' : 'AM'
  const hh = h % 12 || 12
  return `${hh}:${m.toString().padStart(2, '0')} ${ampm}`
}

const getEstimatedTime = (patients: any[], currentIndex: number, avgInterval: string): string => {
  const now = new Date()
  const intervalMins = parseInt(avgInterval) || 5

  // Count pending/ongoing patients before this one
  const patientsAhead = patients.slice(0, currentIndex).filter(p =>
    p.status === 'pending' || p.status === 'ongoing'
  ).length

  const estimatedMins = now.getMinutes() + (patientsAhead * intervalMins)
  const estimatedHours = now.getHours() + Math.floor(estimatedMins / 60)
  const finalMins = estimatedMins % 60

  return formatTime((estimatedHours % 24) * 60 + finalMins)
}

const statusBadgeProps: Record<Status, { bgColor: string; textColor: string; dotColor: string }> = {
  done: { bgColor: '#ECFDF3', textColor: '#027A48', dotColor: '#12B76A' },
  skipped: { bgColor: '#FFFAEB', textColor: '#B54708', dotColor: '#F79009' },
  ongoing: { bgColor: '#EFF8FF', textColor: '#175CD3', dotColor: '#2E90FA' },
  pending: { bgColor: '#F8F9FB', textColor: '#636A79', dotColor: '#98A2B3' },
  cancelled: { bgColor: '#FEF3F2', textColor: '#B42318', dotColor: '#F04438' },
}

type Status = 'done' | 'skipped' | 'ongoing' | 'pending' | 'cancelled'

interface Patient {
  appointmentId: string
  token: string
  name: string
  phone: string
  arrival: string
  status: Status
  avatar: string
  age: number | null
  gender: string | null
  dateOfBirth: string | null
  referenceId?: string
  patientId?: string     // needed for "Edit patient details"
  creatorRole?: string   // who booked it; only clinic bookings can be edited
  isSilentConsult?: boolean
  payment: PaymentInfo   // cash received or not; never blocks anything
  followUp?: FollowUpInfo
  /** Reschedule links; movedTo undefined = the server can't move tokens yet */
  move?: MoveInfo
}

interface Session {
  scheduleId: string
  label: string
  workingTime: string
  totalPatient: number
  completedPatient: number
  avgInterval: string
  isLive: boolean
  sessionStatus?: SessionStatus
  patients: Patient[]
}

interface Doctor {
  id: number
  name: string
  specialty: string
  room: string
  avatar: string
  sessions: Session[]
  apiId: string
}

const mapApiDoctor = (d: TodayDoctor, idx: number): Doctor => ({
  id: idx + 1,
  apiId: d.id,
  name: d.name,
  specialty: firstSpecialtyName(d.specialties) ?? '',
  room: `Room ${100 + idx}`,
  avatar: d.profilePicture || doctorProfileImg,
  sessions: [],
})
const mapScheduleToSession = (s: DoctorSchedule): Session => {
  const now = new Date()
  const currentMins = now.getHours() * 60 + now.getMinutes()
  const [startH, startM] = s.startTime.slice(0, 5).split(':').map(Number)
  const startMins = startH * 60 + startM
  // Prefer the backend's sessionStatus; fall back to the old time-based guess
  // only if the API doesn't send it.
  const isLive = s.sessionStatus ? s.sessionStatus === 'live' : (s.isLive ?? currentMins >= startMins)

  const to12h = (time: string) => {
    const [h, m] = time.slice(0, 5).split(':').map(Number)
    const ampm = h >= 12 ? 'pm' : 'am'
    const h12 = h % 12 || 12
    return `${h12}:${m.toString().padStart(2, '0')}${ampm}`
  }

  const startLabel = to12h(s.startTime)
  const stopLabel = to12h(s.stopTime)

  return {
    scheduleId: s.id,
    label: `${startLabel} to ${stopLabel}`,
    workingTime: `${startLabel} to ${stopLabel}`,
    totalPatient: s.tokenLimit,
    completedPatient: s.tokenLimit - s.remainingTokenCount,
    avgInterval: '10 minutes',
    isLive,
    sessionStatus: s.sessionStatus,
    patients: [],
  }
}

const formatTo12h = (time: string) => {
  const [h, m] = time.split(':').map(Number)
  const ampm = h >= 12 ? 'PM' : 'AM'
  const h12 = h % 12 || 12
  return `${h12}:${m.toString().padStart(2, '0')} ${ampm}`
}

// Table scroll that hides / shows the header and stats (see handleScroll)
const HEADER_HIDE_AT = 80
const HEADER_SHOW_AT = 20
/** More than the height the hidden header and stats give back to the table */
const HEADER_COLLAPSE_ROOM = 160

const QueueManagement: FC = () => {
  const { activeContext, activeDoctor, todayDoctors, setTodayDoctors } = useAppContext()
  const isCacheFresh = (medicalCenterId: string) =>
    todayDoctors?.medicalCenterId === medicalCenterId && todayDoctors.date === getTodayIST()
  const isDoctor = activeContext?.role?.toLowerCase() === 'doctor'
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [selectedId, setSelectedId] = useState(1)
  const [sessionIdx, setSessionIdx] = useState(0)
  const [view, setView] = useState<'list' | 'grid'>('list')
  const [patientsMap, setPatientsMap] = useState<Record<string, Patient[]>>({})
  const [reloadKey, setReloadKey] = useState(0)
  const [searchQuery, setSearchQuery] = useState('')
  const [showSearch, setShowSearch] = useState(false)
  const [showSchedule, setShowSchedule] = useState(false)
  const [noDoctorsToday, setNoDoctorsToday] = useState(false)
  const [headerHidden, setHeaderHidden] = useState(false)
  const lastScrollY = useRef(0)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const doctorTabsRef = useRef<HTMLDivElement | null>(null)
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(false)
  const [hasTabOverflow, setHasTabOverflow] = useState(false)

  const updateTabArrows = useCallback(() => {
    const el = doctorTabsRef.current
    if (!el) return
    setHasTabOverflow(el.scrollWidth > el.clientWidth + 1)
    setCanScrollLeft(el.scrollLeft > 1)
    setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 1)
  }, [])

  useEffect(() => {
    const el = doctorTabsRef.current
    if (!el) return
    updateTabArrows()
    const ro = new ResizeObserver(updateTabArrows)
    ro.observe(el)
    return () => ro.disconnect()
  }, [doctors, updateTabArrows])

  const scrollDoctorTabs = (dir: 1 | -1) => {
    const el = doctorTabsRef.current
    if (!el) return
    el.scrollBy({ left: dir * Math.max(200, el.clientWidth * 0.7), behavior: 'smooth' })
  }

  // Hiding the header makes the table taller, which shrinks how far it can scroll. With a single
  // threshold that pulled scrollTop back under it, the header came back, and the two kept
  // flipping on their own (seen with a few rows more than fit, e.g. on Windows screens).
  // So: hide only when there's room to stay scrolled after hiding, and show/hide at different points.
  const handleScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    const currentY = el.scrollTop
    const maxScroll = el.scrollHeight - el.clientHeight
    setHeaderHidden(hidden => hidden
      ? currentY > HEADER_SHOW_AT
      : currentY > HEADER_HIDE_AT && maxScroll > HEADER_HIDE_AT + HEADER_COLLAPSE_ROOM)
    lastScrollY.current = currentY
  }, [])

  const tableWrapperRef = useCallback((el: HTMLDivElement | null) => {
    if (scrollRef.current) {
      scrollRef.current.removeEventListener('scroll', handleScroll)
    }
    scrollRef.current = el
    if (el) {
      el.addEventListener('scroll', handleScroll)
    } else {
      setHeaderHidden(false)
    }
  }, [])

  const reloadQueue = () => {
    setPatientsMap(prev => { const next = { ...prev }; delete next[`${selectedId}-${sessionIdx}`]; return next })
    setReloadKey(k => k + 1)
  }

  useEffect(() => {
    if (isDoctor && activeDoctor) {
      const doc: Doctor = { id: 1, apiId: activeDoctor.id, name: activeDoctor.name, specialty: '', room: 'Room 101', avatar: activeDoctor.profilePicture || doctorProfileImg, sessions: [] }
      setDoctors([doc])
      setSelectedId(doc.id)
      return
    }
    const medicalCenterId = activeContext?.medicalCenter.id
    if (!medicalCenterId) return
    // Reuse today's doctors loaded by the Dashboard (stored in context).
    // Only fall back to fetching the dashboard if the cache is missing,
    // belongs to another clinic, or is from a previous day.
    if (isCacheFresh(medicalCenterId)) return
    let cancelled = false
    getDashboard(medicalCenterId).then(res => {
      if (cancelled) return
      if (res.success) setTodayDoctors(medicalCenterId, res.data.todayDoctors)
      else setNoDoctorsToday(true)
    }).catch(() => { if (!cancelled) setNoDoctorsToday(true) })
    return () => { cancelled = true }
  }, [activeContext?.medicalCenter.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Build the doctor tabs from the cached list: only doctors with a session
  // today who are not on leave.
  useEffect(() => {
    if (isDoctor) return
    const medicalCenterId = activeContext?.medicalCenter.id
    if (!medicalCenterId || !todayDoctors || !isCacheFresh(medicalCenterId)) return
    const list = todayDoctors.doctors
      .filter(d => !d.isOnLeave && d.schedules.length > 0)
      .map(mapApiDoctor)
    setNoDoctorsToday(list.length === 0)
    setDoctors(list)
    if (list.length > 0) setSelectedId(list[0].id)
    setSessionIdx(0)
  }, [todayDoctors, activeContext?.medicalCenter.id]) // eslint-disable-line react-hooks/exhaustive-deps

  // Track which doctor IDs we've already fetched a schedule for, so that
  // subsequent `setDoctors` calls (e.g. from SSE avgInterval updates) don't
  // re-trigger this effect and create duplicate schedule fetches.
  const scheduleFetchedFor = useRef<Set<number>>(new Set())
  const doctorsLoaded = doctors.length > 0

  useEffect(() => {
    // When selectedId changes, allow re-fetching for the new selection
    scheduleFetchedFor.current.delete(selectedId)
  }, [selectedId])

  useEffect(() => {
    // Only run after doctors have been loaded
    if (!doctorsLoaded) return
    // Skip if we already fetched the schedule for this selectedId
    if (scheduleFetchedFor.current.has(selectedId)) return

    const doc = doctors.find(d => d.id === selectedId)
    if (!doc?.apiId || !activeContext?.medicalCenter.id) return

    scheduleFetchedFor.current.add(selectedId)
    const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    getDoctorSchedule(doc.apiId, today, activeContext.medicalCenter.id).then(res => {
      if (res.success) {
        setDoctors(prev => prev.map(d =>
          d.id === selectedId ? { ...d, sessions: res.data.map(mapScheduleToSession) } : d
        ))
        setSessionIdx(0)
      }
    }).catch(() => {
      // Allow retry on error by removing from fetched set
      scheduleFetchedFor.current.delete(selectedId)
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, doctorsLoaded])

  // Derive the active schedule ID from state so the SSE effect re-runs exactly
  // when the schedule changes (doctor/session switch or schedule load) but NOT
  // on every unrelated doctors state update (e.g. avgInterval sync from SSE).
  const activeScheduleId = doctors.find(d => d.id === selectedId)?.sessions[sessionIdx]?.scheduleId

  // These maps must be declared before the SSE effect that writes to them and
  // before the derived values that read from them (e.g. queueScreenState).
  const [showPauseModal, setShowPauseModal] = useState(false)
  const [showScheduledModal, setShowScheduledModal] = useState(false)
  const [showStartConfirm, setShowStartConfirm] = useState(false)
  const [showNextConfirm, setShowNextConfirm] = useState(false)
  const [showCloseConfirm, setShowCloseConfirm] = useState(false)
  const [startLoading, setStartLoading] = useState(false)
  const [nextLoading, setNextLoading] = useState(false)
  const [openSessionLoading, setOpenSessionLoading] = useState(false)
  const [closeSessionLoading, setCloseSessionLoading] = useState(false)
  const [pausedMap, setPausedMap] = useState<Record<string, string | null>>({})
  const [pauseIdMap, setPauseIdMap] = useState<Record<string, string | null>>({})
  const [scheduledMap, setScheduledMap] = useState<Record<string, { startAt: string; duration: string } | null>>({})
  const [sessionStateMap, setSessionStateMap] = useState<Record<string, DoctorScheduleSession | null>>({})
  const [toast, setToast] = useState<string | null>(null)
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null)
  const [cancelPaidTarget, setCancelPaidTarget] = useState<Patient | null>(null)
  const [moveTarget, setMoveTarget] = useState<Patient | null>(null)
  const [printData, setPrintData] = useState<OpSheetData | null>(null)
  const [printApptId, setPrintApptId] = useState<string | null>(null)
  // Server totals from the SSE feed; cleared for a session after a local payment change
  // until the next event arrives, so the numbers fall back to counting the token list.
  const [paymentSummaryMap, setPaymentSummaryMap] = useState<Record<string, PaymentSummary | null>>({})
  const { canMark: canMarkPayment, refresh: refreshPaymentPermission } = usePaymentPermission()
  const { isEnabled } = useFeatures()
  const paymentsOn = isEnabled('payments')
  const refundsOn = isEnabled('payments.refunds')
  const editPatientOn = isEnabled('editPatient')
  const [editingPatient, setEditingPatient] = useState<Patient | null>(null)
  // Follow-up booked from a done / ongoing token
  // Follow-up from a done / ongoing row: opens Schedule Appointment on its Follow-up tab
  const [followUpFrom, setFollowUpFrom] = useState<Patient | null>(null)
  // Tracks which session keys have received at least one SSE message.
  // Until the first message arrives we don't know the real server state,
  // so we must not default to NOT_STARTED.
  const sseReceivedKeys = useRef<Set<string>>(new Set())

  // SSE: subscribe to queue for the active session
  useEffect(() => {
    if (!activeScheduleId) return
    const es = subscribeQueue(activeScheduleId, (data: QueueSSEData) => {
      // Mark that we've received at least one real SSE payload for this key
      sseReceivedKeys.current.add(`${selectedId}-${sessionIdx}`)

      const mapped: Patient[] = data.appointments.map((a, i) => ({
        appointmentId: a.id,
        token: String(a.tokenNumber).padStart(2, '0'),
        name: a.patient.name,
        phone: a.patient.phoneNumber,
        arrival: new Date(a.createdAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }),
        age: ageFromDob(a.patient.dateOfBirth),
        gender: a.patient.gender,
        dateOfBirth: a.patient.dateOfBirth,
        referenceId: a.patient.referenceId,
        patientId: a.patient.id,
        creatorRole: a.creatorRole,
        payment: pickPayment(a),
        followUp: { followUpOf: a.followUpOf ?? null, followUpNote: a.followUpNote ?? null, followUps: a.followUps ?? [] },
        move: { movedTo: a.movedTo, movedFrom: a.movedFrom, moveNote: a.moveNote },
        avatar: userProfileImg,
        status: (a.tokenStatus === 'done' ? 'done' : a.tokenStatus === 'skipped' ? 'skipped' : a.tokenStatus === 'cancelled' ? 'cancelled' : a.tokenStatus === 'ongoing' ? 'ongoing' : 'pending') as Status,
      }))
      setPatientsMap(prev => ({ ...prev, [`${selectedId}-${sessionIdx}`]: mapped }))
      setPaymentSummaryMap(prev => ({ ...prev, [`${selectedId}-${sessionIdx}`]: data.paymentSummary ?? null }))

      // Sync session state from server
      setSessionStateMap(prev => ({ ...prev, [`${selectedId}-${sessionIdx}`]: data.session ?? null }))

      // Sync pause state from server
      const active = data.activePauses?.find(p => p.status === 'active')
      if (active) {
        const end = new Date(`${active.date}T${active.stopTime}`)
        if (end > new Date()) {
          const mins = Math.ceil((end.getTime() - Date.now()) / 60000)
          setPausedMap(prev => ({ ...prev, [`${selectedId}-${sessionIdx}`]: `${mins} min` }))
          setPauseIdMap(prev => ({ ...prev, [`${selectedId}-${sessionIdx}`]: active.id }))
        } else {
          setPausedMap(prev => ({ ...prev, [`${selectedId}-${sessionIdx}`]: null }))
          setPauseIdMap(prev => ({ ...prev, [`${selectedId}-${sessionIdx}`]: null }))
        }
      } else {
        setPausedMap(prev => ({ ...prev, [`${selectedId}-${sessionIdx}`]: null }))
        setPauseIdMap(prev => ({ ...prev, [`${selectedId}-${sessionIdx}`]: null }))
      }

      // Update avgInterval from first appointment's doctor data
      if (data.appointments.length > 0) {
        const avgMins = data.appointments[0].doctor.estimateConsultationTime
        setDoctors(prev => prev.map(d =>
          d.id === selectedId ? {
            ...d,
            sessions: d.sessions.map((s, i) =>
              i === sessionIdx ? { ...s, avgInterval: `${avgMins} minutes` } : s
            )
          } : d
        ))
      }
    })
    return () => {
      es.close()
      // Clear the received flag so switching back shows loading until SSE re-delivers
      sseReceivedKeys.current.delete(`${selectedId}-${sessionIdx}`)
    }
  }, [activeScheduleId, reloadKey]) // eslint-disable-line react-hooks/exhaustive-deps

  const doctor = doctors.find(d => d.id === selectedId) ?? doctors[0]
  const session = doctor?.sessions[sessionIdx] ?? doctor?.sessions[0]
  const sessionKey = `${selectedId}-${sessionIdx}`
  const patients = patientsMap[sessionKey] ?? session?.patients ?? []
  const filteredPatients = searchQuery.trim()
    ? patients.filter(p =>
        p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
        p.token.includes(searchQuery) ||
        p.phone.includes(searchQuery)
      )
    : patients
  const completedCount = patients.filter(p => p.status === 'done').length
  // Always from the live list (each action updates the list first), so the numbers never go stale or blank.
  // An empty queue shows 0, not the session's token limit.
  const stats = { completedPatient: completedCount, totalPatient: patients.length }

  // Derive queue screen state. The SSE session field is the live source of
  // truth (it updates right after Start/End/Reopen). Until the first SSE
  // message arrives, use the schedule's sessionStatus from the API so the right
  // button shows straight away; if neither is known yet, show nothing.
  const sseReady = sseReceivedKeys.current.has(sessionKey)
  const sessionData: DoctorScheduleSession | null = sessionStateMap[sessionKey] ?? null
  const statusToScreenState = (st?: SessionStatus): QueueScreenState | null =>
    st === 'live' ? 'OPEN' : st === 'ended' ? 'CLOSED' : st === 'not_started' ? 'NOT_STARTED' : null
  const queueScreenState: QueueScreenState | null = sseReady
    ? sessionData === null
      ? 'NOT_STARTED'
      : sessionData.status === 'open' ? 'OPEN' : 'CLOSED'
    : statusToScreenState(session?.sessionStatus)

  const allConsulted = patients.length > 0 && patients.every(p =>
    p.status === 'done' ||
    p.status === 'cancelled' ||
    p.status === 'skipped' ||
    (p.status === 'ongoing' && p.isSilentConsult)
  )

  const updatePatients = (updated: Patient[]) =>
    setPatientsMap(prev => ({ ...prev, [sessionKey]: updated }))

  const paymentSummary = paymentSummaryMap[sessionKey]
  // Paid tokens that were cancelled and are neither refunded nor kept
  const refundsPending = paymentSummary?.refundsPendingCount
    ?? patients.filter(p => needsRefundDecision(p.status === 'cancelled', p.payment)).length
  // Ongoing tokens are marked done when the session ends, so count them as consulted
  const consultedUnpaid = patients.filter(p => (p.status === 'done' || p.status === 'ongoing') && p.payment.paymentStatus === 'unpaid' && !isFreeFollowUp(p.payment)).length
  const ongoingTokens = patients.filter(p => p.status === 'ongoing')

  // Apply the server's record (it may show another desk's paidBy); the SSE event that follows carries the same state
  const applyPayment = (appointmentId: string, payment: PaymentInfo) => {
    setPatientsMap(prev => ({
      ...prev,
      [sessionKey]: (prev[sessionKey] ?? []).map(p => p.appointmentId === appointmentId ? { ...p, payment } : p),
    }))
    setPaymentSummaryMap(prev => ({ ...prev, [sessionKey]: null }))
  }

  const handlePaymentError = (message: string, status?: number) => {
    setToast(message)
    if (status === 403) refreshPaymentPermission()
  }

  const pausedDuration = pausedMap[sessionKey] ?? null
  const activePauseId = pauseIdMap[sessionKey] ?? null
  const scheduledPause = scheduledMap[sessionKey] ?? null
  const setPausedDuration = (val: string | null) => setPausedMap(prev => ({ ...prev, [sessionKey]: val }))
  const setScheduledPause = (val: { startAt: string; duration: string } | null) => setScheduledMap(prev => ({ ...prev, [sessionKey]: val }))

  useEffect(() => {
    if (!scheduledPause) return
    const interval = setInterval(() => {
      const now = new Date().toTimeString().slice(0, 5)
      if (now >= scheduledPause.startAt) {
        setPausedDuration(scheduledPause.duration)
        setScheduledPause(null)
      }
    }, 10000)
    return () => clearInterval(interval)
  }, [scheduledPause, sessionKey])

  const openModal = (p: typeof patients[0]) => setSelectedPatient(p)
  const closeModal = () => setSelectedPatient(null)

  // Edit is offered for pending/skipped tokens. The queue feed may not say who booked the token;
  // when it doesn't, the button still shows and the backend rejects app bookings (403, shown in the form).
  const canEditInQueue = (p: Patient) =>
    editPatientOn &&
    (p.status === 'pending' || p.status === 'skipped') &&
    (p.creatorRole ? canEditPatient(p.creatorRole, p.status) : true) &&
    !!(p.patientId || p.referenceId)

  // The queue feed may not include the patient's id; find it by phone and match the reference ID
  const openEditPatient = async (p: Patient) => {
    closeModal()
    if (p.patientId) { setEditingPatient(p); return }
    try {
      const res = await searchPatients(p.phone)
      const match = res.data?.find(x => x.referenceId === p.referenceId)
      if (match) setEditingPatient({ ...p, patientId: match.id })
      else setToast('Could not find this patient. Please refresh and try again.')
    } catch {
      setToast('Could not load patient details. Please try again.')
    }
  }

  // Apply an edited patient to every token of theirs in this session; the SSE feed will confirm it
  const applyPatientUpdate = (u: ApiPatient) => {
    updatePatients(patients.map(p => (p.patientId ? p.patientId !== u.id : p.referenceId !== u.referenceId) ? p : {
      ...p, name: u.name, gender: u.gender, dateOfBirth: u.dateOfBirth, age: ageFromDob(u.dateOfBirth),
    }))
  }

  const handleCancelToken = async () => {
    if (!selectedPatient || (selectedPatient.status !== 'pending' && selectedPatient.status !== 'skipped')) return
    // A paid token asks what happens to the money first (unless the clinic doesn't track payments / refunds)
    if (paymentsOn && refundsOn && isPaid(selectedPatient.payment)) {
      setCancelPaidTarget(selectedPatient)
      closeModal()
      return
    }
    try {
      const response = await updateAppointmentStatus(selectedPatient.appointmentId, 'cancelled')
      if (response.success) {
        const cancelReason = response.data?.cancelReason ?? null
        updatePatients(patients.map(p => p.token === selectedPatient.token ? { ...p, status: 'cancelled', payment: { ...p.payment, cancelReason } } : p))
        closeModal()
      }
    } catch { /* silent */ }
  }

  const handleConsult = async (patient: Patient) => {
    if (patient.status !== 'skipped') return

    try {
      // First set current ongoing patient to done
      const ongoingPatient = patients.find(p => p.status === 'ongoing')
      if (ongoingPatient) {
        const doneResponse = await updateAppointmentStatus(ongoingPatient.appointmentId, 'done')
        if (!doneResponse.success) return
      }

      // Then set skipped patient to ongoing
      const response = await updateAppointmentStatus(patient.appointmentId, 'ongoing')
      if (response.success) {
        updatePatients(patients.map(p => {
          if (p.token === ongoingPatient?.token) return { ...p, status: 'done' as Status, isSilentConsult: false }
          if (p.token === patient.token) return { ...p, status: 'ongoing' as Status, isSilentConsult: true }
          return p
        }))
      }
    } catch { /* silent */ }
  }

  const handleDone = async (patient: Patient) => {
    if (patient.status !== 'ongoing' || !patient.isSilentConsult) return
    try {
      const response = await updateAppointmentStatus(patient.appointmentId, 'done')
      if (response.success) {
        updatePatients(patients.map(p => p.token === patient.token ? { ...p, status: 'done', isSilentConsult: false } : p))
      }
    } catch { /* silent */ }
  }

  const handleNextToken = async () => {
    const ongoingIdx = patients.findIndex(p => p.status === 'ongoing')
    if (ongoingIdx === -1) {
      // Show confirmation modal for Start Now
      setShowStartConfirm(true)
      return
    }

    // Show confirmation modal for Next Token
    setShowNextConfirm(true)
  }

  const handleConfirmStart = async () => {
    const firstPending = patients.findIndex(p => p.status === 'pending')
    if (firstPending === -1) return
    setStartLoading(true)
    try {
      const response = await updateAppointmentStatus(patients[firstPending].appointmentId, 'ongoing')
      if (response.success) {
        updatePatients(patients.map((p, i) => i === firstPending ? { ...p, status: 'ongoing' } : p))
        setShowStartConfirm(false)
      }
    } catch { /* silent */ } finally {
      setStartLoading(false)
    }
  }

  const handleConfirmNext = async () => {
    const ongoingIdx = patients.findIndex(p => p.status === 'ongoing')
    if (ongoingIdx === -1) return

    setNextLoading(true)
    try {
      const response = await updateAppointmentStatus(patients[ongoingIdx].appointmentId, 'done')
      if (response.success) {
        const nextPending = patients.findIndex((p, i) => i > ongoingIdx && p.status === 'pending')
        if (nextPending !== -1) {
          const nextResponse = await updateAppointmentStatus(patients[nextPending].appointmentId, 'ongoing')
          if (nextResponse.success) {
            updatePatients(patients.map((p, i) => {
              if (i === ongoingIdx) return { ...p, status: 'done' }
              if (i === nextPending) return { ...p, status: 'ongoing' }
              return p
            }))
          }
        } else {
          updatePatients(patients.map((p, i) => i === ongoingIdx ? { ...p, status: 'done' } : p))
        }
        setShowNextConfirm(false)
      }
    } catch { /* silent */ } finally {
      setNextLoading(false)
    }
  }

  const handleOpenSession = async () => {
    const scheduleId = session?.scheduleId
    if (!scheduleId) return
    setOpenSessionLoading(true)
    try {
      await openQueueSession(scheduleId)
      // SSE will fire and update queueScreenState — no manual state flip needed
    } catch (err: any) {
      const status = err?.response?.status
      if (status === 409) {
        setToast("Couldn't start the session. Please refresh and try again.")
      }
    } finally {
      setOpenSessionLoading(false)
    }
  }

  const handleCloseSession = async () => {
    const scheduleId = session?.scheduleId
    if (!scheduleId) return
    setCloseSessionLoading(true)
    try {
      // Finish anyone still in consultation so they don't stay "ongoing" after the session ends
      const ongoing = patients.filter(p => p.status === 'ongoing')
      if (ongoing.length > 0) {
        const results = await Promise.all(ongoing.map(p => updateAppointmentStatus(p.appointmentId, 'done')))
        const doneIds = new Set(ongoing.filter((_, i) => results[i]?.success).map(p => p.appointmentId))
        if (doneIds.size > 0) {
          updatePatients(patients.map(p => doneIds.has(p.appointmentId) ? { ...p, status: 'done' as Status, isSilentConsult: false } : p))
        }
      }
      await closeQueueSession(scheduleId)
      // SSE will fire and update queueScreenState — no manual state flip needed
      setShowCloseConfirm(false)
    } catch (err: any) {
      const status = err?.response?.status
      if (status === 404) {
        setToast('No active session to close.')
      }
      setShowCloseConfirm(false)
    } finally {
      setCloseSessionLoading(false)
    }
  }

  const handleSkip = async () => {    const ongoingIdx = patients.findIndex(p => p.status === 'ongoing')
    if (ongoingIdx === -1) return
    try {
      const skipResponse = await updateAppointmentStatus(patients[ongoingIdx].appointmentId, 'skipped')
      if (!skipResponse.success) return
      const nextPending = patients.findIndex((p, i) => i > ongoingIdx && p.status === 'pending')
      if (nextPending !== -1) {
        const nextResponse = await updateAppointmentStatus(patients[nextPending].appointmentId, 'ongoing')
        if (nextResponse.success) {
          updatePatients(patients.map((p, i) => {
            if (i === ongoingIdx) return { ...p, status: 'skipped' }
            if (i === nextPending) return { ...p, status: 'ongoing' }
            return p
          }))
        }
      } else {
        updatePatients(patients.map((p, i) => i === ongoingIdx ? { ...p, status: 'skipped' } : p))
      }
    } catch { /* silent */ }
  }

  if (!doctor) return (
    <div style={{ padding: 24, fontFamily: 'Manrope', color: '#636A79' }}>
      {noDoctorsToday ? 'No doctors have a session today.' : 'Loading...'}
    </div>
  )

  return (
    <div className="qm-container">
      {/* Header */}
      <div className={`qm-header-wrap${headerHidden ? ' qm-header-hidden' : ''}`}>
      <PageHeader
        title="Queue Management"
        actions={
          <div className="qm-header-actions">
            {showSearch && (
              <input
                autoFocus
                className="qm-search-input"
                placeholder="Search by name, token, phone..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                onBlur={() => { if (!searchQuery) setShowSearch(false) }}
              />
            )}
            <button className="qm-icon-btn" onClick={() => { setShowSearch(s => !s); if (showSearch) setSearchQuery('') }}><img src={searchIcon} alt="search" /></button>
            {/* <button className="qm-icon-btn"><img src={upDownArrow} alt="sort" /></button> */}
            {/* <button className="qm-icon-btn"><img src={sortIcon} alt="filter" /></button> */}
            {/* <button className="qm-icon-btn"><img src={settingsIconsIcon} alt="settings" /></button> */}
            <button className="qm-icon-btn" onClick={reloadQueue}><img src={reloadIcon} alt="reload" /></button>
            <div className="view-toggle">
              <button className={`qm-icon-btn view-btn ${view === 'list' ? 'view-active' : ''}`} onClick={() => setView('list')}><img src={listIcon} alt="list" /></button>
              <button className={`qm-icon-btn view-btn ${view === 'grid' ? 'view-active' : ''}`} onClick={() => setView('grid')}><img src={gridIcon} alt="grid" /></button>
            </div>
          </div>
        }
      />
      </div>

      {/* Doctor Tabs */}
      <div className="qm-doctor-tabs-row">
        <div className="qm-doctor-tabs-wrap">
          {hasTabOverflow && (
            <button className="qm-tabs-arrow" aria-label="Scroll doctors left" disabled={!canScrollLeft} onClick={() => scrollDoctorTabs(-1)}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M9.333 4L6.271 7.293a1.04 1.04 0 000 1.414L9.333 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          )}
          <div className="qm-doctor-tabs" ref={doctorTabsRef} onScroll={updateTabArrows}>
            {doctors.map(doc => (
              <div
                key={doc.id}
                className={`qm-doctor-tab ${doc.id === selectedId ? 'active' : ''}`}
                onClick={e => {
                  setSelectedId(doc.id); setSessionIdx(0)
                  e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' })
                }}
              >
                <img src={doc.avatar} alt={doc.name} className="tab-avatar" />
                <span className="tab-name" style={{ color: doc.id === selectedId ? 'var(--color-accent)' : 'var(--color-tabText)' }}>{doc.name}</span>
              </div>
            ))}
          </div>
          {hasTabOverflow && (
            <button className="qm-tabs-arrow" aria-label="Scroll doctors right" disabled={!canScrollRight} onClick={() => scrollDoctorTabs(1)}>
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none"><path d="M6.667 12l3.062-3.293a1.04 1.04 0 000-1.414L6.667 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          )}
        </div>
        {isEnabled('booking') && (
        <button className="apt-schedule-btn qm-schedule-btn" onClick={() => setShowSchedule(true)}>
          <img src={addIcon} alt="" style={{ width: 16, height: 16 }} />
          Schedule Appointment
        </button>
        )}
      </div>

      {/* Main White Container */}
      <div className="qm-main-card">

        {!session ? (
          <div style={{ padding: 48, textAlign: 'center', fontFamily: 'Manrope', color: '#636A79', fontSize: 16 }}>
            No schedule today for this doctor.
          </div>
        ) : (
          <>
            {/* Session Tabs */}
            <div className="session-tabs">
              {doctor.sessions.map((s, i) => (
                <button
                  key={i}
                  className={`session-tab ${sessionIdx === i ? 'active' : ''}`}
                  onClick={() => setSessionIdx(i)}
                >
                  {s.label}
                </button>
              ))}
            </div>

            {/* Doctor Card */}
            {/* Session state banners */}
            {queueScreenState === 'CLOSED' ? (
              <div className="session-banner session-closed-banner">
                <span className="session-closed-dot" />
                Session ended. The queue is read-only until it is reopened.
                {sessionData?.closedAt && (
                  <span className="session-closed-time">
                    &nbsp;Ended at {new Date(sessionData.closedAt).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })}
                    {sessionData.closer ? ` by ${sessionData.closer.name}` : ''}.
                  </span>
                )}
              </div>
            ) : queueScreenState === 'OPEN' && pausedDuration ? (
              <div className="session-banner pause-banner">
                <div className="pause-banner-left">
                  <img src={instantPauseIcon} alt="" className="banner-icon" />
                  <span>Queue is paused for {pausedDuration}. Waiting patients have been notified. Resume to continue the queue.</span>
                </div>
                <button className="resume-btn" onClick={async () => {
                  if (activePauseId) try { await cancelSchedulePause(activePauseId) } catch { /* silent */ }
                  setPausedDuration(null)
                  setPauseIdMap(prev => ({ ...prev, [sessionKey]: null }))
                  setToast('Successfully Resumed')
                }}>Resume</button>
              </div>
            ) : session.sessionStatus === 'upcoming' || (queueScreenState === 'NOT_STARTED' && !session.isLive) ? (
              <div className="session-banner">
                Queue hasn't started yet. Scheduled to begin at {session.workingTime.split(' - ')[0]}.
              </div>
            ) : null}

            {queueScreenState === 'OPEN' && scheduledPause && (
              <div className="session-banner scheduled-banner">
                <div className="pause-banner-left">
                  <img src={infoIconBlue} alt="" className="banner-icon" />
                  <span>Scheduled pause started at {formatTo12h(scheduledPause.startAt)} for {scheduledPause.duration}.</span>
                </div>
                <button className="cancel-schedule-btn" onClick={async () => {
                  if (activePauseId) try { await cancelSchedulePause(activePauseId) } catch { /* silent */ }
                  setScheduledPause(null)
                  setPauseIdMap(prev => ({ ...prev, [sessionKey]: null }))
                }}>Cancel Schedule</button>
              </div>
            )}

            {allConsulted && queueScreenState === 'OPEN' && (
              <div className="session-banner">
                All patients have been consulted. Waiting for new appointments or session end time.
              </div>
            )}

            <div className="qm-doctor-card">
              <div className="doctor-info">
                <img src={doctor.avatar} alt={doctor.name} className="doctor-avatar" />
                <div>
                  <h2 className="doctor-name">{doctor.name}</h2>
                  <p className="doctor-meta">{doctor.specialty} • {doctor.room}</p>
                </div>
                {queueScreenState === 'OPEN' && <Badge text="Live" bgColor="#ECFDF3" textColor="#027A48" dotColor="#12B76A" />}
              </div>
              <div className="doctor-actions">
                {/* Start Session — only when NOT_STARTED */}
                {queueScreenState === 'NOT_STARTED' && (
                  <button
                    className="action-btn start-session-btn"
                    onClick={handleOpenSession}
                    disabled={openSessionLoading}
                    aria-label="Start today's session"
                  >
                    {openSessionLoading ? 'Starting…' : 'Start Session'}
                  </button>
                )}

                {/* Session ended + Reopen Session — only when CLOSED (same POST as Start Session) */}
                {queueScreenState === 'CLOSED' && (
                  <Badge text="Session ended" bgColor="#F2F4F7" textColor="#344054" dotColor="#98A2B3" />
                )}
                {queueScreenState === 'CLOSED' && (
                  <button
                    className="action-btn start-session-btn"
                    onClick={handleOpenSession}
                    disabled={openSessionLoading}
                    aria-label="Reopen today's session"
                  >
                    {openSessionLoading ? 'Reopening…' : 'Reopen Session'}
                  </button>
                )}

                {/* End Session — only when OPEN */}
                {queueScreenState === 'OPEN' && (
                  <button
                    className="action-btn close-session-btn"
                    onClick={() => setShowCloseConfirm(true)}
                    disabled={closeSessionLoading}
                    aria-label="End today's session"
                  >
                    End Session
                  </button>
                )}

                {isEnabled('queue.instantPause') && <button className="action-btn" disabled={queueScreenState !== 'OPEN' || !!pausedDuration} onClick={() => setShowPauseModal(true)}><img src={instantPauseIcon} alt="" className="btn-icon" /> Instant Pause</button>}
                {isEnabled('queue.scheduledPause') && <button className="action-btn" disabled={queueScreenState !== 'OPEN' || !!pausedDuration} onClick={() => setShowScheduledModal(true)}><img src={scheduledPauseIcon} alt="" className="btn-icon" /> Scheduled Pause</button>}
                {isEnabled('queue.skip') && <button className="action-btn" disabled={queueScreenState !== 'OPEN' || !!pausedDuration || !patients.some(p => p.status === 'ongoing')} onClick={handleSkip}><img src={skipIcon} alt="" className="btn-icon" /> Skip</button>}
                <button className="action-btn next-token" disabled={queueScreenState !== 'OPEN' || !!pausedDuration || allConsulted || patients.length === 0} onClick={handleNextToken}>
                  {!patients.some(p => p.status === 'ongoing') && patients.some(p => p.status === 'pending') && !patients.some(p => p.status === 'done' || p.status === 'skipped') ? 'Start Now' : 'Next Token'} <img src={rightArrow} alt="" className="btn-icon" />
                </button>
              </div>
            </div>

            {/* Stats */}
            <div className={`qm-header-wrap${headerHidden ? ' qm-header-hidden' : ''}`}>
            <div className="qm-stats">
              <div className="stat-item">
                <span className="stat-label">Working Time</span>
                <span className="stat-value">{session.workingTime}</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Total Patient</span>
                <span className="stat-value">{stats.totalPatient}</span>
              </div>
              <div className="stat-item">
                <span className="stat-label">Completed Patient</span>
                <span className="stat-value">{stats.completedPatient}</span>
              </div>
              <div className="stat-item" style={paymentsOn && refundsOn && refundsPending > 0 ? undefined : { borderRight: '0' }}>
                <span className="stat-label">Average Interval</span>
                <span className="stat-value">{session.avgInterval}</span>
              </div>
              {paymentsOn && refundsOn && refundsPending > 0 && (
                <div className="stat-item" style={{ borderRight: '0' }} title="Paid tokens that were cancelled. Tap the amber tag on each to refund or keep the payment.">
                  <span className="stat-label">Refunds to settle</span>
                  <span className="stat-value stat-value--warn">{refundsPending}</span>
                </div>
              )}
            </div>
            </div>

            {/* Queue Table / Grid */}
            <div className="qm-table-wrapper" ref={filteredPatients.length > 0 ? tableWrapperRef : undefined}>
              {view === 'list' ? (
                <table className="qm-table">
                  <thead>
                    <tr>
                      <th>TOKEN</th>
                      <th>PATIENT</th>
                      <th>PHONE</th>
                      <th>EST. TIME</th>
                      <th>STATUS</th>
                      {paymentsOn && <th>PAYMENT</th>}
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredPatients.length === 0 ? (
                      <tr>
                        <td colSpan={paymentsOn ? 8 : 7} className="qm-no-results">
                          <div className="qm-empty-state">
                            <img src={folderIcon} alt="No patients" className="qm-empty-icon" />
                            <span className="qm-empty-title">No Records Found</span>
                            <span className="qm-empty-sub">We couldn't find anything matching your criteria. Try changing your filters or add something new.</span>
                          </div>
                        </td>
                      </tr>
                    ) : filteredPatients.map((p, idx) => (
                      <tr key={p.token} className={p.status === 'ongoing' && !p.isSilentConsult ? 'row-current' : ''}>
                        <td>
                          <span className={`token-badge ${p.status === 'ongoing' && !p.isSilentConsult ? 'token-current' : ''}`}>
                            {p.token}
                          </span>
                        </td>
                        <td>
                          <div className="patient-cell">
                            <img src={p.avatar} alt={p.name} className="patient-avatar" />
                            <span className="selectable">{p.name}</span>
                            {p.followUp && isEnabled('followUps') && <FollowUpTag info={p.followUp} />}
                            {p.move && <MoveTag info={p.move} side="from" />}
                          </div>
                        </td>
                        <td className="selectable">{p.phone}</td>
                        <td>{getEstimatedTime(patients, idx, session.avgInterval)}</td>
                        <td>{p.move?.movedTo ? <MoveTag info={p.move} side="to" /> : <Badge text={p.status} {...statusBadgeProps[p.status]} />}</td>
                        {paymentsOn && (
                        <td>
                          <PaymentToggle
                            appointmentId={p.appointmentId}
                            payment={p.payment}
                            canMark={canMarkPayment}
                            onChange={pay => applyPayment(p.appointmentId, pay)}
                            onError={handlePaymentError}
                            label={`Token ${p.token}`}
                            cancelled={p.status === 'cancelled'}
                            patientId={p.patientId}
                          />
                        </td>
                        )}
                        <td>
                          <div className="row-actions">
                            {p.status === 'skipped' && (
                              <button className="action-btn" style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => handleConsult(p)}>Consult</button>
                            )}
                            {p.status === 'ongoing' && p.isSilentConsult && (
                              <button className="action-btn" style={{ padding: '6px 12px', fontSize: 13 }} onClick={() => handleDone(p)}>Done</button>
                            )}
                            {isEnabled('printOpSheet') && <button
                              className="qm-icon-btn dots-btn qm-print-btn"
                              title="Print OP sheet"
                              aria-label="Print OP sheet"
                              onClick={() => { setPrintApptId(p.appointmentId); setPrintData({
                                name: p.name,
                                phoneNumber: p.phone,
                                dateOfBirth: p.dateOfBirth,
                                gender: p.gender,
                                patientId: p.referenceId,
                                doctorName: doctor.name,
                                department: doctor.specialty,
                                tokenNumber: p.token,
                              }) }}
                            >
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M6 9V3h12v6" />
                                <rect x="3" y="9" width="18" height="8" rx="2" />
                                <path d="M6 14h12v7H6z" />
                              </svg>
                            </button>}
                            {isEnabled('followUps') && (p.status === 'done' || p.status === 'ongoing') && (
                              <button
                                className="qm-icon-btn dots-btn qm-print-btn"
                                title="Book follow-up"
                                aria-label="Book follow-up"
                                onClick={() => setFollowUpFrom(p)}
                              >
                                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <rect x="3" y="4" width="18" height="17" rx="2" />
                                  <path d="M16 2v4M8 2v4M3 10h18M12 13v5M9.5 15.5h5" />
                                </svg>
                              </button>
                            )}
                            {canEditInQueue(p) && (
                              <button
                                className="qm-icon-btn dots-btn qm-print-btn"
                                title="Edit patient details"
                                aria-label="Edit patient details"
                                onClick={() => openEditPatient(p)}
                              >
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                  <path d="M12 20h9" />
                                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                                </svg>
                              </button>
                            )}
                            <button className="qm-icon-btn dots-btn" onClick={() => openModal(p)}><img src={dotsIcon} alt="more" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="qm-grid">
                  {filteredPatients.map(p => (
                    <div key={p.token} onClick={() => openModal(p)} className={`grid-token ${p.status === 'ongoing' && !p.isSilentConsult ? 'grid-token-current' : ''} ${p.status === 'done' ? 'grid-token-completed' : ''} ${p.status === 'skipped' ? 'grid-token-skipped' : ''} ${p.status === 'cancelled' ? 'grid-token-cancelled' : ''} ${p.status === 'pending' ? 'grid-token-waiting' : ''}`}>
                      <span className="grid-token-number">{p.token}</span>
                      {p.status !== 'ongoing' && p.status !== 'pending' && (
                        p.move?.movedTo
                          ? <Badge text="moved" bgColor="#F2F4F7" textColor="#475467" dotColor="#98A2B3" />
                          : <Badge text={p.status} {...statusBadgeProps[p.status]} />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}

      </div>

      {printData && (() => {
        const printPatient = patients.find(p => p.appointmentId === printApptId)
        return (
          <PrintOpSheetModal
            data={printData}
            onClose={() => { setPrintData(null); setPrintApptId(null) }}
            payment={printPatient && paymentsOn ? {
              appointmentId: printPatient.appointmentId,
              label: `Token ${printPatient.token}`,
              patientId: printPatient.patientId,
              value: printPatient.payment,
              canMark: canMarkPayment,
              onChange: pay => applyPayment(printPatient.appointmentId, pay),
              onError: handlePaymentError,
            } : undefined}
          />
        )
      })()}

      {showSchedule && (
        <ScheduleAppointmentModal
          initialDoctorId={doctor.apiId}
          onClose={() => setShowSchedule(false)}
          onCreated={reloadQueue}
        />
      )}

      {toast && <Toast message={toast} onClose={() => setToast(null)} icon={<img src={verifyTickGreen} alt="" />} />}

      {showCloseConfirm && (
        <Modal onClose={() => setShowCloseConfirm(false)} autoSize>
          <div style={{ width: 400, padding: 24 }}>
            <h2 style={{ margin: 0, marginBottom: 16, fontFamily: 'Manrope', fontSize: 20, fontWeight: 600, color: '#1A1D1F' }}>
              End Session
            </h2>
            <p style={{ margin: 0, marginBottom: 24, fontFamily: 'Manrope', fontSize: 14, color: '#636A79' }}>
              Are you sure you want to end today's session? No new patients will be able to join the queue until it is reopened.
            </p>
            {ongoingTokens.length > 0 && (
              <p style={{ margin: 0, marginBottom: 16, fontFamily: 'Manrope', fontSize: 14, color: '#1A1D1F' }}>
                {ongoingTokens.map(p => `Token ${p.token} (${p.name})`).join(', ')} will be marked as done.
              </p>
            )}
            {paymentsOn && (consultedUnpaid > 0 || (refundsOn && refundsPending > 0)) && (
              <p className="close-session-pay-warn">
                {[
                  consultedUnpaid > 0 && `${consultedUnpaid} consulted but unpaid`,
                  refundsOn && refundsPending > 0 && `${refundsPending} ${refundsPending === 1 ? 'refund' : 'refunds'} to settle`,
                ].filter(Boolean).join(' · ')}
              </p>
            )}
            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
              <button className="ip-btn ip-cancel" onClick={() => setShowCloseConfirm(false)} disabled={closeSessionLoading}>Cancel</button>
              <button className="ip-btn ip-submit close-session-confirm-btn" onClick={handleCloseSession} disabled={closeSessionLoading}>
                {closeSessionLoading ? 'Ending…' : 'End Session'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {showStartConfirm && (
        <Modal onClose={() => setShowStartConfirm(false)} autoSize>
          <div style={{ width: 400, padding: 24 }}>
            <h2 style={{ margin: 0, marginBottom: 16, fontFamily: 'Manrope', fontSize: 20, fontWeight: 600, color: '#1A1D1F' }}>
              Start Appointments
            </h2>
            <p style={{ margin: 0, marginBottom: 24, fontFamily: 'Manrope', fontSize: 14, color: '#636A79' }}>
              Are you sure you want to start the appointments? This will begin the consultation queue.
            </p>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
              <button className="ip-btn ip-cancel" onClick={() => setShowStartConfirm(false)} disabled={startLoading}>Cancel</button>
              <button className="ip-btn ip-submit" onClick={handleConfirmStart} disabled={startLoading}>
                {startLoading ? 'Starting...' : 'Start Now'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {showNextConfirm && (
        <Modal onClose={() => setShowNextConfirm(false)} autoSize>
          <div style={{ width: 400, padding: 24 }}>
            <h2 style={{ margin: 0, marginBottom: 16, fontFamily: 'Manrope', fontSize: 20, fontWeight: 600, color: '#1A1D1F' }}>
              Complete Consultation
            </h2>
            <p style={{ margin: 0, marginBottom: 24, fontFamily: 'Manrope', fontSize: 14, color: '#636A79' }}>
              Have you completed the consultation? This will mark the current patient as done and move to the next token.
            </p>
            <div style={{ display: 'flex', gap: 12, justifyContent: 'flex-end' }}>
              <button className="ip-btn ip-cancel" onClick={() => setShowNextConfirm(false)} disabled={nextLoading}>Cancel</button>
              <button className="ip-btn ip-submit" onClick={handleConfirmNext} disabled={nextLoading}>
                {nextLoading ? 'Processing...' : 'Next Token'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {showScheduledModal && (
        <ScheduledPauseModal
          onClose={() => setShowScheduledModal(false)}
          onSubmit={async (startAt, duration) => {
            const scheduleId = session?.scheduleId
            if (!scheduleId) return
            const mins = parseInt(duration)
            const [h, m] = startAt.split(':').map(Number)
            const end = new Date()
            end.setHours(h, m + mins, 0, 0)
            const pad = (n: number) => String(n).padStart(2, '0')
            const startTime = `${pad(h)}:${pad(m)}:00`
            const stopTime = `${pad(end.getHours())}:${pad(end.getMinutes())}:00`
            const date = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
            try {
              const res = await pauseSchedule(scheduleId, { date, startTime, stopTime })
              setScheduledPause({ startAt, duration })
              if (res.success) setPauseIdMap(prev => ({ ...prev, [sessionKey]: res.data.id }))
            } catch { /* silent */ }
            setShowScheduledModal(false)
          }}
        />
      )}

      {showPauseModal && (
        <InstantPauseModal
          onClose={() => setShowPauseModal(false)}
          onSubmit={async (duration) => {
            const scheduleId = session?.scheduleId
            if (!scheduleId) return
            const now = new Date()
            const mins = parseInt(duration)
            const pad = (n: number) => String(n).padStart(2, '0')
            const startTime = `${pad(now.getHours())}:${pad(now.getMinutes())}:00`
            const end = new Date(now.getTime() + mins * 60000)
            const stopTime = `${pad(end.getHours())}:${pad(end.getMinutes())}:00`
            const date = now.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
            try {
              const res = await pauseSchedule(scheduleId, { date, startTime, stopTime })
              setPausedDuration(duration)
              if (res.success) setPauseIdMap(prev => ({ ...prev, [sessionKey]: res.data.id }))
            } catch { /* silent */ }
            setShowPauseModal(false)
          }}
        />
      )}

      {followUpFrom && (
        <ScheduleAppointmentModal
          followUpOf={followUpFrom.appointmentId}
          initialDoctorId={doctor.apiId}
          initialPhone={followUpFrom.phone}
          initialPatient={followUpFrom.patientId ? {
            id: followUpFrom.patientId, name: followUpFrom.name, phoneNumber: followUpFrom.phone,
            gender: followUpFrom.gender, dateOfBirth: followUpFrom.dateOfBirth,
          } as ApiPatient : undefined}
          onClose={() => setFollowUpFrom(null)}
          onCreated={created => {
            const srcId = created.followUpOf?.id
            const link = {
              id: created.id, tokenNumber: created.tokenNumber, appointmentDate: created.appointmentDate,
              tokenStatus: created.tokenStatus, doctor: { id: created.doctor.id, name: created.doctor.name },
            }
            // Show "Next: 11 Dec · T03" on the source row until the next SSE update
            if (srcId) setPatientsMap(prev => ({
              ...prev,
              [sessionKey]: (prev[sessionKey] ?? []).map(p => p.appointmentId === srcId
                ? { ...p, followUp: { ...p.followUp, followUps: [link, ...(p.followUp?.followUps ?? [])] } } : p),
            }))
            reloadQueue()
          }}
        />
      )}

      {selectedPatient && (
        <PatientModal
          patient={selectedPatient}
          onClose={closeModal}
          onCall={() => { window.location.href = `tel:${selectedPatient.phone}`; closeModal() }}
          onCancel={handleCancelToken}
          onMove={isEnabled('appointments.reschedule') && canMoveToken(selectedPatient.move ?? {}, selectedPatient.status) ? () => { setMoveTarget(selectedPatient); closeModal() } : undefined}
        />
      )}

      {moveTarget && (
        <RescheduleModal
          source={{
            appointmentId: moveTarget.appointmentId,
            tokenNumber: moveTarget.token,
            appointmentDate: new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
            scheduleId: session?.scheduleId,
            patientName: moveTarget.name,
            doctorId: doctor.apiId,
            doctorName: doctor.name,
            payment: paymentsOn ? moveTarget.payment : undefined,
          }}
          onClose={() => setMoveTarget(null)}
          onMoved={res => {
            const id = moveTarget.appointmentId
            const a = res.appointment
            const movedTo = { appointmentId: a.id, tokenNumber: a.tokenNumber, appointmentDate: a.appointmentDate, doctor: { id: a.doctor.id, name: a.doctor.name } }
            // Until the next SSE update: the row shows "Moved → Token 05, 15 Dec"
            setPatientsMap(prev => ({
              ...prev,
              [sessionKey]: (prev[sessionKey] ?? []).map(p => p.appointmentId === id
                ? { ...p, status: 'cancelled', move: { ...p.move, movedTo }, payment: { ...p.payment, cancelReason: res.from.cancelReason, refundPending: false } } : p),
            }))
            setPaymentSummaryMap(prev => ({ ...prev, [sessionKey]: null }))
            setToast(movedToast(res))
            setMoveTarget(null)
          }}
          onStale={msg => { setMoveTarget(null); setToast(msg); reloadQueue() }}
        />
      )}

      {cancelPaidTarget && (
        <CancelPaidTokenModal
          appointmentId={cancelPaidTarget.appointmentId}
          payment={cancelPaidTarget.payment}
          label={`Token ${cancelPaidTarget.token}`}
          canMark={canMarkPayment}
          onClose={() => setCancelPaidTarget(null)}
          onCancelled={res => {
            const id = cancelPaidTarget.appointmentId
            const payment = { ...pickPayment(res.payment ?? cancelPaidTarget.payment), cancelReason: res.cancelReason ?? null }
            setPatientsMap(prev => ({
              ...prev,
              [sessionKey]: (prev[sessionKey] ?? []).map(p => p.appointmentId === id ? { ...p, status: 'cancelled', payment } : p),
            }))
            setPaymentSummaryMap(prev => ({ ...prev, [sessionKey]: null }))
            setToast(cancelledToast(`Token ${cancelPaidTarget.token}`, payment))
            setCancelPaidTarget(null)
          }}
        />
      )}

      {editingPatient?.patientId && (
        <EditPatientModal
          appointmentId={editingPatient.appointmentId}
          patient={{ id: editingPatient.patientId, name: editingPatient.name, phoneNumber: editingPatient.phone, gender: editingPatient.gender, dateOfBirth: editingPatient.dateOfBirth }}
          onClose={() => setEditingPatient(null)}
          onSaved={u => { applyPatientUpdate(u); setEditingPatient(null); setToast('Patient details updated') }}
          onConflict={msg => { setEditingPatient(null); setToast(msg); reloadQueue() }}
        />
      )}
    </div>
  )
}

export default QueueManagement
