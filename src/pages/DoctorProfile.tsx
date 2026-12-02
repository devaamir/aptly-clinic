import type { FC } from 'react'
import { useState, useRef } from 'react'
import Badge from '../components/Badge'
import Modal from '../components/Modal'
import FormField from '../components/FormField'
import DoctorFormModal from '../components/DoctorFormModal'
import ModifyScheduleModal from '../components/ModifyScheduleModal'
import type { DoctorDetail } from '../services/types'
import { updateDoctorSchedule } from '../services/api'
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
  const [activeTab, setActiveTab] = useState<'Overview' | 'Schedule' | 'Leaves' | 'Documents'>('Overview')
  const [showEditDoctor, setShowEditDoctor] = useState(false)
  const showEdit = showEditDoctor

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

  return (
    <div className="dp-container">
      <div className="dp-body">
        {/* Profile Card */}
        <div className="dp-profile-card">
          <img src={doctor.profilePicture || doctorProfileImg} alt={doctor.name} className="dp-avatar" />
          <div className="dp-profile-info">
            <div className="dp-name-row">
              <span className="dp-name">{doctor.name}</span>
              <Badge text="Active" {...statusProps['Active']} />
              <button className="dp-edit-btn" onClick={() => setShowEditDoctor(true)}>Edit Doctor</button>
            </div>
            <span className="dp-specialty">{doctor.specialties[0]?.name ?? ''}</span>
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
          {(['Overview', 'Schedule', 'Leaves', 'Documents'] as const).map(tab => (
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
              <button className="dp-modify-btn" onClick={() => setShowModify(true)}>Modify Schedule</button>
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
                <col style={{ width: '5%' }} />
                <col style={{ width: '10%' }} />
                <col style={{ width: '5%' }} />
                <col style={{ width: '5%' }} />
                <col style={{ width: '5%' }} />
                <col style={{ width: '25%' }} />
                <col />
              </colgroup>
              <thead>
                <tr>
                  <th>APPLIED DATE</th>
                  <th>REASON</th>
                  <th>START DATE</th>
                  <th>END DATE</th>
                  <th>DURATION</th>
                  <th>STATUS</th>
                </tr>
              </thead>
              <tbody>
                {[].length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: '#A0A5B1', fontFamily: 'Manrope', padding: '32px 0', fontSize: 13 }}>
                      No leave history found.
                    </td>
                  </tr>
                ) : null}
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
          onUpdated={updated => { onEdit?.(updated); setShowEditDoctor(false) }}
        />
      )}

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
