import type { FC } from 'react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import SlidePanel from './SlidePanel'
import { useAppContext } from '../context/AppContext'
import { useFeatures } from '../context/FeaturesContext'
import { usePrintSettings } from '../hooks/usePrintSettings'
import { printPrescription, opSheetFromAppointment } from '../utils/prescriptionPrint'
import {
  getUnconfirmedBookings, getDoctorSchedule, confirmUnconfirmedBooking, logUnconfirmedCall,
  updateUnconfirmedBooking, cancelUnconfirmedBooking,
} from '../services/api'
import type {
  UnconfirmedBooking, UnconfirmedStatus, UnconfirmedCallResult, UnconfirmedCancelReason, CreatedAppointment, DoctorSchedule,
} from '../services/types'
import {
  CALL_RESULT_LABELS, CANCEL_REASON_LABELS, parseUnconfirmedError, shouldRefreshAfter,
  sessionLabel, dayLabel, todayYmd, addDays, timeAgo,
} from '../utils/unconfirmed'
import { CancelForm, MoveForm } from './UnconfirmedActions'
import './UnconfirmedPanel.css'

interface UnconfirmedPanelProps {
  onClose: () => void
  /** Day to open on (YYYY-MM-DD). Defaults to today */
  initialDate?: string
  /** Only this session (Queue page). The date is then fixed to initialDate */
  doctorScheduleId?: string
  /** Only this doctor */
  doctorId?: string
  title?: string
  /** A token was created: refresh the queue / list */
  onConfirmed?: (appointment: CreatedAppointment) => void
  /** Anything changed (counts may differ) */
  onChanged?: () => void
}

type Filter = 'open' | 'done' | 'all'
const FILTER_STATUSES: Record<Filter, UnconfirmedStatus[]> = {
  open: ['open'],
  done: ['confirmed', 'cancelled', 'expired'],
  all: ['open', 'confirmed', 'cancelled', 'expired'],
}

type RowMode = { kind: 'call' } | { kind: 'cancel'; reason: UnconfirmedCancelReason | null } | { kind: 'move' } | null

