import type { FC } from 'react'
import { useState, useEffect } from 'react'
import { getDoctorSchedule, updateDoctorSchedule } from '../services/api'
import { useAppContext } from '../context/AppContext'
import ModifyScheduleModal from '../components/ModifyScheduleModal'
import type { DoctorSchedule as DoctorScheduleType, UpdateScheduleRequest } from '../services/types'
import './DoctorProfile.css'
import './QueueManagement.css'

const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

type ShiftRow = { id?: string; startTime: string; stopTime: string; tokenLimit: number }

const to12Hour = (time: string) => {
  const [h, m] = time.slice(0, 5).split(':')
  const hour = parseInt(h)
  const ampm = hour >= 12 ? 'PM' : 'AM'
  const h12 = hour % 12 || 12
  return `${h12}:${m} ${ampm}`
}

const DoctorSchedulePage: FC = () => {
  const { activeDoctor, activeContext } = useAppContext()
  const [schedules, setSchedules] = useState<DoctorScheduleType[]>([])
  const [loading, setLoading] = useState(true)
  const [showModify, setShowModify] = useState(false)

  const weekSchedule = DAYS.map(day => ({
    day,
    sessions: schedules.filter(s => s.dayOfWeek.toLowerCase() === day.toLowerCase()),
  }))

  useEffect(() => {
    if (!activeDoctor?.id || !activeContext?.medicalCenter.id) return

    // Get the dates for each day of the current week (Mon–Sun)
    const getDateForDay = (dayName: string): string => {
      const dayIndex = DAYS.indexOf(dayName) // 0=Mon, 6=Sun
      const now = new Date()
      const todayIndex = (now.getDay() + 6) % 7 // convert Sun=0 to Mon=0
      const diff = dayIndex - todayIndex
      const target = new Date(now)
      target.setDate(now.getDate() + diff)
      return target.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    }

    setLoading(true)
    Promise.all(
      DAYS.map(day =>
        getDoctorSchedule(activeDoctor.id, getDateForDay(day), activeContext.medicalCenter.id)
          .then(res => (res.success ? res.data : []))
          .catch(() => [])
      )
    ).then(results => {
      // results[i] = schedules for DAYS[i], tag each with its dayOfWeek
      const all = results.flatMap((daySchedules, i) =>
        daySchedules.map(s => ({ ...s, dayOfWeek: DAYS[i].toLowerCase() }))
      )
      // deduplicate by id
      const seen = new Set<string>()
      const unique = all.filter(s => { if (seen.has(s.id)) return false; seen.add(s.id); return true })
      setSchedules(unique)
    }).finally(() => setLoading(false))
  }, [activeDoctor?.id, activeContext?.medicalCenter.id])

  const getDateForDay = (dayName: string): string => {
    const dayIndex = DAYS.indexOf(dayName)
    const now = new Date()
    const todayIndex = (now.getDay() + 6) % 7
    const target = new Date(now)
    target.setDate(now.getDate() + (dayIndex - todayIndex))
    return target.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  }

  const handleSaveSchedule = async (body: UpdateScheduleRequest) => {
    if (!activeDoctor?.id) return
    const res = await updateDoctorSchedule(activeDoctor.id, body)
    if (!res.success) return
    // Re-fetch all 7 days so the grid reflects the latest data
    const results = await Promise.all(
      DAYS.map(day =>
        getDoctorSchedule(activeDoctor.id, getDateForDay(day), activeContext!.medicalCenter.id)
          .then(r => (r.success ? r.data : []))
          .catch(() => [])
      )
    )
    const all = results.flatMap((daySchedules, i) =>
      daySchedules.map(s => ({ ...s, dayOfWeek: DAYS[i].toLowerCase() }))
    )
    const seen = new Set<string>()
    setSchedules(all.filter(s => { if (seen.has(s.id)) return false; seen.add(s.id); return true }))
    setShowModify(false)
  }

  if (loading) {
    return <div style={{ padding: 32, fontFamily: 'Manrope', color: '#636A79', fontSize: 14 }}>Loading schedule...</div>
  }

  return (
    <div className="dp-container">
      <div className="dp-schedule-tab">
        <div className="dp-schedule-tab-header">
          <span className="dp-schedule-tab-title">My Weekly Schedule</span>
          <button className="dp-modify-btn" onClick={() => setShowModify(true)}>Modify Schedule</button>
        </div>

        <div className="dp-week-grid">
          {weekSchedule.map(item => (
            <div key={item.day} className="dp-day-card">
              <div className="dp-day-card-header">
                <span className="dp-day-card-name">{item.day}</span>
                <span className={`dp-day-badge${item.sessions.length === 0 ? ' off' : ''}`}>
                  {item.sessions.length === 0 ? 'Off Day' : 'Working Day'}
                </span>
              </div>
              {item.sessions.length > 0 && (
                <div className="dp-day-sessions">
                  {item.sessions.map(s => (
                    <div key={s.id} className="dp-session-card">
                      <span className="dp-session-time">{to12Hour(s.startTime)} – {to12Hour(s.stopTime)}</span>
                      <div className="dp-session-meta">
                        <span>Max {s.tokenLimit} Tokens</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {showModify && (
        <ModifyScheduleModal
          schedules={schedules}
          onClose={() => setShowModify(false)}
          onSave={handleSaveSchedule}
        />
      )}
    </div>
  )
}

export default DoctorSchedulePage
