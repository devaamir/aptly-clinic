import type { FC } from 'react'
import { useState, useRef, useEffect, useCallback } from 'react'
import Badge from '../components/Badge'
import Modal from '../components/Modal'
import FormField from '../components/FormField'
import DoctorFormModal from '../components/DoctorFormModal'
import Toast from '../components/Toast'
import verifyTickGreen from '../assets/icons/verify-tick-green.svg'
import ModifyScheduleModal from '../components/ModifyScheduleModal'
import type { DoctorDetail, DoctorStatusLog, Leave } from '../services/types'
import { updateDoctorSchedule, getLeaves, getDoctorStatusHistory } from '../services/api'
import { leaveStatusProps, formatLeaveDate } from '../utils/leave'
import doctorProfileImg from '../assets/images/doctor-profile.png'
import patientsGreenIcon from '../assets/icons/patients-green-icon.svg'
import patientsRedIcon from '../assets/icons/patients-red-icon.svg'
import clockBlueIcon from '../assets/icons/clock-blue-icon.svg'
import qualificationIcon from '../assets/icons/qualification-icon.svg'
import experienceIcon from '../assets/icons/experience-icon.svg'
import phoneIcon from '../assets/icons/phone-icon-grey.svg'
import emailIcon from '../assets/icons/email-icon.svg'
import buildingIcon from '../assets/icons/building-icon.svg'
import dollarIcon from '../assets/icons/dollar-icon.svg'
import './DoctorProfile.css'
import { useFeature } from '../context/FeaturesContext'
import { firstSpecialtyName, formatDateTime, roleLabel } from '../utils/doctor'
import { useAppContext } from '../context/AppContext'


const statusProps = {
  Active: { bgColor: '#ECFDF3', textColor: '#027A48', dotColor: '#12B76A' },
  Inactive: { bgColor: '#F2F4F7', textColor: '#344054', dotColor: '#636A79' },
}

interface DoctorProfileProps {
  doctor: DoctorDetail
  onBack: () => void
  onEdit?: (updated: DoctorDetail) => void
}

