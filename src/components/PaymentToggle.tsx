import { useState } from 'react'
import type { FC } from 'react'
import Modal from './Modal'
import KeepFields from './KeepFields'
import { getPaymentCredits, updateAppointmentFee, updateAppointmentPayment, updateFollowUpFee } from '../services/api'
import { useFeeEditPermission } from '../hooks/useFeeEditPermission'
import { useFeature } from '../context/FeaturesContext'
import type { UpdatePaymentBody } from '../services/api'
import type { KeepType, PaymentCredit, PaymentInfo, PaymentMethod } from '../services/types'
import {
  PAYMENT_METHODS, PAYMENT_NOTE_MAX, editedByLabel, formatRupees, inputMethod, openCredit, tokenDateLabel, isClinicCancel, isPaid, isRefunded, keptByLabel, methodLabel,
  needsRefundDecision, paidAmountLabel, paidByLabel, paymentErrorMessage, pickPayment, refundedByLabel, isFreeFollowUp,
  FEE_REASON_MAX, apiErrorCode, feeChangedByLabel, isFeeChanged, parseFee,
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
  /** The token is cancelled: no Mark paid button in tables, and a paid one is flagged until settled */
  cancelled?: boolean
  /** Lets Mark paid offer the patient's carried credit */
  patientId?: string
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

/** Which popup screen is open */
type Mode = 'edit' | 'undo' | 'settle' | 'refunded' | 'kept' | 'fee' | 'consultFee'

/**
 * Payment tag for one token. Unpaid: Mark paid. Paid: edit method/note, or mark unpaid (mistakes).
 * Paid + cancelled and not settled: an amber tag that opens Refund / Keep payment.
 * Refunded: shows the refund, with Undo refund. It only records money and never blocks anything else.
 */
const PaymentToggle: FC<PaymentToggleProps> = ({ appointmentId, payment, canMark, onChange, onError, label, showDetail, cancelled = false, patientId }) => {
  const refundsOn = useFeature('payments.refunds')
  const creditsOn = useFeature('payments.credits')
  const defaultKeepType: KeepType = creditsOn ? 'carry' : 'other'
  const paid = isPaid(payment)
  const refunded = isRefunded(payment)
  // Refunds switched off for the clinic: a paid token that was cancelled just stays paid
  const refundPending = refundsOn && needsRefundDecision(cancelled, payment)
  const canKeep = !isClinicCancel(payment.cancelReason)
  const kept = paid && !!payment.paymentKeptAt
  const carry = kept && payment.paymentKeepType === 'carry'
  const creditLeft = openCredit(payment)
  const creditUses = payment.creditUses ?? []
  // This token used a carried credit (still applied)
  const usedCredit = paid && !!payment.creditFrom?.inUse && (payment.creditAmount ?? 0) > 0
  const fullyCredit = usedCredit && payment.paymentMethod === 'credit'
  const patientCredit = creditsOn && !paid && !refunded && !cancelled ? payment.openCreditTotal ?? 0 : 0
  // Follow-up tokens carry their own fee. 0 = free: nothing to collect, so no Mark paid
  const followUpFee = payment.followUpFee ?? null
  const freeFollowUp = !cancelled && isFreeFollowUp(payment)
  const [feeInput, setFeeInput] = useState('')
  const [feeReason, setFeeReason] = useState('')
  // Consultation fee of this one appointment (switch payments.editFee). Follow-ups use their own fee above.
  const { canEditFee, refresh: refreshFeeEdit } = useFeeEditPermission()
  const isFollowUpToken = followUpFee != null || payment.followUpFeeReason != null
  const consultFee = payment.consultationFee ?? null
  const feeChanged = isFeeChanged(payment)
  const canChangeConsultFee = canEditFee && !isFollowUpToken && !paid && !refunded && !cancelled
  // Follow-up fee: same rule (payments.editFee + the person allowed), unpaid and not cancelled only
  const canChangeFollowUpFee = canEditFee && followUpFee != null && !paid && !refunded && !cancelled

  const [mode, setMode] = useState<Mode | null>(null)
  const [method, setMethod] = useState<PaymentMethod>('cash')
  const [note, setNote] = useState('')
  const [settle, setSettle] = useState<'refund' | 'keep'>('refund')
  const [keepType, setKeepType] = useState<KeepType>(defaultKeepType)
  const [busy, setBusy] = useState(false)
  const [noteOpen, setNoteOpen] = useState(false)
  const [popError, setPopError] = useState('')
  // Mark paid with a carried credit: the patient's open credits, the one picked (null = pay normally),
  // and the method for any extra when the fee is higher than the credit
  const [credits, setCredits] = useState<PaymentCredit[] | null>(null)
  const [useCredit, setUseCredit] = useState<string | null>(null)
  const [extraMethod, setExtraMethod] = useState<PaymentMethod | null>(null)

  const open = (m: Mode) => {
    setMethod(inputMethod(payment.paymentMethod))
    setNote(m === 'edit' ? payment.paymentNote ?? '' : '')
    setSettle('refund')
    setKeepType(defaultKeepType)
    setPopError('')
    setExtraMethod(null)
    setUseCredit(null)
    setCredits(null)
    setFeeInput(m === 'consultFee' ? (consultFee != null ? String(consultFee) : '') : followUpFee != null ? String(followUpFee) : '')
    setFeeReason('')
    setMode(m)
    if (m === 'edit' && patientCredit > 0 && patientId) {
      getPaymentCredits(patientId)
        .then(res => {
          if (!res.success) return
          const list = res.data.credits.filter(c => c.creditRemaining > 0 && c.appointmentId !== appointmentId)
          setCredits(list)
          setUseCredit(list[0]?.appointmentId ?? null)   // oldest first, picked by default
        })
        .catch(() => setCredits([]))
    }
  }
  const close = () => { if (!busy) setMode(null) }

  const send = async (body: UpdatePaymentBody) => {
    setBusy(true)
    try {
      const res = await updateAppointmentPayment(appointmentId, body)
      // The payment PATCH doesn't return the appointment's cancel reason; keep ours
      if (res.success) onChange({ ...pickPayment(res.data), cancelReason: payment.cancelReason ?? null })
      setMode(null)
    } catch (err) {
      // Shown in the popup as the server wrote it ("Collect ₹100 more…", "This credit has already been used.")
      const status = (err as { response?: { status?: number } })?.response?.status
      setPopError(paymentErrorMessage(err))
      if (status === 403) onError(paymentErrorMessage(err), status)
    } finally {
      setBusy(false)
    }
  }

  const feeValue = feeInput.trim() === '' ? NaN : Number(feeInput)
  const feeBad = !Number.isInteger(feeValue) || feeValue < 0 || feeValue > 100000
  const saveFee = async () => {
    if (feeBad) return
    if (feeValue === followUpFee) { setMode(null); return }
    setBusy(true)
    try {
      const res = await updateFollowUpFee(appointmentId, feeValue, feeReason.trim() || undefined)
      if (res.success) onChange({ ...pickPayment({ ...payment, ...res.data }), cancelReason: payment.cancelReason ?? null })
      setMode(null)
    } catch (err) {
      setPopError(paymentErrorMessage(err))
      // Permission removed or the switch turned off: hide the option everywhere
      if (apiErrorCode(err) === 'FEE_EDIT_NOT_ALLOWED') refreshFeeEdit()
    } finally {
      setBusy(false)
    }
  }

  // PATCH /appointments/:id/fee. Only offered on unpaid, not cancelled, non follow-up tokens; the server checks again
  const consultFeeValue = parseFee(feeInput)
  const saveConsultFee = async () => {
    if (consultFeeValue == null) return
    if (consultFeeValue === consultFee && !feeReason.trim()) { setMode(null); return }
    setBusy(true)
    try {
      const res = await updateAppointmentFee(appointmentId, consultFeeValue, feeReason.trim() || undefined)
      if (res.success) onChange({ ...pickPayment({ ...payment, ...res.data }), cancelReason: payment.cancelReason ?? null })
      setMode(null)
    } catch (err) {
      setPopError(paymentErrorMessage(err))
      // Permission removed or the switch turned off: hide the option everywhere
      if (apiErrorCode(err) === 'FEE_EDIT_NOT_ALLOWED') refreshFeeEdit()
    } finally {
      setBusy(false)
    }
  }

  const trimmed = note.trim()
  const unchanged = paid && (fullyCredit || method === (payment.paymentMethod ?? null)) && trimmed === (payment.paymentNote ?? '')
  const saveEdit = () => {
    if (!paid && useCredit) {
      send({ paymentStatus: 'paid', useCreditFrom: useCredit, ...(extraMethod ? { paymentMethod: extraMethod } : {}), paymentNote: trimmed || null })
      return
    }
    if (unchanged) { setMode(null); return }
    send({ paymentStatus: 'paid', paymentMethod: method, paymentNote: trimmed || null })
  }
  // Keep is offered only on a patient cancellation that isn't already kept
  const offerKeep = canKeep && !kept
  const effectiveSettle = offerKeep ? settle : 'refund'
  const saveSettle = () => effectiveSettle === 'refund'
    ? send({ paymentStatus: 'refunded', refundMethod: method, refundNote: trimmed || null })
    : send({ keep: true, keepType, ...(trimmed ? { keptReason: trimmed } : {}) })
  const settleReady = effectiveSettle === 'refund' || keepType === 'carry' || !!trimmed

  const methodPicker = (id: string, labelText: string) => (
    <>
      <span className="pay-pop-label" id={id}>{labelText}</span>
      <div className="pay-methods" role="radiogroup" aria-labelledby={id}>
        {PAYMENT_METHODS.map(m => (
          <button key={m} type="button" role="radio" aria-checked={method === m} className={`pay-method${method === m ? ' on' : ''}`} onClick={() => setMethod(m)}>
            {methodLabel(m)}
          </button>
        ))}
      </div>
    </>
  )

  // "Carried" when a credit paid it all; "₹200 carried + Cash" when extra money was taken too
  const paidMethodText = usedCredit && !fullyCredit
    ? `${formatRupees(payment.creditAmount ?? 0)} carried + ${methodLabel(payment.paymentMethod)}`
    : methodLabel(payment.paymentMethod)
  // A carried credit on a cancelled token: open, partly used, or used up
  const carryText = creditLeft > 0
    ? creditUses.length ? `Credit ${formatRupees(creditLeft)} left` : `Credit ${formatRupees(creditLeft)} open`
    : creditUses.length ? `Carried → ${tokenDateLabel(creditUses[creditUses.length - 1])}` : 'Kept · Carried'
  const tagText = refunded
    ? ['Refunded', paidAmountLabel(payment), methodLabel(payment.refundMethod ?? payment.paymentMethod)].filter(Boolean).join(' · ')
    : carry
      ? carryText
      : kept
        ? ['Kept', paidAmountLabel(payment), methodLabel(payment.paymentMethod)].filter(Boolean).join(' · ')
        : paid
          ? ['Paid', paidAmountLabel(payment), paidMethodText].filter(Boolean).join(' · ')
          : 'Unpaid'
  const tagClass = `pay-tag ${refunded ? 'pay-tag--refunded' : kept ? 'pay-tag--kept' : paid ? 'pay-tag--paid' : 'pay-tag--unpaid'}`
  const tagMode: Mode = refunded ? 'refunded' : kept ? 'kept' : 'edit'
  const tagTitle = refunded ? 'Refund details'
    : carry ? `Cancelled, ${paidAmountLabel(payment)} carried to a later visit`
      : kept ? `Cancelled, payment kept: ${payment.paymentKeptReason ?? ''}`
        : usedCredit ? `Paid with ${formatRupees(payment.creditAmount ?? 0)} carried from ${payment.creditFrom ? tokenDateLabel(payment.creditFrom) : 'an earlier visit'}`
          : 'Edit payment'
  const tableNote = paid ? payment.paymentKeptReason || payment.paymentNote : refunded ? payment.refundNote : null

  // The tag or action button for this token (table cell, and the detail header)
  const tagEl = cancelled && !paid && !refunded ? (
    // Nothing taken and nothing owed. Corrections only from the detail panel.
    showDetail && canMark
      ? <button type="button" className="pay-record-link" onClick={() => open('edit')}>Record payment</button>
      : <span className="pay-none" title="No payment, cancelled">—</span>
  ) : freeFollowUp ? (
    canChangeFollowUpFee
      ? <button type="button" className="pay-tag pay-tag--free pay-tag--btn" title="Free follow-up. Click to charge a fee instead" onClick={() => open('fee')}>
          <span className="pay-dot" />Free follow-up<PencilIcon />
        </button>
      : <span className="pay-tag pay-tag--free" title="Free follow-up: nothing to collect"><span className="pay-dot" />Free follow-up</span>
  ) : canMark && !paid && !refunded ? (
    // A real button, not a tag: the token is unpaid and this is the action
    <button type="button" className="pay-mark-btn" title="Mark as paid" onClick={() => open('edit')}>
      <RupeeIcon />Mark paid
      {patientCredit > 0 && <span className="pay-credit-badge">{formatRupees(patientCredit)} credit</span>}
    </button>
  ) : canMark ? (
    <button
      type="button"
      className={`${tagClass} pay-tag--btn`}
      title={tagTitle}
      aria-label={`${tagText}. ${tagTitle}`}
      onClick={() => open(tagMode)}
    >
      <span className="pay-dot" />{tagText}{tagMode === 'edit' && <PencilIcon />}
    </button>
  ) : (
    <>
      <span className={tagClass} title={kept || usedCredit ? tagTitle : undefined}><span className="pay-dot" />{tagText}</span>
      {patientCredit > 0 && <span className="pay-credit-badge" title="This patient has a carried credit">{formatRupees(patientCredit)} credit</span>}
    </>
  )

  // Detail panel: what happened to the money, in order
  type PayEvent = { key: string; tone: 'paid' | 'kept' | 'credit' | 'refund' | 'muted'; title: string; meta?: string; note?: string | null }
  const events: PayEvent[] = []
  if (feeChanged) {
    events.push({
      key: 'fee', tone: 'muted',
      title: `Fee changed to ${consultFee != null ? formatRupees(consultFee) : 'a new amount'} for this visit`,
      meta: feeChangedByLabel(payment),
      note: payment.feeOverrideReason,
    })
  }
  if (paid || refunded) {
    const from = payment.creditFrom
    events.push({
      key: 'paid',
      tone: 'paid',
      title: from && (payment.creditAmount ?? 0) > 0
        ? payment.paymentMethod === 'credit'
          ? `Paid ${paidAmountLabel(payment)} with carried credit`
          : `Paid ${paidAmountLabel(payment)}: ${formatRupees(payment.creditAmount ?? 0)} carried + ${formatRupees(payment.paidNowAmount ?? 0)} ${methodLabel(payment.paymentMethod)}`
        : `Paid ${paidAmountLabel(payment)}${payment.paymentMethod ? ` · ${methodLabel(payment.paymentMethod)}` : ''}`,
      meta: [paidByLabel(payment), from ? `from ${tokenDateLabel(from)}${from.inUse ? '' : ' (credit returned)'}` : ''].filter(Boolean).join(' · '),
      note: payment.paymentNote,
    })
    if (editedByLabel(payment)) events.push({ key: 'edited', tone: 'muted', title: 'Method or note changed', meta: editedByLabel(payment) })
  }
  if (kept) {
    events.push({
      key: 'kept',
      tone: 'kept',
      title: carry ? 'Kept as credit for the next visit' : 'Kept by the clinic',
      meta: keptByLabel(payment),
      // The default carry reason adds nothing to the title
      note: carry && payment.paymentKeptReason === 'Carried to another visit' ? null : payment.paymentKeptReason,
    })
    creditUses.forEach(u => events.push({ key: `use-${u.appointmentId}`, tone: 'credit', title: `${formatRupees(u.amount)} used on ${tokenDateLabel(u)}` }))
    if (carry && creditLeft > 0) events.push({ key: 'open', tone: 'credit', title: `${formatRupees(creditLeft)} credit still open`, meta: 'Used automatically when the patient books or pays next' })
  }
  if (refunded) {
    events.push({
      key: 'refunded',
      tone: 'refund',
      title: `Refunded ${paidAmountLabel(payment)}${payment.refundMethod ? ` · ${methodLabel(payment.refundMethod)}` : ''}`,
      meta: refundedByLabel(payment),
      note: payment.refundNote,
    })
  }
  const emptyText = cancelled ? 'No payment was taken.' : 'Not paid yet.'
  const noMoneyYet = !paid && !refunded

  return (
    <div className={showDetail ? 'pay-detail' : 'pay-cell'} onClick={e => e.stopPropagation()}>
      {showDetail ? (
        <>
          <div className="pay-detail-head">
            <h3 className="pay-detail-title">Payment</h3>
            <div className="pay-line">{tagEl}</div>
          </div>
          <div className="pay-detail-card">
            {events.length > 0 && (
              <ol className="pay-timeline">
                {events.map(ev => (
                  <li key={ev.key} className={`pay-ev pay-ev--${ev.tone}`}>
                    <span className="pay-ev-dot" aria-hidden="true" />
                    <div className="pay-ev-body">
                      <span className="pay-ev-title">{ev.title}</span>
                      {ev.meta && <span className="pay-ev-meta">{ev.meta}</span>}
                      {ev.note && <span className="pay-ev-note">{ev.note}</span>}
                    </div>
                  </li>
                ))}
              </ol>
            )}
            {noMoneyYet && <p className="pay-detail-empty">{emptyText}</p>}
            {canChangeConsultFee && (
              <button type="button" className="pay-link pay-fee-change" onClick={() => open('consultFee')}>
                {consultFee != null ? `Fee ${formatRupees(consultFee)} · Change` : 'Change fee'}
              </button>
            )}
            {canChangeFollowUpFee && !freeFollowUp && (
              <button type="button" className="pay-link pay-fee-change" onClick={() => open('fee')}>
                Follow-up fee {formatRupees(followUpFee ?? 0)} · Change
              </button>
            )}
            {refundPending && (
              <div className="pay-detail-alert">
                <span>Paid, but the token was cancelled. Refund the patient or record why the money is kept.</span>
                {canMark && <button type="button" className="pay-detail-alert-btn" onClick={() => open('settle')}>Refund or keep</button>}
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="pay-line">
            {tagEl}
            {feeChanged && (
              <span className="pay-fee-badge" title={['Fee changed for this visit', payment.feeOverriddenBy?.name ? `by ${payment.feeOverriddenBy.name}` : '', payment.feeOverrideReason ? `: ${payment.feeOverrideReason}` : ''].filter(Boolean).join(' ')}>
                {consultFee != null ? `${formatRupees(consultFee)} · changed` : 'Fee changed'}
              </span>
            )}
            {tableNote && (
              <span className="pay-note-wrap">
                <button
                  type="button"
                  className="pay-note-btn"
                  title={tableNote}
                  aria-label={`Payment note: ${tableNote}`}
                  aria-expanded={noteOpen}
                  onClick={() => setNoteOpen(v => !v)}
                  onBlur={() => setNoteOpen(false)}
                ><NoteIcon /></button>
                {noteOpen && <span className="pay-note-pop" role="tooltip">{tableNote}</span>}
              </span>
            )}
          </div>
          {refundPending && (
            canMark ? (
              <button type="button" className="pay-tag pay-tag--refund pay-tag--btn" title="Paid but cancelled. Refund it or record why it was kept." onClick={() => open('settle')}>
                Cancelled · refund?
              </button>
            ) : (
              <span className="pay-tag pay-tag--refund" title="Paid but cancelled. Not settled yet.">Cancelled · refund?</span>
            )
          )}
        </>
      )}

      {mode && (
        <Modal onClose={close} autoSize>
          <div className="pay-pop">
            {mode === 'undo' && (
              <>
                <h3>Paid by mistake?</h3>
                <p className="pay-pop-sub">
                  Use this only if no money was taken. It marks the token unpaid and removes the payment of {paidAmountLabel(payment)}
                  {payment.paymentMethod ? ` by ${methodLabel(payment.paymentMethod)}` : ''}
                  {payment.paidBy?.name ? `, received by ${payment.paidBy.name}` : ''}, and its note.
                  {usedCredit && ` The ${formatRupees(payment.creditAmount ?? 0)} carried credit goes back to ${payment.creditFrom ? tokenDateLabel(payment.creditFrom) : 'the earlier token'}.`}
                </p>
                {popError && <p className="pay-pop-error">{popError}</p>}
                <div className="pay-pop-actions">
                  <button className="ip-btn ip-cancel" disabled={busy} onClick={() => setMode('edit')}>Keep paid</button>
                  <button className="ip-btn ip-submit pay-danger" disabled={busy} onClick={() => send({ paymentStatus: 'unpaid' })}>
                    {busy ? 'Saving…' : 'Mark unpaid'}
                  </button>
                </div>
              </>
            )}

            {mode === 'kept' && (
              <>
                <h3>{carry ? 'Carried payment' : 'Payment kept'}{label ? ` · ${label}` : ''} · {paidAmountLabel(payment)}</h3>
                <p className="pay-pop-sub">
                  {carry
                    ? `The token was cancelled and the money became a credit for the patient's next visit. ${creditLeft > 0 ? `${formatRupees(creditLeft)} is still open.` : 'It has all been used.'}`
                    : 'The token was cancelled and the clinic kept the money.'} It counts in Collected on the day it was paid.
                </p>
                {paidByLabel(payment) && <p className="pay-pop-sub">Paid by {paidByLabel(payment)}{payment.paymentMethod ? ` (${methodLabel(payment.paymentMethod)})` : ''}</p>}
                {keptByLabel(payment) && <p className="pay-pop-sub pay-pop-sub--tight">Kept by {keptByLabel(payment)}</p>}
                {payment.paymentKeptReason && <p className="pay-pop-sub">Reason: {payment.paymentKeptReason}</p>}
                {creditUses.map(u => <p key={u.appointmentId} className="pay-pop-sub pay-pop-sub--tight">{formatRupees(u.amount)} used on {tokenDateLabel(u)}</p>)}
                {creditUses.length > 0 && (
                  <p className="pay-pop-hint">
                    To give this money back, open {creditUses.map(tokenDateLabel).join(' and ')} and refund it there. The credit then comes back here and can be refunded.
                  </p>
                )}
                {popError && <p className="pay-pop-error">{popError}</p>}
                <div className="pay-pop-actions">
                  {/* Once any of a carried credit is used, the server refuses a refund here (the money paid another token) */}
                  {creditUses.length === 0 && (
                    <button type="button" className="pay-undo" disabled={busy} onClick={() => { setSettle('refund'); setNote(''); setPopError(''); setMode('settle') }}>Refund instead</button>
                  )}
                  <button className="ip-btn ip-cancel" disabled={busy} onClick={close}>Close</button>
                </div>
              </>
            )}

            {mode === 'refunded' && (
              <>
                <h3>Refunded{label ? ` · ${label}` : ''} · {paidAmountLabel(payment)}</h3>
                {paidByLabel(payment) && <p className="pay-pop-sub">Paid by {paidByLabel(payment)}{payment.paymentMethod ? ` (${methodLabel(payment.paymentMethod)})` : ''}</p>}
                {refundedByLabel(payment) && (
                  <p className="pay-pop-sub pay-pop-sub--tight">
                    Refunded by {refundedByLabel(payment)}{payment.refundMethod ? ` (${methodLabel(payment.refundMethod)})` : ''}
                  </p>
                )}
                {payment.refundNote && <p className="pay-pop-sub">{payment.refundNote}</p>}
                {popError && <p className="pay-pop-error">{popError}</p>}
                <div className="pay-pop-actions">
                  <button type="button" className="pay-undo" disabled={busy} onClick={() => send({ paymentStatus: 'paid', undoRefund: true })}>
                    {busy ? 'Saving…' : 'Undo refund'}
                  </button>
                  <button className="ip-btn ip-cancel" disabled={busy} onClick={close}>Close</button>
                </div>
              </>
            )}

            {mode === 'settle' && (
              <>
                <h3>{kept ? 'Refund payment' : 'Settle payment'}{label ? ` · ${label}` : ''}</h3>
                <p className="pay-pop-sub">
                  Cancelled, but paid {paidAmountLabel(payment)}{payment.paymentMethod ? ` (${methodLabel(payment.paymentMethod)})` : ''}
                  {payment.paidBy?.name ? `, received by ${payment.paidBy.name}` : ''}.
                  {kept ? ` It was kept (${payment.paymentKeptReason ?? 'no reason'}); refunding gives it back.` : !canKeep && ' The clinic cancelled it, so the money must be refunded.'}
                </p>
                {offerKeep && (
                  <div className="pay-choices" role="radiogroup" aria-label="Money">
                    <button type="button" role="radio" aria-checked={settle === 'refund'} className={`pay-choice${settle === 'refund' ? ' on' : ''}`} onClick={() => { setSettle('refund'); setNote('') }}>
                      <strong>Refund</strong>
                      <span>Money given back to the patient.</span>
                    </button>
                    <button type="button" role="radio" aria-checked={settle === 'keep'} className={`pay-choice${settle === 'keep' ? ' on' : ''}`} onClick={() => { setSettle('keep'); setNote('') }}>
                      <strong>Keep payment</strong>
                      <span>Carry to the next visit, or another reason.</span>
                    </button>
                  </div>
                )}
                {effectiveSettle === 'keep' ? (
                  <KeepFields id={`st-${appointmentId}`} keepType={keepType} onKeepType={setKeepType} note={note} onNote={setNote} allowCarry={creditsOn} />
                ) : (
                  <>
                    {methodPicker(`rm-${appointmentId}`, 'Refunded by')}
                    <label className="pay-pop-label" htmlFor={`sn-${appointmentId}`}>Note <span className="pay-opt">(optional)</span></label>
                    <textarea
                      id={`sn-${appointmentId}`}
                      className="pay-note-input"
                      rows={2}
                      maxLength={PAYMENT_NOTE_MAX}
                      placeholder="e.g. returned at the desk"
                      value={note}
                      onChange={e => setNote(e.target.value)}
                    />
                  </>
                )}
                {popError && <p className="pay-pop-error">{popError}</p>}
                <div className="pay-pop-actions">
                  <button className="ip-btn ip-cancel" disabled={busy} onClick={close}>Cancel</button>
                  <button className="ip-btn ip-submit" disabled={busy || !settleReady} onClick={saveSettle}>
                    {busy ? 'Saving…' : effectiveSettle === 'refund' ? 'Mark refunded' : 'Keep payment'}
                  </button>
                </div>
              </>
            )}

            {mode === 'fee' && (
              <>
                <h3>Follow-up fee{label ? ` · ${label}` : ''}</h3>
                <p className="pay-pop-sub">
                  Now {followUpFee === 0 ? 'free' : followUpFee != null ? formatRupees(followUpFee) : 'not set'}. Enter 0 to make it a free follow-up.
                  {payment.followUpFeeOverrideReason ? ` Last change: ${payment.followUpFeeOverrideReason}.` : ''}
                </p>
                <div className="pay-fee-fields">
                  <label>Fee (₹)
                    <input type="number" inputMode="numeric" min={0} step={1} value={feeInput} autoFocus
                      onChange={e => setFeeInput(e.target.value)} aria-invalid={feeInput !== '' && feeBad} />
                  </label>
                  <label><span>Reason <span className="pay-opt">(optional)</span></span>
                    <input type="text" maxLength={100} value={feeReason} placeholder="e.g. Senior citizen" onChange={e => setFeeReason(e.target.value)} />
                  </label>
                </div>
                {popError && <p className="pay-pop-error">{popError}</p>}
                <div className="pay-pop-actions">
                  <button className="ip-btn ip-cancel" disabled={busy} onClick={close}>Cancel</button>
                  <button className="ip-btn ip-submit" disabled={busy || feeBad} onClick={saveFee}>{busy ? 'Saving…' : 'Save fee'}</button>
                </div>
              </>
            )}

            {mode === 'consultFee' && (
              <>
                <h3>Consultation fee{label ? ` · ${label}` : ''}</h3>
                <p className="pay-pop-sub">
                  For this visit only. The doctor's usual fee doesn't change.
                  {consultFee != null ? ` Now ${formatRupees(consultFee)}.` : ''}
                  {feeChanged && payment.feeOverrideReason ? ` Last change: ${payment.feeOverrideReason}.` : ''}
                </p>
                <div className="pay-fee-fields">
                  <label>Fee (₹)
                    <input type="number" inputMode="numeric" min={0} step={1} value={feeInput} autoFocus
                      onChange={e => setFeeInput(e.target.value)} aria-invalid={feeInput !== '' && consultFeeValue == null} />
                  </label>
                  <label><span>Reason <span className="pay-opt">(optional)</span></span>
                    <input type="text" maxLength={FEE_REASON_MAX} value={feeReason} placeholder="e.g. Staff family" onChange={e => setFeeReason(e.target.value)} />
                  </label>
                </div>
                {popError && <p className="pay-pop-error">{popError}</p>}
                <div className="pay-pop-actions">
                  <button className="ip-btn ip-cancel" disabled={busy} onClick={close}>Cancel</button>
                  <button className="ip-btn ip-submit" disabled={busy || consultFeeValue == null} onClick={saveConsultFee}>{busy ? 'Saving…' : 'Save fee'}</button>
                </div>
              </>
            )}

            {mode === 'edit' && (
              <>
                <h3>{paid ? 'Edit payment' : 'Mark paid'}{label ? ` · ${label}` : ''}{paid ? ` · ${paidAmountLabel(payment)}` : ''}</h3>
                {!paid && followUpFee != null && (
                  <p className="pay-pop-sub">
                    Follow-up fee {formatRupees(followUpFee)}.{' '}
                    {canChangeFollowUpFee && <button type="button" className="pay-link" onClick={() => open('fee')}>Change fee</button>}
                  </p>
                )}
                {!paid && !isFollowUpToken && (canChangeConsultFee || feeChanged) && (
                  <p className="pay-pop-sub">
                    Consultation fee {consultFee != null ? formatRupees(consultFee) : 'not set'}{feeChanged ? ' (changed for this visit)' : ''}.{' '}
                    {canChangeConsultFee && <button type="button" className="pay-link" onClick={() => open('consultFee')}>Change fee</button>}
                  </p>
                )}
                {paid && paidByLabel(payment) && <p className="pay-pop-sub">Paid by {paidByLabel(payment)}</p>}
                {paid && editedByLabel(payment) && <p className="pay-pop-sub pay-pop-sub--tight">Edited by {editedByLabel(payment)}</p>}
                {usedCredit && payment.creditFrom && (
                  <p className="pay-pop-sub">{formatRupees(payment.creditAmount ?? 0)} carried from {tokenDateLabel(payment.creditFrom)}.</p>
                )}

                {!paid && patientCredit > 0 && credits === null && <p className="pay-pop-sub">Checking carried credit…</p>}
                {!paid && credits && credits.length > 0 && (
                  <>
                    <span className="pay-pop-label" id={`cr-${appointmentId}`}>Carried credit</span>
                    <div className="pay-credit-list" role="radiogroup" aria-labelledby={`cr-${appointmentId}`}>
                      {credits.map(c => (
                        <button key={c.appointmentId} type="button" role="radio" aria-checked={useCredit === c.appointmentId}
                          className={`pay-choice${useCredit === c.appointmentId ? ' on' : ''}`} onClick={() => setUseCredit(c.appointmentId)}>
                          <strong>Use carried {formatRupees(c.creditRemaining)}</strong>
                          <span>From {tokenDateLabel(c)}{c.doctor?.name ? ` · ${c.doctor.name}` : ''}</span>
                        </button>
                      ))}
                      <button type="button" role="radio" aria-checked={useCredit === null}
                        className={`pay-choice${useCredit === null ? ' on' : ''}`} onClick={() => setUseCredit(null)}>
                        <strong>Pay now instead</strong>
                        <span>Leave the credit open</span>
                      </button>
                    </div>
                  </>
                )}

                {!paid && useCredit ? (
                  <>
                    <span className="pay-pop-label" id={`xm-${appointmentId}`}>If the fee is more, the rest was paid by <span className="pay-opt">(only if needed)</span></span>
                    <div className="pay-methods" role="radiogroup" aria-labelledby={`xm-${appointmentId}`}>
                      {PAYMENT_METHODS.map(m => (
                        <button key={m} type="button" role="radio" aria-checked={extraMethod === m} className={`pay-method${extraMethod === m ? ' on' : ''}`}
                          onClick={() => setExtraMethod(cur => (cur === m ? null : m))}>{methodLabel(m)}</button>
                      ))}
                    </div>
                  </>
                ) : !fullyCredit && methodPicker(`pm-${appointmentId}`, usedCredit ? 'Extra paid by' : 'Method')}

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
                {popError && <p className="pay-pop-error">{popError}</p>}

                <div className="pay-pop-actions">
                  {/* Unpaid is for mistakes only (no money moved). On a cancelled token the money is settled
                      with Refund / Keep instead, so the record of who took it isn't wiped. */}
                  {paid && !cancelled && (
                    <button type="button" className="pay-undo" disabled={busy} onClick={() => { setPopError(''); setMode('undo') }}>Paid by mistake?</button>
                  )}
                  {paid && cancelled && !kept && (
                    <button type="button" className="pay-undo pay-undo--neutral" disabled={busy} onClick={() => { setSettle('refund'); setNote(''); setPopError(''); setMode('settle') }}>Refund or keep…</button>
                  )}
                  <button className="ip-btn ip-cancel" disabled={busy} onClick={close}>Cancel</button>
                  <button className="ip-btn ip-submit" disabled={busy} onClick={saveEdit}>
                    {busy ? 'Saving…' : paid ? 'Save' : useCredit ? 'Use credit' : 'Mark paid'}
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
