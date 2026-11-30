import type { FC } from 'react'
import { useState, useEffect } from 'react'
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer, BarChart, Bar, CartesianGrid } from 'recharts'
import { getDashboard } from '../services/api'
import type { DashboardData } from '../services/api'
import { useAppContext } from '../context/AppContext'
import growIcon from '../assets/icons/grow-icon.svg'
import appointmentBlueIcon from '../assets/icons/appointment-blue-icon.svg'
import patientsBlueIcon from '../assets/icons/patients-blue-icon.svg'
import upArrowGreen from '../assets/icons/up-arrow-green.svg'
import downArrowRed from '../assets/icons/down-arrow-red.svg'
import doctorProfileImg from '../assets/images/doctor-profile.png'
import userProfileImg from '../assets/images/user-profile.png'
import './DashboardPage.css'

import type { DoctorDetail, SessionStatus } from '../services/types'

const formatNum = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K` : `${n}`

const to12h = (t: string) => {
  const [h, m] = t.slice(0, 5).split(':').map(Number)
  const ampm = h >= 12 ? 'PM' : 'AM'
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ampm}`
}

const MONTH_SHORT: Record<string, string> = {
  January: 'Jan', February: 'Feb', March: 'Mar', April: 'Apr',
  May: 'May', June: 'Jun', July: 'Jul', August: 'Aug',
  September: 'Sep', October: 'Oct', November: 'Nov', December: 'Dec',
}

const parse12h = (t: string) => {
  const [time, ampm] = t.trim().split(' ')
  let [h, m] = time.split(':').map(Number)
  if (ampm === 'PM' && h !== 12) h += 12
  if (ampm === 'AM' && h === 12) h = 0
  return h * 60 + m
}

const DoctorStatus = ({ session, isLive, isOnLeave, sessionStatus }: { session: string; isLive: boolean; isOnLeave: boolean; sessionStatus?: SessionStatus }) => {
  if (isOnLeave) return <span className="dbp-doctor-status on-leave">• On leave</span>
  // Prefer the backend's sessionStatus when present.
  if (sessionStatus === 'live') return <span className="dbp-doctor-status live">• Live</span>
  if (sessionStatus === 'ended') return <span className="dbp-doctor-status ended">• Session ended</span>
  if (sessionStatus === 'not_started') return <span className="dbp-doctor-status not-started">• Not started</span>
  // isLive now comes from the session table on the backend (not appointment counts).
  // Trust it directly — do not override with a client-side time calculation.
  if (isLive) return <span className="dbp-doctor-status live">• Live</span>
  // Check if we're within the schedule window to show "Not started" vs "Booking open"
  const now = new Date()
  const cur = now.getHours() * 60 + now.getMinutes()
  const parts = session.split('–').map(s => s.trim())
  if (parts.length < 2) return null
  const start = parse12h(parts[0])
  // Past the start time (including after the scheduled end) without the session being started.
  if (cur >= start) return <span className="dbp-doctor-status not-started">• Not started</span>
  return <span className="dbp-doctor-status booking">• Booking open</span>
}

const AptTooltip = ({ active, payload }: { active?: boolean; payload?: { name: string; value: number; fill: string }[] }) => {
  if (!active || !payload?.length) return null
  return (
    <div className="dbp-tooltip">
      {payload.map(p => (
        <div key={p.name} className="dbp-tooltip-row">
          <span className="dbp-tooltip-dot" style={{ background: p.fill }} />
          <span>{p.value}</span>
        </div>
      ))}
    </div>
  )
}

const months = ['Jan 25', 'Feb 25', 'Mar 25', 'Apr 25', 'May 25', 'Jun 25', 'Jul 25', 'Aug 25', 'Sep 25', 'Oct 25', 'Nov 25', 'Dec 25']

