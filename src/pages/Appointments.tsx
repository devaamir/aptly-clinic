import type { FC } from 'react'
import { useState, useRef, useEffect } from 'react'
import PageHeader from '../components/PageHeader'
import InputBox from '../components/InputBox'
import Badge from '../components/Badge'
import SlidePanel from '../components/SlidePanel'
import Modal from '../components/Modal'
import ScheduleAppointmentModal from '../components/ScheduleAppointmentModal'
import UnconfirmedActions from '../components/UnconfirmedActions'
import EditPatientModal from '../components/EditPatientModal'
import Toast from '../components/Toast'
import PaymentToggle from '../components/PaymentToggle'
import CancelPaidTokenModal from '../components/CancelPaidTokenModal'
import FollowUpTag from '../components/FollowUpTag'
import MoveTag from '../components/MoveTag'
import RescheduleModal from '../components/RescheduleModal'
import { canMoveToken, moveLinkFull, moveLinkLabel, movedToast } from '../utils/move'
import { usePaymentPermission } from '../hooks/usePaymentPermission'
import { useFeatures } from '../context/FeaturesContext'
import { cancelReasonLabel, cancelledToast, isPaid, needsRefundDecision, openCredit, pickPayment } from '../utils/payment'
import type { PaymentInfo, PaymentStatus, UnconfirmedBooking, UnconfirmedStatus } from '../services/types'
import { CALL_RESULT_LABELS, CANCEL_REASON_LABELS, parseUnconfirmedError, timeAgo } from '../utils/unconfirmed'
import { ageFromDob, ageShortFromDob, ageTextFromDob, canEditPatient, formatDob, formatGender } from '../utils/patient'
import { bookingProps, statusProps } from '../data/appointments'
import type { Appointment, AptStatus, BookingMethod } from '../data/appointments'
import { useAppContext } from '../context/AppContext'
import { getAppointments, updateAppointmentStatus, confirmUnconfirmedBooking } from '../services/api'
import type { Appointment as ApiAppointment, Patient as ApiPatient } from '../services/api'
import searchIcon from '../assets/icons/search-icon.svg'
import sortIcon from '../assets/icons/sort-icon.svg'
import reloadIcon from '../assets/icons/reload-icon.svg'
import calendarIcon from '../assets/icons/calendar.svg'
import addIcon from '../assets/icons/add-icon-white.svg'
import dotsIcon from '../assets/icons/3dots-icon.svg'
import './Appointments.css'
import doctorProfileImg from '../assets/images/doctor-profile.png'
import userProfileImg from '../assets/images/user-profile.png'
import folderIcon from '../assets/images/folder-icon.png'
import { firstSpecialtyName } from '../utils/doctor'

const SEARCH_DELAY_MS = 300

/** What to send as ?search=. Phone-like input becomes plain digits without +91; under 2 characters sends nothing. */
const normalizeSearch = (raw: string): string => {
  const q = raw.trim()
  if (/^[+\d][\d\s()-]*$/.test(q)) {
    let digits = q.replace(/\D/g, '')
    if (q.startsWith('+91') || (digits.length === 12 && digits.startsWith('91'))) digits = digits.slice(2)
    return digits.length >= 2 ? digits : ''
  }
  return q.length >= 2 ? q.slice(0, 100) : ''
}

