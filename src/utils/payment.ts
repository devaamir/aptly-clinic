import type { CancelReason, PaymentInfo, PaymentMethod, StoredPaymentMethod } from '../services/types'

export const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'upi', 'card']
export const PAYMENT_NOTE_MAX = 200

export const methodLabel = (m: StoredPaymentMethod | null | undefined) =>
  m === 'upi' ? 'UPI' : m === 'card' ? 'Card' : m === 'cash' ? 'Cash' : m === 'credit' ? 'Carried' : ''

/** A method we can send ('credit' isn't one): for pre-filling the method buttons */
export const inputMethod = (m: StoredPaymentMethod | null | undefined): PaymentMethod =>
  m === 'upi' || m === 'card' ? m : 'cash'

/** Only the payment fields, with missing ones (cached data after a deploy) treated as unpaid */
export const pickPayment = (p: PaymentInfo | null | undefined): PaymentInfo => ({
  paymentStatus: p?.paymentStatus === 'paid' || p?.paymentStatus === 'refunded' ? p.paymentStatus : 'unpaid',
  paymentAmount: p?.paymentAmount ?? null,
  paidAt: p?.paidAt ?? null,
  paidBy: p?.paidBy ?? null,
  paymentMethod: p?.paymentMethod ?? null,
  paymentNote: p?.paymentNote?.trim() || null,
  paymentEditedAt: p?.paymentEditedAt ?? null,
  paymentEditedBy: p?.paymentEditedBy ?? null,
  refundedAt: p?.refundedAt ?? null,
  refundedBy: p?.refundedBy ?? null,
  refundMethod: p?.refundMethod ?? null,
  refundNote: p?.refundNote?.trim() || null,
  paymentKeptAt: p?.paymentKeptAt ?? null,
  paymentKeptBy: p?.paymentKeptBy ?? null,
  paymentKeptReason: p?.paymentKeptReason?.trim() || null,
  refundPending: p?.refundPending,
  cancelReason: p?.cancelReason ?? null,
  paymentKeepType: p?.paymentKeepType ?? null,
  creditRemaining: p?.creditRemaining ?? null,
  creditUses: p?.creditUses ?? [],
  creditFrom: p?.creditFrom ?? null,
  creditAmount: p?.creditAmount ?? null,
  paidNowAmount: p?.paidNowAmount ?? null,
  openCreditTotal: p?.openCreditTotal ?? 0,
  followUpFee: p?.followUpFee ?? null,
  followUpFeeReason: p?.followUpFeeReason ?? null,
  followUpFeeOverrideReason: p?.followUpFeeOverrideReason ?? null,
  consultationFee: p?.consultationFee ?? null,
  feeReason: p?.feeReason ?? null,
  feeOverrideReason: p?.feeOverrideReason?.trim() || null,
  feeOverriddenBy: p?.feeOverriddenBy ?? null,
  feeOverriddenAt: p?.feeOverriddenAt ?? null,
})

/** The fee was changed for this appointment only */
export const isFeeChanged = (p: PaymentInfo | null | undefined) => p?.feeReason === 'override'

export const FEE_MAX = 100000
export const FEE_REASON_MAX = 100
/** A whole number of rupees from 0 to 1,00,000 (the server checks it too) */
export const parseFee = (v: string): number | null => {
  const n = v.trim() === '' ? NaN : Number(v)
  return Number.isInteger(n) && n >= 0 && n <= FEE_MAX ? n : null
}
/** The error code the server sent (FEE_EDIT_NOT_ALLOWED, FEE_LOCKED…), if any */
export const apiErrorCode = (err: unknown): string | undefined =>
  (err as { response?: { data?: { code?: string } } })?.response?.data?.code

/** A free follow-up: nothing to collect, so it's never "unpaid" */
export const isFreeFollowUp = (p: PaymentInfo | null | undefined) =>
  p?.followUpFee === 0 && p.paymentStatus !== 'paid' && p.paymentStatus !== 'refunded'

/** New money on a paid token: the server's paidNowAmount, or the whole amount on an older server */
export const paidNow = (p: PaymentInfo) =>
  isPaid(p) ? p.paidNowAmount ?? (p.paymentAmount ?? 0) - (p.creditAmount ?? 0) : 0

/** Carried credit still open on a cancelled source token */
export const openCredit = (p: PaymentInfo) =>
  p.paymentKeepType === 'carry' && isPaid(p) ? p.creditRemaining ?? 0 : 0