const DashboardPage: FC<{ onViewDoctor?: (d: DoctorDetail) => void }> = ({ onViewDoctor }) => {
  const { activeContext, setTodayDoctors } = useAppContext()
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [revenueMonth, setRevenueMonth] = useState('Jan 25')

  useEffect(() => {
    const id = activeContext?.medicalCenter.id
    if (!id) return
    getDashboard(id).then(res => {
      setData(res.data)
      if (res.data) setTodayDoctors(id, res.data.todayDoctors)
    }).catch(() => { }).finally(() => setLoading(false))
  }, [activeContext?.medicalCenter.id])

  const aptToday = (data?.todayAppointmentCounts.confirmedCount ?? 0) + (data?.todayAppointmentCounts.cancelledCount ?? 0)
  const activePatients = data?.patients.currentCount ?? 0
  const totalPatients = data?.patients.currentCount ?? 0
  const patientGrowth = data?.patients.growthPercentage ?? 0
  const monthlyGrowth = data?.monthlyAppointments.growthPercentage ?? 0

  const stats = [
    { label: "Today's Appointments", value: String(aptToday), icon: appointmentBlueIcon, sub: `${data?.todayAppointmentCounts.confirmedCount ?? 0} confirmed, ${data?.todayAppointmentCounts.cancelledCount ?? 0} cancelled` },
    { label: 'Active Patients', value: formatNum(activePatients), icon: patientsBlueIcon, badge: `${monthlyGrowth > 0 ? '+' : ''}${monthlyGrowth.toFixed(0)}%`, arrow: monthlyGrowth >= 0 ? upArrowGreen : downArrowRed, sub: 'this month', negative: monthlyGrowth < 0 },
    { label: 'Total Patients', value: formatNum(totalPatients), icon: patientsBlueIcon, badge: `${patientGrowth > 0 ? '+' : ''}${patientGrowth.toFixed(0)}%`, arrow: patientGrowth >= 0 ? upArrowGreen : downArrowRed, sub: 'From the last month', negative: patientGrowth < 0 },
    { label: 'Revenue', value: '₹0', icon: growIcon, badge: '+0%', arrow: upArrowGreen, sub: 'From the last month', negative: false },
  ]

  const appointmentData = (data?.yearlyAppointments ?? []).map(a => ({
    month: MONTH_SHORT[a.month] ?? a.month,
    active: a.confirmedCount,
    cancelled: a.cancelledCount,
  }))

  const revenueData = appointmentData.map(a => ({ month: a.month, value: 0 }))

  // A doctor can have multiple sessions today — pick the one that matters now:
  // a live session, else the next session that hasn't finished, else the last one.
  const pickSchedule = (schedules: DashboardData['todayDoctors'][number]['schedules']) => {
    if (!schedules.length) return undefined
    const toMin = (t: string) => { const [h, m] = t.slice(0, 5).split(':').map(Number); return h * 60 + m }
    const sorted = [...schedules].sort((a, b) => toMin(a.startTime) - toMin(b.startTime))
    const now = new Date()
    const cur = now.getHours() * 60 + now.getMinutes()
    return sorted.find(s => s.sessionStatus === 'live' || s.isLive)
      ?? sorted.find(s => s.sessionStatus !== 'ended' && toMin(s.stopTime) >= cur)
      ?? sorted[sorted.length - 1]
  }

  const nowMin = new Date().getHours() * 60 + new Date().getMinutes()
  const activeDoctors = (data?.todayDoctors ?? []).map(d => {
    const sch = pickSchedule(d.schedules)
    const live = sch?.sessionStatus === 'live' || (sch?.isLive ?? false)
    const stopMin = sch ? parse12h(to12h(sch.stopTime)) : 0
    // Done for the day: not live, and either ended or past its scheduled end.
    const finished = !!sch && !live && (sch.sessionStatus === 'ended' || nowMin > stopMin)
    return {
      finished,
      raw: d,
      name: d.name,
      avatar: d.profilePicture || doctorProfileImg,
      specialty: d.specialties[0]?.name ?? '—',
      session: sch ? `${to12h(sch.startTime)} – ${to12h(sch.stopTime)}` : '—',
      isLive: sch?.isLive ?? false,
      sessionStatus: sch?.sessionStatus,
      isOnLeave: d.isOnLeave,
    }
  })
    // Live / upcoming first, then doctors whose sessions are done, then on leave.
    .sort((a, b) => Number(a.isOnLeave) - Number(b.isOnLeave) || Number(a.finished) - Number(b.finished))

  if (loading) return (
    <div className="dbp-container">
      <div className="dbp-stats">
        {[...Array(4)].map((_, i) => (
          <div key={i} className="dbp-card">
            <div className="dbp-sk-row">
              <div className="dbp-sk dbp-sk-line" style={{ width: '60%' }} />
              <div className="dbp-sk dbp-sk-circle" />
            </div>
            <div className="dbp-sk dbp-sk-line" style={{ width: '40%', height: 36 }} />
            <div className="dbp-sk dbp-sk-line" style={{ width: '70%', height: 14 }} />
          </div>
        ))}
      </div>
      <div className="dbp-main">
        <div className="dbp-left">
          <div className="dbp-charts-row">
            <div className="dbp-chart-card dbp-chart-revenue">
              <div className="dbp-sk dbp-sk-line" style={{ width: '50%', marginBottom: 12 }} />
              <div className="dbp-sk dbp-sk-line" style={{ width: '35%', height: 28, marginBottom: 8 }} />
              <div className="dbp-sk dbp-sk-line" style={{ width: '55%', height: 14, marginBottom: 16 }} />
              <div className="dbp-sk dbp-sk-block" style={{ height: 200 }} />
            </div>
            <div className="dbp-chart-card dbp-chart-appointments">
              <div className="dbp-sk dbp-sk-line" style={{ width: '50%', marginBottom: 16 }} />
              <div className="dbp-sk dbp-sk-block" style={{ height: 200 }} />
            </div>
          </div>
          <div className="dbp-chart-card" style={{ marginTop: 16 }}>
            <div className="dbp-sk dbp-sk-line" style={{ width: '30%', marginBottom: 16 }} />
            <div className="dbp-doctors-grid">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="dbp-doctor-card">
                  <div className="dbp-doctor-top">
                    <div className="dbp-sk dbp-sk-avatar" />
                    <div style={{ flex: 1 }}>
                      <div className="dbp-sk dbp-sk-line" style={{ width: '80%', marginBottom: 8 }} />
                      <div className="dbp-sk dbp-sk-line" style={{ width: '50%' }} />
                    </div>
                  </div>
                  <div className="dbp-doctor-bottom">
                    <div className="dbp-sk dbp-sk-line" style={{ width: '90%' }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="dbp-right">
          <div className="dbp-sk dbp-sk-line" style={{ width: '70%', marginBottom: 16 }} />
          {[...Array(6)].map((_, i) => (
            <div key={i} className="dbp-apt-item" style={{ marginBottom: 12 }}>
              <div className="dbp-sk dbp-sk-avatar" style={{ width: 36, height: 36 }} />
              <div style={{ flex: 1 }}>
                <div className="dbp-sk dbp-sk-line" style={{ width: '70%', marginBottom: 6 }} />
                <div className="dbp-sk dbp-sk-line" style={{ width: '40%' }} />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )

  return (
    <div className="dbp-container">
      <div className="dbp-stats">
        {stats.map(s => (
          <div key={s.label} className="dbp-card">
            <div className="dbp-card-header">
              <span className="dbp-card-label">{s.label}</span>
              <div className="dbp-card-icon">
                <img src={s.icon} alt="" style={{ width: 16, height: 16 }} />
              </div>
            </div>
            <span className="dbp-card-value">{s.value}</span>
            <span className="dbp-card-sub">
              {s.badge && (
                <span className={`dbp-card-badge ${s.negative ? 'negative' : 'positive'}`}>
                  {s.badge} <img src={s.arrow} alt="" style={{ width: 14, height: 14 }} />
                </span>
              )}
              {s.sub}
            </span>
          </div>
        ))}
      </div>

      <div className="dbp-main">
        {/* Left 80% */}
        <div className="dbp-left">
          <div className="dbp-charts-row">
            {/* Total Revenue - 40% */}
            <div className="dbp-chart-card dbp-chart-revenue">
              <div className="dbp-chart-header">
                <h3 className="dbp-chart-title">Total Revenue</h3>
                <select className="dbp-month-select" value={revenueMonth} onChange={e => setRevenueMonth(e.target.value)}>
                  {months.map(m => <option key={m} value={m}>This Month {m}</option>)}
                </select>
              </div>
              <div className="dbp-revenue-amount">₹0</div>
              <div className="dbp-card-sub" style={{ marginBottom: 12 }}>
                <span className="dbp-card-badge positive">
                  +2% <img src={upArrowGreen} alt="" style={{ width: 14, height: 14 }} />
                </span>
                From this month
              </div>
              <ResponsiveContainer width="100%" height={200}>
                <AreaChart data={revenueData}>
                  <defs>
                    <linearGradient id="revenueGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#79B586" stopOpacity={1} />
                      <stop offset="95%" stopColor="#79B586" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis hide />
                  <Tooltip formatter={(v: number) => `₹${v.toLocaleString()}`} />
                  <Area type="linear" dataKey="value" stroke="none" fill="url(#revenueGrad)" dot={false} />
                </AreaChart>
              </ResponsiveContainer>
            </div>

            {/* Appointment Overview - 60% */}
            <div className="dbp-chart-card dbp-chart-appointments">
              <div className="dbp-chart-header">
                <h3 className="dbp-chart-title">Appointment Overview</h3>
                <div className="dbp-apt-legend">
                  <span className="dbp-legend-box" style={{ background: '#C1DAFF' }} />
                  <span className="dbp-legend-label">Cancelled</span>
                  <span className="dbp-legend-box" style={{ background: '#3B82F6' }} />
                  <span className="dbp-legend-label">Active</span>
                </div>
              </div>
              <ResponsiveContainer width="100%" height={200}>
                <BarChart data={appointmentData} barCategoryGap={10}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F0F0F0" />
                  <XAxis dataKey="month" tick={{ fontSize: 12 }} axisLine={false} tickLine={false} />
                  <YAxis hide />
                  <Tooltip content={<AptTooltip />} shared />
                  <Bar dataKey="active" name="Active" fill="#3B82F6" radius={[4, 4, 0, 0]} barSize={10} />
                  <Bar dataKey="cancelled" name="Cancelled" fill="#C1DAFF" radius={[4, 4, 0, 0]} barSize={10} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Today's Active Doctors */}
          <div className="dbp-chart-card" style={{ marginTop: 16 }}>
            <h3 className="dbp-chart-title">Today's Active Doctors</h3>
            <div className="dbp-doctors-grid">
              {activeDoctors.map((d, i) => (
                <div key={i} className="dbp-doctor-card">
                  <div className="dbp-doctor-top">
                    <img src={d.avatar} alt={d.name} className="dbp-doctor-avatar" onError={e => { (e.target as HTMLImageElement).src = doctorProfileImg }} />
                    <div className="dbp-doctor-info">
                      <span className="dbp-doctor-name">{d.name}</span>
                      <span className="dbp-doctor-specialty">{d.specialty}</span>
                    </div>
                  </div>
                  <div className="dbp-doctor-bottom">
                    {(() => {
                      // "Not available today" only when the doctor has no session today (and isn't on leave).
                      const unavailable = !d.isOnLeave && d.session === '—'
                      return unavailable
                        ? <span className="dbp-doctor-unavailable">Not available today</span>
                        : <div className="dbp-doctor-session-row">
                          <div>
                            <span className="dbp-doctor-session-label">Time:</span>
                            <span className="dbp-doctor-session">{d.session}</span>
                          </div>
                          <DoctorStatus session={d.session} isLive={d.isLive} isOnLeave={d.isOnLeave} sessionStatus={d.sessionStatus} />
                        </div>
                    })()}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right 20% */}
        <div className="dbp-right">
          <h3 className="dbp-chart-title">Today's Appointments</h3>
          <div className="dbp-apt-list">
            {(data?.todayAppointments ?? []).length === 0
              ? <p className="dbp-no-results">No appointments today.</p>
              : (data?.todayAppointments ?? []).map(a => (
                <div key={a.id} className="dbp-apt-item">
                  <img src={userProfileImg} alt={a.patient.name} className="dbp-apt-avatar" />
                  <div className="dbp-apt-info">
                    <span className="dbp-apt-name">{a.patient.name}</span>
                    <span className="dbp-apt-time">{a.doctor.name}</span>
                  </div>
                </div>
              ))
            }
          </div>
        </div>
      </div>
    </div>
  )
}

export default DashboardPage
