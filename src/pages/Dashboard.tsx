import type { FC } from 'react'
import { useState, useRef, useEffect } from 'react'
import logo from '../assets/images/logo.png'
import logoIcon from '../assets/images/logo-icon.png'
import QueueManagement from './QueueManagement'
import DashboardPage from './DashboardPage'
import Appointments from './Appointments'
import Patients from './Patients'
import Doctors from './Doctors'
import type { DoctorsTab } from './Doctors'
import DoctorProfile from './DoctorProfile'
import type { DoctorDetail } from '../services/types'
import Modal from '../components/Modal'
import LeaveManagement from './LeaveManagement'
import Specialties from './Specialties'
import Settings from './Settings'
import Analytics from './Analytics'
import dashboardIcon from '../assets/icons/dashboard-icon.svg'
import queueIcon from '../assets/icons/quemanagment-icon.svg'
import appointmentIcon from '../assets/icons/appointment-icon.svg'
import instantAppointmentIcon from '../assets/icons/flash-icon.svg'
import staffIcon from '../assets/icons/staff-icon.svg'
import financeIcon from '../assets/icons/banknote-icon.svg'
import facilitiesIcon from '../assets/icons/facilities-icon.svg'
import medicalRecordsIcon from '../assets/icons/medical-records-icon.svg'
import labResultIcon from '../assets/icons/lab-result-icon.svg'
import analyticsIcon from '../assets/icons/analytics-icon.svg'
import patientsIcon from '../assets/icons/patients-icon.svg'
import doctorsIcon from '../assets/icons/doctors-icon.svg'
import leaveIcon from '../assets/icons/leave-managment.svg'
import specialtiesIcon from '../assets/icons/specialities-icon.svg'
import settingsIcon from '../assets/icons/settings-icon.svg'
import notificationIcon from '../assets/icons/notification-icon.svg'
import arrowLeftIcon from '../assets/icons/arrow-left.svg'
import arrowDownIcon from '../assets/icons/arrow-down.svg'
import navExpandIcon from '../assets/icons/nav-expand-icon.svg'
import { switchContext, getContexts } from '../services/api'
import { useAppContext } from '../context/AppContext'
import { useFeatures } from '../context/FeaturesContext'
import type { FeatureKey } from '../features'
import './Dashboard.css'
import clinicPlaceholderImg from '../assets/icons/clinic-placeholder.svg'

type ActivePage = 'Dashboard' | 'Queue Management' | 'Appointments' | 'Instant Appointment' | 'Patients' | 'Doctors' | 'Leave Management' | 'Staff' | 'Finance' | 'Facilities' | 'Medical Records' | 'Lab Results' | 'Analytics' | 'Settings'

interface Doctor { id: string; doctorUuid: string; name: string; avatar: string; specialty: string; phone: string; email: string; experience: string; status: 'Active' | 'Inactive' }

const allNavItems: { label: ActivePage; icon: string; feature: FeatureKey; excludeRoles?: string[] }[] = [
  { label: 'Dashboard', icon: dashboardIcon, feature: 'dashboard', excludeRoles: ['doctor'] },
  { label: 'Queue Management', icon: queueIcon, feature: 'queue' },
  { label: 'Appointments', icon: appointmentIcon, feature: 'appointments' },
  { label: 'Patients', icon: patientsIcon, feature: 'patients' },
  { label: 'Doctors', icon: doctorsIcon, feature: 'doctors', excludeRoles: ['doctor'] },
  { label: 'Leave Management', icon: leaveIcon, feature: 'leave' },
  { label: 'Instant Appointment', icon: instantAppointmentIcon, feature: 'comingSoon' },
  { label: 'Staff', icon: staffIcon, feature: 'comingSoon' },
  { label: 'Finance', icon: financeIcon, feature: 'comingSoon' },
  { label: 'Facilities', icon: facilitiesIcon, feature: 'comingSoon' },
  { label: 'Medical Records', icon: medicalRecordsIcon, feature: 'comingSoon' },
  { label: 'Lab Results', icon: labResultIcon, feature: 'comingSoon' },
  { label: 'Analytics', icon: analyticsIcon, feature: 'analytics' },
]

