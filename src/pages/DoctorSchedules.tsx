import type { FC } from 'react'
import { useEffect, useMemo, useState } from 'react'
import Modal from '../components/Modal'
import ModifyScheduleModal from '../components/ModifyScheduleModal'
import doctorProfileImg from '../assets/images/doctor-profile.png'
import searchIcon from '../assets/icons/search-icon.svg'
import { useAppContext } from '../context/AppContext'
import {
  getDoctorSchedules,
  updateDoctorSchedule,
  updateDoctorScheduleForDate,
  resetDoctorScheduleForDate,
  applyLeave,
  cancelLeave,
} from '../services/api'
import type {
  ScheduleDoctor,
  ScheduleDay,
  ScheduleSession,
  DateScheduleRequest,
  DateScheduleResponse,
  LeaveSession,
} from '../services/types'
import './DoctorSchedules.css'

// ─── date helpers (all dates are IST "YYYY-MM-DD") ───
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const istToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
const toKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const fromKey = (k: string) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d) }
const addDays = (k: string, n: number) => { const d = fromKey(k); d.setDate(d.getDate() + n); return toKey(d) }
const weekdayOf = (k: string) => WEEKDAYS[(fromKey(k).getDay() + 6) % 7]
const startOfWeek = (k: string) => addDays(k, -((fromKey(k).getDay() + 6) % 7))
const fmtLong = (k: string) => fromKey(k).toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })
const fmtShort = (k: string) => fromKey(k).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
const to12h = (t: string) => {
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}
const hm = (t: string) => t.slice(0, 5)        // "09:00:00" → "09:00" for <input type="time">
const hms = (t: string) => t.length === 5 ? `${t}:00` : t

const errMsg = (err: any, fallback: string): string => {
  const raw: string = err?.response?.data?.message || err?.message || fallback
  return raw.replace(/\b(\d{2}:\d{2}):\d{2}\b/g, (_, x) => to12h(x))
}
const isBookingsAffected = (err: any) =>
  err?.response?.status === 409 && err?.response?.data?.code === 'BOOKINGS_AFFECTED'

const leaveLabel = (l: ScheduleDay['leave']) =>
  !l ? '' : l.isHalfDay ? `${l.session === 'morning' ? 'Morning' : 'Afternoon'} leave` : 'Full-day leave'

// ─────────────────────────────────────────────────────────────

type StatusFilter = 'All' | 'Available' | 'On Leave' | 'No Session'
type ViewMode = 'Day' | 'Week'
type ShiftRow = { id?: string; startTime: string; stopTime: string; tokenLimit: number }
type LeaveChoice = 'full' | LeaveSession

const EMPTY_DAY = (date: string): ScheduleDay => ({ date, dayOfWeek: weekdayOf(date), status: 'none', leave: null, sessions: [] })

