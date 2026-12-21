import type { FC } from 'react'
import { useState, useRef, useEffect } from 'react'
import DoctorSchedules from './DoctorSchedules'
import InputBox from '../components/InputBox'
import Modal from '../components/Modal'
import DoctorFormModal from '../components/DoctorFormModal'
import DoctorStatusModal from '../components/DoctorStatusModal'
import { getDoctors, getDoctor, deleteDoctor } from '../services/api'
import type { AppointmentDoctor, DoctorDetail, DoctorStatusResult, StatusActor } from '../services/types'
import { useAppContext } from '../context/AppContext'
import searchIcon from '../assets/icons/search-icon.svg'
import sortIcon from '../assets/icons/sort-icon.svg'
import reloadIcon from '../assets/icons/reload-icon.svg'
import upDownArrow from '../assets/icons/up-down-arrow.svg'
import Toast from '../components/Toast'
import verifyTickGreen from '../assets/icons/verify-tick-green.svg'
import addIcon from '../assets/icons/add-icon-white.svg'
import dotsIcon from '../assets/icons/3dots-icon.svg'
import doctorProfileImg from '../assets/images/doctor-profile.png'
import folderIcon from '../assets/images/folder-icon.png'
import './Doctors.css'
import { useFeature, useFeatures } from '../context/FeaturesContext'
import { firstSpecialtyName, apiError, formatDateTime } from '../utils/doctor'

interface Doctor {
  id: string
  doctorUuid: string
  name: string
  avatar: string
  specialty: string
  phone: string
  email: string
  experience: string
  status: 'Active' | 'Inactive'
  pending: boolean          // invitation not accepted yet
  hasAppointments: boolean  // any appointment at this clinic, any status
  disabledAt: string | null
  disabledBy: StatusActor | null
  disableReason: string | null
}

const mapDoctor = (d: AppointmentDoctor): Doctor => ({
  id: d.referenceId,
  doctorUuid: d.id,
  name: d.name,
  avatar: d.profilePicture || doctorProfileImg,
  specialty: firstSpecialtyName(d.specialties) ?? '',
  phone: d.phoneNumber || '',
  email: d.emailAddress,
  experience: `${d.yearsOfExperience} yrs`,
  status: d.status === 'inactive' ? 'Inactive' : 'Active',
  pending: d.invitationStatus === 'pending',
  hasAppointments: d.hasAppointments === true,
  disabledAt: d.disabledAt ?? null,
  disabledBy: d.disabledBy ?? null,
  disableReason: d.disableReason ?? null,
})

/** "Disabled 16 Dec 2026, 7:14 PM by Sarah" */
const disabledLine = (d: Doctor) =>
  d.disabledAt ? `Disabled ${formatDateTime(d.disabledAt)}${d.disabledBy ? ` by ${d.disabledBy.name}` : ''}` : ''

const statusProps = {
  Active: { bgColor: '#ECFDF3', textColor: '#027A48', dotColor: '#12B76A' },
  Inactive: { bgColor: '#F2F4F7', textColor: '#344054', dotColor: '#636A79' },
}

export type DoctorsTab = 'Doctors' | 'Schedules'
const TABS: DoctorsTab[] = ['Doctors', 'Schedules']

