import type { FC } from 'react'
import { useEffect, useRef, useState } from 'react'
import Modal from './Modal'
import { createFollowUp, getDoctorSchedule, getDoctors, getFollowUpQuote } from '../services/api'
import type { AppointmentDoctor, CreatedAppointment, DoctorSchedule, FollowUpQuote } from '../services/types'
import { useAppContext } from '../context/AppContext'
import { useFeeEditPermission } from '../hooks/useFeeEditPermission'
import { apiErrorCode, formatRupees } from '../utils/payment'
import './InstantPauseModal.css'
import './FollowUpModal.css'
import { bookableDoctors } from '../utils/doctor'

/** The done / ongoing token the follow-up is booked from */
export interface FollowUpSource {
  appointmentId: string
  tokenNumber: number | string
  /** YYYY-MM-DD */
  appointmentDate: string
  patientName: string
  doctorId: string
  doctorName: string
}

interface Props {
  source: FollowUpSource
  onClose: () => void
  onCreated: (created: CreatedAppointment) => void
}

const NOTE_MAX = 200
/** The server's own message (booking errors are the same as a normal booking) */
const errMsg = (err: unknown, fallback: string) => {
  const d = (err as { response?: { data?: { message?: string; errors?: { message: string }[] } } })?.response?.data
  return d?.message ?? d?.errors?.map(e => e.message).join('. ') ?? fallback
}
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const addDays = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}
const addMonths = (d: string, n: number) => {
  const x = new Date(`${d}T00:00:00Z`)
  x.setUTCMonth(x.getUTCMonth() + n)
  return x.toISOString().slice(0, 10)
}
const dayLabel = (d: string, o: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', ...o })
const to12h = (t: string) => {
  const [h, m] = t.slice(0, 5).split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

// Quick picks count from today (the visit is today or earlier)
const PICKS: { key: string; label: string; date: () => string }[] = [
  { key: '3d', label: '3 days', date: () => addDays(todayIST(), 3) },
  { key: '1w', label: '1 week', date: () => addDays(todayIST(), 7) },
  { key: '2w', label: '2 weeks', date: () => addDays(todayIST(), 14) },
  { key: '1m', label: '1 month', date: () => addMonths(todayIST(), 1) },
]

const FollowUpModal: FC<Props> = ({ source, onClose, onCreated }) => {
  const { activeContext } = useAppContext()
  const clinicId = activeContext?.medicalCenter?.id
  // Follow-up fee override: same rule as any fee edit (switch payments.editFee + the person allowed)
  const { canEditFee, refresh: refreshFeeEdit } = useFeeEditPermission()

  const [pick, setPick] = useState<string>('1w')
  const [date, setDate] = useState(() => PICKS[1].date())
  const [doctorId, setDoctorId] = useState(source.doctorId)
  const [doctors, setDoctors] = useState<AppointmentDoctor[]>([])
  const [sessions, setSessions] = useState<DoctorSchedule[]>([])
  const [sessionsLoading, setSessionsLoading] = useState(false)
  const [sessionId, setSessionId] = useState<string | null>(null)
  const [note, setNote] = useState('')

  const [quote, setQuote] = useState<FollowUpQuote | null>(null)
  const [quoteError, setQuoteError] = useState<string | null>(null)
  const [editFee, setEditFee] = useState(false)
  const [feeInput, setFeeInput] = useState('')
  const [feeReason, setFeeReason] = useState('')

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dateRef = useRef<HTMLInputElement>(null)

  // Doctors at this clinic (a failed list just leaves the source doctor)
  useEffect(() => {
    if (!clinicId) return
    getDoctors(clinicId).then(r => { if (r.success) setDoctors(bookableDoctors(r.data)) }).catch(() => { })
  }, [clinicId])

  // Sessions for the picked doctor and day
  useEffect(() => {
    if (!clinicId || !doctorId || !date) return
    let stale = false
    setSessionsLoading(true)
    setSessionId(null)
    getDoctorSchedule(doctorId, date, clinicId)
      .then(r => {
        if (stale || !r.success) return
        setSessions(r.data)
        if (r.data.length === 1) setSessionId(r.data[0].id)
      })
      .catch(() => { if (!stale) setSessions([]) })
      .finally(() => { if (!stale) setSessionsLoading(false) })
    return () => { stale = true }
  }, [clinicId, doctorId, date])

  // What it will cost (the server decides: rule, full fee, and why)
  useEffect(() => {
    if (!date) return
    let stale = false
    setQuoteError(null)
    getFollowUpQuote(source.appointmentId, date, doctorId !== source.doctorId ? doctorId : undefined)
      .then(r => { if (!stale && r.success) setQuote(r.data) })
      .catch(err => { if (!stale) { setQuote(null); setQuoteError(errMsg(err, "Couldn't work out the fee. Check your connection.")) } })
    return () => { stale = true }
  }, [source.appointmentId, source.doctorId, doctorId, date])

  const doctorName = doctors.find(d => d.id === doctorId)?.name ?? (doctorId === source.doctorId ? source.doctorName : 'Doctor')
  const otherDoctor = doctorId !== source.doctorId
  const pickedSession = sessions.find(s => s.id === sessionId)
  const full = !!pickedSession && pickedSession.remainingTokenCount === 0

  const feeValue = feeInput.trim() === '' ? null : Number(feeInput)
  const feeInvalid = editFee && (feeValue == null || !Number.isInteger(feeValue) || feeValue < 0 || feeValue > 100000)
  const canSubmit = !!sessionId && !!date && !saving && !feeInvalid && !quoteError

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
      const res = await createFollowUp(source.appointmentId, {
        appointmentDate: date,
        doctorScheduleId: sessionId,
        ...(otherDoctor ? { doctorId } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
        ...(editFee && feeValue != null ? { fee: feeValue, ...(feeReason.trim() ? { feeOverrideReason: feeReason.trim() } : {}) } : {}),
      })
      if (res.success) onCreated(res.data)
    } catch (err) {
      setError(errMsg(err, "Couldn't book the follow-up. Check your connection and try again."))
      if (apiErrorCode(err) === 'FEE_EDIT_NOT_ALLOWED') { setEditFee(false); refreshFeeEdit() }
    } finally {
      setSaving(false)
    }
  }

  const feeText = quote
    ? quote.fee == null ? 'No fee set for this doctor' : quote.fee === 0 ? 'Free' : formatRupees(quote.fee)
    : '…'

  return (
    <Modal onClose={onClose} autoSize>
      <div className="fu">
        <div className="fu-head">
          <div>
            <h2 className="fu-title">Book follow-up</h2>
            <p className="fu-sub">
              {source.patientName} · follow-up of Token {String(source.tokenNumber).padStart(2, '0')}, {dayLabel(source.appointmentDate, { day: 'numeric', month: 'short' })} · {source.doctorName}
            </p>
          </div>
          <button type="button" className="fu-close" onClick={onClose} aria-label="Close">✕</button>
        </div>

        <div className="fu-body modal-body-scroll">
          {/* When */}
          <section>
            <span className="fu-label">Come back in</span>
            <div className="fu-chips" role="radiogroup" aria-label="Follow-up date">
              {PICKS.map(p => (
                <button key={p.key} type="button" role="radio" aria-checked={pick === p.key}
                  className={`fu-chip${pick === p.key ? ' on' : ''}`} onClick={() => choosePick(p.key)}>{p.label}</button>
              ))}
              <label className={`fu-chip fu-chip-date${pick === 'custom' ? ' on' : ''}`}>
                {pick === 'custom' ? dayLabel(date) : 'Pick date'}
                <input ref={dateRef} type="date" min={addDays(todayIST(), 1)} value={date}
                  onClick={() => setPick('custom')}
                  onChange={e => { if (e.target.value) { setPick('custom'); setDate(e.target.value) } }} />
              </label>
            </div>
            <div className="fu-date-line">{dayLabel(date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
          </section>

          {/* Doctor */}
          <section>
            <label className="fu-label" htmlFor="fu-doctor">Doctor</label>
            <select id="fu-doctor" className="fu-select" value={doctorId} onChange={e => setDoctorId(e.target.value)}>
              {!doctors.some(d => d.id === source.doctorId) && <option value={source.doctorId}>{source.doctorName}</option>}
              {doctors.map(d => <option key={d.id} value={d.id}>{d.name}{d.id === source.doctorId ? ' (same doctor)' : ''}</option>)}
            </select>
            {otherDoctor && <div className="fu-hint">Still linked to the {dayLabel(source.appointmentDate, { day: 'numeric', month: 'short' })} visit with {source.doctorName}.</div>}
          </section>

          {/* Session */}
          <section>
            <span className="fu-label">Session</span>
            {sessionsLoading ? <div className="fu-muted">Loading sessions…</div>
              : sessions.length === 0 ? <div className="fu-warn">{doctorName} has no session on {dayLabel(date)}. Pick another day.</div>
                : (
                  <div className="fu-sessions" role="radiogroup" aria-label="Session">
                    {sessions.map(s => (
                      <button key={s.id} type="button" role="radio" aria-checked={sessionId === s.id}
                        className={`fu-session${sessionId === s.id ? ' on' : ''}`} onClick={() => setSessionId(s.id)}>
                        <span>{to12h(s.startTime)} – {to12h(s.stopTime)}</span>
                        <span className={`fu-left${s.remainingTokenCount === 0 ? ' none' : ''}`}>{s.remainingTokenCount === 0 ? 'Full' : `${s.remainingTokenCount} left`}</span>
                      </button>
                    ))}
                  </div>
                )}
            {full && <div className="fu-warn">This session has no tokens left.</div>}
          </section>

          {/* Fee */}
          <section className={`fu-fee${quote?.fee === 0 && !editFee ? ' free' : ''}`}>
            <div className="fu-fee-row">
              <div>
                <span className="fu-fee-amt">{editFee ? (feeValue != null && !feeInvalid ? (feeValue === 0 ? 'Free' : formatRupees(feeValue)) : '—') : feeText}</span>
                {quote && !editFee && quote.fullFee != null && quote.fee !== quote.fullFee && (
                  <span className="fu-fee-was">{formatRupees(quote.fullFee)}</span>
                )}
              </div>
              {canEditFee && quote && (
                <button type="button" className="fu-link" onClick={() => {
                  setEditFee(e => !e)
                  setFeeInput(String(quote.fee ?? ''))
                }}>{editFee ? 'Use the rule' : 'Edit fee'}</button>
              )}
            </div>
            {quoteError ? <div className="fu-warn">{quoteError}</div>
              : !editFee ? <div className="fu-fee-label">{quote?.label ?? 'Checking the fee…'}</div>
                : (
                  <div className="fu-fee-edit">
                    <label>Fee (₹)
                      <input type="number" inputMode="numeric" min={0} step={1} value={feeInput} onChange={e => setFeeInput(e.target.value)} aria-invalid={feeInvalid} />
                    </label>
                    <label>Reason <span className="fu-opt">(optional)</span>
                      <input type="text" maxLength={100} value={feeReason} placeholder="e.g. Senior citizen" onChange={e => setFeeReason(e.target.value)} />
                    </label>
                    {feeInvalid && <div className="fu-warn">Enter a whole amount (0 for free).</div>}
                  </div>
                )}
          </section>

          {/* Note */}
          <section>
            <label className="fu-label" htmlFor="fu-note">Note for the visit <span className="fu-opt">(optional)</span></label>
            <textarea id="fu-note" className="fu-note" rows={2} maxLength={NOTE_MAX} value={note}
              placeholder="e.g. Bring blood report, check BP" onChange={e => setNote(e.target.value)} />
          </section>

          {error && <div className="fu-error" role="alert">{error}</div>}
        </div>

        <div className="ip-actions fu-actions">
          <button type="button" className="ip-btn ip-cancel" onClick={onClose} disabled={saving}>Cancel</button>
          <button type="button" className="ip-btn ip-submit" onClick={submit} disabled={!canSubmit}>
            {saving ? 'Booking…' : 'Book follow-up'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export default FollowUpModal
