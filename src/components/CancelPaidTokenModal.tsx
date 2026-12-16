import { useState } from 'react'
import type { FC } from 'react'
import Modal from './Modal'
import { updateAppointmentStatus } from '../services/api'
import { useFeature } from '../context/FeaturesContext'
import type { CancelOptions, StatusUpdateResult } from '../services/api'
import type { KeepType, PaymentInfo } from '../services/types'
import KeepFields from './KeepFields'
import { PAYMENT_NOTE_MAX, methodLabel, paidAmountLabel, paymentErrorMessage } from '../utils/payment'
import './InstantPauseModal.css'
import './PaymentToggle.css'

interface CancelPaidTokenModalProps {
  appointmentId: string
  payment: PaymentInfo
  /** e.g. "Token 05" */
  label?: string
  /** Whether this user may change payments; if not, the token is cancelled and the money left for someone who can */
  canMark: boolean
  onClose: () => void
  /** The token is cancelled; result carries the server's payment record and cancel reason */
  onCancelled: (result: StatusUpdateResult) => void
}

/**
 * Cancel confirm for a token that is already paid. Asks who is cancelling and what happens
 * to the money: refunded, or kept with a reason (patient cancellations only). The server
 * cancels and settles in one transaction; on an error nothing changes.
 */
const CancelPaidTokenModal: FC<CancelPaidTokenModalProps> = ({ appointmentId, payment, label, canMark, onClose, onCancelled }) => {
  const [byClinic, setByClinic] = useState(false)
  const [choice, setChoice] = useState<'refund' | 'keep' | null>(null)
  const [note, setNote] = useState('')
  const creditsOn = useFeature('payments.credits')
  const [keepType, setKeepType] = useState<KeepType>(creditsOn ? 'carry' : 'other')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const trimmed = note.trim()
  const action = byClinic ? 'refund' : choice
  const ready = !canMark || action === 'refund' || (action === 'keep' && (keepType === 'carry' || trimmed.length > 0))

  const confirm = async () => {
    if (!ready || busy) return
    setBusy(true)
    setError('')
    const opts: CancelOptions = { cancelReason: byClinic ? 'clinic_other' : 'patient_request' }
    if (canMark && action) {
      opts.paymentAction = action
      if (action === 'keep') opts.keepType = keepType
      if (trimmed) opts.paymentActionNote = trimmed
    }
    try {
      const res = await updateAppointmentStatus(appointmentId, 'cancelled', opts)
      if (!res.success) throw new Error()
      onCancelled(res.data ?? { tokenStatus: 'cancelled' })
    } catch (err) {
      setError(paymentErrorMessage(err).replace('update the payment', 'cancel the token'))
      setBusy(false)
    }
  }

  const paidLine = `${paidAmountLabel(payment)}${payment.paymentMethod ? ` (${methodLabel(payment.paymentMethod)})` : ''}`

  return (
    <Modal onClose={() => !busy && onClose()} autoSize>
      <div className="pay-pop">
        <h3>Cancel {label ?? 'token'}?</h3>
        <p className="pay-pop-sub">
          This token is paid {paidLine}{payment.paidBy?.name ? `, received by ${payment.paidBy.name}` : ''}.
          {!canMark && ' Someone who handles payments will need to refund it or record why it was kept.'}
        </p>

        <span className="pay-pop-label">Who is cancelling?</span>
        <div className="pay-methods" role="radiogroup" aria-label="Who is cancelling">
          <button type="button" role="radio" aria-checked={!byClinic} className={`pay-method${!byClinic ? ' on' : ''}`} onClick={() => setByClinic(false)}>Patient asked</button>
          <button type="button" role="radio" aria-checked={byClinic} className={`pay-method${byClinic ? ' on' : ''}`} onClick={() => setByClinic(true)}>Clinic's side</button>
        </div>

        {canMark && (byClinic ? (
          <p className="pay-pop-sub">The clinic is cancelling, so the patient gets the full {paidAmountLabel(payment)} back. It will be marked <strong>Refunded</strong>.</p>
        ) : (
          <>
            <span className="pay-pop-label">What happens to the money?</span>
            <div className="pay-choices" role="radiogroup" aria-label="Money">
              <button type="button" role="radio" aria-checked={choice === 'refund'} className={`pay-choice${choice === 'refund' ? ' on' : ''}`} onClick={() => setChoice('refund')}>
                <strong>Refund</strong>
                <span>Money given back to the patient.</span>
              </button>
              <button type="button" role="radio" aria-checked={choice === 'keep'} className={`pay-choice${choice === 'keep' ? ' on' : ''}`} onClick={() => setChoice('keep')}>
                <strong>Keep payment</strong>
                <span>{creditsOn ? 'Carry to the next visit, or another reason.' : 'Kept by the clinic, with a reason.'}</span>
              </button>
            </div>
          </>
        ))}

        {canMark && action === 'keep' && (
          <KeepFields id={`cp-${appointmentId}`} keepType={keepType} onKeepType={setKeepType} note={note} onNote={setNote} allowCarry={creditsOn} />
        )}
        {canMark && action === 'refund' && (
          <>
            <label className="pay-pop-label" htmlFor={`rn-${appointmentId}`}>Note <span className="pay-opt">(optional)</span></label>
            <textarea
              id={`rn-${appointmentId}`}
              className="pay-note-input"
              rows={2}
              maxLength={PAYMENT_NOTE_MAX}
              placeholder="e.g. returned in cash at the desk"
              value={note}
              onChange={e => setNote(e.target.value)}
            />
          </>
        )}

        {error && <p className="pay-pop-error">{error}</p>}

        <div className="pay-pop-actions">
          <button className="ip-btn ip-cancel" disabled={busy} onClick={onClose}>Back</button>
          <button className="ip-btn ip-submit pay-danger" disabled={busy || !ready} onClick={confirm}>
            {busy ? 'Cancelling…' : action === 'refund' && canMark ? 'Cancel & refund' : 'Cancel token'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export default CancelPaidTokenModal
