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

import type { DashboardRevenue, DoctorDetail, SessionStatus } from '../services/types'
import { formatRupees } from '../utils/payment'
import { useFeature } from '../context/FeaturesContext'
import { firstSpecialtyName } from '../utils/doctor'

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
  // isLive now comes from the session table on the backend (not appointment counts).
  // Trust it directly — do not override with a client-side time calculation.
  if (sessionStatus !== 'not_started' && isLive) return <span className="dbp-doctor-status live">• Live</span>
  // Not live yet ('not_started' or no status): before the start time it's "Booking open",
  // from the start time on the doctor is late, so "Not started".
  const now = new Date()
  const cur = now.getHours() * 60 + now.getMinutes()
  const parts = session.split('–').map(s => s.trim())
  const start = parts.length >= 2 ? parse12h(parts[0]) : NaN
  if (Number.isNaN(start)) return sessionStatus === 'not_started' ? <span className="dbp-doctor-status not-started">• Not started</span> : null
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

// "2026-12" → "Dec 2026"
const monthName = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })
const pct = (g: number) => `${g > 0 ? '+' : ''}${Number.isInteger(g) ? g : g.toFixed(1)}%`
/** % change, null when there's nothing to compare with (same rule as the backend) */
const growthOf = (cur: number, prev: number) => (prev === 0 ? null : Math.round(((cur - prev) / Math.abs(prev)) * 1000) / 10)

