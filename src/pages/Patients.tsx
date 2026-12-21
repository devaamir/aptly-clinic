import type { FC } from 'react'
import { useState, useEffect } from 'react'
import PageHeader from '../components/PageHeader'
import InputBox from '../components/InputBox'
import Badge from '../components/Badge'
import SlidePanel from '../components/SlidePanel'
import PatientHistory from '../components/PatientHistory'
import { useFeatures } from '../context/FeaturesContext'
import ScheduleAppointmentModal from '../components/ScheduleAppointmentModal'
import { getPatients } from '../services/api'
import type { Patient as ApiPatient } from '../services/types'
import { useAppContext } from '../context/AppContext'
import { ageFromDob, ageShortFromDob, ageTextFromDob, formatDob, formatGender } from '../utils/patient'
import upDownArrow from '../assets/icons/up-down-arrow.svg'
import exportIcon from '../assets/icons/export-icon.svg'
import importIcon from '../assets/icons/import-icon.svg'
import dotsIcon from '../assets/icons/3dots-icon.svg'
import searchIcon from '../assets/icons/search-icon.svg'
import sortIcon from '../assets/icons/sort-icon.svg'
import reloadIcon from '../assets/icons/reload-icon.svg'
import userProfileImg from '../assets/images/user-profile.png'
import folderIcon from '../assets/images/folder-icon.png'
import './Patients.css'

interface Patient {
  id: string
  /** UUID, for API calls (id is the short reference shown on screen) */
  uuid: string
  api: ApiPatient
  name: string
  avatar: string
  phone: string
  gender: string
  dob: string
  age: number | null
  rawDob: string | null
  lastVisit: string
  status: 'Active' | 'Inactive'
}

const statusProps: Record<Patient['status'], { bgColor: string; textColor: string; dotColor: string }> = {
  Active: { bgColor: '#ECFDF3', textColor: '#027A48', dotColor: '#12B76A' },
  Inactive: { bgColor: '#F2F4F7', textColor: '#344054', dotColor: '#636A79' },
}

const mapPatient = (p: ApiPatient): Patient => ({
  id: p.referenceId,
  uuid: p.id,
  api: p,
  name: p.name,
  avatar: userProfileImg,
  phone: p.phoneNumber,
  gender: formatGender(p.gender),
  dob: formatDob(p.dateOfBirth),
  age: ageFromDob(p.dateOfBirth),
  rawDob: p.dateOfBirth ?? null,
  // Latest completed visit; null when they've never been seen
  lastVisit: p.lastVisitDate
    ? new Date(`${p.lastVisitDate}T00:00:00+05:30`).toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric', timeZone: 'Asia/Kolkata' })
    : '—',
  status: p.deletedAt ? 'Inactive' : 'Active',
})