const UnconfirmedPanel: FC<UnconfirmedPanelProps> = ({
  onClose, initialDate, doctorScheduleId, doctorId, title = 'Not confirmed bookings', onConfirmed, onChanged,
}) => {
  const { activeContext } = useAppContext()
  const clinicId = activeContext?.medicalCenter?.id
  const { isEnabled, refresh: refreshFeatures } = useFeatures()
  const { settings: printSettings } = usePrintSettings()
  const sessionLocked = !!doctorScheduleId

  const [date, setDate] = useState(initialDate ?? todayYmd())
  const [filter, setFilter] = useState<Filter>('open')
  const [items, setItems] = useState<UnconfirmedBooking[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  // Free tokens per session for this date (from the doctor's schedule)
  const [freeMap, setFreeMap] = useState<Record<string, number | undefined>>({})
  const [busyId, setBusyId] = useState<string | null>(null)
  const [rowError, setRowError] = useState<{ id: string; message: string } | null>(null)
  const [mode, setMode] = useState<{ id: string; m: RowMode } | null>(null)
  const [success, setSuccess] = useState<{ text: string; appointment?: CreatedAppointment } | null>(null)
  const [reloadKey, setReloadKey] = useState(0)
  const reload = useCallback(() => setReloadKey(k => k + 1), [])

  useEffect(() => {
    let stale = false
    setLoading(true); setLoadError(null)
    getUnconfirmedBookings({ date, doctorScheduleId, doctorId, status: FILTER_STATUSES[filter] })
      .then(res => { if (!stale && res.success) setItems(res.data) })
      .catch(err => {
        if (stale) return
        const e = parseUnconfirmedError(err)
        if (e.code === 'FEATURE_DISABLED') { refreshFeatures(); onClose(); return }
        setLoadError(e.message)
      })
      .finally(() => { if (!stale) setLoading(false) })
    return () => { stale = true }
  }, [date, filter, doctorScheduleId, doctorId, reloadKey]) // eslint-disable-line react-hooks/exhaustive-deps

  // Free tokens: one schedule call per doctor in the list
  const doctorIds = useMemo(() => [...new Set(items.filter(i => i.status === 'open').map(i => i.doctor.id))].join(','), [items])
  useEffect(() => {
    if (!doctorIds || !clinicId) { setFreeMap({}); return }
    let stale = false
    Promise.all(doctorIds.split(',').map(id => getDoctorSchedule(id, date, clinicId).then(r => (r.success ? r.data : [])).catch(() => [] as DoctorSchedule[])))
      .then(lists => {
        if (stale) return
        const map: Record<string, number | undefined> = {}
        lists.flat().forEach(s => { map[s.id] = s.remainingTokenCount })
        setFreeMap(map)
      })
    return () => { stale = true }
  }, [doctorIds, date, clinicId, reloadKey])

  const groups = useMemo(() => {
    const m = new Map<string, UnconfirmedBooking[]>()
    items.forEach(i => { const k = i.schedule.id; m.set(k, [...(m.get(k) ?? []), i]) })
    return [...m.entries()].map(([scheduleId, list]) => ({ scheduleId, list, head: list[0] }))
      .sort((a, b) => a.head.doctor.name.localeCompare(b.head.doctor.name) || a.head.schedule.startTime.localeCompare(b.head.schedule.startTime))
  }, [items])

  const replace = (b: UnconfirmedBooking) => setItems(prev =>
    filter === 'open' && b.status !== 'open' ? prev.filter(i => i.id !== b.id) : prev.map(i => (i.id === b.id ? b : i)))

  const run = async (id: string, fn: () => Promise<void>) => {
    setBusyId(id); setRowError(null); setSuccess(null)
    try {
      await fn()
    } catch (err) {
      const e = parseUnconfirmedError(err)
      if (e.code === 'FEATURE_DISABLED') { refreshFeatures(); onClose(); return }
      let message = e.message
      if (e.code === 'ALREADY_CONFIRMED' && e.appointment) message = `Already confirmed: token ${e.appointment.tokenNumber}`
      if (e.code === 'ALREADY_HAS_TOKEN' && e.tokenNumber) message = `${message} (token ${e.tokenNumber})`
      setRowError({ id, message })
      if (shouldRefreshAfter(e.code) || e.code === 'SESSION_FULL') { reload(); onChanged?.() }
    } finally { setBusyId(null) }
  }

  const confirm = (b: UnconfirmedBooking) => run(b.id, async () => {
    const res = await confirmUnconfirmedBooking(b.id)
    if (!res.success) return
    replace(res.data.unconfirmedBooking)
    setFreeMap(prev => ({ ...prev, [b.schedule.id]: prev[b.schedule.id] !== undefined ? Math.max(0, prev[b.schedule.id]! - 1) : undefined }))
    setMode(null)
    setSuccess({ text: `Token ${String(res.data.appointment.tokenNumber).padStart(2, '0')} given to ${b.patient.name}`, appointment: res.data.appointment })
    onConfirmed?.(res.data.appointment)
    onChanged?.()
  })

  const logCall = (b: UnconfirmedBooking, result: UnconfirmedCallResult) => run(b.id, async () => {
    const res = await logUnconfirmedCall(b.id, result)
    if (!res.success) return
    replace(res.data)
    // "Not coming" doesn't cancel by itself: offer it
    setMode(result === 'not_coming' ? { id: b.id, m: { kind: 'cancel', reason: 'not_coming' } } : null)
  })

  const cancel = (b: UnconfirmedBooking, reason: UnconfirmedCancelReason, note: string) => run(b.id, async () => {
    const res = await cancelUnconfirmedBooking(b.id, reason, note.trim() || undefined)
    if (!res.success) return
    replace(res.data)
    setMode(null)
    setSuccess({ text: `${b.patient.name}'s booking cancelled` })
    onChanged?.()
  })

  const move = (b: UnconfirmedBooking, body: { doctorScheduleId?: string; appointmentDate?: string; note?: string | null }) => run(b.id, async () => {
    const res = await updateUnconfirmedBooking(b.id, body)
    if (!res.success) return
    const moved = res.data.appointmentDate !== date || (sessionLocked && res.data.schedule.id !== doctorScheduleId)
    if (moved) setItems(prev => prev.filter(i => i.id !== b.id))
    else replace(res.data)
    setMode(null)
    setSuccess({ text: moved ? `Moved to ${dayLabel(res.data.appointmentDate)} · ${sessionLabel(res.data)}` : 'Saved' })
    onChanged?.()
  })

  const openCount = items.filter(i => i.status === 'open').length

  return (
    <SlidePanel title={title} onClose={onClose}>
      <div className="ub">
        <p className="ub-intro">
          Patients who said "I'll call on the day". They have no token yet and don't use the token limit. Confirm when they call (or you call them) to give the next token.
        </p>

        <div className="ub-bar">
          {!sessionLocked ? (
            <div className="ub-date">
              <button className="ub-arrow" aria-label="Previous day" disabled={date <= todayYmd()} onClick={() => setDate(d => addDays(d, -1))}>‹</button>
              <label className="ub-date-label">
                {dayLabel(date)}
                <input type="date" value={date} min={todayYmd()} onChange={e => e.target.value && setDate(e.target.value)} aria-label="Pick a date" />
              </label>
              <button className="ub-arrow" aria-label="Next day" onClick={() => setDate(d => addDays(d, 1))}>›</button>
            </div>
          ) : <span className="ub-date-fixed">{dayLabel(date)}</span>}
          <div className="ub-filters" role="tablist">
            {(['open', 'done', 'all'] as Filter[]).map(f => (
              <button key={f} role="tab" aria-selected={filter === f} className={`ub-filter${filter === f ? ' on' : ''}`} onClick={() => setFilter(f)}>
                {f === 'open' ? 'Waiting' : f === 'done' ? 'Closed' : 'All'}
              </button>
            ))}
          </div>
        </div>

        {success && (
          <div className="ub-success" role="status">
            <span>{success.text}</span>
            {success.appointment && isEnabled('printOpSheet') && (
              <button className="ub-link" onClick={() => printPrescription(opSheetFromAppointment(success.appointment!), printSettings)}>Print OP sheet</button>
            )}
          </div>
        )}

        {loading ? (
          <div className="ub-empty"><span className="doc-name-search-spinner" /></div>
        ) : loadError ? (
          <div className="ub-empty">
            <span className="ub-error">{loadError}</span>
            <button className="ub-btn" onClick={reload}>Try again</button>
          </div>
        ) : items.length === 0 ? (
          <div className="ub-empty">
            {filter === 'open' ? `No one is waiting to confirm for ${dayLabel(date).toLowerCase() === 'today' ? 'today' : dayLabel(date)}.` : 'Nothing here.'}
          </div>
        ) : (
          groups.map(g => {
            const free = freeMap[g.scheduleId]
            const groupOpen = g.list.filter(i => i.status === 'open').length
            return (
              <section key={g.scheduleId} className="ub-group">
                <header className="ub-group-head">
                  <div>
                    {!sessionLocked && <div className="ub-group-doc">{g.head.doctor.name}</div>}
                    <div className="ub-group-session">{sessionLabel(g.head)}</div>
                  </div>
                  <div className="ub-group-counts">
                    {groupOpen > 0 && <span className="ub-pill">{groupOpen} waiting</span>}
                    {free !== undefined && <span className={`ub-pill ${free === 0 ? 'ub-pill--full' : 'ub-pill--free'}`}>{free === 0 ? 'Full' : `${free} free`}</span>}
                  </div>
                </header>
                {g.list.map(b => (
                  <Row
                    key={b.id}
                    b={b}
                    free={free}
                    busy={busyId === b.id}
                    error={rowError?.id === b.id ? rowError.message : null}
                    mode={mode?.id === b.id ? mode.m : null}
                    setMode={m => { setMode(m ? { id: b.id, m } : null); setRowError(null) }}
                    clinicId={clinicId}
                    onConfirm={() => confirm(b)}
                    onCall={r => logCall(b, r)}
                    onCancel={(r, n) => cancel(b, r, n)}
                    onMove={body => move(b, body)}
                  />
                ))}
              </section>
            )
          })
        )}

        {!loading && filter === 'open' && openCount > 0 && (
          <p className="ub-foot">Anyone still waiting when the session ends is closed automatically.</p>
        )}
      </div>
    </SlidePanel>
  )
}

interface RowProps {
  b: UnconfirmedBooking
  free: number | undefined
  busy: boolean
  error: string | null
  mode: RowMode
  setMode: (m: RowMode) => void
  clinicId: string | undefined
  onConfirm: () => void
  onCall: (r: UnconfirmedCallResult) => void
  onCancel: (reason: UnconfirmedCancelReason, note: string) => void
  onMove: (body: { doctorScheduleId?: string; appointmentDate?: string; note?: string | null }) => void
}

const Row: FC<RowProps> = ({ b, free, busy, error, mode, setMode, clinicId, onConfirm, onCall, onCancel, onMove }) => {
  const open = b.status === 'open'
  const full = free === 0
  const confirmBlocked = full || b.sessionUnavailable

  return (
    <div className={`ub-row${open ? '' : ' ub-row--closed'}`}>
      <div className="ub-row-main">
        <div className="ub-who">
          <div className="ub-name">{b.patient.name}</div>
          <a className="ub-phone" href={`tel:${b.patient.phoneNumber}`}>+91 {b.patient.phoneNumber}</a>
        </div>
        <StatusTag b={b} />
      </div>

      {b.note && <div className="ub-note">“{b.note}”</div>}
      <div className="ub-meta">
        Added {timeAgo(b.createdAt)}{b.creator?.name ? ` by ${b.creator.name}` : ''}
        {b.callAttempts > 0 && <> · Called {b.callAttempts}×{b.lastCallResult ? `: ${CALL_RESULT_LABELS[b.lastCallResult]}` : ''}{b.lastCalledAt ? ` (${timeAgo(b.lastCalledAt)})` : ''}</>}
        {b.status === 'cancelled' && b.cancelReason && <> · {CANCEL_REASON_LABELS[b.cancelReason]}{b.cancelNote ? `: ${b.cancelNote}` : ''}</>}
      </div>

      {open && b.sessionUnavailable && (
        <div className="ub-warn">
          {b.reason === 'leave' ? 'Doctor is on leave this day.' : 'This session was removed for this day.'} Call the patient and move or cancel the booking.
        </div>
      )}

      {error && <div className="ub-error">{error}</div>}

      {open && !mode && (
        <div className="ub-actions">
          <button
            className="ub-btn ub-btn--primary"
            disabled={busy || confirmBlocked}
            title={b.sessionUnavailable ? 'Session not available' : full ? 'No free tokens left in this session' : undefined}
            onClick={onConfirm}
          >{busy ? 'Working…' : 'Confirm → token'}</button>
          <button className="ub-btn" disabled={busy} onClick={() => setMode({ kind: 'call' })}>Log call</button>
          <button className="ub-btn" disabled={busy} onClick={() => setMode({ kind: 'move' })}>Move / edit</button>
          <button className="ub-btn ub-btn--danger" disabled={busy} onClick={() => setMode({ kind: 'cancel', reason: null })}>Cancel</button>
        </div>
      )}
      {open && full && !b.sessionUnavailable && !mode && <div className="ub-hint">No free tokens. Confirming opens up again if a token is cancelled.</div>}

      {open && mode?.kind === 'call' && (
        <div className="ub-sub">
          <span className="ub-sub-label">How did the call go?</span>
          <div className="ub-actions">
            {(Object.keys(CALL_RESULT_LABELS) as UnconfirmedCallResult[]).map(r => (
              <button key={r} className="ub-btn" disabled={busy} onClick={() => onCall(r)}>{CALL_RESULT_LABELS[r]}</button>
            ))}
            <button className="ub-link" onClick={() => setMode(null)}>Back</button>
          </div>
        </div>
      )}

      {open && mode?.kind === 'cancel' && <CancelForm initialReason={mode.reason} busy={busy} onBack={() => setMode(null)} onSubmit={onCancel} />}

      {open && mode?.kind === 'move' && <MoveForm b={b} busy={busy} clinicId={clinicId} onBack={() => setMode(null)} onSubmit={onMove} />}
    </div>
  )
}

const StatusTag: FC<{ b: UnconfirmedBooking }> = ({ b }) => {
  if (b.status === 'confirmed') return <span className="ub-tag ub-tag--ok">Token {b.appointment ? String(b.appointment.tokenNumber).padStart(2, '0') : 'given'}</span>
  if (b.status === 'cancelled') return <span className="ub-tag ub-tag--muted">Cancelled</span>
  if (b.status === 'expired') return <span className="ub-tag ub-tag--muted">Didn't confirm</span>
  return <span className="ub-tag">Not confirmed</span>
}

export default UnconfirmedPanel
