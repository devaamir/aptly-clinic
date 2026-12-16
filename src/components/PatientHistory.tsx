import type { FC } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getPatientAppointments } from '../services/api'
import type { PatientHistoryAppointment, PatientHistoryFilter, PatientHistorySummary, PaymentInfo } from '../services/types'
import { usePaymentPermission } from '../hooks/usePaymentPermission'
import { useFeatures } from '../context/FeaturesContext'
import { cancelReasonLabel, formatRupees, isFreeFollowUp, isPaid, isRefunded, methodLabel, openCredit } from '../utils/payment'
import PaymentToggle from './PaymentToggle'
import Toast from './Toast'
import FollowUpModal from './FollowUpModal'
import type { FollowUpSource } from './FollowUpModal'
import FollowUpTag from './FollowUpTag'
import MoveTag from './MoveTag'
import { moveLinkFull } from '../utils/move'
import './PaymentToggle.css'
import './PatientHistory.css'
import { firstSpecialtyName } from '../utils/doctor'

const PAGE_SIZE = 20

const FILTERS: { key: PatientHistoryFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'upcoming', label: 'Upcoming' },
  { key: 'past', label: 'Past' },
  { key: 'cancelled', label: 'Cancelled' },
]

// Dates come as YYYY-MM-DD in IST
const istDate = (d: string) => new Date(`${d}T00:00:00+05:30`)
const fmt = (d: string, o: Intl.DateTimeFormatOptions) => istDate(d).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', ...o })
const shortDate = (d: string) => fmt(d, { day: 'numeric', month: 'short' })
const monthLabel = (d: string) => fmt(d, { month: 'long', year: 'numeric' })
const to12h = (t: string) => {
  const [h, m] = t.slice(0, 5).split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}
const dateTime = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true })
const roleLabel = (r: string | null | undefined) =>
  r === 'medical-center-manager' ? 'Manager' : r === 'staff-member' ? 'Staff' : r === 'doctor' ? 'Doctor' : r === 'patient' ? 'Patient, online' : ''

type StatusKey = 'visited' | 'upcoming' | 'ongoing' | 'skipped' | 'missed' | 'cancelled' | 'moved'
const STATUS: Record<StatusKey, string> = {
  visited: 'Visited', upcoming: 'Upcoming', ongoing: 'In consultation', skipped: 'Skipped', missed: 'Missed', cancelled: 'Cancelled', moved: 'Moved',
}
const statusOf = (a: PatientHistoryAppointment): StatusKey =>
  a.tokenStatus === 'cancelled' ? (a.movedTo ? 'moved' : 'cancelled')
    : a.tokenStatus === 'done' ? 'visited'
      : a.tokenStatus === 'skipped' ? 'skipped'
        : a.missed ? 'missed'
          : a.tokenStatus === 'ongoing' ? 'ongoing' : 'upcoming'

/** Short payment text for the collapsed row; null when payments are hidden or there's nothing to say */
const payChip = (a: PatientHistoryAppointment, status: StatusKey): { text: string; tone: string } | null => {
  if (a.paymentStatus === undefined) return null
  if (isRefunded(a)) return { text: `Refunded ${a.paymentAmount != null ? formatRupees(a.paymentAmount) : ''}`.trim(), tone: 'muted' }
  if (isPaid(a)) {
    if (status === 'cancelled' || status === 'moved') {
      if (a.refundPending) return { text: 'Refund pending', tone: 'warn' }
      const left = openCredit(a)
      if (left > 0) return { text: `Credit ${formatRupees(left)} open`, tone: 'credit' }
      // A move carried the money to the new token: nothing to say on the old one
      return status === 'moved' ? null : { text: 'Kept', tone: 'muted' }
    }
    const amt = a.paymentAmount != null ? formatRupees(a.paymentAmount) : 'Paid'
    return { text: `${amt} · ${a.paymentMethod === 'credit' ? 'Carried' : methodLabel(a.paymentMethod)}`, tone: 'paid' }
  }
  if (status === 'cancelled' || status === 'moved' || status === 'missed') return null
  if (isFreeFollowUp(a)) return { text: 'Free follow-up', tone: 'credit' }
  return { text: 'Unpaid', tone: 'warn' }
}

interface Props {
  /** The patient's UUID */
  patientId: string
  /** Opens Schedule Appointment for this patient (empty state) */
  onSchedule?: () => void
  /** Bump to reload (e.g. after booking from the empty state) */
  reloadKey?: number
  /** For the follow-up sheet title */
  patientName?: string
}

