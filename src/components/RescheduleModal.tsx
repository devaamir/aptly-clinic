import type { FC } from 'react'
import { useEffect, useRef, useState } from 'react'
import Modal from './Modal'
import { getDoctorSchedule, getDoctors, rescheduleAppointment } from '../services/api'
import type { AppointmentDoctor, DoctorSchedule, PaymentInfo, RescheduleRequest, RescheduleResult } from '../services/types'
import { useAppContext } from '../context/AppContext'
import { useFeatures } from '../context/FeaturesContext'
import { isPaid, methodLabel, paidAmountLabel } from '../utils/payment'
import { parseMoveError } from '../utils/move'
import './InstantPauseModal.css'
import './FollowUpModal.css'
import { bookableDoctors } from '../utils/doctor'

/** The waiting / skipped token being moved */
export interface MoveSource {
  appointmentId: string
  tokenNumber: number | string
  /** YYYY-MM-DD */
  appointmentDate: string
  /** The token's session, to block moving it to the same session and day */
  scheduleId?: string
  patientName: string
  doctorId: string
  doctorName: string
  /** Only to say what happens to the money */
  payment?: PaymentInfo
}

interface Props {
  source: MoveSource
  onClose: () => void
  onMoved: (result: RescheduleResult) => void
  /** The token changed meanwhile (already moved, consulted, gone): close and reload with this message */
  onStale: (message: string) => void
}

type Reason = RescheduleRequest['reason']
const REASONS: { key: Reason; label: string }[] = [
  { key: 'patient_request', label: 'Patient asked' },
  { key: 'doctor_leave', label: 'Doctor on leave' },
  { key: 'clinic_other', label: "Clinic's side" },
]
const NOTE_MAX = 200
const STALE_CODES = new Set(['ALREADY_MOVED', 'CANT_MOVE', 'NOT_FOUND'])

const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
const dayLabel = (d: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o })
const to12h = (t: string) => {
  const [h, m] = t.slice(0, 5).split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}
const pad = (n: number | string) => String(n).padStart(2, '0')

const PICKS: { key: string; label: string; date: () => string }[] = [
  { key: 'today', label: 'Today', date: () => todayIST() },
  { key: '1d', label: 'Tomorrow', date: () => addDays(todayIST(), 1) },
  { key: '2d', label: 'In 2 days', date: () => addDays(todayIST(), 2) },
  { key: '1w', label: 'In a week', date: () => addDays(todayIST(), 7) },
]