const Patients: FC = () => {
  const { activeContext } = useAppContext()
  const [patients, setPatients] = useState<Patient[]>([])
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null)
  const [scheduleFor, setScheduleFor] = useState<Patient | null>(null)
  // Set when Schedule Appointment opens from a history row's "Book follow-up"
  const [followUpOf, setFollowUpOf] = useState<string | null>(null)
  const [historyKey, setHistoryKey] = useState(0)
  const { isEnabled } = useFeatures()
  const bookingOn = isEnabled('booking')

  const [loading, setLoading] = useState(true)

  const fetchPatients = () => {
    setLoading(true)
    getPatients().then(res => {
      if (res.success) setPatients(res.data.map(mapPatient))
    }).catch(() => {}).finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchPatients()
  }, [activeContext?.medicalCenter.id])

  const filtered = patients.filter(p =>
    !searchQuery.trim() ||
    p.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    p.phone.includes(searchQuery)
  )

  return (
    <div className="pat-container">
      <PageHeader
        title="Patients"
        actions={
          <div className="pat-icon-group">
            <div className="pat-search">
              <InputBox
                type="text"
                placeholder="Search patient..."
                leftIcon={<img src={searchIcon} alt="" />}
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                rightIcon={searchQuery ? <span className="pat-search-clear" onClick={() => setSearchQuery('')}>✕</span> : undefined}
              />
            </div>
            {/* <button className="pat-icon-btn"><img src={sortIcon} alt="sort" /></button> */}
            {/* <button className="pat-icon-btn"><img src={upDownArrow} alt="sort order" /></button> */}
            {/* <button className="pat-icon-btn"><img src={exportIcon} alt="export" /></button> */}
            {/* <button className="pat-icon-btn"><img src={importIcon} alt="import" /></button> */}
            <button className="pat-icon-btn" onClick={fetchPatients}><img src={reloadIcon} alt="reload" /></button>
          </div>
        }
      />

      <div className="pat-main-card pat-table-card">
        {loading ? (
          <div className="pat-loader-wrap">
            <div className="pat-loader" />
          </div>
        ) : (
        <table className="pat-table">
          {filtered.length > 0 && (
          <colgroup>
            <col style={{ width: '5%' }} />
            <col style={{ width: '14%' }} />
            <col style={{ width: '3%' }} />
            <col style={{ width: '5%' }} />
            <col style={{ width: '5%' }} />
            <col style={{ width: '10%' }} />
            <col style={{ width: '20%' }} />
            <col />
          </colgroup>
          )}
          <thead>
            <tr>
              <th className="pat-label">PATIENT ID</th>
              <th className="pat-label">PATIENT</th>
              <th className="pat-label">AGE</th>
              <th className="pat-label">GENDER</th>
              <th className="pat-label">DATE OF BIRTH</th>
              <th className="pat-label">LAST VISIT</th>
              <th className="pat-label">STATUS</th>
              <th className="pat-label"></th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="pat-no-results">
                  <div className="pat-empty-state">
                    <img src={folderIcon} alt="No patients" className="pat-empty-icon" />
                    <span className="pat-empty-title">No Records Found</span>
                    <span className="pat-empty-sub">We couldn't find anything matching your criteria. Try changing your filters or add something new.</span>
                  </div>
                </td>
              </tr>
            ) : filtered.map(p => (
              <tr key={p.id}>
                <td className="pat-id">{p.id}</td>
                <td>
                  <div className="pat-patient-cell">
                    <img src={p.avatar} alt={p.name} className="pat-avatar" />
                    <div>
                      <div className="pat-name">{p.name}</div>
                      <div className="pat-phone">{p.phone}</div>
                    </div>
                  </div>
                </td>
                <td className="pat-cell">{ageShortFromDob(p.rawDob)}</td>
                <td className="pat-cell">{p.gender}</td>
                <td className="pat-cell">{p.dob}</td>
                <td className="pat-cell">{p.lastVisit}</td>
                <td><Badge text={p.status} {...statusProps[p.status]} /></td>
                <td>
                  <button className="pat-dots-btn" onClick={() => setSelectedPatient(p)}><img src={dotsIcon} alt="more" /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        )}
      </div>

      {selectedPatient && (
        <SlidePanel title="Patient Details" onClose={() => setSelectedPatient(null)}>
          <div className="apt-detail-hero">
            <div className="apt-detail-hero-top">
              <img src={selectedPatient.avatar} alt={selectedPatient.name} className="apt-detail-avatar" />
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div className="apt-detail-name">{selectedPatient.name}</div>
                  <Badge text={selectedPatient.status} {...statusProps[selectedPatient.status]} />
                </div>
                <div className="apt-detail-id">{selectedPatient.id}</div>
              </div>
            </div>
            <div className="apt-detail-info-row">
              {[
                { label: 'Phone Number', value: selectedPatient.phone },
                { label: 'Gender', value: selectedPatient.gender },
                { label: 'Date of Birth', value: selectedPatient.dob },
                { label: 'Age', value: ageTextFromDob(selectedPatient.rawDob) },
              ].map((item, i, arr) => (
                <div key={item.label} className="apt-detail-info-item">
                  <span className="apt-detail-info-label">{item.label}</span>
                  <span className="apt-detail-info-value">{item.value}</span>
                  {i < arr.length - 1 && <div className="apt-detail-info-divider" />}
                </div>
              ))}
            </div>
          </div>

          {isEnabled('patients.history') ? (
            <PatientHistory
              key={selectedPatient.uuid}
              patientId={selectedPatient.uuid}
              patientName={selectedPatient.name}
              reloadKey={historyKey}
              onSchedule={bookingOn ? () => setScheduleFor(selectedPatient) : undefined}
              onFollowUp={bookingOn ? id => { setFollowUpOf(id); setScheduleFor(selectedPatient) } : undefined}
            />
          ) : bookingOn && (
            <div style={{ padding: '16px 0 0' }}>
              <button className="ip-btn ip-submit" style={{ width: '100%' }} onClick={() => setScheduleFor(selectedPatient)}>
                Schedule Appointment
              </button>
            </div>
          )}
        </SlidePanel>
      )}

      {scheduleFor && (
        <ScheduleAppointmentModal
          initialPatient={scheduleFor.api}
          followUpOf={followUpOf ?? undefined}
          onClose={() => { setScheduleFor(null); setFollowUpOf(null) }}
          onCreated={() => { setHistoryKey(k => k + 1); fetchPatients() }}
        />
      )}
    </div>
  )
}

export default Patients