const DoctorSchedules: FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const { activeContext } = useAppContext()
  const medicalCenterId = activeContext?.medicalCenter.id
  const canEdit = (activeContext?.role ?? '').toLowerCase() !== 'doctor'
  const TODAY = istToday()
  const TOMORROW = addDays(TODAY, 1)

  const [date, setDate] = useState(TOMORROW)
  const [view, setView] = useState<ViewMode>('Day')
  const [search, setSearch] = useState('')
  const [specialty, setSpecialty] = useState('All')
  const [status, setStatus] = useState<StatusFilter>('All')

  const [doctors, setDoctors] = useState<ScheduleDoctor[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const reload = () => setReloadKey(k => k + 1)

  // Edit popup ("Only this date" + leave)
  const [editing, setEditing] = useState<{ doctor: ScheduleDoctor; day: ScheduleDay } | null>(null)
  const [editShifts, setEditShifts] = useState<ShiftRow[]>([])
  const [leaveChoice, setLeaveChoice] = useState<LeaveChoice>('full')
  const [leaveReason, setLeaveReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [editError, setEditError] = useState('')
  const [confirm, setConfirm] = useState<{ message: string; run: () => Promise<void> } | null>(null)

  // Weekly popup ("Every <weekday>")
  const [weeklyEdit, setWeeklyEdit] = useState<{ doctor: ScheduleDoctor; focusDay: string } | null>(null)

  const [toast, setToast] = useState('')
  const flash = (msg: string) => { setToast(msg); setTimeout(() => setToast(''), 2500) }

  const weekStart = startOfWeek(date)
  const weekDates = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i))
  const rangeStart = view === 'Week' ? weekDates[0] : date
  const rangeEnd = view === 'Week' ? weekDates[6] : date

  useEffect(() => {
    if (!medicalCenterId) return
    let cancelled = false
    setLoading(true)
    setLoadError('')
    getDoctorSchedules({ startDate: rangeStart, endDate: rangeEnd, medicalCenterId })
      .then(res => { if (!cancelled) setDoctors(res.success ? res.data.doctors : []) })
      .catch(err => { if (!cancelled) { setDoctors([]); setLoadError(errMsg(err, 'Failed to load schedules.')) } })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [rangeStart, rangeEnd, medicalCenterId, reloadKey])

  const specialties = useMemo(
    () => ['All', ...Array.from(new Set(doctors.map(d => d.specialty?.name).filter((s): s is string => !!s))).sort()],
    [doctors]
  )

  const dayOf = (doc: ScheduleDoctor, k: string) => doc.days.find(d => d.date === k) ?? EMPTY_DAY(k)
  const activeSessions = (day: ScheduleDay) => day.sessions.filter(s => !s.onLeave)

  const matchesBase = (doc: ScheduleDoctor) =>
    (specialty === 'All' || doc.specialty?.name === specialty) &&
    (!search.trim() || doc.name.toLowerCase().includes(search.trim().toLowerCase()))

  const statusMatch = (day: ScheduleDay) =>
    status === 'All' ||
    (status === 'Available' && activeSessions(day).length > 0) ||
    (status === 'On Leave' && (day.status === 'leave' || day.status === 'partial_leave')) ||
    (status === 'No Session' && day.status === 'none')

  // ── Day view data ──
  const dayRowsAll = doctors.filter(matchesBase).map(doctor => ({ doctor, day: dayOf(doctor, date) }))
  const rank = (d: ScheduleDay) => activeSessions(d).length ? 0 : d.status === 'none' ? 2 : 1
  const dayRows = dayRowsAll.filter(r => statusMatch(r.day)).sort((a, b) =>
    rank(a.day) - rank(b.day) ||
    (activeSessions(a.day)[0]?.startTime ?? '').localeCompare(activeSessions(b.day)[0]?.startTime ?? ''))

  const stats = dayRowsAll.reduce((acc, { day }) => {
    const act = activeSessions(day)
    if (act.length) acc.available++
    if (day.status === 'leave' || day.status === 'partial_leave') acc.leave++
    acc.sessions += act.length
    acc.booked += act.reduce((n, s) => n + s.bookedCount, 0)
    acc.capacity += act.reduce((n, s) => n + s.tokenLimit, 0)
    return acc
  }, { available: 0, leave: 0, sessions: 0, booked: 0, capacity: 0 })

  const weekDoctors = doctors.filter(matchesBase).filter(d => status === 'All' || weekDates.some(k => statusMatch(dayOf(d, k))))

  // ── Edit popup ──
  const openEdit = (doctor: ScheduleDoctor, k: string) => {
    if (!canEdit || k < TODAY) return
    const day = dayOf(doctor, k)
    setEditing({ doctor, day })
    setEditShifts(day.sessions.map(s => ({ id: s.id, startTime: hm(s.startTime), stopTime: hm(s.stopTime), tokenLimit: s.tokenLimit })))
    setLeaveChoice('full')
    setLeaveReason('')
    setEditError('')
    setConfirm(null)
  }
  const closeEdit = () => { setEditing(null); setConfirm(null); setEditError('') }

  const updateShift = (i: number, key: keyof ShiftRow, value: string | number) =>
    setEditShifts(prev => prev.map((s, idx) => idx === i ? { ...s, [key]: value } : s))

  // Runs an API call; on 409 BOOKINGS_AFFECTED shows a confirm and re-runs with force.
  const withBookingsConfirm = async (call: (force: boolean) => Promise<DateScheduleResponse>, okMsg: string) => {
    setBusy(true)
    setEditError('')
    try {
      await call(false)
      closeEdit(); reload(); flash(okMsg)
    } catch (err) {
      if (isBookingsAffected(err)) {
        setConfirm({
          message: errMsg(err, 'Some patients are booked in this session.'),
          run: async () => {
            setBusy(true)
            try { await call(true); closeEdit(); reload(); flash(okMsg) }
            catch (e) { setConfirm(null); setEditError(errMsg(e, 'Failed to save.')) }
            finally { setBusy(false) }
          },
        })
      } else {
        setEditError(errMsg(err, 'Failed to save.'))
      }
    } finally {
      setBusy(false)
    }
  }

  const saveDate = () => {
    if (!editing) return
    const { doctor, day } = editing
    const original = new Map(day.sessions.map(s => [s.id, s]))
    const body: Omit<DateScheduleRequest, 'force'> = { toAdd: [], toUpdate: [], toRemove: [] }
    const kept = new Set<string>()
    for (const s of editShifts) {
      const row = { startTime: hms(s.startTime), stopTime: hms(s.stopTime), tokenLimit: Number(s.tokenLimit) }
      if (!s.id) { body.toAdd.push(row); continue }
      kept.add(s.id)
      const o = original.get(s.id)
      if (!o || hm(o.startTime) !== s.startTime || hm(o.stopTime) !== s.stopTime || o.tokenLimit !== row.tokenLimit) {
        body.toUpdate.push({ id: s.id, ...row })
      }
    }
    body.toRemove = day.sessions.map(s => s.id).filter(id => !kept.has(id))
    if (!body.toAdd.length && !body.toUpdate.length && !body.toRemove.length) { closeEdit(); return }
    withBookingsConfirm(
      force => updateDoctorScheduleForDate(doctor.id, day.date, { ...body, force }),
      `Updated ${fmtShort(day.date)} for ${doctor.name}`,
    )
  }

  const resetDate = () => {
    if (!editing) return
    const { doctor, day } = editing
    withBookingsConfirm(
      force => resetDoctorScheduleForDate(doctor.id, day.date, force),
      `${fmtShort(day.date)} reset to regular schedule`,
    )
  }

  const markLeave = async () => {
    if (!editing) return
    const { doctor, day } = editing
    setBusy(true); setEditError('')
    try {
      await applyLeave({
        doctorId: doctor.id,
        startDate: day.date,
        endDate: day.date,
        isHalfDay: leaveChoice !== 'full',
        session: leaveChoice === 'full' ? null : leaveChoice,
        reason: leaveReason.trim() || 'Marked from Doctor Schedules',
      })
      closeEdit(); reload(); flash(`Leave added for ${doctor.name} on ${fmtShort(day.date)}`)
    } catch (err) {
      setEditError(errMsg(err, 'Failed to mark leave.'))
    } finally { setBusy(false) }
  }

  const unmarkLeave = async () => {
    if (!editing?.day.leave) return
    const { doctor, day } = editing
    setBusy(true); setEditError('')
    try {
      await cancelLeave(day.leave!.id)
      closeEdit(); reload(); flash(`Leave cancelled for ${doctor.name} on ${fmtShort(day.date)}`)
    } catch (err) {
      setEditError(errMsg(err, 'Failed to cancel leave.'))
    } finally { setBusy(false) }
  }

  const openWeekly = (doctor: ScheduleDoctor, k: string) => {
    closeEdit()
    setWeeklyEdit({ doctor, focusDay: weekdayOf(k) })
  }

  // ── small render helpers ──
  const sessionTag = (s: ScheduleSession) =>
    s.source === 'override' ? <span className="ds-tag-override">Changed</span>
      : s.source === 'one_off' ? <span className="ds-tag-override extra">Extra</span>
      : null

  const statusPill = (day: ScheduleDay) => (
    <div className="ds-pills">
      {day.status === 'available' && <span className="ds-pill ok">Available</span>}
      {day.status === 'partial_leave' && <span className="ds-pill partial">{leaveLabel(day.leave)}</span>}
      {day.status === 'leave' && <span className="ds-pill leave">On leave</span>}
      {day.status === 'none' && <span className="ds-pill none">Not scheduled</span>}
      {day.leave?.status === 'Pending' && <span className="ds-pill pending">Leave pending</span>}
    </div>
  )

  return (
    <div className={`ds-container${embedded ? ' ds-embedded' : ''}`}>
      {/* ── Date bar ── */}
      <div className="ds-card ds-datebar">
        <div className="ds-datebar-left">
          <div className="ds-seg">
            <button className={date === TODAY ? 'active' : ''} onClick={() => setDate(TODAY)}>Today</button>
            <button className={date === TOMORROW ? 'active' : ''} onClick={() => setDate(TOMORROW)}>Tomorrow</button>
          </div>
          <div className="ds-date-nav">
            <button className="ds-icon-btn" onClick={() => setDate(addDays(date, view === 'Week' ? -7 : -1))} aria-label="Previous">‹</button>
            <input type="date" className="ds-date-input" value={date} onChange={e => e.target.value && setDate(e.target.value)} />
            <button className="ds-icon-btn" onClick={() => setDate(addDays(date, view === 'Week' ? 7 : 1))} aria-label="Next">›</button>
          </div>
          <div className="ds-date-title">
            {view === 'Day' ? fmtLong(date) : <>Week of {fmtShort(weekDates[0])} – {fmtShort(weekDates[6])}</>}
          </div>
        </div>
        <div className="ds-seg">
          {(['Day', 'Week'] as ViewMode[]).map(v => (
            <button key={v} className={view === v ? 'active' : ''} onClick={() => setView(v)}>{v}</button>
          ))}
        </div>
      </div>

      {/* ── Filters ── */}
      <div className="ds-card ds-filters">
        <div className="ds-search">
          <img src={searchIcon} alt="" className="ds-search-icon" />
          <input placeholder="Search doctor" value={search} onChange={e => setSearch(e.target.value)} />
          {search && <span className="ds-clear" onClick={() => setSearch('')}>✕</span>}
        </div>
        <select className="ds-select" value={specialty} onChange={e => setSpecialty(e.target.value)}>
          {specialties.map(s => <option key={s} value={s}>{s === 'All' ? 'All specialties' : s}</option>)}
        </select>
        <div className="ds-chip-group">
          {(['All', 'Available', 'On Leave', 'No Session'] as StatusFilter[]).map(f => (
            <button key={f} className={`ds-chip${status === f ? ' active' : ''}`} onClick={() => setStatus(f)}>{f}</button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="ds-card ds-empty"><span className="ds-empty-sub">Loading schedules...</span></div>
      ) : loadError ? (
        <div className="ds-card ds-empty">
          <span className="ds-empty-title" style={{ color: '#F04438' }}>{loadError}</span>
          <button className="ds-btn-outline" style={{ marginTop: 8 }} onClick={reload}>Retry</button>
        </div>
      ) : view === 'Day' ? (
        <>
          {/* ── Summary ── */}
          <div className="ds-stats">
            <div className="ds-stat"><span className="ds-stat-label">Doctors available</span><span className="ds-stat-value">{stats.available}</span></div>
            <div className="ds-stat"><span className="ds-stat-label">Sessions</span><span className="ds-stat-value">{stats.sessions}</span></div>
            <div className="ds-stat"><span className="ds-stat-label">Booked / Capacity</span><span className="ds-stat-value">{stats.booked}<small> / {stats.capacity}</small></span></div>
            <div className="ds-stat"><span className="ds-stat-label">On leave</span><span className={`ds-stat-value${stats.leave ? ' warn' : ''}`}>{stats.leave}</span></div>
          </div>

          {/* ── Day list ── */}
          <div className="ds-card ds-list">
            <div className="ds-list-head">
              <span>Doctor</span><span>Sessions</span><span>Bookings</span><span>Status</span><span />
            </div>
            {dayRows.length === 0 && (
              <div className="ds-empty">
                <span className="ds-empty-title">No doctors match</span>
                <span className="ds-empty-sub">Try a different date or clear the filters.</span>
              </div>
            )}
            {dayRows.map(({ doctor, day }) => (
              <div key={doctor.id} className={`ds-row${activeSessions(day).length ? '' : ' ds-row-muted'}`}>
                <div className="ds-doc">
                  <img src={doctor.profilePicture || doctorProfileImg} alt="" className="ds-avatar" onError={e => { (e.target as HTMLImageElement).src = doctorProfileImg }} />
                  <div>
                    <div className="ds-doc-name">{doctor.name}</div>
                    <div className="ds-doc-spec">{doctor.specialty?.name ?? '—'}</div>
                  </div>
                </div>

                <div className="ds-sessions">
                  {day.sessions.length === 0 && <span className="ds-muted">{day.status === 'leave' ? 'On leave' : 'No session'}</span>}
                  {day.sessions.map(s => (
                    <div key={s.id} className={`ds-session${s.onLeave ? ' on-leave' : ''}`}>
                      {to12h(s.startTime)} – {to12h(s.stopTime)}
                      {sessionTag(s)}
                      {s.sessionStatus === 'live' && <span className="ds-live">• Live</span>}
                    </div>
                  ))}
                </div>

                <div className="ds-bookings">
                  {day.sessions.length ? day.sessions.map(s => {
                    if (s.onLeave) return <div key={s.id} className="ds-booking"><span className="ds-booking-text">Leave{s.bookedCount ? ` · ${s.bookedCount} booked` : ''}</span></div>
                    const pct = s.tokenLimit ? Math.min(100, Math.round((s.bookedCount / s.tokenLimit) * 100)) : 0
                    return (
                      <div key={s.id} className="ds-booking">
                        <div className="ds-bar"><div className={`ds-bar-fill${pct >= 100 ? ' full' : pct >= 80 ? ' high' : ''}`} style={{ width: `${pct}%` }} /></div>
                        <span className="ds-booking-text">{s.bookedCount}/{s.tokenLimit}{s.remainingTokenCount <= 0 ? ' · Full' : ` · ${s.remainingTokenCount} left`}</span>
                      </div>
                    )
                  }) : <span className="ds-muted">—</span>}
                </div>

                {statusPill(day)}

                <div className="ds-actions">
                  {canEdit && date >= TODAY && <button className="ds-btn-outline" onClick={() => openEdit(doctor, date)}>Edit</button>}
                </div>
              </div>
            ))}
          </div>
        </>
      ) : (
        /* ── Week grid ── */
        <div className="ds-card ds-week-wrap">
          <table className="ds-week">
            <thead>
              <tr>
                <th className="ds-week-doc-col">Doctor</th>
                {weekDates.map(k => (
                  <th key={k} className={`${k === TODAY ? 'is-today' : ''}${k === date ? ' is-selected' : ''}`} onClick={() => { setDate(k); setView('Day') }}>
                    <div className="ds-week-day">{weekdayOf(k).slice(0, 3)}</div>
                    <div className="ds-week-date">{fmtShort(k)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weekDoctors.length === 0 && (
                <tr><td colSpan={8}><div className="ds-empty"><span className="ds-empty-title">No doctors match</span></div></td></tr>
              )}
              {weekDoctors.map(doc => (
                <tr key={doc.id}>
                  <td className="ds-week-doc-col">
                    <div className="ds-doc-name">{doc.name}</div>
                    <div className="ds-doc-spec">{doc.specialty?.name ?? '—'}</div>
                  </td>
                  {weekDates.map(k => {
                    const day = dayOf(doc, k)
                    const editable = canEdit && k >= TODAY
                    return (
                      <td
                        key={k}
                        className={`ds-week-cell${k === TODAY ? ' is-today' : ''}${statusMatch(day) ? '' : ' dim'}${editable ? '' : ' locked'}`}
                        onClick={() => openEdit(doc, k)}
                        title={editable ? 'Click to edit' : undefined}
                      >
                        {day.status === 'leave' && <span className="ds-cell-leave">Leave</span>}
                        {day.status === 'none' && <span className="ds-cell-none">—</span>}
                        {day.status !== 'leave' && day.sessions.map(s => (
                          <div key={s.id} className={`ds-cell-shift${s.source !== 'weekly' ? ' override' : ''}${s.onLeave ? ' on-leave' : ''}`}>
                            {to12h(s.startTime).replace(':00', '')}–{to12h(s.stopTime).replace(':00', '')}
                          </div>
                        ))}
                        {day.leave?.status === 'Pending' && <div className="ds-cell-pending">Leave pending</div>}
                      </td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="ds-legend">
            <span><i className="lg-shift" /> Regular session</span>
            <span><i className="lg-override" /> Changed / extra for that date</span>
            <span><i className="lg-leave" /> On leave</span>
            <span className="ds-muted">Click a day header to open that day{canEdit ? ' · click a cell to edit' : ''}</span>
          </div>
        </div>
      )}

      {/* ── Edit popup: one date ── */}
      {editing && (
        <Modal onClose={closeEdit} autoSize>
          <div className="ds-modal">
            <div className="ds-modal-head">
              <div>
                <h3>Edit Schedule</h3>
                <p>{editing.doctor.name} · {fmtLong(editing.day.date)}</p>
              </div>
              <button className="ds-modal-close" onClick={closeEdit}>✕</button>
            </div>

            <div className="ds-modal-body modal-body-scroll">
              {editError && <div className="ds-error">{editError}</div>}

              {confirm ? (
                <div className="ds-confirm">
                  <strong>Patients are booked</strong>
                  <span>{confirm.message}</span>
                  <span className="ds-muted">Patients in removed sessions will be cancelled and notified. Shortened sessions keep their bookings.</span>
                </div>
              ) : (
                <>
                  {/* Leave */}
                  <div className="ds-section">
                    <div className="ds-section-title">Leave</div>
                    {editing.day.leave ? (
                      <div className="ds-leave-current">
                        <span>
                          {leaveLabel(editing.day.leave)}
                          <span className={`ds-pill ${editing.day.leave.status === 'Pending' ? 'pending' : 'leave'}`} style={{ marginLeft: 8 }}>{editing.day.leave.status}</span>
                        </span>
                        <button className="ds-link danger" onClick={unmarkLeave} disabled={busy}>Cancel leave</button>
                      </div>
                    ) : (
                      <div className="ds-leave-form">
                        <select className="ds-select" value={leaveChoice} onChange={e => setLeaveChoice(e.target.value as LeaveChoice)}>
                          <option value="full">Full day</option>
                          <option value="morning">Morning (before 12 PM)</option>
                          <option value="afternoon">Afternoon (12 PM onwards)</option>
                        </select>
                        <input className="ds-input" placeholder="Reason (optional)" value={leaveReason} onChange={e => setLeaveReason(e.target.value)} />
                        <button className="ds-btn-outline" onClick={markLeave} disabled={busy}>Mark leave</button>
                      </div>
                    )}
                  </div>

                  {/* Sessions */}
                  <div className="ds-section">
                    <div className="ds-section-title">Sessions</div>
                    <div className="ds-scope">
                      <label className="active">
                        <input type="radio" checked readOnly />
                        <div>
                          <strong>Only {fmtShort(editing.day.date)}</strong>
                          <span>One-time change. The regular schedule stays the same.</span>
                        </div>
                      </label>
                      <label onClick={() => openWeekly(editing.doctor, editing.day.date)}>
                        <input type="radio" checked={false} readOnly />
                        <div>
                          <strong>Every {weekdayOf(editing.day.date)}</strong>
                          <span>Opens the weekly Modify Schedule.</span>
                        </div>
                      </label>
                    </div>

                    <div className="ds-shift-list">
                      {editShifts.length === 0 && <div className="ds-muted" style={{ padding: '8px 0' }}>No sessions. Add one below.</div>}
                      {editShifts.map((s, i) => (
                        <div key={s.id ?? `new-${i}`} className="ds-shift-row">
                          <div className="ds-field"><label>Start</label><input type="time" value={s.startTime} onChange={e => updateShift(i, 'startTime', e.target.value)} /></div>
                          <div className="ds-field"><label>End</label><input type="time" value={s.stopTime} onChange={e => updateShift(i, 'stopTime', e.target.value)} /></div>
                          <div className="ds-field"><label>Max tokens</label><input type="number" min={1} value={s.tokenLimit} onChange={e => updateShift(i, 'tokenLimit', Number(e.target.value))} /></div>
                          <button className="ds-remove" onClick={() => setEditShifts(prev => prev.filter((_, idx) => idx !== i))}>Remove</button>
                        </div>
                      ))}
                      <button className="ds-add" onClick={() => setEditShifts(prev => [...prev, { startTime: '09:00', stopTime: '12:00', tokenLimit: 20 }])}>+ Add session</button>
                    </div>
                  </div>
                </>
              )}
            </div>

            <div className="ds-modal-foot">
              {confirm ? (
                <>
                  <span />
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button className="ds-btn-outline" onClick={() => setConfirm(null)} disabled={busy}>Go back</button>
                    <button className="ds-btn-primary danger" onClick={confirm.run} disabled={busy}>{busy ? 'Saving...' : 'Continue anyway'}</button>
                  </div>
                </>
              ) : (
                <>
                  {editing.day.sessions.some(s => s.source !== 'weekly')
                    ? <button className="ds-link" onClick={resetDate} disabled={busy}>Reset to regular schedule</button>
                    : <span />}
                  <div style={{ display: 'flex', gap: 10 }}>
                    <button className="ds-btn-outline" onClick={closeEdit}>Cancel</button>
                    <button className="ds-btn-primary" onClick={saveDate} disabled={busy}>{busy ? 'Saving...' : 'Save'}</button>
                  </div>
                </>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* ── Weekly popup (shared with Doctors screen) ── */}
      {weeklyEdit && (
        <ModifyScheduleModal
          schedules={weeklyEdit.doctor.weeklySchedule}
          focusDay={weeklyEdit.focusDay}
          subtitle={weeklyEdit.doctor.name}
          onClose={() => setWeeklyEdit(null)}
          onSave={async body => {
            await updateDoctorSchedule(weeklyEdit.doctor.id, body)
            setWeeklyEdit(null)
            reload()
            flash(`Weekly schedule updated for ${weeklyEdit.doctor.name}`)
          }}
        />
      )}

      {toast && <div className="ds-toast">{toast}</div>}
    </div>
  )
}

export default DoctorSchedules