const PatientHistory: FC<Props> = ({ patientId, onSchedule, reloadKey = 0, patientName = 'Patient' }) => {
  const [followUpFrom, setFollowUpFrom] = useState<FollowUpSource | null>(null)
  const { canMark } = usePaymentPermission()
  const { isEnabled } = useFeatures()
  const paymentsOn = isEnabled('payments')
  const creditsOn = isEnabled('payments.credits')
  const followUpsOn = isEnabled('followUps')
  const [filter, setFilter] = useState<PatientHistoryFilter>('all')
  const [doctorId, setDoctorId] = useState('')
  const [summary, setSummary] = useState<PatientHistorySummary | null>(null)
  const [items, setItems] = useState<PatientHistoryAppointment[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const reqId = useRef(0)

  const load = useCallback((nextPage: number) => {
    const id = ++reqId.current
    if (nextPage === 1) { setLoading(true); setError(false) } else setLoadingMore(true)
    getPatientAppointments(patientId, { filter, doctorId: doctorId || undefined, page: nextPage, limit: PAGE_SIZE })
      .then(res => {
        if (id !== reqId.current || !res.success) return
        const { summary: s, appointments, pagination } = res.data
        setSummary(s)
        setItems(cur => (nextPage === 1 ? appointments : [...cur, ...appointments]))
        setPage(nextPage)
        setHasMore(pagination.hasNextPage)
      })
      .catch(() => { if (id === reqId.current && nextPage === 1) setError(true) })
      .finally(() => { if (id === reqId.current) { setLoading(false); setLoadingMore(false) } })
  }, [patientId, filter, doctorId])

  useEffect(() => { setOpenId(null); load(1) }, [load, reloadKey])

  // New patient → back to the defaults
  useEffect(() => { setFilter('all'); setDoctorId('') }, [patientId])

  // After a payment change, refresh only the summary (it's the same on every page)
  const refreshSummary = () => {
    getPatientAppointments(patientId, { filter, doctorId: doctorId || undefined, page: 1, limit: 1 })
      .then(res => { if (res.success) setSummary(res.data.summary) })
      .catch(() => { })
  }
  const applyPayment = (aptId: string, pay: PaymentInfo) => {
    setItems(cur => cur.map(a => (a.id === aptId ? { ...a, ...pay } : a)))
    refreshSummary()
  }

  const counts: Record<PatientHistoryFilter, number> | null = summary && {
    all: summary.totalCount,
    upcoming: summary.upcomingCount,
    past: summary.visitCount + summary.skippedCount + summary.missedCount,
    cancelled: summary.cancelledCount,
  }

  // Month headers between rows
  const rows: ({ kind: 'month'; label: string } | { kind: 'apt'; a: PatientHistoryAppointment })[] = []
  let lastMonth = ''
  for (const a of items) {
    const m = monthLabel(a.appointmentDate)
    if (m !== lastMonth) { rows.push({ kind: 'month', label: m }); lastMonth = m }
    rows.push({ kind: 'apt', a })
  }

  const neverBooked = summary && summary.totalCount === 0

  return (
    <section className="ph">
      <h3 className="apt-section-title">Appointments</h3>

      {/* Summary */}
      {summary && !neverBooked && (
        <div className="ph-summary">
          <div className="ph-stat">
            <span className="ph-stat-label">Visits</span>
            <span className="ph-stat-value">{summary.visitCount}</span>
          </div>
          <div className="ph-stat">
            <span className="ph-stat-label">Last visit</span>
            {summary.lastVisitDate
              ? <><span className="ph-stat-value">{fmt(summary.lastVisitDate, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
                {summary.lastVisitDoctor && <span className="ph-stat-sub">{summary.lastVisitDoctor.name}</span>}</>
              : <span className="ph-stat-value ph-muted">—</span>}
          </div>
          <div className="ph-stat">
            <span className="ph-stat-label">Next</span>
            {summary.nextAppointment
              ? <><span className="ph-stat-value">{shortDate(summary.nextAppointment.appointmentDate)} · Token {String(summary.nextAppointment.tokenNumber).padStart(2, '0')}</span>
                <span className="ph-stat-sub">{summary.nextAppointment.doctorName}</span></>
              : <span className="ph-stat-value ph-muted">None booked</span>}
          </div>
          {paymentsOn && summary.totalPaid !== undefined && (
            <div className="ph-stat">
              <span className="ph-stat-label">Paid</span>
              <span className="ph-stat-value">{formatRupees(summary.totalPaid)}</span>
            </div>
          )}
        </div>
      )}
      {paymentsOn && summary && ((creditsOn && (summary.openCreditTotal ?? 0) > 0) || (summary.unpaidCount ?? 0) > 0) && (
        <div className="ph-flags">
          {creditsOn && (summary.openCreditTotal ?? 0) > 0 && <span className="ph-flag ph-flag--credit">{formatRupees(summary.openCreditTotal!)} credit open</span>}
          {(summary.unpaidCount ?? 0) > 0 && <span className="ph-flag ph-flag--warn">{summary.unpaidCount} visit{summary.unpaidCount === 1 ? '' : 's'} unpaid</span>}
        </div>
      )}

      {/* Filters */}
      {!neverBooked && (summary || !loading) && (
        <div className="ph-filters">
          <div className="ph-chips" role="tablist" aria-label="Filter appointments">
            {FILTERS.map(f => (
              <button key={f.key} type="button" role="tab" aria-selected={filter === f.key}
                className={`ph-chip${filter === f.key ? ' on' : ''}`} onClick={() => setFilter(f.key)}>
                {f.label}{counts && <span className="ph-chip-count">{counts[f.key]}</span>}
              </button>
            ))}
          </div>
          {summary && summary.doctors.length > 1 && (
            <select className="ph-doctor" value={doctorId} onChange={e => setDoctorId(e.target.value)} aria-label="Doctor">
              <option value="">All doctors</option>
              {summary.doctors.map(d => <option key={d.id} value={d.id}>{d.name} ({d.count})</option>)}
            </select>
          )}
        </div>
      )}

      {/* List */}
      {loading ? (
        <div className="ph-list" aria-busy="true">
          {[0, 1, 2].map(i => (
            <div key={i} className="ph-row ph-skel">
              <div className="ph-skel-box ph-skel-date" />
              <div className="ph-skel-lines"><div className="ph-skel-box" /><div className="ph-skel-box ph-skel-short" /></div>
            </div>
          ))}
        </div>
      ) : error ? (
        <div className="ph-empty">
          <span>Couldn't load appointments.</span>
          <button type="button" className="ph-link" onClick={() => load(1)}>Try again</button>
        </div>
      ) : items.length === 0 ? (
        <div className="ph-empty">
          <span>{neverBooked ? 'No appointments at this clinic yet.' : filter === 'upcoming' ? 'No upcoming appointments.' : filter === 'cancelled' ? 'No cancelled appointments.' : 'No appointments here.'}</span>
          {onSchedule && (neverBooked || filter === 'upcoming') && (
            <button type="button" className="ph-schedule-btn" onClick={onSchedule}>+ Schedule appointment</button>
          )}
        </div>
      ) : (
        <div className="ph-list">
          {rows.map(r => {
            if (r.kind === 'month') return <div key={`m-${r.label}`} className="ph-month">{r.label}</div>
            const a = r.a
            const status = statusOf(a)
            const chip = paymentsOn ? payChip(a, status) : null
            const open = openId === a.id
            const token = String(a.tokenNumber).padStart(2, '0')
            const session = a.schedule ? `${to12h(a.schedule.startTime)} – ${to12h(a.schedule.stopTime)}` : ''
            const specialty = firstSpecialtyName(a.doctor.specialties)
            const booked = [a.creator?.name, roleLabel(a.creatorRole)].filter(Boolean).join(', ')
            const cancelledBy = [a.canceller?.name, roleLabel(a.cancellerRole)].filter(Boolean).join(', ')
            return (
              <div key={a.id} className={`ph-row ph-row--${status}${open ? ' open' : ''}`}>
                <button type="button" className="ph-row-main" aria-expanded={open} onClick={() => setOpenId(open ? null : a.id)}>
                  <div className="ph-date">
                    <span className="ph-date-day">{fmt(a.appointmentDate, { day: '2-digit' })}</span>
                    <span className="ph-date-wd">{fmt(a.appointmentDate, { weekday: 'short' })}</span>
                  </div>
                  <div className="ph-info">
                    <span className="ph-doc">{a.doctor.name}{specialty && <span className="ph-spec"> · {specialty}</span>}</span>
                    <span className="ph-meta">Token {token}{session && ` · ${session}`}</span>
                    {followUpsOn && (a.followUpOf || a.followUps?.some(f => f.tokenStatus !== 'cancelled')) && <span className="ph-fu"><FollowUpTag info={a} /></span>}
                    {(a.movedTo || a.movedFrom) && <span className="ph-fu"><MoveTag info={a} /></span>}
                  </div>
                  <div className="ph-tags">
                    <span className={`ph-status ph-status--${status}`}><span className="ph-dot" />{STATUS[status]}</span>
                    {chip && <span className={`ph-pay ph-pay--${chip.tone}`}>{chip.text}</span>}
                  </div>
                  <svg className="ph-caret" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
                </button>
                {open && (
                  <div className="ph-detail">
                    <dl className="ph-dl">
                      <div><dt>Appointment ID</dt><dd>{a.referenceId}</dd></div>
                      <div><dt>Date</dt><dd>{fmt(a.appointmentDate, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}</dd></div>
                      {session && <div><dt>Session</dt><dd>{session}</dd></div>}
                      <div><dt>Booked</dt><dd>{dateTime(a.createdAt)}{booked && <span className="ph-muted"> · {booked}</span>}</dd></div>
                      {a.movedFrom && <div><dt>Moved from</dt><dd>{moveLinkFull(a.movedFrom)}</dd></div>}
                      {a.movedTo && <div><dt>Moved to</dt><dd>{moveLinkFull(a.movedTo)}</dd></div>}
                      {(status === 'cancelled' || status === 'moved') && (
                        <div><dt>{status === 'moved' ? 'Moved' : 'Cancelled'}</dt><dd>
                          {a.cancelledAt ? dateTime(a.cancelledAt) : '—'}
                          {cancelledBy && <span className="ph-muted"> · {cancelledBy}</span>}
                          {a.cancelReason && <div className="ph-muted">{cancelReasonLabel(a.cancelReason)}</div>}
                        </dd></div>
                      )}
                      {status === 'missed' && <div><dt>Note</dt><dd className="ph-muted">Booked but not seen that day</dd></div>}
                      {a.followUpOf && (
                        <div><dt>Follow-up of</dt><dd>
                          Token {String(a.followUpOf.tokenNumber).padStart(2, '0')}, {shortDate(a.followUpOf.appointmentDate)} · {a.followUpOf.doctor.name}
                          {a.followUpNote && <div className="ph-muted">Note: {a.followUpNote}</div>}
                        </dd></div>
                      )}
                      {(a.followUps?.length ?? 0) > 0 && (
                        <div><dt>Follow-ups</dt><dd>
                          {a.followUps!.map(f => (
                            <div key={f.id} className={f.tokenStatus === 'cancelled' ? 'ph-muted' : ''}>
                              Token {String(f.tokenNumber).padStart(2, '0')}, {shortDate(f.appointmentDate)} · {f.doctor.name}{f.tokenStatus === 'cancelled' ? ' (cancelled)' : ''}
                            </div>
                          ))}
                        </dd></div>
                      )}
                    </dl>
                    {followUpsOn && (a.tokenStatus === 'done' || a.tokenStatus === 'ongoing') && a.doctor && (
                      <button type="button" className="ph-fu-btn" onClick={() => setFollowUpFrom({
                        appointmentId: a.id, tokenNumber: a.tokenNumber, appointmentDate: a.appointmentDate,
                        patientName, doctorId: a.doctor.id, doctorName: a.doctor.name,
                      })}>+ Book follow-up</button>
                    )}
                    {paymentsOn && a.paymentStatus !== undefined && (
                      <div className="ph-pay-detail">
                        <PaymentToggle
                          appointmentId={a.id}
                          payment={a}
                          canMark={canMark}
                          onChange={pay => applyPayment(a.id, pay)}
                          onError={(msg) => setToast(msg)}
                          label={`Token ${token}, ${shortDate(a.appointmentDate)}`}
                          patientId={patientId}
                          showDetail
                          cancelled={status === 'cancelled' || status === 'moved'}
                        />
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
          {hasMore && (
            <button type="button" className="ph-more" disabled={loadingMore} onClick={() => load(page + 1)}>
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          )}
        </div>
      )}

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
      {followUpFrom && (
        <FollowUpModal
          source={followUpFrom}
          onClose={() => setFollowUpFrom(null)}
          onCreated={created => {
            setFollowUpFrom(null)
            setToast(`Follow-up booked: Token ${String(created.tokenNumber).padStart(2, '0')}, ${shortDate(created.appointmentDate)} · ${created.doctor.name}${created.followUpFee === 0 ? ' (free)' : ''}`)
            load(1)
          }}
        />
      )}
    </section>
  )
}

export default PatientHistory