const RescheduleModal: FC<Props> = ({ source, onClose, onMoved, onStale }) => {
  const { activeContext } = useAppContext()
  const clinicId = activeContext?.medicalCenter?.id
  const { refresh: refreshFeatures } = useFeatures()

  const [pick, setPick] = useState('1d')
  const [date, setDate] = useState(() => addDays(todayIST(), 1))
  const [doctorId, setDoctorId] = useState(source.doctorId)
  const [doctors, setDoctors] = useState<AppointmentDoctor[]>([])
  const [sessions, setSessions] = useState<DoctorSchedule[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [reason, setReason] = useState<Reason>('patient_request')
  const [note, setNote] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dateRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!clinicId) return
    getDoctors(clinicId).then(r => { if (r.success) setDoctors(bookableDoctors(r.data)) }).catch(() => { })
  }, [clinicId])

  // Sessions for the picked doctor and day; the token's own session that day can't be picked
  useEffect(() => {
    if (!clinicId || !doctorId || !date) return
    let stale = false
    setSessionsLoading(true)
    setSessionId(null)
    getDoctorSchedule(doctorId, date, clinicId)
      .then(r => {
        if (stale || !r.success) return
        setSessions(r.data)
        const open = r.data.filter(s => !(s.id === source.scheduleId && date === source.appointmentDate))
        if (open.length === 1) setSessionId(open[0].id)
      })
      .catch(() => { if (!stale) setSessions([]) })
      .finally(() => { if (!stale) setSessionsLoading(false) })
    return () => { stale = true }
  }, [clinicId, doctorId, date, source.scheduleId, source.appointmentDate])

  const doctorName = doctors.find(d => d.id === doctorId)?.name ?? (doctorId === source.doctorId ? source.doctorName : 'Doctor')
  const isSame = (s: DoctorSchedule) => s.id === source.scheduleId && date === source.appointmentDate
  const picked = sessions.find(s => s.id === sessionId)
  const canSubmit = !!sessionId && !!picked && !isSame(picked) && !saving
  const paid = !!source.payment && isPaid(source.payment)

  const choosePick = (key: string) => {
    setPick(key)
    const p = PICKS.find(x => x.key === key)
    if (p) setDate(p.date())
    else requestAnimationFrame(() => dateRef.current?.showPicker?.())
  }

  const submit = async () => {
    if (!canSubmit || !sessionId) return
    setSaving(true)
    setError(null)
    try {
      const res = await rescheduleAppointment(source.appointmentId, {
        doctorScheduleId: sessionId,
        appointmentDate: date,
        reason,
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      if (res.success) onMoved(res.data)
    } catch (err) {
      const e = parseMoveError(err)
      // Switched off for the clinic since the page loaded: show the server's message and hide Move
      if (e.code === 'FEATURE_DISABLED') { refreshFeatures(); onStale(e.message) }
      else if (e.code && STALE_CODES.has(e.code)) onStale(e.message)
      else setError(e.message)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal onClose={saving ? () => { } : onClose} autoSize>
      <div className="fu">
        <div className="fu-head">
          <div>
            <h2 className="fu-title">Move token</h2>
            <p className="fu-sub">
              {source.patientName} · Token {pad(source.tokenNumber)}, {dayLabel(source.appointmentDate, { day: 'numeric', month: 'short' })} · {source.doctorName}
            </p>
          </div>
          <button type="button" className="fu-close" onClick={onClose} disabled={saving} aria-label="Close">✕</button>
        </div>

        <div className="fu-body modal-body-scroll">
          <section>
            <span className="fu-label">Move to</span>
            <div className="fu-chips" role="radiogroup" aria-label="New date">
              {PICKS.map(p => (
                <button key={p.key} type="button" role="radio" aria-checked={pick === p.key}
                  className={`fu-chip${pick === p.key ? ' on' : ''}`} onClick={() => choosePick(p.key)}>{p.label}</button>
              ))}
              <label className={`fu-chip fu-chip-date${pick === 'custom' ? ' on' : ''}`}>
                {pick === 'custom' ? dayLabel(date) : 'Pick date'}
                <input ref={dateRef} type="date" min={todayIST()} value={date}
                  onClick={() => setPick('custom')}
                  onChange={e => { if (e.target.value) { setPick('custom'); setDate(e.target.value) } }} />
              </label>
            </div>
            <div className="fu-date-line">{dayLabel(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
          </section>

          <section>
            <label className="fu-label" htmlFor="mv-doctor">Doctor</label>
            <select id="mv-doctor" className="fu-select" value={doctorId} onChange={e => setDoctorId(e.target.value)}>
              {!doctors.some(d => d.id === source.doctorId) && <option value={source.doctorId}>{source.doctorName}</option>}
              {doctors.map(d => <option key={d.id} value={d.id}>{d.name}{d.id === source.doctorId ? ' (same doctor)' : ''}</option>)}
            </select>
          </section>

          <section>
            <span className="fu-label">Session</span>
            {sessionsLoading ? <div className="fu-muted">Loading sessions…</div>
              : sessions.length === 0 ? <div className="fu-warn">{doctorName} has no session on {dayLabel(date)}. Pick another day.</div>
                : (
                  <div className="fu-sessions" role="radiogroup" aria-label="Session">
                    {sessions.map(s => {
                      const same = isSame(s)
                      return (
                        <button key={s.id} type="button" role="radio" aria-checked={sessionId === s.id} disabled={same}
                          className={`fu-session${sessionId === s.id ? ' on' : ''}`} style={same ? { opacity: 0.5, cursor: 'not-allowed' } : undefined}
                          onClick={() => setSessionId(s.id)}>
                          <span>{to12h(s.startTime)} – {to12h(s.stopTime)}</span>
                          <span className={`fu-left${s.remainingTokenCount === 0 && !same ? ' none' : ''}`}>
                            {same ? 'Current session' : s.remainingTokenCount === 0 ? 'Full' : `${s.remainingTokenCount} left`}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
            {picked && picked.remainingTokenCount === 0 && <div className="fu-hint">This session is full. The patient still gets the next token.</div>}
            <div className="fu-hint">The patient gets the next free token in this session.</div>
          </section>

          <section>
            <span className="fu-label">Why</span>
            <div className="fu-chips" role="radiogroup" aria-label="Reason">
              {REASONS.map(r => (
                <button key={r.key} type="button" role="radio" aria-checked={reason === r.key}
                  className={`fu-chip${reason === r.key ? ' on' : ''}`} onClick={() => setReason(r.key)}>{r.label}</button>
              ))}
            </div>
          </section>

          {paid && (
            <section className="fu-fee">
              <div className="fu-fee-label" style={{ marginTop: 0, color: '#344054' }}>
                <strong>{[paidAmountLabel(source.payment!), methodLabel(source.payment!.paymentMethod)].filter(Boolean).join(' · ')} paid</strong> moves to the new token.
                No refund needed. If the new fee is higher, collect the rest from Mark paid.
              </div>
            </section>
          )}

          <section>
            <label className="fu-label" htmlFor="mv-note">Note <span className="fu-opt">(optional)</span></label>
            <textarea id="mv-note" className="fu-note" rows={2} maxLength={NOTE_MAX} value={note}
              placeholder="e.g. Patient travelling" onChange={e => setNote(e.target.value)} />
          </section>

          {error && <div className="fu-error" role="alert">{error}</div>}
        </div>

        <div className="ip-actions fu-actions">
          <button type="button" className="ip-btn ip-cancel" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="ip-btn ip-submit" onClick={submit} disabled={!canSubmit}>
            {saving ? 'Moving…' : picked ? `Move to ${dayLabel(date, { day: 'numeric', month: 'short' })}` : 'Move token'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export default RescheduleModal
