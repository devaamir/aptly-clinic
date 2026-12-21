import { useState } from 'react'
import type { FC } from 'react'
import Modal from './Modal'
import PrintSettingsPanel from './PrintSettingsPanel'
import PaymentToggle from './PaymentToggle'
import type { PaymentInfo } from '../services/types'
import { printPrescription, opSheetValues } from '../utils/prescriptionPrint'
import type { OpSheetData, PrintField } from '../utils/prescriptionPrint'
import { usePrintSettings } from '../hooks/usePrintSettings'
import { ageFromDob } from '../utils/patient'
import userProfileImg from '../assets/images/user-profile.png'
import '../pages/Appointments.css'

interface PrintOpSheetModalProps {
  data: OpSheetData
  onClose: () => void
  /** Optional Paid / Unpaid row, so the desk can mark cash received while printing. Printing never depends on it. */
  payment?: {
    appointmentId: string
    label?: string
    patientId?: string
    value: PaymentInfo
    canMark: boolean
    onChange: (p: PaymentInfo) => void
    onError: (message: string, status?: number) => void
  }
}

/** Detail rows shown before printing (name & phone are already in the header) */
const DETAIL_FIELDS: PrintField[] = ['ageGender', 'patientId', 'doctor', 'department', 'token', 'dateSession']

/** Reprint an OP sheet at any time: shows the details and print settings before printing */
const PrintOpSheetModal: FC<PrintOpSheetModalProps> = ({ data, onClose, payment }) => {
  const { settings, update, canEdit, saveError } = usePrintSettings()
  const [showSettings, setShowSettings] = useState(false)
  const values = opSheetValues(data)
  // Missing details are only highlighted here; printing is never blocked
  const ageMissing = ageFromDob(data.dateOfBirth) == null
  const sexMissing = !data.gender
  const missing = [ageMissing && 'Age', sexMissing && 'Sex'].filter(Boolean) as string[]

  return (
    <Modal onClose={onClose} autoSize>
      <div className="prn-modal">
        <div className="sch-header">
          <h2 className="sch-title">Print OP Sheet</h2>
          <button className="sch-close" onClick={onClose}>✕</button>
        </div>
        <div className="sch-divider" />
        <div className="sch-confirm-details modal-body-scroll">
          <div className="sch-confirm-patient">
            <img src={userProfileImg} alt={data.name} className="sch-confirm-avatar" />
            <div>
              <div className="sch-confirm-name">{data.name}</div>
              <div className="sch-confirm-phone">+91 {data.phoneNumber}</div>
            </div>
          </div>
          {canEdit && showSettings ? (
            <PrintSettingsPanel settings={settings} onChange={update} error={saveError} />
          ) : (
            <div className="sch-confirm-info-list">
              {DETAIL_FIELDS.map((k, i) => (
                <div key={k}>
                  <div className="sch-confirm-info-row">
                    <span className="sch-confirm-info-label">{k === 'dateSession' ? 'Date & Time' : values[k][0]}</span>
                    {k === 'ageGender' && missing.length > 0 ? (
                      <span className="sch-confirm-info-value prn-missing-value">
                        {values[k][1] !== '—' && <span>{values[k][1]}</span>}
                        {missing.map(m => <span key={m} className="prn-missing-tag">{m} missing</span>)}
                      </span>
                    ) : (
                      <span className="sch-confirm-info-value">{values[k][1]}</span>
                    )}
                  </div>
                  {(i < DETAIL_FIELDS.length - 1 || payment) && <div className="sch-confirm-divider" />}
                </div>
              ))}
              {payment && (
                <div className="sch-confirm-info-row">
                  <span className="sch-confirm-info-label">Payment</span>
                  <span className="sch-confirm-info-value">
                    <PaymentToggle
                      appointmentId={payment.appointmentId}
                      payment={payment.value}
                      canMark={payment.canMark}
                      onChange={payment.onChange}
                      onError={payment.onError}
                      label={payment.label}
                      patientId={payment.patientId}
                    />
                  </span>
                </div>
              )}
            </div>
          )}
          <div className="sch-confirm-actions">
            {canEdit && (
              <button
                className={`sch-confirm-btn sch-confirm-btn--secondary sch-confirm-gear${showSettings ? ' active' : ''}`}
                title="Print settings"
                aria-label="Print settings"
                onClick={() => setShowSettings(v => !v)}
              >⚙</button>
            )}
            <button className="sch-confirm-btn sch-confirm-btn--secondary" onClick={onClose}>Cancel</button>
            <button className="sch-confirm-done" onClick={() => { printPrescription(data, settings); onClose() }}>Print</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}

export default PrintOpSheetModal