const COMING_SOON: ActivePage[] = ['Instant Appointment', 'Staff', 'Finance', 'Facilities', 'Medical Records', 'Lab Results']
const PAGE_FEATURE: Partial<Record<ActivePage, FeatureKey>> = Object.fromEntries(allNavItems.map(i => [i.label, i.feature]))

const Dashboard: FC = () => {
  const { activeContext, contexts, setTokens, setActiveContext, setContexts, logout, setActiveDoctor, activeDoctor } = useAppContext()
  const { isEnabled } = useFeatures()
  const role = activeContext?.role?.toLowerCase() ?? ''
  const navItems = allNavItems.filter(item =>
    (!item.excludeRoles || !item.excludeRoles.includes(role)) && isEnabled(item.feature))
  // First page this role can open; Settings if the clinic has every page switched off.
  const pickDefault = (): ActivePage => {
    const preferred: ActivePage = role === 'doctor' ? 'Queue Management' : 'Dashboard'
    if (navItems.some(i => i.label === preferred)) return preferred
    return navItems.find(i => !COMING_SOON.includes(i.label))?.label ?? 'Settings'
  }
  const defaultPage = pickDefault()
  const [activePage, setActivePage] = useState<ActivePage>(defaultPage)

  // Sync activePage when activeContext loads or changes (handles async context hydration)
  useEffect(() => {
    setActivePage(pickDefault())
  }, [activeContext?.role])

  // The page in use was switched off for this clinic — move to one that's still on.
  const activeFeature = PAGE_FEATURE[activePage]
  const activePageOff = !!activeFeature && !isEnabled(activeFeature)
  useEffect(() => {
    if (activePageOff) navigate(defaultPage)
  }, [activePageOff])
  const [viewDoctor, setViewDoctor] = useState<DoctorDetail | null>(null)
  const [doctorsTab, setDoctorsTab] = useState<DoctorsTab>('Doctors')
  const [showProfileMenu, setShowProfileMenu] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (profileMenuRef.current && !profileMenuRef.current.contains(e.target as Node)) {
        setShowProfileMenu(false)
      }
    }
    document.addEventListener('mousedown', handler)
    return () => document.removeEventListener('mousedown', handler)
  }, [])
  const [switchTarget, setSwitchTarget] = useState<{ name: string; role: string; avatar: string; id: string } | null>(null)
  const [showLogout, setShowLogout] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [showComingSoon, setShowComingSoon] = useState<string | null>(null)

  const navigate = (page: ActivePage, doctor: DoctorDetail | null = null) => {
    const state = { page, viewDoctor: doctor ? doctor.id : null }
    window.history.pushState(state, '', `#${page.toLowerCase().replace(/ /g, '-')}`)
    setActivePage(page)
    setViewDoctor(doctor)
    setSidebarOpen(false) // close drawer on mobile when navigating
  }

  useEffect(() => {
    // Set initial history entry
    const state = { page: activePage, viewDoctor: null }
    window.history.replaceState(state, '', `#${activePage.toLowerCase().replace(/ /g, '-')}`)

    const handlePopState = (e: PopStateEvent) => {
      if (e.state?.page) {
        setActivePage(e.state.page as ActivePage)
        setViewDoctor(null)
      } else {
        setActivePage(defaultPage)
        setViewDoctor(null)
      }
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  useEffect(() => {
    if (contexts.length === 0) {
      getContexts().then(res => { if (res.success) setContexts(res.data) }).catch(() => {})
    }
  }, [])

  return (
    <>
    <div className="dashboard">
      {/* Overlay backdrop for mobile drawer */}
      {sidebarOpen && <div className="sidebar-overlay" onClick={() => setSidebarOpen(false)} />}

      <aside className={`sidebar${sidebarOpen ? ' sidebar-open' : ''}${sidebarCollapsed ? ' sidebar-collapsed' : ''}`}>
        <div className="sidebar-logo">
          <img src={sidebarCollapsed ? logoIcon : logo} alt="Aptly" />
        </div>
        <button className="sidebar-edge-toggle" onClick={() => setSidebarCollapsed(c => !c)} title={sidebarCollapsed ? 'Expand' : 'Collapse'}>
          <img src={navExpandIcon} alt="toggle sidebar" className={`sidebar-collapse-icon${sidebarCollapsed ? ' rotated' : ''}`} />
        </button>
        <nav className="sidebar-nav">
          {navItems.map(item => {
            const isComingSoon = COMING_SOON.includes(item.label)
            return (
              <div
                key={item.label}
                className={`nav-item ${activePage === item.label ? 'nav-item-active' : ''}`}
                onClick={() => {
                  if (!isComingSoon) {
                    setShowComingSoon(null)
                    navigate(item.label)
                  }
                }}
                title={sidebarCollapsed ? item.label : undefined}
              >
                <img src={item.icon} alt="" className="nav-icon" />
                {!sidebarCollapsed && (
                  <span className="nav-label" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                    <span style={{ whiteSpace: 'nowrap', ...(isComingSoon ? { maxWidth: '60%', overflow: 'hidden', textOverflow: 'ellipsis' } : {}) }}>{item.label}</span>
                    {isComingSoon && (
                      <span className="coming-soon-badge">Coming Soon</span>
                    )}
                  </span>
                )}
              </div>
            )
          })}
        </nav>
      </aside>
      <main className="dashboard-main">
        <div className="topbar">
          {/* Hamburger — only visible on mobile */}
          <button className="topbar-hamburger" onClick={() => setSidebarOpen(o => !o)} aria-label="Toggle menu">
            <span /><span /><span />
          </button>

          <div className="topbar-title" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {viewDoctor ? (
              <>
                <button className="dp-back-btn" onClick={() => navigate('Doctors')}>
                  <img src={arrowLeftIcon} alt="back" style={{ width: 16, height: 16 }} />
                </button>
                <span style={{ color: '#A0A5B1', fontWeight: 500, cursor: 'pointer' }} onClick={() => navigate('Doctors')}>Doctors</span>
                <span style={{ color: '#A0A5B1', margin: '0 2px' }}>/</span>
                <span>View Doctor</span>
              </>
            ) : activePage}
          </div>
          <div className="topbar-right">
            <button className={`topbar-icon-btn${activePage === 'Settings' ? ' topbar-icon-btn-active' : ''}`} onClick={() => { navigate('Settings') }}><img src={settingsIcon} alt="settings" style={{ width: 20, height: 20 }} /></button>
            <button className="topbar-icon-btn"><img src={notificationIcon} alt="notifications" style={{ width: 20, height: 20 }} /></button>
            <div style={{ position: 'relative' }} ref={profileMenuRef}>
              <div className="topbar-profile" style={{ cursor: 'pointer' }} onClick={() => setShowProfileMenu(p => !p)}>
                <img
                  src={role === 'doctor' && activeDoctor?.profilePicture ? activeDoctor.profilePicture : activeContext?.medicalCenter.profilePicture || clinicPlaceholderImg}
                  alt="profile"
                  className="topbar-avatar"
                />
                <div className="topbar-profile-info">
                  <span className="topbar-hospital-name">
                    {role === 'doctor' && activeDoctor?.name ? activeDoctor.name : activeContext?.medicalCenter.name ?? 'Clinic'}
                  </span>
                  <span className="topbar-role">{activeContext?.role ?? ''}</span>
                </div>
                <img src={arrowDownIcon} alt="" style={{ width: 16, height: 16, opacity: 0.5 }} />
              </div>
              {showProfileMenu && (
                <div className="profile-menu">
                  {contexts.map(c => (
                    <div key={c.medicalCenter.id + c.role} className={`profile-menu-item ${activeContext?.medicalCenter.id === c.medicalCenter.id && activeContext?.role === c.role ? 'active' : ''}`} onClick={() => { setShowProfileMenu(false); setSwitchTarget({ id: c.medicalCenter.id, name: c.medicalCenter.name, role: c.role, avatar: c.medicalCenter.profilePicture || clinicPlaceholderImg }) }}>
                      <img src={c.medicalCenter.profilePicture || clinicPlaceholderImg} alt={c.medicalCenter.name} className="profile-menu-avatar" />
                      <div className="profile-menu-info">
                        <div className="profile-menu-name">{c.medicalCenter.name}</div>
                        <div className="profile-menu-role">{c.role}</div>
                      </div>
                      {activeContext?.medicalCenter.id === c.medicalCenter.id && activeContext?.role === c.role && null}
                    </div>
                  ))}
                  <div className="profile-menu-divider" />
                  <div className="profile-menu-logout" onClick={() => { setShowProfileMenu(false); setShowLogout(true) }}>
                    Logout
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        <div className="topbar-divider" />
        {activePageOff ? null : <>
        {activePage === 'Dashboard' && <DashboardPage onViewDoctor={d => navigate('Doctors', d)} onOpenAnalytics={isEnabled('analytics') ? () => navigate('Analytics') : undefined} />}
        {activePage === 'Queue Management' && <QueueManagement />}
        {activePage === 'Appointments' && <Appointments />}
        {activePage === 'Patients' && <Patients />}
        {activePage === 'Doctors' && !viewDoctor && <Doctors tab={doctorsTab} onTabChange={setDoctorsTab} onViewProfile={d => navigate('Doctors', d)} />}
        {activePage === 'Doctors' && viewDoctor && <DoctorProfile doctor={viewDoctor} onBack={() => navigate('Doctors')} onEdit={updated => setViewDoctor(updated)} />}
        {activePage === 'Leave Management' && <LeaveManagement />}
        {activePage === 'Settings' && <Settings />}
        {activePage === 'Analytics' && <Analytics />}
        </>}
      </main>
    </div>

    {switchTarget && (
      <Modal onClose={() => setSwitchTarget(null)} autoSize>
        <div style={{ padding: 24, textAlign: 'center' }}>
          <img src={switchTarget.avatar} alt={switchTarget.name} style={{ width: 56, height: 56, borderRadius: '50%', marginBottom: 12 }} />
          <h3 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 700, color: '#0A0A0A', fontFamily: 'Manrope' }}>Switch Account?</h3>
          <p style={{ margin: '0 0 20px', fontSize: 13, color: '#636A79', fontFamily: 'Manrope' }}>
            Switch to <strong>{switchTarget.name}</strong> as <strong>{switchTarget.role}</strong>?
          </p>
          <div style={{ display: 'flex', gap: 10 }}>
            <button className="ip-btn ip-cancel" style={{ flex: 1 }} onClick={() => setSwitchTarget(null)}>Cancel</button>
            <button className="ip-btn ip-submit" style={{ flex: 1 }} onClick={async () => {
              if (!switchTarget) return
              const ctx = contexts.find(c => c.medicalCenter.id === switchTarget.id && c.role === switchTarget.role)
              if (ctx) {
                try {
                  const res = await switchContext(ctx.role, ctx.medicalCenter.id)
                  if (res.success) {
                    setTokens(res.data.accessToken, res.data.refreshToken)
                    setActiveContext({ role: ctx.role, medicalCenter: res.data.medicalCenter })
                    setActiveDoctor(res.data.doctor)
                  }
                } catch { setActiveContext(ctx) }
              }
              setSwitchTarget(null)
            }}>Switch</button>
          </div>
        </div>
      </Modal>
    )}
    {showLogout && (
      <Modal onClose={() => setShowLogout(false)}>
        <div className="sch-header">
          <h2 className="sch-title">Logout</h2>
          <button className="sch-close" onClick={() => setShowLogout(false)}>✕</button>
        </div>
        <div className="sch-divider" />
        <p style={{ margin: '24px 24px 8px', fontSize: 14, color: '#636A79', fontFamily: 'Manrope' }}>Are you sure you want to logout?</p>
        <div className="sch-divider" style={{ marginTop: 24 }} />
        <div className="ip-actions" style={{ padding: '16px 24px' }}>
          <button className="ip-btn ip-cancel" onClick={() => setShowLogout(false)}>Cancel</button>
          <button className="ip-btn ip-submit" style={{ background: '#FF5A4F' }} onClick={() => { logout(); window.location.href = '/' }}>Logout</button>
        </div>
      </Modal>
    )}
    </>
  )
}

export default Dashboard