const to12h = (t: string) => {
  const [h, m] = t.slice(0, 5).split(':').map(Number)
  const ampm = h >= 12 ? 'PM' : 'AM'
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ampm}`
}

/** The row's unconfirmed booking, in the shape the action components use */
const unconfFromRow = (a: ApiAppointment): UnconfirmedBooking | undefined => {
  const u = a.unconfirmed
  if (a.kind !== 'unconfirmed' || !u) return undefined
  return {
    id: a.id, status: u.status, appointmentDate: a.appointmentDate, note: u.note,
    callAttempts: u.callAttempts ?? 0, lastCallResult: u.lastCallResult, lastCalledAt: u.lastCalledAt,
    patient: { id: a.patient?.id, name: a.patient?.name ?? '', phoneNumber: a.patient?.phoneNumber ?? '', gender: a.patient?.gender ?? null, dateOfBirth: a.patient?.dateOfBirth ?? null },
    // Doctor logins get no doctor object; the page fills in the logged-in doctor
    doctor: a.doctor ? { id: a.doctor.id, name: a.doctor.name } : { id: '', name: '' },
    schedule: { id: a.schedule?.id, startTime: a.schedule?.startTime ?? '00:00', stopTime: a.schedule?.stopTime ?? '00:00' },
    appointment: u.appointment ? { ...u.appointment, tokenStatus: '' } : null,
    creator: a.creator ? { id: a.creator.id, name: a.creator.name } : null,
    createdRole: a.creatorRole, createdAt: a.createdAt,
    confirmedAt: u.confirmedAt, cancelledAt: a.cancelledAt ?? null, cancelReason: u.cancelReason, cancelNote: u.cancelNote,
    expiredAt: u.expiredAt, sessionUnavailable: !!u.sessionUnavailable, reason: u.reason,
  }
}

const UNCONF_STATUS: Record<UnconfirmedStatus, AptStatus> = {
  open: 'Not confirmed', confirmed: 'Confirmed', cancelled: 'Cancelled', expired: "Didn't confirm",
}

const mapApiAppointment = (a: ApiAppointment): Appointment => {
  const unconf = unconfFromRow(a)
  const base = mapTokenRow(a)
  if (!unconf) return base
  return {
    ...base,
    id: '—',
    token: '—',
    kind: 'unconfirmed',
    unconf,
    freeTokens: a.unconfirmed?.freeTokens ?? null,
    status: UNCONF_STATUS[unconf.status] ?? 'Not confirmed',
    tokenStatus: 'unconfirmed',
    payment: undefined,
    followUp: undefined,
  }
}

const mapTokenRow = (a: ApiAppointment): Appointment => ({
  id: a.referenceId,
  uuid: a.id,
  patient: a.patient?.name ?? '',
  avatar: userProfileImg,
  phone: a.patient?.phoneNumber ?? '',
  gender: formatGender(a.patient?.gender),
  dob: formatDob(a.patient?.dateOfBirth),
  age: ageFromDob(a.patient?.dateOfBirth),
  patientId: a.patient?.id,
  rawGender: a.patient?.gender ?? null,
  rawDob: a.patient?.dateOfBirth ?? null,
  creatorRole: a.creatorRole,
  tokenStatus: a.tokenStatus,
  date: new Date(a.appointmentDate + 'T00:00:00+05:30').toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
  rawDate: new Date(a.appointmentDate).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }),
  session: a.schedule ? `${to12h(a.schedule.startTime)} – ${to12h(a.schedule.stopTime)}` : '',
  sessionEnded: a.schedule?.sessionStatus === 'ended',
  token: String(a.tokenNumber).padStart(2, '0'),
  doctor: a.doctor?.name ?? '',
  doctorAvatar: a.doctor?.profilePicture || doctorProfileImg,
  specialty: firstSpecialtyName(a.doctor?.specialties) ?? '',
  bookingMethod: a.creatorRole === 'patient' ? 'Online' : 'Offline' as BookingMethod,
  bookedDate: new Date(a.createdAt).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' }),
  status: (a.tokenStatus === 'cancelled' ? (a.movedTo ? 'Moved' : 'Cancelled') : 'Confirmed') as AptStatus,
  cancelledBy: a.tokenStatus === 'cancelled' ? cancellerLabel(a) : undefined,
  cancelledOn: a.cancelledAt
    ? new Date(a.cancelledAt).toLocaleString('en-US', { month: 'short', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' })
    : undefined,
  payment: pickPayment(a),
  doctorId: a.doctor?.id,
  followUp: { followUpOf: a.followUpOf ?? null, followUpNote: a.followUpNote ?? null, followUps: a.followUps ?? [] },
  // Keep undefined as is: it means the server can't move tokens yet
  move: { movedTo: a.movedTo, movedFrom: a.movedFrom, moveNote: a.moveNote },
  scheduleId: a.schedule?.id,
  kind: 'token',
})

const shortDay = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short' })

const ROLE_LABEL: Record<string, string> = {
  'staff-member': 'Staff', 'medical-center-manager': 'Manager', doctor: 'Doctor', patient: 'Patient',
}
/** "JK Mail (Staff)", or "Patient (app)" when the patient cancelled themselves */
const cancellerLabel = (a: ApiAppointment): string | undefined => {
  if (a.cancellerRole === 'patient') return 'Patient (app)'
  const role = ROLE_LABEL[a.cancellerRole] ?? ''
  if (a.canceller?.name) return role ? `${a.canceller.name} (${role})` : a.canceller.name
  return role || undefined
}

type Filter = 'Today' | 'Tomorrow' | 'This Week' | 'Date' | 'Date Range'
/** A payment status, 'refundPending' (paid + cancelled, not refunded or kept), or 'openCredit' (carried, not used up) */
type PaymentFilter = PaymentStatus | 'refundPending' | 'openCredit' | null
const PAYMENT_FILTERS: [PaymentFilter, string][] = [
  [null, 'All payments'], ['unpaid', 'Unpaid'], ['paid', 'Paid'], ['refunded', 'Refunded'], ['refundPending', 'To refund'], ['openCredit', 'Open credit'],
]

const Appointments: FC = () => {
  const [searchQuery, setSearchQuery] = useState('')
  const { activeContext, user } = useAppContext()
  // Cancelled here and now: the server would say the same after a reload
  const cancelledByMe = () => {
    const role = ROLE_LABEL[activeContext?.role ?? ''] ?? ''
    return user?.name ? (role ? `${user.name} (${role})` : user.name) : undefined
  }

  const [appointments, setAppointments] = useState<Appointment[]>([])
  const [loading, setLoading] = useState(true)
  const [page, setPage] = useState(1)
  const [pagination, setPagination] = useState<{ totalPages: number; totalItems: number; hasNextPage: boolean } | null>(null)
  const [filter, setFilter] = useState<Filter>('Today')
  const [filterDate, setFilterDate] = useState<string | null>(null)
  const [filterRangeStart, setFilterRangeStart] = useState<string | null>(null)
  const [filterRangeEnd, setFilterRangeEnd] = useState<string | null>(null)
  const [selected, setSelected] = useState<Appointment | null>(null)
  const [showSchedule, setShowSchedule] = useState(false)
  const [editing, setEditing] = useState<Appointment | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [followUpFor, setFollowUpFor] = useState<Appointment | null>(null)
  const [moveFor, setMoveFor] = useState<Appointment | null>(null)
  // Filtered on the server, so the pagination counts match
  const [paymentFilter, setPaymentFilter] = useState<PaymentFilter>(null)
  const { canMark: canMarkPayment, refresh: refreshPaymentPermission } = usePaymentPermission()
  const { isEnabled } = useFeatures()
  const paymentsOn = isEnabled('payments')
  const refundsOn = isEnabled('payments.refunds')
  const followUpsOn = isEnabled('followUps')
  // Unconfirmed bookings ("I'll call on the day") come in the same list when the clinic has them on
  const { refresh: refreshFeatures } = useFeatures()
  const { activeDoctor } = useAppContext()
  const unconfirmedOn = isEnabled('booking.unconfirmed')
  const [listType, setListType] = useState<'all' | 'unconfirmed'>('all')
  const [unconfStatus, setUnconfStatus] = useState<UnconfirmedStatus[]>(['open'])
  const [unconfCount, setUnconfCount] = useState(0)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const showingUnconf = unconfirmedOn && listType === 'unconfirmed'
  useEffect(() => { if (!unconfirmedOn && listType !== 'all') { setListType('all'); setPage(1) } }, [unconfirmedOn]) // eslint-disable-line react-hooks/exhaustive-deps
  const paymentFilters = PAYMENT_FILTERS.filter(([k]) =>
    !((k === 'refunded' || k === 'refundPending') && !refundsOn) && !(k === 'openCredit' && !isEnabled('payments.credits')))
  // A payment filter that the clinic no longer has: go back to all
  useEffect(() => {
    if (paymentFilter && (!paymentsOn || !paymentFilters.some(([k]) => k === paymentFilter))) { setPaymentFilter(null); setPage(1) }
  }, [paymentsOn, paymentFilters.length]) // eslint-disable-line react-hooks/exhaustive-deps

  // This list has no live updates, so apply the PATCH response here. With a payment filter on,
  // a row that no longer matches it leaves the list and the total goes down.
  const applyPayment = (uuid: string, payment: PaymentInfo) => {
    const leavesFilter = paymentFilter === 'refundPending'
      ? !needsRefundDecision(true, payment)
      : paymentFilter === 'openCredit'
        ? openCredit(payment) <= 0
        : !!paymentFilter && payment.paymentStatus !== paymentFilter
    if (leavesFilter) {
      setAppointments(prev => prev.filter(a => a.uuid !== uuid))
      setPagination(prev => prev ? { ...prev, totalItems: Math.max(0, prev.totalItems - 1) } : prev)
    } else {
      setAppointments(prev => prev.map(a => a.uuid === uuid ? { ...a, payment } : a))
    }
    setSelected(prev => prev?.uuid === uuid ? { ...prev, payment } : prev)
    // A carried credit changes other rows too (the source token, the patient's other tokens): reload
    const before = appointments.find(a => a.uuid === uuid)?.payment
    const touchesCredit = (x?: PaymentInfo) => !!x?.creditFrom || x?.paymentKeepType === 'carry'
    if (touchesCredit(payment) || touchesCredit(before)) fetchAppointments(page)
  }

  const handlePaymentError = (message: string, status?: number) => {
    setToast(message)
    if (status === 403) refreshPaymentPermission()
  }

  // Apply the updated patient to every row for that patient (and the open panel) without a refetch
  const applyPatientUpdate = (p: ApiPatient) => {
    const patch = (a: Appointment): Appointment => a.patientId !== p.id ? a : {
      ...a,
      patient: p.name,
      gender: formatGender(p.gender),
      dob: formatDob(p.dateOfBirth),
      age: ageFromDob(p.dateOfBirth),
      rawGender: p.gender,
      rawDob: p.dateOfBirth,
    }
    setAppointments(prev => prev.map(patch))
    setSelected(prev => prev ? patch(prev) : prev)
  }

  // The date filter as a server range (YYYY-MM-DD, IST). null = no date limit yet,
  // e.g. "Date" picked but no day chosen.
  const dateRange = ((): { startDate: string; endDate: string } | null => {
    const ist = (ms: number) => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    const today = ist(Date.now())
    if (filter === 'Today') return { startDate: today, endDate: today }
    if (filter === 'Tomorrow') { const t = ist(Date.now() + 86400000); return { startDate: t, endDate: t } }
    if (filter === 'This Week') return { startDate: today, endDate: ist(Date.now() + 6 * 86400000) }
    if (filter === 'Date' && filterDate) return { startDate: filterDate, endDate: filterDate }
    if (filter === 'Date Range' && filterRangeStart && filterRangeEnd) return { startDate: filterRangeStart, endDate: filterRangeEnd }
    return null
  })()
  const rangeKey = dateRange ? `${dateRange.startDate}_${dateRange.endDate}` : ''

  // Search runs on the server. Wait until typing stops, and only send 2+ characters
  // (the backend rejects 1). Phone-like input loses spaces, dashes and +91, since phones are stored as digits.
  const [search, setSearch] = useState('')
  useEffect(() => {
    const t = setTimeout(() => setSearch(normalizeSearch(searchQuery)), SEARCH_DELAY_MS)
    return () => clearTimeout(t)
  }, [searchQuery])

  // Only the latest request may fill the list, so a slow older response can't overwrite it
  const fetchSeq = useRef(0)
  const fetchAppointments = (p = page) => {
    const seq = ++fetchSeq.current
    setLoading(true)
    getAppointments(p, 20, {
      paymentStatus: paymentFilter && paymentFilter !== 'refundPending' && paymentFilter !== 'openCredit' ? paymentFilter : undefined,
      refundPending: paymentFilter === 'refundPending' || undefined,
      openCredit: paymentFilter === 'openCredit' || undefined, search: search || undefined, ...(dateRange ?? {}),
      ...(unconfirmedOn ? { type: listType, ...(listType === 'unconfirmed' ? { unconfirmedStatus: unconfStatus } : {}) } : {}) }).then(res => {
      if (seq !== fetchSeq.current) return
      if (res.success) {
        setAppointments(res.data.map(mapApiAppointment))
        setUnconfCount(res.counts?.unconfirmedOpen ?? 0)
        setPagination(res.pagination ? {
          totalPages: res.pagination.totalPages,
          totalItems: res.pagination.totalItems,
          hasNextPage: res.pagination.hasNextPage,
        } : null)
      }
    }).catch(e => {
      // The switch was turned off since the features were loaded
      if (seq === fetchSeq.current && parseUnconfirmedError(e).code === 'FEATURE_DISABLED') { refreshFeatures(); setListType('all') }
    }).finally(() => { if (seq === fetchSeq.current) setLoading(false) })
  }

  useEffect(() => {
    fetchAppointments(page)
  }, [activeContext?.medicalCenter.id, page, paymentFilter, rangeKey, search, unconfirmedOn, listType, unconfStatus.join(',')]) // eslint-disable-line react-hooks/exhaustive-deps

  // A new date range or search starts again from page 1
  const firstQuery = useRef(true)
  useEffect(() => {
    if (firstQuery.current) { firstQuery.current = false; return }
    setPage(1)
  }, [rangeKey, search])

  const filterDateRef = useRef<HTMLInputElement>(null)
  const filterRangeStartRef = useRef<HTMLInputElement>(null)
  const filterRangeEndRef = useRef<HTMLInputElement>(null)

  // Confirm an unconfirmed booking straight from its row: gives the next token
  const confirmRow = async (a: Appointment) => {
    if (!a.uuid || confirmingId) return
    setConfirmingId(a.uuid)
    try {
      const res = await confirmUnconfirmedBooking(a.uuid)
      if (res.success) {
        setToast(`Token ${String(res.data.appointment.tokenNumber).padStart(2, '0')} given to ${a.patient}`)
        fetchAppointments(page)
      }
    } catch (err) {
      const e = parseUnconfirmedError(err)
      if (e.code === 'FEATURE_DISABLED') refreshFeatures()
      setToast(e.code === 'ALREADY_CONFIRMED' && e.appointment ? `Already confirmed: token ${e.appointment.tokenNumber}` : e.message)
      fetchAppointments(page)
    } finally { setConfirmingId(null) }
  }
  // The selected row's booking, with the logged-in doctor filled in for doctor logins
  const selectedUnconf: UnconfirmedBooking | undefined = selected?.unconf
    ? { ...selected.unconf, doctor: selected.unconf.doctor.id ? selected.unconf.doctor : { id: activeDoctor?.id ?? '', name: activeDoctor?.name ?? '' } }
    : undefined

  const [cancelLoading, setCancelLoading] = useState(false)
  const [showCancelConfirm, setShowCancelConfirm] = useState(false)

  const handleCancel = async () => {
    if (!selected?.uuid) return
    setCancelLoading(true)
    try {
      const res = await updateAppointmentStatus(selected.uuid, 'cancelled')
      if (res.success) {
        const payment = { ...pickPayment(res.data?.payment ?? selected.payment), cancelReason: res.data?.cancelReason ?? null }
        const cancelled = { status: 'Cancelled' as const, tokenStatus: 'cancelled', payment, cancelledBy: cancelledByMe() }
        setAppointments(prev => prev.map(a => a.uuid === selected.uuid ? { ...a, ...cancelled } : a))
        setSelected(prev => prev ? { ...prev, ...cancelled } : prev)
      }
    } catch { /* silent */ } finally { setCancelLoading(false) }
  }


  // A paid token asks what happens to the money first (unless the clinic doesn't track payments / refunds)
  const paidCancelFlow = paymentsOn && refundsOn && !!selected?.uuid && isPaid(selected.payment)

  return (
    <div className="apt-container">
      <PageHeader
        title="Appointments"
        actions={isEnabled('booking') ? (
          <button className="apt-schedule-btn" onClick={() => setShowSchedule(true)}>
            <img src={addIcon} alt="" style={{ width: 16, height: 16 }} />
            Schedule Appointment
          </button>
        ) : undefined}
      />

      {/* Toolbar */}
      <div className="apt-main-card" style={{ marginBottom: 16 }}>
        <div className="apt-toolbar">
          <div className="apt-search">
            <InputBox
              type="text"
              placeholder="Search by patient name, doctor..."
              leftIcon={<img src={searchIcon} alt="" />}
              value={searchQuery}
              maxLength={100}
              onChange={e => setSearchQuery(e.target.value)}
              rightIcon={searchQuery ? <span className="apt-search-clear" onClick={() => setSearchQuery('')}>✕</span> : undefined}
            />
          </div>
          <div className="apt-filters">
            <div className="apt-filter-group">
              {(() => {
                const short = (d: string) => new Date(d).toLocaleDateString('en-US', { month: 'short', day: '2-digit' })
                // showPicker needs a user gesture and isn't in every browser; the calendar button is the fallback
                const openPicker = (f: Filter) => {
                  try {
                    if (f === 'Date') filterDateRef.current?.showPicker()
                    if (f === 'Date Range') filterRangeStartRef.current?.showPicker()
                  } catch { /* the calendar button opens it */ }
                }
                const label = (f: Filter) => f === 'Date' && filterDate ? `Date: ${short(filterDate)}`
                  : f === 'Date Range' && filterRangeStart && filterRangeEnd ? `${short(filterRangeStart)} – ${short(filterRangeEnd)}`
                  : f === 'Date' ? 'Pick a date…' : f === 'Date Range' ? 'Pick a date range…' : f
                return (
                  <>
                    <select
                      className={`apt-filter-select${filter !== 'Today' ? ' active' : ''}`}
                      aria-label="Date"
                      value={filter}
                      onChange={e => { const f = e.target.value as Filter; setFilter(f); openPicker(f) }}
                    >
                      {(['Today', 'Tomorrow', 'This Week', 'Date', 'Date Range'] as Filter[]).map(f => <option key={f} value={f}>{label(f)}</option>)}
                    </select>
                    {(filter === 'Date' || filter === 'Date Range') && (
                      <button type="button" className="apt-icon-btn" title={filter === 'Date' ? 'Change date' : 'Change date range'}
                        aria-label={filter === 'Date' ? 'Change date' : 'Change date range'} onClick={() => openPicker(filter)}>
                        <img src={calendarIcon} alt="" width={16} height={16} />
                      </button>
                    )}
                  </>
                )
              })()}
              {/* Hidden date pickers */}
              <input ref={filterDateRef} type="date" style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
                onChange={e => setFilterDate(e.target.value)} />
              <input ref={filterRangeStartRef} type="date" style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
                onChange={e => { setFilterRangeStart(e.target.value); setFilterRangeEnd(null); setTimeout(() => filterRangeEndRef.current?.showPicker(), 100) }} />
              <input ref={filterRangeEndRef} type="date" style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
                onChange={e => setFilterRangeEnd(e.target.value)} />
            </div>
            {/* Payment filter + refresh sit together on the right */}
            <div className="apt-filters-right">
            {unconfirmedOn && (
              <select
                className={`apt-filter-select${listType !== 'all' ? ' active' : ''}`}
                aria-label="Booking type"
                title="Not confirmed: patients who'll call on the day. No token yet"
                value={listType}
                onChange={e => { setListType(e.target.value as typeof listType); setPaymentFilter(null); setPage(1) }}
              >
                <option value="all">All bookings</option>
                <option value="unconfirmed">Not confirmed{unconfCount > 0 ? ` (${unconfCount})` : ''}</option>
              </select>
            )}
            {showingUnconf && (() => {
              const options: [UnconfirmedStatus[], string][] = [[['open'], 'Waiting'], [['confirmed'], 'Confirmed'], [['cancelled'], 'Cancelled'], [['expired'], "Didn't confirm"], [['open', 'confirmed', 'cancelled', 'expired'], 'All statuses']]
              const current = unconfStatus.join(',')
              return (
                <select
                  className={`apt-filter-select${current !== 'open,confirmed,cancelled,expired' ? ' active' : ''}`}
                  aria-label="Not confirmed status"
                  value={current}
                  onChange={e => { setUnconfStatus(e.target.value.split(',') as UnconfirmedStatus[]); setPage(1) }}
                >
                  {options.map(([st, label]) => <option key={label} value={st.join(',')}>{label}</option>)}
                </select>
              )
            })()}
            {paymentsOn && !showingUnconf && (
              <select
                className={`apt-filter-select${paymentFilter !== null ? ' active' : ''}`}
                aria-label="Payment"
                value={paymentFilter ?? ''}
                onChange={e => { setPaymentFilter((e.target.value || null) as PaymentFilter); setPage(1) }}
              >
                {paymentFilters.map(([k, label]) => <option key={label} value={k ?? ''}>{label}</option>)}
              </select>
            )}
            <div className="apt-icon-group">
              {/* <button className="apt-icon-btn"><img src={sortIcon} alt="sort" /></button> */}
              <button className="apt-icon-btn" onClick={() => { setPage(1); fetchAppointments(1) }}><img src={reloadIcon} alt="reload" /></button>
            </div>
            </div>
          </div>
        </div>
      </div>

      {/* Patient List */}
      <div className="apt-main-card apt-table-card">
        <div className="apt-table-scroll">
        {loading ? (
          <div className="apt-loader-wrap"><div className="apt-loader" /></div>
        ) : (
          <>
          <table className="apt-table">
            <thead>
              <tr>
                <th className='apt-label'>APPOINTMENT ID</th>
                <th className='apt-label'>PATIENT</th>
                <th className='apt-label'>AGE</th>
                <th className='apt-label'>DATE</th>
                <th className='apt-label'>SESSION</th>
                <th className='apt-label'>TOKEN</th>
                <th className='apt-label'>DOCTOR</th>
                <th className='apt-label'>BOOKING METHOD</th>
                <th className='apt-label'>STATUS</th>
                {paymentsOn && <th className='apt-label'>PAYMENT</th>}
                <th className='apt-label'></th>
              </tr>
            </thead>
            <tbody>
              {appointments.length === 0 ? (
                <tr>
                  <td colSpan={paymentsOn ? 11 : 10} className="apt-no-results">
                    <div className="apt-empty-state">
                      <img src={folderIcon} alt="No appointments" className="apt-empty-icon" />
                      <span className="apt-empty-title">No Records Found</span>
                      <span className="apt-empty-sub">We couldn't find anything matching your criteria. Try changing your filters or add something new.</span>
                    </div>
                  </td>
                </tr>
              ) : appointments.map(a => a.kind === 'unconfirmed' && a.unconf ? (
                <tr key={`u-${a.uuid}`} className="apt-row-unconf">
                  <td className="apt-id">—</td>
                  <td>
                    <div className="apt-patient-cell">
                      <img src={a.avatar} alt={a.patient} className="patient-avatar" />
                      <div>
                        <div className="apt-patient-name">{a.patient}</div>
                        <div className="apt-patient-phone">{a.phone}</div>
                      </div>
                    </div>
                  </td>
                  <td className='apt-age'>{ageShortFromDob(a.rawDob)}</td>
                  <td className='apt-date'>{a.date}</td>
                  <td className='apt-session'>{a.session}</td>
                  <td>
                    <span className="apt-token apt-token--none" title="No token yet">
                      {a.unconf.status === 'confirmed' && a.unconf.appointment ? String(a.unconf.appointment.tokenNumber).padStart(2, '0') : '—'}
                    </span>
                  </td>
                  <td>
                    <div className="apt-patient-cell">
                      <img src={a.doctorAvatar} alt={a.doctor} className="patient-avatar" />
                      <div>
                        <div className="apt-patient-name">{a.doctor}</div>
                        <div className="apt-patient-phone">{a.specialty}</div>
                      </div>
                    </div>
                  </td>
                  <td><Badge text={a.bookingMethod} {...bookingProps[a.bookingMethod]} showDot={false} /></td>
                  <td>
                    <Badge text={a.status} {...statusProps[a.status]} />
                    {a.unconf.status === 'open' && (a.unconf.sessionUnavailable
                      ? <span className="apt-unconf-sub apt-unconf-sub--warn">{a.unconf.reason === 'leave' ? 'Doctor on leave' : 'Session removed'}</span>
                      : a.unconf.callAttempts > 0
                        ? <span className="apt-unconf-sub">Called {a.unconf.callAttempts}×{a.unconf.lastCallResult ? `: ${CALL_RESULT_LABELS[a.unconf.lastCallResult]}` : ''}</span>
                        : a.unconf.note ? <span className="apt-unconf-sub" title={a.unconf.note}>{a.unconf.note.length > 24 ? `${a.unconf.note.slice(0, 24)}…` : a.unconf.note}</span> : null)}
                    {a.unconf.status === 'confirmed' && a.unconf.appointment && <span className="apt-unconf-sub">Token {String(a.unconf.appointment.tokenNumber).padStart(2, '0')} given</span>}
                  </td>
                  {paymentsOn && <td />}
                  <td>
                    <div className="apt-unconf-actions">
                      {a.unconf.status === 'open' && (
                        <button
                          className="apt-unconf-confirm"
                          disabled={confirmingId === a.uuid || a.freeTokens === 0 || a.unconf.sessionUnavailable}
                          title={a.unconf.sessionUnavailable ? 'Session not available' : a.freeTokens === 0 ? 'No free tokens left' : `Give the next token${a.freeTokens != null ? ` (${a.freeTokens} free)` : ''}`}
                          onClick={() => confirmRow(a)}
                        >{confirmingId === a.uuid ? 'Confirming…' : a.freeTokens === 0 ? 'Full' : 'Confirm'}</button>
                      )}
                      <button className="apt-dots-btn" onClick={() => setSelected(a)}><img src={dotsIcon} alt="more" /></button>
                    </div>
                  </td>
                </tr>
              ) : (
                <tr key={a.uuid ?? a.id}>
                  <td className="apt-id">{a.id}</td>
                  <td>
                    <div className="apt-patient-cell">
                      <img src={a.avatar} alt={a.patient} className="patient-avatar" />
                      <div>
                        <div className="apt-patient-name">{a.patient} {a.followUp && followUpsOn && <FollowUpTag info={a.followUp} showBooked={false} />}{a.move && <MoveTag info={a.move} side="from" />}</div>
                        <div className="apt-patient-phone">{a.phone}</div>
                      </div>
                    </div>
                  </td>
                  <td className='apt-age'>{ageShortFromDob(a.rawDob)}</td>
                  <td className='apt-date'>{a.date}</td>
                  <td className='apt-session'>
                    {a.session}
                    {a.sessionEnded && <span className="apt-session-ended">Session ended</span>}
                  </td>
                  <td><span className="apt-token">{a.token}</span></td>
                  <td>
                    <div className="apt-patient-cell">
                      <img src={a.doctorAvatar} alt={a.doctor} className="patient-avatar" />
                      <div>
                        <div className="apt-patient-name">{a.doctor}</div>
                        <div className="apt-patient-phone">{a.specialty}</div>
                      </div>
                    </div>
                  </td>
                  <td><Badge text={a.bookingMethod} {...bookingProps[a.bookingMethod]} showDot={false} /></td>
                  <td>
                    <Badge text={a.status} {...statusProps[a.status]} />
                    {a.move?.movedTo && <span className="apt-unconf-sub" title={moveLinkFull(a.move.movedTo)}>→ {moveLinkLabel(a.move.movedTo)}</span>}
                  </td>
                  {paymentsOn && <td>
                    {a.uuid && (
                      <PaymentToggle
                        appointmentId={a.uuid}
                        payment={a.payment ?? {}}
                        canMark={canMarkPayment}
                        onChange={pay => applyPayment(a.uuid!, pay)}
                        onError={handlePaymentError}
                        label={`Token ${a.token}`}
                        patientId={a.patientId}
                        cancelled={a.status === 'Cancelled' || a.status === 'Moved'}
                      />
                    )}
                  </td>}
                  <td>
                    <button className="apt-dots-btn" onClick={() => setSelected(a)}><img src={dotsIcon} alt="more" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {/* Pagination */}
          {pagination && pagination.totalPages > 1 && appointments.length > 0 && (
            <div className="apt-pagination">
              <span className="apt-pagination-info">
                Page {page} of {pagination.totalPages} · {pagination.totalItems} total
              </span>
              <div className="apt-pagination-controls">
                <button className="apt-page-btn" onClick={() => setPage(1)} disabled={page === 1}>«</button>
                <button className="apt-page-btn" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>‹ Prev</button>
                {Array.from({ length: pagination.totalPages }, (_, i) => i + 1)
                  .filter(p => p === 1 || p === pagination.totalPages || Math.abs(p - page) <= 1)
                  .reduce<(number | '...')[]>((acc, p, i, arr) => {
                    if (i > 0 && p - (arr[i - 1] as number) > 1) acc.push('...')
                    acc.push(p)
                    return acc
                  }, [])
                  .map((p, i) =>
                    p === '...'
                      ? <span key={`ellipsis-${i}`} className="apt-page-ellipsis">…</span>
                      : <button key={p} className={`apt-page-btn${page === p ? ' active' : ''}`} onClick={() => setPage(p as number)}>{p}</button>
                  )}
                <button className="apt-page-btn" onClick={() => setPage(p => Math.min(pagination.totalPages, p + 1))} disabled={!pagination.hasNextPage}>Next ›</button>
                <button className="apt-page-btn" onClick={() => setPage(pagination.totalPages)} disabled={page === pagination.totalPages}>»</button>
              </div>
            </div>
          )}
          </>
        )}
        </div>
      </div>

      {selected && (
        <SlidePanel title="Appointment Details" onClose={() => setSelected(null)}>
          <div className="apt-detail-hero">
            <div className="apt-detail-hero-top">
              <img src={selected.avatar} alt={selected.patient} className="apt-detail-avatar" />
              <div>
                <div className="apt-detail-name">{selected.patient}</div>
                <div className="apt-detail-id">{selected.id}</div>
              </div>
            </div>
            <div className="apt-detail-info-row">
              {[
                { label: 'Phone Number', value: selected.phone },
                { label: 'Gender', value: selected.gender },
                { label: 'Date of Birth', value: selected.dob },
                { label: 'Age', value: ageTextFromDob(selected.rawDob) },
              ].map((item, i, arr) => (
                <div key={item.label} className="apt-detail-info-item">
                  <span className="apt-detail-info-label">{item.label}</span>
                  <span className="apt-detail-info-value">{item.value}</span>
                  {i < arr.length - 1 && <div className="apt-detail-info-divider" />}
                </div>
              ))}
            </div>
          </div>

          {selected.kind === 'unconfirmed' && selectedUnconf ? (
            <>
              <h3 className="apt-section-title">Not confirmed booking</h3>
              <div className="apt-detail-card">
                <div className="apt-detail-card-row">
                  <Badge text={selected.status} {...statusProps[selected.status]} />
                </div>
                <div className="apt-detail-card-divider" />
                <div className="apt-detail-card-row apt-detail-doctor-row">
                  <div className="apt-detail-doctor-left">
                    <img src={selected.doctorAvatar} alt={selected.doctor} className="apt-detail-doc-avatar" />
                    <span className="apt-detail-doc-name">{selected.doctor || selectedUnconf.doctor.name}</span>
                  </div>
                  <div className="apt-detail-card-vdivider" />
                  <span className="apt-detail-doc-specialty">{selected.specialty}</span>
                </div>
                <div className="apt-detail-card-row">
                  <div className="apt-token-box">
                    <span className="apt-token-label">Token number</span>
                    <span className="apt-token-number">
                      {selectedUnconf.status === 'confirmed' && selectedUnconf.appointment ? String(selectedUnconf.appointment.tokenNumber).padStart(2, '0') : '—'}
                    </span>
                  </div>
                </div>
                <div className="apt-booking-list">
                  {[
                    { label: 'Appointment Date', value: selected.date },
                    { label: 'Session Time', value: selected.session },
                    { label: 'Free tokens', value: selectedUnconf.status === 'open' && selected.freeTokens != null ? (selected.freeTokens === 0 ? 'None (session full)' : String(selected.freeTokens)) : '' },
                    { label: 'Added', value: `${timeAgo(selectedUnconf.createdAt)}${selectedUnconf.creator?.name ? ` by ${selectedUnconf.creator.name}` : ''}` },
                    { label: 'Note', value: selectedUnconf.note ?? '' },
                    { label: 'Calls', value: selectedUnconf.callAttempts > 0 ? `${selectedUnconf.callAttempts}×${selectedUnconf.lastCallResult ? ` · last: ${CALL_RESULT_LABELS[selectedUnconf.lastCallResult]}` : ''}${selectedUnconf.lastCalledAt ? ` (${timeAgo(selectedUnconf.lastCalledAt)})` : ''}` : '' },
                    { label: 'Cancelled', value: selectedUnconf.status === 'cancelled' ? [selectedUnconf.cancelReason ? CANCEL_REASON_LABELS[selectedUnconf.cancelReason] : '', selectedUnconf.cancelNote, selected.cancelledBy ? `by ${selected.cancelledBy}` : ''].filter(Boolean).join(' · ') : '' },
                  ].filter(item => item.value).map((item, i, arr) => (
                    <div key={item.label}>
                      <div className="apt-booking-item">
                        <span className="apt-booking-label">{item.label}</span>
                        <span className="apt-booking-value">{item.value}</span>
                      </div>
                      {i < arr.length - 1 && <div className="apt-detail-card-divider" />}
                    </div>
                  ))}
                </div>
              </div>
              {selectedUnconf.status === 'open' && (
                <UnconfirmedActions
                  key={selectedUnconf.id}
                  booking={selectedUnconf}
                  freeTokens={selected.freeTokens}
                  onConfirmed={appt => {
                    setToast(`Token ${String(appt.tokenNumber).padStart(2, '0')} given to ${selected.patient}`)
                    setSelected(null)
                    fetchAppointments(page)
                  }}
                  onChanged={msg => { setToast(msg); setSelected(null); fetchAppointments(page) }}
                  onStale={msg => { setToast(msg); setSelected(null); fetchAppointments(page) }}
                />
              )}
            </>
          ) : (
          <>
          <h3 className="apt-section-title">Appointment Details</h3>
          <div className="apt-detail-card">
            <div className="apt-detail-card-row">
              <Badge text={selected.status} {...statusProps[selected.status]} />
            </div>
            <div className="apt-detail-card-divider" />
            <div className="apt-detail-card-row apt-detail-doctor-row">
              <div className="apt-detail-doctor-left">
                <img src={selected.doctorAvatar} alt={selected.doctor} className="apt-detail-doc-avatar" />
                <span className="apt-detail-doc-name">{selected.doctor}</span>
              </div>
              <div className="apt-detail-card-vdivider" />
              <span className="apt-detail-doc-specialty">{selected.specialty}</span>
            </div>
            <div className="apt-detail-card-row">
              <div className="apt-token-box">
                <span className="apt-token-label">Token number</span>
                <span className="apt-token-number">{selected.token}</span>
              </div>
            </div>
            {paymentsOn && selected.uuid && (
              <div className="apt-payment-section">
                <PaymentToggle
                  appointmentId={selected.uuid}
                  payment={selected.payment ?? {}}
                  canMark={canMarkPayment}
                  onChange={pay => applyPayment(selected.uuid!, pay)}
                  onError={handlePaymentError}
                  label={`Token ${selected.token}`}
                  patientId={selected.patientId}
                  showDetail
                  cancelled={selected.status === 'Cancelled' || selected.status === 'Moved'}
                />
              </div>
            )}
            <div className="apt-detail-card-row" style={{ justifyContent: 'flex-start' }}>
              <h3 className="apt-section-title" style={{ margin: 0 }}>Booking Information</h3>
            </div>
            <div className="apt-booking-list">
              {[
                { label: 'Appointment Date', value: selected.date },
                { label: 'Session Time', value: selected.sessionEnded ? `${selected.session} (Session ended)` : selected.session },
                { label: 'Booking Method', value: selected.bookingMethod },
                { label: 'Booked Date', value: selected.bookedDate },
                ...(selected.followUp?.followUpOf ? [{
                  label: 'Follow-up of',
                  value: `Token ${String(selected.followUp.followUpOf.tokenNumber).padStart(2, '0')}, ${shortDay(selected.followUp.followUpOf.appointmentDate)} · ${selected.followUp.followUpOf.doctor.name}`,
                }] : []),
                ...(selected.followUp?.followUpNote ? [{ label: 'Follow-up note', value: selected.followUp.followUpNote }] : []),
                ...(selected.move?.movedFrom ? [{ label: 'Moved from', value: moveLinkFull(selected.move.movedFrom) }] : []),
                ...(selected.move?.movedTo ? [{ label: 'Moved to', value: moveLinkFull(selected.move.movedTo) }] : []),
                ...(selected.move?.moveNote ? [{ label: 'Move note', value: selected.move.moveNote }] : []),
                ...((selected.followUp?.followUps ?? []).map((f, i) => ({
                  label: i === 0 ? 'Follow-ups booked' : '',
                  value: `Token ${String(f.tokenNumber).padStart(2, '0')}, ${shortDay(f.appointmentDate)} · ${f.doctor.name}${f.tokenStatus === 'cancelled' ? ' (cancelled)' : ''}`,
                }))),
              ].map((item, i, arr) => (
                <div key={item.label}>
                  <div className="apt-booking-item">
                    <span className="apt-booking-label">{item.label}</span>
                    <span className="apt-booking-value">{item.value}</span>
                  </div>
                  {i < arr.length - 1 && <div className="apt-detail-card-divider" />}
                </div>
              ))}
            </div>

            {(selected.status === 'Cancelled' || selected.status === 'Moved') && (
              <div className="apt-booking-list">
                {[
                  { label: selected.status === 'Moved' ? 'Moved By' : 'Cancelled By', value: selected.cancelledBy ?? '-' },
                  ...(selected.payment?.cancelReason ? [{ label: 'Reason', value: cancelReasonLabel(selected.payment.cancelReason) }] : []),
                  // The server has no cancel time yet; show the row only once it sends cancelledAt
                  ...(selected.cancelledOn ? [{ label: selected.status === 'Moved' ? 'Moved On' : 'Cancelled On', value: selected.cancelledOn }] : []),
                ].map((item, i, arr) => (
                  <div key={item.label}>
                    <div className="apt-booking-item">
                      <span className="apt-booking-label">{item.label}</span>
                      <span className="apt-booking-value">{item.value}</span>
                    </div>
                    {i < arr.length - 1 && <div className="apt-detail-card-divider" />}
                  </div>
                ))}
              </div>
            )}
          </div>
          {isEnabled('editPatient') && selected.patientId && canEditPatient(selected.creatorRole, selected.tokenStatus) && (
            <div style={{ padding: '16px 0 0' }}>
              <button className="ip-btn ip-cancel" style={{ width: '100%' }} onClick={() => setEditing(selected)}>
                Edit Patient Details
              </button>
            </div>
          )}
          {followUpsOn && selected.uuid && selected.doctorId && (selected.tokenStatus === 'done' || selected.tokenStatus === 'ongoing') && (
            <div style={{ padding: '16px 0 0' }}>
              <button className="ip-btn ip-submit" style={{ width: '100%' }} onClick={() => setFollowUpFor(selected)}>
                Book Follow-up
              </button>
            </div>
          )}
          {isEnabled('appointments.reschedule') && selected.uuid && (selected.doctorId || activeDoctor?.id) && canMoveToken(selected.move ?? {}, selected.tokenStatus) && (
            <div style={{ padding: '16px 0 0' }}>
              <button className="ip-btn ip-cancel" style={{ width: '100%' }} onClick={() => setMoveFor(selected)}>
                Move to Another Day
              </button>
            </div>
          )}
          {selected.status !== 'Cancelled' && selected.status !== 'Moved' && (
            <div style={{ padding: '16px 0 0' }}>
              <button className="ip-btn ip-submit" style={{ width: '100%', background: '#F04438' }} onClick={() => setShowCancelConfirm(true)}>
                Cancel Appointment
              </button>
            </div>
          )}
          </>
          )}
        </SlidePanel>
      )}

      {followUpFor?.uuid && (
        <ScheduleAppointmentModal
          followUpOf={followUpFor.uuid}
          initialDoctorId={followUpFor.doctorId}
          initialPhone={followUpFor.phone}
          initialPatient={followUpFor.patientId ? {
            id: followUpFor.patientId, name: followUpFor.patient, phoneNumber: followUpFor.phone,
            gender: followUpFor.rawGender ?? null, dateOfBirth: followUpFor.rawDob ?? null,
          } as ApiPatient : undefined}
          onClose={() => setFollowUpFor(null)}
          onCreated={created => {
            const srcId = followUpFor.uuid
            const link = { id: created.id, tokenNumber: created.tokenNumber, appointmentDate: created.appointmentDate, tokenStatus: created.tokenStatus, doctor: { id: created.doctor.id, name: created.doctor.name } }
            if (created.followUpOf?.id === srcId) setSelected(cur => (cur && cur.uuid === srcId ? { ...cur, followUp: { ...cur.followUp, followUps: [link, ...(cur.followUp?.followUps ?? [])] } } : cur))
            fetchAppointments()
          }}
          onUnconfirmedSaved={() => fetchAppointments(page)}
        />
      )}

      {moveFor?.uuid && (moveFor.doctorId || activeDoctor?.id) && (
        <RescheduleModal
          source={{
            appointmentId: moveFor.uuid,
            tokenNumber: moveFor.token,
            appointmentDate: moveFor.rawDate,
            scheduleId: moveFor.scheduleId,
            patientName: moveFor.patient,
            doctorId: moveFor.doctorId ?? activeDoctor!.id,
            doctorName: moveFor.doctor || activeDoctor?.name || 'Doctor',
            payment: paymentsOn ? moveFor.payment : undefined,
          }}
          onClose={() => setMoveFor(null)}
          onMoved={res => { setMoveFor(null); setSelected(null); setToast(movedToast(res)); fetchAppointments(page) }}
          onStale={msg => { setMoveFor(null); setSelected(null); setToast(msg); fetchAppointments(page) }}
        />
      )}

      {showCancelConfirm && paidCancelFlow && selected?.uuid && (
        <CancelPaidTokenModal
          appointmentId={selected.uuid}
          payment={selected.payment!}
          label={`Token ${selected.token}`}
          canMark={canMarkPayment}
          onClose={() => setShowCancelConfirm(false)}
          onCancelled={res => {
            const uuid = selected.uuid
            const payment = { ...pickPayment(res.payment ?? selected.payment), cancelReason: res.cancelReason ?? null }
            const done = (a: Appointment): Appointment => ({ ...a, status: 'Cancelled', tokenStatus: 'cancelled', payment, cancelledBy: cancelledByMe() })
            setAppointments(prev => prev.map(a => a.uuid === uuid ? done(a) : a))
            setSelected(prev => prev && prev.uuid === uuid ? done(prev) : prev)
            setToast(cancelledToast(`Token ${selected.token}`, payment))
            setShowCancelConfirm(false)
          }}
        />
      )}

      {showCancelConfirm && !paidCancelFlow && (
        <Modal onClose={() => setShowCancelConfirm(false)}>
          <div style={{ width: 380, padding: 24, textAlign: 'center' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 700, color: '#0A0A0A', fontFamily: 'Manrope' }}>Cancel Appointment</h3>
            <p style={{ margin: '0 0 20px', fontSize: 13, color: '#636A79', fontFamily: 'Manrope' }}>
              Are you sure you want to cancel this appointment? This action cannot be undone.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="ip-btn ip-cancel" style={{ flex: 1 }} onClick={() => setShowCancelConfirm(false)} disabled={cancelLoading}>Keep</button>
              <button className="ip-btn ip-submit" style={{ flex: 1, background: '#F04438' }} onClick={async () => { await handleCancel(); setShowCancelConfirm(false) }} disabled={cancelLoading}>
                {cancelLoading ? 'Cancelling...' : 'Yes, Cancel'}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {editing?.uuid && editing.patientId && (
        <EditPatientModal
          appointmentId={editing.uuid}
          patient={{ id: editing.patientId, name: editing.patient, phoneNumber: editing.phone, gender: editing.rawGender ?? null, dateOfBirth: editing.rawDob ?? null }}
          onClose={() => setEditing(null)}
          onSaved={p => { applyPatientUpdate(p); setEditing(null); setToast('Patient details updated') }}
          onConflict={msg => { setEditing(null); setSelected(null); setToast(msg); fetchAppointments(page) }}
        />
      )}

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}

      {showSchedule && (
        <ScheduleAppointmentModal
          onClose={() => setShowSchedule(false)}
          onCreated={created => setAppointments(prev => [mapApiAppointment(created as unknown as ApiAppointment), ...prev])}
          onUnconfirmedSaved={() => fetchAppointments(page)}
        />
      )}
    </div>
  )
}

export default Appointments
