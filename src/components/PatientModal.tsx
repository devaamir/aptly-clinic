import type { FC } from 'react'
import Modal from './Modal'
import phoneIcon from '../assets/icons/phone-icon.svg'
import { ageTextFromDob, formatAge, formatGender } from '../utils/patient'
import './PatientModal.css'

interface Patient {
  token: string
  name: string
  phone: string
  age: number | null
  dateOfBirth?: string | null   // when given, babies show their age in months
  gender: string | null
  avatar: string
  status: string
}

interface PatientModalProps {
  patient: Patient
  onClose: () => void
  onCall: () => void
  onCancel: () => void
  /** Move to another day / doctor; leave out to hide the button */
  onMove?: () => void
}

const PatientModal: FC<PatientModalProps> = ({ patient, onClose, onCall, onCancel, onMove }) => {
  return (
    <Modal onClose={onClose}>
      <div className="modal-header">
        <span className="modal-token">Token #{patient.token}</span>
        <button className="modal-close" onClick={onClose}>✕</button>
      </div>
      <div className="modal-body">
        <img src={patient.avatar} alt={patient.name} className="modal-avatar" />
        <h3 className="modal-name">{patient.name}</h3>
        <div className="modal-meta">
          <span className="selectable">{patient.phone}</span>
          <span className="meta-dot">•</span>
          <span>{patient.dateOfBirth !== undefined ? ageTextFromDob(patient.dateOfBirth) : formatAge(patient.age)}</span>
          <span className="meta-dot">•</span>
          <span>{formatGender(patient.gender)}</span>
        </div>
        <div className="modal-actions">
          <button className="modal-btn call-btn" onClick={onCall}>
            <img src={phoneIcon} alt="" className="modal-btn-icon" /> Call
          </button>
          {onMove && (
            <button className="modal-btn call-btn" onClick={onMove}>Move</button>
          )}
          {(patient.status === 'pending' || patient.status === 'skipped') && (
            <button className="modal-btn cancel-btn" onClick={onCancel}>Cancel Token</button>
          )}
        </div>
      </div>
    </Modal>
  )
}

export default PatientModal
