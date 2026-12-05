import { useState } from 'react'
import type { FC } from 'react'
import Modal from './Modal'
import { updateAppointmentPayment } from '../services/api'
import type { UpdatePaymentBody } from '../services/api'
import type { PaymentInfo, PaymentMethod } from '../services/types'
import {
  PAYMENT_METHODS, PAYMENT_NOTE_MAX, editedByLabel, isPaid, methodLabel, paidAmountLabel, paidByLabel, paymentErrorMessage, pickPayment,
} from '../utils/payment'
import './InstantPauseModal.css'
import './PaymentToggle.css'

interface PaymentToggleProps {
  appointmentId: string
  payment: PaymentInfo
  /** From usePaymentPermission; when false the status is shown read-only */
  canMark: boolean
  /** Called with the server's record, which may show another desk's paidBy */
  onChange: (payment: PaymentInfo) => void
  onError: (message: string, status?: number) => void
  /** e.g. "Token 05", shown in the popup title */
  label?: string
  /** Detail-panel layout: method, full note and "by Name · time" under the tag */
  showDetail?: boolean
}

const NoteIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5M9 13h6M9 17h4" />
  </svg>
)

const RupeeIcon = () => (
  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 4h12M6 9h12M14 20 7 13h2a4.5 4.5 0 0 0 0-9" />
  </svg>
)

const PencilIcon = () => (
  <svg className="pay-edit-icon" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 20h9" /><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
)

/**
 * Paid / Unpaid tag for one token. Tapping it opens a small popup to pick the method
 * (Cash by default) and add an optional note; on a paid token the same popup edits
 * the method and note, or marks it unpaid after a confirm. It only records the payment
 * and never blocks anything else.
 */