const DoctorProfile: FC<DoctorProfileProps> = ({ doctor, onBack, onEdit }) => {
  const [activeTab, setActiveTab] = useState<'Overview' | 'Schedule' | 'Leaves' | 'Status History' | 'Documents'>('Overview')
  const { activeContext } = useAppContext()
  const disableOn = useFeature('doctors.disable')
  // Status in the active clinic; missing on an older backend = active
  const clinicLink = (doctor.medicalCenters ?? []).find(mc => mc.id === activeContext?.medicalCenter.id)
  const isInactive = clinicLink?.status === 'inactive'
  // History is readable even with the switch off, so show the tab once the backend knows about statuses
  const showHistory = disableOn || clinicLink?.status !== undefined

  const [history, setHistory] = useState<DoctorStatusLog[] | null>(null)
  const [historyError, setHistoryError] = useState(false)
  const loadHistory = useCallback(() => {
    setHistory(null)
    setHistoryError(false)
    getDoctorStatusHistory(doctor.id)
      .then(r => setHistory(r.data ?? []))
      .catch(() => setHistoryError(true))
  }, [doctor.id])
  useEffect(() => {
    if (activeTab === 'Status History') loadHistory()
  }, [activeTab, loadHistory])
  const [showEditDoctor, setShowEditDoctor] = useState(false)
  const [toast, setToast] = useState<string | null>(null)
  const showEdit = showEditDoctor

  // Leaves tab: this doctor's leaves in the active clinic, newest first, 20 per page
  const LEAVES_PAGE_SIZE = 20
  const [leaves, setLeaves] = useState<Leave[]>([])
  const [leavesPage, setLeavesPage] = useState(0)
  const [leavesHasMore, setLeavesHasMore] = useState(false)
  const [leavesLoading, setLeavesLoading] = useState(false)
  const [leavesError, setLeavesError] = useState(false)
  const leavesReqRef = useRef(0)

  const loadLeaves = useCallback(async (page: number) => {
    const req = ++leavesReqRef.current
    setLeavesLoading(true)
    setLeavesError(false)
    try {
      const res = await getLeaves({ doctorId: doctor.id, page, limit: LEAVES_PAGE_SIZE })
      if (req !== leavesReqRef.current) return
      setLeaves(prev => page === 1 ? res.data : [...prev, ...res.data.filter(l => !prev.some(p => p.id === l.id))])
      setLeavesPage(page)
      setLeavesHasMore(res.pagination?.hasNextPage ?? false)
    } catch {
      if (req === leavesReqRef.current) setLeavesError(true)
    } finally {
      if (req === leavesReqRef.current) setLeavesLoading(false)
    }
  }, [doctor.id])

  // Fresh load each time the tab opens or the doctor changes
  useEffect(() => {
    if (activeTab === 'Leaves') loadLeaves(1)
  }, [activeTab, loadLeaves])

  const to12Hour = (time: string) => {
    const [h, m] = time.slice(0, 5).split(':')
    const hour = parseInt(h)
    const ampm = hour >= 12 ? 'PM' : 'AM'
    const h12 = hour % 12 || 12
    return `${h12}:${m} ${ampm}`
  }

  const allSchedules = (doctor.medicalCenters ?? []).flatMap(mc => mc.schedules ?? []).filter(Boolean)

  const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
  const weekSchedule = DAYS.map(day => {
    const sessions = allSchedules.filter(s => s.dayOfWeek.toLowerCase() === day.toLowerCase())
    return { day, short: day.slice(0, 3), sessions }
  })

  const [showModify, setShowModify] = useState(false)
  const schedulesOn = useFeature('doctors.schedules')

  return (
    <div className="dp-container">
      <div className="dp-body">
        {/* Profile Card */}
        <div className="dp-profile-card">
          <img src={doctor.profilePicture || doctorProfileImg} alt={doctor.name} className="dp-avatar" />
          <div className="dp-profile-info">
            <div className="dp-name-row">
              <span className="dp-name">{doctor.name}</span>
              <Badge text={isInactive ? 'Inactive' : 'Active'} {...statusProps[isInactive ? 'Inactive' : 'Active']} />
              <button className="dp-edit-btn" onClick={() => setShowEditDoctor(true)}>Edit Doctor</button>
            </div>
            <span className="dp-specialty">{firstSpecialtyName(doctor.specialties) ?? ''}</span>
            <div className="dp-info-row">
              {[
                { icon: qualificationIcon, value: doctor.qualifications.map(q => q.name).join(', ') || '—' },
                { icon: experienceIcon, value: `${doctor.yearsOfExperience} yrs` },
                { icon: phoneIcon, value: doctor.phoneNumber },
              ].map((item, i) => (
                <div key={i} className="dp-info-item">
                  <img src={item.icon} alt="" />
                  <span className="dp-info-value">{item.value}</span>
                </div>
              ))}
            </div>
            <div className="dp-info-row">
              {[
                { icon: emailIcon, value: doctor.emailAddress },
                { icon: buildingIcon, value: doctor.medicalSystem?.name ?? '—' },
                { icon: dollarIcon, value: doctor.consultationFee ? `₹${doctor.consultationFee}` : '—' },
              ].map((item, i) => (
                <div key={i} className="dp-info-item">
                  <img src={item.icon} alt="" />
                  <span className="dp-info-value">{item.value}</span>
                </div>
              ))}
            </div>
            <div className="dp-meta-text">
              Doctor ID: {doctor.referenceId} &bull; Joined {new Date(doctor.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
            </div>
          </div>
        </div>

        {/* Tabs */}
        <div className="dp-tabs">
          {(['Overview', 'Schedule', 'Leaves', 'Status History', 'Documents'] as const).filter(t => t !== 'Status History' || showHistory).map(tab => (
            <button key={tab} className={`dp-tab ${activeTab === tab ? 'active' : ''}`} onClick={() => setActiveTab(tab)}>{tab}</button>
          ))}
        </div>

        {/* Tab Content */}
        {activeTab === 'Overview' && (
          <div className="dp-overview">
            {/* Left 70% */}
            <div className="dp-overview-left">
              <div className="dp-stats-row">
                {[
                  { label: 'Monthly Patients', value: '0', icon: patientsGreenIcon },
                  { label: 'Total Patients', value: '0', icon: patientsRedIcon },
                  { label: 'Avg Time / Patient', value: `${doctor.estimateConsultationTime} min`, icon: clockBlueIcon },
                ].map(s => (
                  <div key={s.label} className="dp-stat-card">
                    <img src={s.icon} alt="" style={{ width: 20, height: 20, marginBottom: 8 }} />
                    <span className="dp-stat-value">{s.value}</span>
                    <span className="dp-stat-label">{s.label}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Right 30% */}
            <div className="dp-overview-right">
              <div className="dp-schedule-card">
                <div className="dp-schedule-title">This Week's Schedule</div>
                {weekSchedule.map((item) => (
                  <div key={item.short}>
                    <div className={`dp-schedule-row ${item.sessions.length === 0 ? 'dp-schedule-row-off' : ''}`}>
                      <span className="dp-schedule-day">{item.short}</span>
                      <div className="dp-schedule-sessions">
                        {item.sessions.length === 0
                          ? <span className="dp-schedule-off">Off</span>
                          : item.sessions.map(s => <span key={s.id} className="dp-schedule-session">{to12Hour(s.startTime)} – {to12Hour(s.stopTime)}</span>)
                        }
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
        {activeTab === 'Schedule' && (
          <div className="dp-schedule-tab">
            <div className="dp-schedule-tab-header">
              <span className="dp-schedule-tab-title">This Week's Schedule</span>
              {schedulesOn && <button className="dp-modify-btn" onClick={() => setShowModify(true)}>Modify Schedule</button>}
            </div>
            <div className="dp-week-grid">
              {weekSchedule.map(item => (
                <div key={item.day} className="dp-day-card">
                  <div className="dp-day-card-header">
                    <span className="dp-day-card-name">{item.day}</span>
                    <span className={`dp-day-badge ${item.sessions.length === 0 ? 'off' : ''}`}>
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
        )}
        {activeTab === 'Leaves' && (
          <div className="dp-schedule-tab">
            <div className="dp-schedule-tab-header">
              <span className="dp-schedule-tab-title">Leave History</span>
            </div>
            <table className="dp-table">
              <colgroup>
                <col style={{ width: '14%' }} />
                <col style={{ width: '22%' }} />
                <col style={{ width: '16%' }} />
                <col />
                <col style={{ width: '14%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>APPLIED ON</th>
                  <th>LEAVE DATES</th>
                  <th>DURATION</th>
                  <th>REASON</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {leaves.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="dp-leaves-empty">
                      {leavesLoading ? 'Loading leaves…' : leavesError ? (
                        <>Couldn't load leaves. <button type="button" className="dp-leaves-link" onClick={() => loadLeaves(1)}>Try again</button></>
                      ) : 'No leaves yet.'}
                    </td>
                  </tr>
                ) : leaves.map(l => (
                  <tr key={l.id}>
                    <td>{formatLeaveDate(l.appliedDate)}</td>
                    <td>
                      {l.startDate === l.endDate
                        ? formatLeaveDate(l.startDate)
                        : `${formatLeaveDate(l.startDate)} – ${formatLeaveDate(l.endDate)}`}
                    </td>
                    <td>{l.duration}</td>
                    <td className="dp-leaves-reason">
                      {l.reason || '—'}
                      {l.status === 'Rejected' && l.rejectionReason && (
                        <span className="dp-leaves-rejection">Rejected: {l.rejectionReason}</span>
                      )}
                    </td>
                    <td><Badge text={l.status} {...leaveStatusProps[l.status]} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {leaves.length > 0 && (leavesHasMore || leavesError) && (
              <div className="dp-leaves-more">
                {leavesError && <span className="dp-leaves-error">Couldn't load more leaves.</span>}
                <button type="button" className="dp-modify-btn" disabled={leavesLoading} onClick={() => loadLeaves(leavesPage + 1)}>
                  {leavesLoading ? 'Loading…' : leavesError ? 'Try again' : 'Load more'}
                </button>
              </div>
            )}
          </div>
        )}
        {activeTab === 'Status History' && (
          <div className="dp-schedule-tab">
            <div className="dp-schedule-tab-header">
              <span className="dp-schedule-tab-title">Status History</span>
            </div>
            <table className="dp-table">
              <colgroup>
                <col style={{ width: '22%' }} />
                <col style={{ width: '12%' }} />
                <col style={{ width: '22%' }} />
                <col />
                <col style={{ width: '16%' }} />
              </colgroup>
              <thead>
                <tr>
                  <th>DATE</th>
                  <th>ACTION</th>
                  <th>BY</th>
                  <th>REASON</th>
                  <th>CANCELLED</th>
                </tr>
              </thead>
              <tbody>
                {!history || history.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="dp-leaves-empty">
                      {historyError ? (
                        <>Couldn't load the history. <button type="button" className="dp-leaves-link" onClick={loadHistory}>Try again</button></>
                      ) : !history ? 'Loading history…' : 'This doctor has never been disabled at this clinic.'}
                    </td>
                  </tr>
                ) : history.map((h, i) => (
                  <tr key={`${h.createdAt}-${i}`}>
                    <td>{formatDateTime(h.createdAt)}</td>
                    <td>
                      <Badge text={h.action === 'disabled' ? 'Disabled' : 'Enabled'} {...statusProps[h.action === 'disabled' ? 'Inactive' : 'Active']} />
                    </td>
                    <td>{h.performedBy ? `${h.performedBy.name}${roleLabel(h.performedBy.role) ? ` (${roleLabel(h.performedBy.role)})` : ''}` : '—'}</td>
                    <td className="dp-leaves-reason">{h.reason || '—'}</td>
                    <td>{h.action === 'disabled' ? `${h.cancelledAppointmentCount} appointment${h.cancelledAppointmentCount === 1 ? '' : 's'}` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {activeTab === 'Documents' && <div className="dp-tab-placeholder">Documents content coming soon.</div>}
      </div>

      {showEdit && (
        <DoctorFormModal
          doctor={doctor}
          onClose={() => setShowEditDoctor(false)}
          onUpdated={(updated, added) => {
            onEdit?.(updated)
            setShowEditDoctor(false)
            if (added.length) setToast(`Added to clinic: ${added.map(s => s.name).join(', ')}`)
          }}
        />
      )}
      {toast && <Toast message={toast} onClose={() => setToast(null)} icon={<img src={verifyTickGreen} alt="" />} />}

      {showModify && (
        <ModifyScheduleModal
          schedules={allSchedules}
          subtitle={doctor.name}
          onClose={() => setShowModify(false)}
          onSave={async body => {
            const response = await updateDoctorSchedule(doctor.id, body)
            if (response.success) {
              if (doctor.medicalCenters?.[0]) doctor.medicalCenters[0].schedules = response.data ?? []
              setShowModify(false)
            }
          }}
        />
      )}
    </div>
  )
}

export default DoctorProfile