const RevenueTooltip = ({ active, payload }: { active?: boolean; payload?: { payload: DashboardRevenue['selectedMonth']['daily'][number] }[] }) => {
  if (!active || !payload?.length) return null
  const d = payload[0].payload
  return (
    <div className="dbp-tooltip dbp-rev-tooltip">
      <div className="dbp-rev-tooltip-date">{new Date(`${d.date}T00:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</div>
      <div className="dbp-rev-tooltip-amt">{formatRupees(d.net)}</div>
      <div className="dbp-rev-tooltip-sub">{d.paidCount} paid{d.refunded > 0 ? ` · ${formatRupees(d.refunded)} refunded` : ''}</div>
    </div>
  )
}

const DashboardPage: FC<{ onViewDoctor?: (d: DoctorDetail) => void; onOpenAnalytics?: () => void }> = ({ onViewDoctor, onOpenAnalytics }) => {
  const paymentsOn = useFeature('payments')
  const { activeContext, setTodayDoctors } = useAppContext()
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  // Month shown in Total Revenue ('' = the current month, which the first load returns)
  const [revenueMonth, setRevenueMonth] = useState('')
  const [revenueLoading, setRevenueLoading] = useState(false)

  useEffect(() => {
    const id = activeContext?.medicalCenter.id
    if (!id) return
    getDashboard(id).then(res => {
      setData(res.data)
      if (res.data) setTodayDoctors(id, res.data.todayDoctors)
    }).catch(() => { }).finally(() => setLoading(false))
    setRevenueMonth('')
  }, [activeContext?.medicalCenter.id])

  // Picking another month only swaps revenue.selectedMonth
  const pickRevenueMonth = (month: string) => {
    const id = activeContext?.medicalCenter.id
    if (!id) return
    setRevenueMonth(month)
    setRevenueLoading(true)
    getDashboard(id, month).then(res => {
      const next = res.data?.revenue
      if (next) setData(cur => (cur ? { ...cur, revenue: { ...(cur.revenue ?? next), selectedMonth: next.selectedMonth } } : cur))
    }).catch(() => { }).finally(() => setRevenueLoading(false))
  }

  // Every token booked for today, so the number matches its "confirmed, cancelled, moved" breakdown
  const aptToday = (data?.todayAppointmentCounts.confirmedCount ?? 0) + (data?.todayAppointmentCounts.cancelledCount ?? 0)
    + (data?.todayAppointmentCounts.movedCount ?? 0)
  const activePatients = data?.patients.currentCount ?? 0
  const totalPatients = data?.patients.currentCount ?? 0
  const patientGrowth = data?.patients.growthPercentage ?? 0
  const monthlyGrowth = data?.monthlyAppointments.growthPercentage ?? 0

  type Stat = { label: string; value: string; icon: string; sub: string; badge?: string; arrow?: string; negative?: boolean }
  const stats: Stat[] = [
    { label: "Today's Appointments", value: String(aptToday), icon: appointmentBlueIcon, sub: `${data?.todayAppointmentCounts.confirmedCount ?? 0} confirmed, ${data?.todayAppointmentCounts.cancelledCount ?? 0} cancelled${data?.todayAppointmentCounts.movedCount ? `, ${data.todayAppointmentCounts.movedCount} moved` : ''}` },
    { label: 'Active Patients', value: formatNum(activePatients), icon: patientsBlueIcon, badge: `${monthlyGrowth > 0 ? '+' : ''}${monthlyGrowth.toFixed(0)}%`, arrow: monthlyGrowth >= 0 ? upArrowGreen : downArrowRed, sub: 'this month', negative: monthlyGrowth < 0 },
    { label: 'Total Patients', value: formatNum(totalPatients), icon: patientsBlueIcon, badge: `${patientGrowth > 0 ? '+' : ''}${patientGrowth.toFixed(0)}%`, arrow: patientGrowth >= 0 ? upArrowGreen : downArrowRed, sub: 'From the last month', negative: patientGrowth < 0 },
  ]
  // Only for roles that handle payments (the backend leaves revenue out otherwise)
  // Hidden when the clinic has payments switched off
  const revenue = paymentsOn ? data?.revenue : undefined
  if (revenue) {
    const g = revenue.thisMonth.growthPercentage
    stats.push({
      label: 'Revenue this month',
      value: formatRupees(revenue.thisMonth.net),
      icon: growIcon,
      badge: g != null ? pct(g) : revenue.thisMonth.net > 0 ? 'New' : '',
      arrow: g != null ? (g >= 0 ? upArrowGreen : downArrowRed) : '',
      sub: revenue.thisMonth.compareLabel,
      negative: g != null && g < 0,
    })
  }

  const appointmentData = (data?.yearlyAppointments ?? []).map(a => ({
    month: MONTH_SHORT[a.month] ?? a.month,
    active: a.confirmedCount,
    cancelled: a.cancelledCount,
  }))

  // Total Revenue card: the picked month, compared with the month before (current month: same days of last month)
  const selMonth = revenue?.selectedMonth
  const isCurrentMonth = !!revenue && selMonth?.month === revenue.thisMonth.startDate.slice(0, 7)
  const revCompare = (() => {
    if (!revenue || !selMonth) return null
    if (isCurrentMonth) return { growth: revenue.thisMonth.growthPercentage, label: revenue.thisMonth.compareLabel }
    const i = revenue.months.findIndex(m => m.month === selMonth.month)
    if (i <= 0) return null
    const prev = revenue.months[i - 1]
    return { growth: growthOf(selMonth.net, prev.net), label: `vs ${prev.label}` }
  })()
  const revenueData = (selMonth?.daily ?? []).map(d => ({ ...d, day: Number(d.date.slice(8)) }))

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
      specialty: firstSpecialtyName(d.specialties) ?? '—',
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
      <div className={`dbp-stats${stats.length === 3 ? ' dbp-stats--3' : ''}`}>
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
                  {s.badge} {s.arrow && <img src={s.arrow} alt="" style={{ width: 14, height: 14 }} />}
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
            {/* Total Revenue - 40%. Hidden for roles without payment access */}
            {revenue && selMonth && (
            <div className={`dbp-chart-card dbp-chart-revenue${revenueLoading ? ' dbp-rev-loading' : ''}`}>
              <div className="dbp-chart-header">
                <h3 className="dbp-chart-title">Total Revenue</h3>
                <select className="dbp-month-select" aria-label="Revenue month"
                  value={revenueMonth || selMonth.month} onChange={e => pickRevenueMonth(e.target.value)}>
                  {revenue.availableMonths.map((m, i) => (
                    <option key={m} value={m}>{i === 0 && m === revenue.thisMonth.startDate.slice(0, 7) ? `This month · ${monthName(m)}` : monthName(m)}</option>
                  ))}
                </select>
              </div>
              <div className="dbp-revenue-amount">{formatRupees(selMonth.net)}</div>
              <div className="dbp-card-sub" style={{ marginBottom: 4 }}>
                {revCompare && (revCompare.growth != null ? (
                  <span className={`dbp-card-badge ${revCompare.growth < 0 ? 'negative' : 'positive'}`}>
                    {pct(revCompare.growth)} <img src={revCompare.growth < 0 ? downArrowRed : upArrowGreen} alt="" style={{ width: 14, height: 14 }} />
                  </span>
                ) : selMonth.net > 0 ? <span className="dbp-card-badge positive">New</span> : null)}
                {revCompare?.label}
              </div>
              <div className="dbp-rev-meta">
                {selMonth.paidCount} paid visit{selMonth.paidCount === 1 ? '' : 's'}
                {selMonth.refunded > 0 && <> · {formatRupees(selMonth.refunded)} refunded</>}
              </div>
              {selMonth.collected === 0 && selMonth.refunded === 0 ? (
                <div className="dbp-rev-empty">No payments recorded {isCurrentMonth ? 'this month yet' : `in ${selMonth.label}`}.</div>
              ) : (
              <ResponsiveContainer width="100%" height={180}>
                <AreaChart data={revenueData} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
                  <defs>
                    <linearGradient id="revenueGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#12B76A" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#12B76A" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F0F0F0" />
                  <XAxis dataKey="day" tick={{ fontSize: 11, fill: '#7E8695' }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={16} />
                  <YAxis hide />
                  <Tooltip content={<RevenueTooltip />} cursor={{ stroke: '#C1C7D0', strokeDasharray: '3 3' }} />
                  <Area type="monotone" dataKey="net" stroke="#039855" strokeWidth={2} fill="url(#revenueGrad)" dot={false} activeDot={{ r: 4, stroke: '#fff', strokeWidth: 2 }} />
                </AreaChart>
              </ResponsiveContainer>
              )}
              {onOpenAnalytics && (
                <button type="button" className="dbp-rev-link" onClick={onOpenAnalytics}>View analytics →</button>
              )}
            </div>
            )}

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
          {/* The server sends only tokens still waiting (first 10), not every booking of the day */}
          <h3 className="dbp-chart-title">Waiting now</h3>
          <div className="dbp-apt-list">
            {(data?.todayAppointments ?? []).length === 0
              ? <p className="dbp-no-results">No patients waiting right now.</p>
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