const PaymentToggle: FC<PaymentToggleProps> = ({ appointmentId, payment, canMark, onChange, onError, label, showDetail }) => {
  const paid = isPaid(payment)
  const [open, setOpen] = useState(false)
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [note, setNote] = useState('')
  const [confirmUndo, setConfirmUndo] = useState(false)
  const [busy, setBusy] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)

  const openPopup = () => {
    setMethod(payment.paymentMethod ?? 'cash')
    setNote(payment.paymentNote ?? '')
    setConfirmUndo(false)
    setOpen(true)
  }
  const close = () => { if (!busy) setOpen(false) }

  const send = async (body: UpdatePaymentBody) => {
    setBusy(true)
    try {
      const res = await updateAppointmentPayment(appointmentId, body)
      if (res.success) onChange(pickPayment(res.data))
      setOpen(false)
    } catch (err) {
      onError(paymentErrorMessage(err), (err as { response?: { status?: number } })?.response?.status)
    } finally {
      setBusy(false)
    }
  }

  const trimmed = note.trim()
  const unchanged = paid && method === (payment.paymentMethod ?? null) && trimmed === (payment.paymentNote ?? '')
  const save = () => {
    if (unchanged) { setOpen(false); return }
    send({ paymentStatus: 'paid', paymentMethod: method, paymentNote: trimmed || null })
  }

  const tagText = paid
    ? ['Paid', paidAmountLabel(payment), methodLabel(payment.paymentMethod)].filter(Boolean).join(' · ')
    : 'Unpaid'
  const tagClass = `pay-tag ${paid ? 'pay-tag--paid' : 'pay-tag--unpaid'}`

  return (
    <div className={`pay-cell${showDetail ? ' pay-cell--detail' : ''}`} onClick={e => e.stopPropagation()}>
      <div className="pay-line">
        {canMark && !paid ? (
          // A real button, not a tag: the token is unpaid and this is the action
          <button type="button" className="pay-mark-btn" title="Mark as paid" onClick={openPopup}>
            <RupeeIcon />Mark paid
          </button>
        ) : canMark ? (
          <button type="button" className={`${tagClass} pay-tag--btn`} title="Edit payment" aria-label={`${tagText}. Edit payment`} onClick={openPopup}>
            <span className="pay-dot" />{tagText}<PencilIcon />
          </button>
        ) : (
          <span className={tagClass}><span className="pay-dot" />{tagText}</span>
        )}
        {!showDetail && paid && payment.paymentNote && (
          <span className="pay-note-wrap">
            <button
              type="button"
              className="pay-note-btn"
              title={payment.paymentNote}
              aria-label={`Payment note: ${payment.paymentNote}`}
              aria-expanded={noteOpen}
              onClick={() => setNoteOpen(v => !v)}
              onBlur={() => setNoteOpen(false)}
            ><NoteIcon /></button>
            {noteOpen && <span className="pay-note-pop" role="tooltip">{payment.paymentNote}</span>}
          </span>
        )}
      </div>
      {showDetail && paid && (
        <>
          {paidByLabel(payment) && <span className="pay-by">Paid by {paidByLabel(payment)}</span>}
          {editedByLabel(payment) && <span className="pay-by">Edited by {editedByLabel(payment)}</span>}
          {payment.paymentNote && <span className="pay-note-full">{payment.paymentNote}</span>}
        </>
      )}

      {open && (
        <Modal onClose={close} autoSize>
          <div className="pay-pop">
            {confirmUndo ? (
              <>
                <h3>Mark as unpaid?</h3>
                <p className="pay-pop-sub">
                  This removes the payment of {paidAmountLabel(payment)}
                  {payment.paymentMethod ? ` by ${methodLabel(payment.paymentMethod)}` : ''}
                  {payment.paidBy?.name ? `, received by ${payment.paidBy.name}` : ''}, and its note.
                </p>
                <div className="pay-pop-actions">
                  <button className="ip-btn ip-cancel" disabled={busy} onClick={() => setConfirmUndo(false)}>Keep paid</button>
                  <button className="ip-btn ip-submit pay-danger" disabled={busy} onClick={() => send({ paymentStatus: 'unpaid' })}>
                    {busy ? 'Saving…' : 'Mark unpaid'}
                  </button>
                </div>
              </>
            ) : (
              <>
                <h3>{paid ? 'Edit payment' : 'Mark paid'}{label ? ` · ${label}` : ''}{paid ? ` · ${paidAmountLabel(payment)}` : ''}</h3>
                {paid && paidByLabel(payment) && <p className="pay-pop-sub">Paid by {paidByLabel(payment)}</p>}
                {paid && editedByLabel(payment) && <p className="pay-pop-sub pay-pop-sub--tight">Edited by {editedByLabel(payment)}</p>}

                <span className="pay-pop-label" id={`pm-${appointmentId}`}>Method</span>
                <div className="pay-methods" role="radiogroup" aria-labelledby={`pm-${appointmentId}`}>
                  {PAYMENT_METHODS.map(m => (
                    <button
                      key={m}
                      type="button"
                      role="radio"
                      aria-checked={method === m}
                      className={`pay-method${method === m ? ' on' : ''}`}
                      onClick={() => setMethod(m)}
                    >{methodLabel(m)}</button>
                  ))}
                </div>

                <label className="pay-pop-label" htmlFor={`pn-${appointmentId}`}>Note <span className="pay-opt">(optional)</span></label>
                <textarea
                  id={`pn-${appointmentId}`}
                  className="pay-note-input"
                  rows={2}
                  maxLength={PAYMENT_NOTE_MAX}
                  placeholder="e.g. paid with medicine bill"
                  value={note}
                  onChange={e => setNote(e.target.value)}
                />
                {note.length > PAYMENT_NOTE_MAX - 40 && <span className="pay-count">{note.length}/{PAYMENT_NOTE_MAX}</span>}

                <div className="pay-pop-actions">
                  {paid && (
                    <button type="button" className="pay-undo" disabled={busy} onClick={() => setConfirmUndo(true)}>Mark unpaid</button>
                  )}
                  <button className="ip-btn ip-cancel" disabled={busy} onClick={close}>Cancel</button>
                  <button className="ip-btn ip-submit" disabled={busy} onClick={save}>
                    {busy ? 'Saving…' : paid ? 'Save' : 'Mark paid'}
                  </button>
                </div>
              </>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}

export default PaymentToggle