const Doctors: FC<{
  onViewProfile: (d: DoctorDetail) => void
  tab: DoctorsTab
  onTabChange: (t: DoctorsTab) => void
}> = ({ onViewProfile, tab, onTabChange }) => {
  const { activeContext } = useAppContext()
  const isManager = activeContext?.role === 'medical-center-manager'
  const disableOn = useFeature('doctors.disable')
  const { refresh: refreshFeatures } = useFeatures()
  const [doctors, setDoctors] = useState<Doctor[]>([])
  const [loading, setLoading] = useState(true)
  const [searchQuery, setSearchQuery] = useState('')
  const [showAdd, setShowAdd] = useState(false)
  const [toast, setToast] = useState<{ message: string; ok: boolean } | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<Doctor | null>(null)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [statusTarget, setStatusTarget] = useState<{ doctor: Doctor; mode: 'disable' | 'enable' } | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)
  const openProfile = (doctorUuid: string) => {
    setOpenMenuId(null)
    getDoctor(doctorUuid).then(r => { if (r.success) onViewProfile(r.data) }).catch(() => {})
  }
  const [reloadKey, setReloadKey] = useState(0)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenuId(null)
      }
    }
    if (openMenuId) document.addEventListener('mousedown', handleClickOutside)
    return () => document.removeEventListener('mousedown', handleClickOutside)
  }, [openMenuId])

  useEffect(() => {
    setLoading(true)
    getDoctors(activeContext?.medicalCenter.id)
      // The server sends a doctor once per pending invitation; list each doctor once
      .then(res => { if (res.success) setDoctors(res.data.filter((d, i, all) => all.findIndex(x => x.id === d.id) === i).map(mapDoctor)) })
      .catch(() => {})
      .finally(() => setLoading(false))
  }, [activeContext?.medicalCenter.id, reloadKey])

  const handleDelete = async () => {
    if (!deleteTarget) return
    setDeleteLoading(true)
    setDeleteError(null)
    try {
      await deleteDoctor(deleteTarget.doctorUuid, activeContext!.medicalCenter.id)
      setDoctors(prev => prev.filter(d => d.doctorUuid !== deleteTarget.doctorUuid))
      setDeleteTarget(null)
      setToast({ message: `${deleteTarget.name} removed from this clinic`, ok: true })
    } catch (err) {
      const e = apiError(err, "Couldn't delete the doctor. Check your connection and try again.")
      if (e.code === 'DOCTOR_HAS_APPOINTMENTS' || e.code === 'DOCTOR_NOT_FOUND') {
        // Someone booked (or removed) meanwhile: the row is out of date
        setDeleteTarget(null)
        setToast({ message: e.message, ok: false })
        setReloadKey(k => k + 1)
      } else {
        setDeleteError(e.message)
      }
    } finally { setDeleteLoading(false) }
  }

  const closeDelete = () => { setDeleteTarget(null); setDeleteError(null) }

  const handleStatusDone = (r: DoctorStatusResult) => {
    const name = statusTarget?.doctor.name ?? 'Doctor'
    setDoctors(prev => prev.map(d => d.doctorUuid !== r.doctorId ? d : {
      ...d,
      status: r.status === 'inactive' ? 'Inactive' : 'Active',
      disabledAt: r.disabledAt, disabledBy: r.disabledBy, disableReason: r.disableReason,
    }))
    setStatusTarget(null)
    const n = r.cancelledAppointmentCount
    setToast({
      ok: true,
      message: r.status === 'inactive'
        ? `${name} disabled${n > 0 ? `. ${n} upcoming appointment${n === 1 ? '' : 's'} cancelled` : ''}`
        : `${name} enabled`,
    })
  }

  const handleStatusStale = (message: string, code?: string) => {
    setStatusTarget(null)
    setToast({ message, ok: false })
    if (code === 'FEATURE_DISABLED') refreshFeatures()
    setReloadKey(k => k + 1)
  }

  const filtered = doctors.filter(d =>
    !searchQuery.trim() ||
    d.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    d.specialty.toLowerCase().includes(searchQuery.toLowerCase())
  )

  const schedulesOn = useFeature('doctors.schedules')
  const tabs = !schedulesOn ? null : (
    <div className="doc-tabs" role="tablist" aria-label="Doctors sections">
      {TABS.map(t => (
        <button
          key={t}
          role="tab"
          aria-selected={tab === t}
          className={`doc-tab${tab === t ? ' active' : ''}`}
          onClick={() => onTabChange(t)}
        >
          {t}
        </button>
      ))}
    </div>
  )

  if (tab === 'Schedules' && schedulesOn) {
    return (
      <div className="doc-container doc-container--scroll">
        <div className="doc-header">{tabs}</div>
        <DoctorSchedules embedded />
      </div>
    )
  }

  return (
    <div className="doc-container">
      <div className="doc-header">
        {tabs}
        <div className="doc-actions">
          <div className="doc-search">
            <InputBox
              type="text"
              placeholder="Search doctor..."
              leftIcon={<img src={searchIcon} alt="" />}
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              rightIcon={searchQuery ? <span className="doc-search-clear" onClick={() => setSearchQuery('')}>✕</span> : undefined}
            />
          </div>
          <button className="doc-icon-btn" onClick={() => setReloadKey(k => k + 1)} aria-label="Reload" title="Reload"><img src={reloadIcon} alt="" /></button>
          <button className="doc-add-btn" onClick={() => setShowAdd(true)}>
            <img src={addIcon} alt="" style={{ width: 16, height: 16 }} />
            Add Doctor
          </button>
        </div>
      </div>

      <div className="doc-main-card doc-table-card">
        {loading ? (
          <div className="apt-loader-wrap"><div className="apt-loader" /></div>
        ) : (
          <table className="doc-table">
            <colgroup>
              <col style={{ width: '5%' }} />
              <col style={{ width: '18%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '10%' }} />
              <col style={{ width: '22%' }} />
              <col style={{ width: '20%' }} />
              <col />
            </colgroup>
            <thead>
              <tr>
                <th className="doc-label">DOCTOR ID</th>
                <th className="doc-label">DOCTOR</th>
                <th className="doc-label">SPECIALTY</th>
                <th className="doc-label">PHONE</th>
                <th className="doc-label">EMAIL</th>
                <th className="doc-label">STATUS</th>
                <th className="doc-label"></th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="doc-no-results">
                    <div className="doc-empty-state">
                      <img src={folderIcon} alt="No doctors" className="doc-empty-icon" />
                      <span className="doc-empty-title">No Records Found</span>
                      <span className="doc-empty-sub">We couldn't find anything matching your criteria. Try changing your filters or add something new.</span>
                    </div>
                  </td>
                </tr>
              ) : filtered.map(d => (
                <tr
                  key={d.doctorUuid}
                  className="doc-row"
                  tabIndex={0}
                  aria-label={`Open ${d.name}'s profile`}
                  onClick={() => {
                    // Selecting the phone or email to copy it shouldn't open the profile
                    if (window.getSelection()?.toString()) return
                    openProfile(d.doctorUuid)
                  }}
                  onKeyDown={e => { if (e.key === 'Enter' && e.target === e.currentTarget) openProfile(d.doctorUuid) }}
                >
                  <td className="doc-id">{d.id}</td>
                  <td>
                    <div className="doc-cell">
                      <img src={d.avatar} alt={d.name} className="doc-avatar" />
                      <span className="doc-name">{d.name}</span>
                    </div>
                  </td>
                  <td className="doc-text">{d.specialty}</td>
                  <td className="doc-text">{d.phone}</td>
                  <td className="doc-text">{d.email}</td>
                  <td>
                    <span className="doc-status-badge" style={{ background: statusProps[d.status].bgColor, color: statusProps[d.status].textColor }}>
                      <span className="doc-status-dot" style={{ background: statusProps[d.status].dotColor }} />
                      {d.status}
                    </span>
                    {d.status === 'Inactive' && d.disabledAt && (
                      <span className="doc-disabled-info" title={d.disableReason ? `Reason: ${d.disableReason}` : undefined}>
                        {disabledLine(d)}
                        {d.disableReason && <span className="doc-disabled-reason">{d.disableReason}</span>}
                      </span>
                    )}
                  </td>
                  <td>
                    {/* Disable / Delete only; the row itself opens the profile */}
                    <div className="doc-menu-wrap" ref={openMenuId === d.doctorUuid ? menuRef : null} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                      <button
                        className="pat-dots-btn"
                        onClick={() => setOpenMenuId(prev => prev === d.doctorUuid ? null : d.doctorUuid)}
                      >
                        <img src={dotsIcon} alt="more" />
                      </button>
                      {openMenuId === d.doctorUuid && (
                        <div className="doc-dropdown">
                          {disableOn && isManager && !d.pending && (
                            <button
                              className="doc-dropdown-item"
                              onClick={() => {
                                setOpenMenuId(null)
                                setStatusTarget({ doctor: d, mode: d.status === 'Inactive' ? 'enable' : 'disable' })
                              }}
                            >
                              {d.status === 'Inactive' ? 'Enable' : 'Disable'}
                            </button>
                          )}
                          {disableOn && d.hasAppointments ? (
                            <button
                              className="doc-dropdown-item doc-dropdown-item--danger"
                              disabled
                              title="This doctor has appointments at this clinic, so they can't be deleted. Disable them instead."
                            >
                              Delete
                              <span className="doc-dropdown-hint">Has appointments{isManager ? ', disable instead' : ''}</span>
                            </button>
                          ) : (
                            <button
                              className="doc-dropdown-item doc-dropdown-item--danger"
                              onClick={() => {
                                setOpenMenuId(null)
                                setDeleteTarget(d)
                              }}
                            >
                              Delete
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {showAdd && (
        <DoctorFormModal
          onClose={() => setShowAdd(false)}
          onCreated={(d, added) => {
            setDoctors(prev => [mapDoctor(d), ...prev.filter(x => x.doctorUuid !== d.id)])
            setToast({ ok: true, message: added.length
              ? `Doctor added successfully. Added to clinic: ${added.map(s => s.name).join(', ')}`
              : 'Doctor added successfully' })
          }}
        />
      )}

      {toast && <Toast key={toast.message} message={toast.message} onClose={() => setToast(null)} duration={toast.ok ? 3000 : 5000} icon={toast.ok ? <img src={verifyTickGreen} alt="" /> : undefined} />}

      {statusTarget && (
        <DoctorStatusModal
          doctor={statusTarget.doctor}
          mode={statusTarget.mode}
          onClose={() => setStatusTarget(null)}
          onDone={handleStatusDone}
          onStale={handleStatusStale}
        />
      )}

      {deleteTarget && (
        <Modal onClose={deleteLoading ? () => {} : closeDelete} autoSize>
          <div style={{ width: 380, padding: 24, textAlign: 'center' }}>
            <h3 style={{ margin: '0 0 8px', fontSize: 16, fontWeight: 700, color: '#0A0A0A', fontFamily: 'Manrope' }}>Delete Doctor</h3>
            <p style={{ margin: '0 0 20px', fontSize: 13, color: '#636A79', fontFamily: 'Manrope' }}>
              Are you sure you want to remove <strong>{deleteTarget.name}</strong> from this clinic? This action cannot be undone.
            </p>
            {deleteError && <p className="doc-status-modal-error" style={{ textAlign: 'left' }}>{deleteError}</p>}
            <div style={{ display: 'flex', gap: 10 }}>
              <button className="ip-btn ip-cancel" style={{ flex: 1 }} onClick={closeDelete} disabled={deleteLoading}>Cancel</button>
              <button className="ip-btn ip-submit" style={{ flex: 1, background: '#F04438' }} onClick={handleDelete} disabled={deleteLoading}>
                {deleteLoading ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

export default Doctors
