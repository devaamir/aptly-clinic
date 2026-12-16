import type { FC } from 'react'
import { useEffect, useState } from 'react'
import { useAppContext } from '../context/AppContext'
import { useFeatures } from '../context/FeaturesContext'
import {
  getDoctorSchedule, confirmUnconfirmedBooking, logUnconfirmedCall, updateUnconfirmedBooking, cancelUnconfirmedBooking,
} from '../services/api'
import type {
  UnconfirmedBooking, UnconfirmedCallResult, UnconfirmedCancelReason, CreatedAppointment, DoctorSchedule,
} from '../services/types'
import {
  UNCONFIRMED_NOTE_MAX, CALL_RESULT_LABELS, CANCEL_REASON_LABELS, parseUnconfirmedError, shouldRefreshAfter, todayYmd, to12h,
} from '../utils/unconfirmed'
import './UnconfirmedPanel.css'

export type MoveBody = { doctorScheduleId?: string; appointmentDate?: string; note?: string | null }

export const CancelForm: FC<{
  initialReason: UnconfirmedCancelReason | null; busy: boolean; onBack: () => void
  onSubmit: (reason: UnconfirmedCancelReason, note: string) => void
}> = ({ initialReason, busy, onBack, onSubmit }) => {
  const [reason, setReason] = useState<UnconfirmedCancelReason | null>(initialReason)
  const [note, setNote] = useState('')
  return (
    <div className="ub-sub">
      <span className="ub-sub-label">{initialReason === 'not_coming' ? 'Patient is not coming. Cancel this booking?' : 'Why cancel?'}</span>
      <div className="ub-chips">
        {(Object.keys(CANCEL_REASON_LABELS) as UnconfirmedCancelReason[]).map(r => (
          <button key={r} type="button" className={`ub-chip${reason === r ? ' on' : ''}`} aria-pressed={reason === r} onClick={() => setReason(r)}>{CANCEL_REASON_LABELS[r]}</button>
        ))}
      </div>
      <input className="ub-input" maxLength={UNCONFIRMED_NOTE_MAX} placeholder="Note (optional)" value={note} onChange={e => setNote(e.target.value)} />
      <div className="ub-actions">
        <button className="ub-btn ub-btn--danger-solid" disabled={busy || !reason} onClick={() => reason && onSubmit(reason, note)}>{busy ? 'Cancelling…' : 'Cancel booking'}</button>
        <button className="ub-link" onClick={onBack}>Keep it</button>
      </div>
    </div>
  )
}

