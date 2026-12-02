import type { FC } from 'react'
import { useEffect, useRef, useState } from 'react'
import Modal from './Modal'
import type { UpdateScheduleRequest } from '../services/types'
import '../pages/DoctorProfile.css'
import './InstantPauseModal.css'

// Shared "Modify Schedule" popup (weekly schedule).
// Used by: Doctors → doctor profile, doctor's own schedule page, Doctor Schedules screen.
// It only builds the diff (toAdd / toUpdate / toRemove); the caller decides how to save.

export const WEEK_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

export type WeeklyScheduleRow = { id: string; dayOfWeek: string; startTime: string; stopTime: string; tokenLimit: number }
type ShiftRow = { id?: string; startTime: string; stopTime: string; tokenLimit: number }

const to12Hour = (time: string) => {
  const [h, m] = time.slice(0, 5).split(':')
  const hour = parseInt(h)
  return `${hour % 12 || 12}:${m} ${hour >= 12 ? 'PM' : 'AM'}`
}

interface Props {
  schedules: WeeklyScheduleRow[]
  onSave: (body: UpdateScheduleRequest) => Promise<void>   // throw to show an error
  onClose: () => void
  focusDay?: string            // e.g. 'Wednesday': scrolled to and highlighted
  subtitle?: string            // e.g. doctor name
}

const ModifyScheduleModal: FC<Props> = ({ schedules, onSave, onClose, focusDay, subtitle }) => {
  const [dayShifts, setDayShifts] = useState<Record<string, ShiftRow[]>>(() => Object.fromEntries(
    WEEK_DAYS.map(day => [day, schedules
      .filter(s => s.dayOfWeek.toLowerCase() === day.toLowerCase())
      .map(s => ({ id: s.id, startTime: s.startTime.slice(0, 5), stopTime: s.stopTime.slice(0, 5), tokenLimit: s.tokenLimit }))])
  ))
  const [dayToggles, setDayToggles] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(WEEK_DAYS.map(day => [day, schedules.some(s => s.dayOfWeek.toLowerCase() === day.toLowerCase())])))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const focusRef = useRef<HTMLDivElement>(null)

  useEffect(() => { focusRef.current?.scrollIntoView({ block: 'center' }) }, [])

  const addShift = (day: string) =>
    setDayShifts(p => ({ ...p, [day]: [...p[day], { startTime: '09:00', stopTime: '17:00', tokenLimit: 20 }] }))

  const removeShift = (day: string, idx: number) => {
    const remaining = dayShifts[day].filter((_, i) => i !== idx)
    setDayShifts(p => ({ ...p, [day]: remaining }))
    if (remaining.length === 0) setDayToggles(p => ({ ...p, [day]: false }))
  }

  const updateShift = (day: string, idx: number, field: keyof ShiftRow, value: string | number) =>
    setDayShifts(p => ({ ...p, [day]: p[day].map((s, i) => i === idx ? { ...s, [field]: value } : s) }))

  const handleSave = async () => {
    const toAdd: UpdateScheduleRequest['toAdd'] = []
    const toUpdate: UpdateScheduleRequest['toUpdate'] = []
    const keptIds = new Set<string>()
    WEEK_DAYS.forEach(day => {
      if (!dayToggles[day]) return
      dayShifts[day].forEach(s => {
        const startTime = s.startTime + ':00'
        const stopTime = s.stopTime + ':00'
        if (s.id) {
          keptIds.add(s.id)
          toUpdate.push({ id: s.id, startTime, stopTime, tokenLimit: s.tokenLimit })
        } else {
          toAdd.push({ dayOfWeek: day.toLowerCase(), startTime, stopTime, tokenLimit: s.tokenLimit })
        }
      })
    })
    const toRemove = schedules.map(s => s.id).filter(id => !keptIds.has(id))

    setSaving(true)
    setError('')
    try {
      await onSave({ toAdd, toUpdate, toRemove, force: false })
    } catch (err: any) {
      const raw: string = err?.response?.data?.message || err?.message || 'Failed to save schedule. Please try again.'
      setError(raw.replace(/\b(\d{2}:\d{2}):\d{2}\b/g, (_, hm) => to12Hour(hm)))
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal onClose={onClose} autoSize>
      <div style={{ width: 520, maxWidth: 'calc(100vw - 32px)' }}>
        <div className="sch-header">
          <div>
            <h2 className="sch-title">Modify Schedule</h2>
            {subtitle && <div style={{ fontSize: 13, color: '#636A79', marginTop: 2 }}>{subtitle}</div>}
          </div>
          <button className="sch-close" onClick={onClose}>✕</button>
        </div>
        <div className="sch-divider" />
        <div className="modal-body-scroll">
          <div className="sch-body">
            {error && (
              <div style={{ color: '#F04438', background: '#FEF3F2', padding: '10px 14px', borderRadius: 8, marginBottom: 16, fontSize: 13 }}>
                {error}
              </div>
            )}
            {WEEK_DAYS.map(day => {
              const focused = focusDay?.toLowerCase() === day.toLowerCase()
              return (
                <div
                  key={day}
                  ref={focused ? focusRef : undefined}
                  className="dp-modify-day-row"
                  style={focused ? { borderColor: '#418EFD', boxShadow: '0 0 0 3px #EAF3FF' } : undefined}
                >
                  <div className="dp-modify-day-left">
                    <button
                      className={`dp-toggle${dayToggles[day] ? ' on' : ''}`}
                      onClick={() => {
                        const turningOn = !dayToggles[day]
                        setDayToggles(p => ({ ...p, [day]: turningOn }))
                        if (turningOn && dayShifts[day].length === 0) addShift(day)
                      }}
                    ><span className="dp-toggle-thumb" /></button>
                    <div className="dp-modify-day-name">{day}</div>
                    {dayToggles[day] && (
                      <button className="dp-add-shift-btn" onClick={() => addShift(day)}>+ Add Shift</button>
                    )}
                  </div>
                  {dayToggles[day] && dayShifts[day].length > 0 && (
                    <div className="dp-modify-sessions">
                      {dayShifts[day].map((s, si) => (
                        <div key={si} className="dp-modify-session-item">
                          <div className="dp-modify-inputs">
                            <div className="dp-modify-input-group">
                              <label className="dp-modify-input-label">Start Time</label>
                              <input type="time" className="dp-modify-input" value={s.startTime} onChange={e => updateShift(day, si, 'startTime', e.target.value)} />
                            </div>
                            <div className="dp-modify-input-group">
                              <label className="dp-modify-input-label">End Time</label>
                              <input type="time" className="dp-modify-input" value={s.stopTime} onChange={e => updateShift(day, si, 'stopTime', e.target.value)} />
                            </div>
                            <div className="dp-modify-input-group">
                              <label className="dp-modify-input-label">Max Tokens</label>
                              <input type="number" className="dp-modify-input" value={s.tokenLimit} min={1} onChange={e => updateShift(day, si, 'tokenLimit', Number(e.target.value))} />
                            </div>
                            <button className="dp-remove-shift-btn" onClick={() => removeShift(day, si)}>Remove</button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </div>
        <div className="sch-divider" />
        <div className="ip-actions" style={{ padding: '16px 24px' }}>
          <button className="ip-btn ip-cancel" onClick={onClose}>Cancel</button>
          <button className="ip-btn ip-submit" onClick={handleSave} disabled={saving}>
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export default ModifyScheduleModal