/** "Token 05, 8 Dec" */
export const tokenDateLabel = (l: { tokenNumber: number; appointmentDate: string }) =>
  `Token ${String(l.tokenNumber).padStart(2, '0')}, ${new Date(l.appointmentDate + 'T00:00:00+05:30').toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}`

export const isRefunded = (p: PaymentInfo | null | undefined) => p?.paymentStatus === 'refunded'

/** Clinic cancellations: the patient isn't at fault, so the money can't be kept */
export const CLINIC_CANCEL_REASONS: CancelReason[] = ['doctor_leave', 'session_cancelled', 'schedule_changed', 'doctor_removed', 'doctor_disabled', 'clinic_other']
export const isClinicCancel = (r: CancelReason | null | undefined) => !!r && CLINIC_CANCEL_REASONS.includes(r)

export const cancelReasonLabel = (r: CancelReason | null | undefined) => ({
  patient_app: 'Patient, from the app',
  patient_request: 'Patient asked',
  doctor_leave: 'Doctor on leave',
  session_cancelled: 'Session cancelled',
  schedule_changed: 'Schedule changed',
  doctor_removed: 'Doctor removed',
  doctor_disabled: 'Doctor disabled',
  clinic_other: 'Clinic',
} as Record<string, string>)[r ?? ''] ?? ''

export const isPaid = (p: PaymentInfo | null | undefined) => p?.paymentStatus === 'paid'

export const formatRupees = (n: number) => `₹${n.toLocaleString('en-IN')}`

/** "₹300", or "No fee set" when the doctor has no fee (amount is null even when paid) */
export const paidAmountLabel = (p: PaymentInfo) =>
  p.paymentAmount != null ? formatRupees(p.paymentAmount) : 'No fee set'

/** "Vishnu · 10:42 AM" in local time; adds the date when it isn't today */
const whoWhen = (name: string | undefined, at: string | null | undefined) => {
  if (!at) return name ?? ''
  const d = new Date(at)
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  const when = d.toDateString() === new Date().toDateString()
    ? time
    : `${d.toLocaleDateString('en-US', { month: 'short', day: '2-digit' })}, ${time}`
  return [name, when].filter(Boolean).join(' · ')
}

export const paidByLabel = (p: PaymentInfo) => whoWhen(p.paidBy?.name, p.paidAt)
export const refundedByLabel = (p: PaymentInfo) => whoWhen(p.refundedBy?.name, p.refundedAt)
export const keptByLabel = (p: PaymentInfo) => whoWhen(p.paymentKeptBy?.name, p.paymentKeptAt)
export const feeChangedByLabel = (p: PaymentInfo) => whoWhen(p.feeOverriddenBy?.name, p.feeOverriddenAt)

/** "Shabna · 11:05 AM" when the method or note was changed after paying, else '' */
export const editedByLabel = (p: PaymentInfo) =>
  p.paymentEditedAt || p.paymentEditedBy ? whoWhen(p.paymentEditedBy?.name, p.paymentEditedAt) : ''

type ApiError = { response?: { status?: number; data?: { message?: string; errors?: { message: string }[] } } }

/** The backend's own message where it gives one (403 covers both "role not allowed" and "subscription expired") */
export const paymentErrorMessage = (err: unknown): string => {
  const r = (err as ApiError)?.response
  if (r?.data?.message) return r.data.message
  if (r?.data?.errors?.length) return r.data.errors.map(e => e.message).join('. ')
  if (r?.status === 404) return 'This appointment could not be found.'
  return 'Could not update the payment. Check your connection and try again.'
}

/**
 * Paid, cancelled, and the money is neither refunded nor kept. Uses the server's flag;
 * falls back to the same rule for a response from a server without refunds.
 */
export const needsRefundDecision = (cancelled: boolean, p: PaymentInfo | null | undefined) =>
  typeof p?.refundPending === 'boolean'
    ? p.refundPending
    : cancelled && isPaid(p) && !p?.paymentKeptAt

/** Toast after cancelling a paid token: "Token 05 cancelled · ₹200 refunded" */
export const cancelledToast = (label: string, p: PaymentInfo) =>
  isRefunded(p) ? `${label} cancelled · ${paidAmountLabel(p)} refunded`
    : p.paymentKeptAt ? `${label} cancelled · ${p.paymentKeepType === 'carry' ? `${paidAmountLabel(p)} carried to the next visit` : 'payment kept'}`
      : `${label} cancelled · refund to settle`