export const MoveForm: FC<{
  b: UnconfirmedBooking; busy: boolean; clinicId: string | undefined; onBack: () => void
  onSubmit: (body: MoveBody) => void
}> = ({ b, busy, clinicId, onBack, onSubmit }) => {
  const [date, setDate] = useState(b.appointmentDate)
  const [scheduleId, setScheduleId] = useState(b.schedule.id)
  const [note, setNote] = useState(b.note ?? '')
  const [sessions, setSessions] = useState<DoctorSchedule[] | null>(null)

  useEffect(() => {
    if (!clinicId || !b.doctor?.id) { setSessions([]); return }
    let stale = false
    setSessions(null)
    getDoctorSchedule(b.doctor.id, date, clinicId)
      .then(r => {
        if (stale) return
        const list = r.success ? r.data : []
        setSessions(list)
        // Keep the same session if it runs that day, else pick the only one
        if (!list.some(s => s.id === scheduleId)) setScheduleId(list.length === 1 ? list[0].id : '')
      })
      .catch(() => { if (!stale) setSessions([]) })
    return () => { stale = true }
  }, [date, clinicId, b.doctor?.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const body: MoveBody = {}
  if (date !== b.appointmentDate) body.appointmentDate = date
  if (scheduleId && (scheduleId !== b.schedule.id || date !== b.appointmentDate)) body.doctorScheduleId = scheduleId
  const trimmed = note.trim()
  if (trimmed !== (b.note ?? '')) body.note = trimmed || null
  const changed = Object.keys(body).length > 0
  const moving = 'appointmentDate' in body || 'doctorScheduleId' in body

  return (
    <div className="ub-sub">
      <div className="ub-move-grid">
        <label className="ub-field">
          <span>Date</span>
          <input type="date" className="ub-input" value={date} min={todayYmd()} onChange={e => e.target.value && setDate(e.target.value)} />
        </label>
        <label className="ub-field">
          <span>Session{b.doctor?.name ? ` · ${b.doctor.name}` : ''}</span>
          <select className="ub-input" value={scheduleId} disabled={!sessions} onChange={e => setScheduleId(e.target.value)}>
            {!sessions ? <option value="">Loading…</option>
              : sessions.length === 0 ? <option value="">No session this day</option>
              : <>
                  {!sessions.some(s => s.id === scheduleId) && <option value="">Select</option>}
                  {sessions.map(s => <option key={s.id} value={s.id}>{to12h(s.startTime)} – {to12h(s.stopTime)}{s.remainingTokenCount === 0 ? ' (full)' : ''}</option>)}
                </>}
          </select>
        </label>
      </div>
      <input className="ub-input" maxLength={UNCONFIRMED_NOTE_MAX} placeholder="Note (optional), e.g. will call after 10am" value={note} onChange={e => setNote(e.target.value)} />
      {moving && <span className="ub-hint">Moving resets the call history.</span>}
      <div className="ub-actions">
        <button className="ub-btn ub-btn--primary" disabled={busy || !changed || (moving && !scheduleId)} onClick={() => onSubmit(body)}>{busy ? 'Saving…' : moving ? 'Move' : 'Save'}</button>
        <button className="ub-link" onClick={onBack}>Back</button>
      </div>
    </div>
  )
}

type Mode = { kind: 'call' } | { kind: 'cancel'; reason: UnconfirmedCancelReason | null } | { kind: 'move' } | null

interface UnconfirmedActionsProps {
  booking: UnconfirmedBooking
  /** Free tokens in the session that day; 0 disables Confirm */
  freeTokens?: number | null
  /** Call, move or cancel saved (refetch the list) */
  onChanged: (message: string) => void
  /** A token was given */
  onConfirmed: (appointment: CreatedAppointment) => void
  /** What's on screen is out of date (confirmed or cancelled elsewhere, expired…) */
  onStale: (message: string) => void
}

/** Confirm / Log call / Move / Cancel for one unconfirmed booking (Appointments detail panel) */
const UnconfirmedActions: FC<UnconfirmedActionsProps> = ({ booking: b, freeTokens, onChanged, onConfirmed, onStale }) => {
  const { activeContext } = useAppContext()
  const { refresh: refreshFeatures } = useFeatures()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>(null)

  const full = freeTokens === 0
  const confirmBlocked = full || b.sessionUnavailable

  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null)
    try {
      await fn()
    } catch (err) {
      const e = parseUnconfirmedError(err)
      if (e.code === 'FEATURE_DISABLED') { refreshFeatures(); onStale(e.message); return }
      let message = e.message
      if (e.code === 'ALREADY_CONFIRMED' && e.appointment) message = `Already confirmed: token ${e.appointment.tokenNumber}`
      if (e.code === 'ALREADY_HAS_TOKEN' && e.tokenNumber) message = `${message} (token ${e.tokenNumber})`
      if (shouldRefreshAfter(e.code)) { onStale(message); return }
      setError(message)
    } finally { setBusy(false) }
  }

  const confirm = () => run(async () => {
    const res = await confirmUnconfirmedBooking(b.id)
    if (res.success) onConfirmed(res.data.appointment)
  })
  const logCall = (result: UnconfirmedCallResult) => run(async () => {
    const res = await logUnconfirmedCall(b.id, result)
    if (!res.success) return
    if (result === 'not_coming') setMode({ kind: 'cancel', reason: 'not_coming' })
    else { setMode(null); onChanged(`Call logged: ${CALL_RESULT_LABELS[result]}`) }
  })
  const cancel = (reason: UnconfirmedCancelReason, note: string) => run(async () => {
    const res = await cancelUnconfirmedBooking(b.id, reason, note.trim() || undefined)
    if (res.success) { setMode(null); onChanged(`${b.patient.name}'s booking cancelled`) }
  })
  const move = (body: MoveBody) => run(async () => {
    const res = await updateUnconfirmedBooking(b.id, body)
    if (res.success) { setMode(null); onChanged(('appointmentDate' in body || 'doctorScheduleId' in body) ? 'Booking moved' : 'Saved') }
  })

  return (
    <div className="ub-detail-actions">
      {b.sessionUnavailable && (
        <div className="ub-warn">
          {b.reason === 'leave' ? 'Doctor is on leave this day.' : 'This session was removed for this day.'} Call the patient and move or cancel the booking.
        </div>
      )}
      {error && <div className="ub-error">{error}</div>}

      {!mode && (
        <>
          <button className="ip-btn ip-submit" style={{ width: '100%' }} disabled={busy || confirmBlocked} onClick={confirm}
            title={b.sessionUnavailable ? 'Session not available' : full ? 'No free tokens left in this session' : undefined}>
            {busy ? 'Working…' : 'Confirm & give token'}
          </button>
          {full && !b.sessionUnavailable && <div className="ub-hint">No free tokens left in this session. Confirm becomes possible again if a token is cancelled.</div>}
          <div className="ub-detail-row">
            <button className="ub-btn" disabled={busy} onClick={() => setMode({ kind: 'call' })}>Log call</button>
            <button className="ub-btn" disabled={busy} onClick={() => setMode({ kind: 'move' })}>Move / edit</button>
            <button className="ub-btn ub-btn--danger" disabled={busy} onClick={() => setMode({ kind: 'cancel', reason: null })}>Cancel booking</button>
          </div>
        </>
      )}

      {mode?.kind === 'call' && (
        <div className="ub-sub">
          <span className="ub-sub-label">How did the call go?</span>
          <div className="ub-actions">
            {(Object.keys(CALL_RESULT_LABELS) as UnconfirmedCallResult[]).map(r => (
              <button key={r} className="ub-btn" disabled={busy} onClick={() => logCall(r)}>{CALL_RESULT_LABELS[r]}</button>
            ))}
            <button className="ub-link" onClick={() => setMode(null)}>Back</button>
          </div>
        </div>
      )}
      {mode?.kind === 'cancel' && <CancelForm initialReason={mode.reason} busy={busy} onBack={() => setMode(null)} onSubmit={cancel} />}
      {mode?.kind === 'move' && <MoveForm b={b} busy={busy} clinicId={activeContext?.medicalCenter?.id} onBack={() => setMode(null)} onSubmit={move} />}
    </div>
  )
}

export default UnconfirmedActions
