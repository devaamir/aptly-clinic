import type { PaymentInfo, PaymentMethod } from '../services/types'

export const PAYMENT_METHODS: PaymentMethod[] = ['cash', 'upi', 'card']
export const PAYMENT_NOTE_MAX = 200

export const methodLabel = (m: PaymentMethod | null | undefined) =>
  m === 'upi' ? 'UPI' : m === 'card' ? 'Card' : m === 'cash' ? 'Cash' : ''

/** Only the four payment fields, with missing ones (cached data after a deploy) treated as unpaid */
export const pickPayment = (p: PaymentInfo | null | undefined): PaymentInfo => ({
  paymentStatus: p?.paymentStatus === 'paid' ? 'paid' : 'unpaid',
  paymentAmount: p?.paymentAmount ?? null,
  paidAt: p?.paidAt ?? null,
  paidBy: p?.paidBy ?? null,
  paymentMethod: p?.paymentMethod ?? null,
  paymentNote: p?.paymentNote?.trim() || null,
  paymentEditedAt: p?.paymentEditedAt ?? null,
  paymentEditedBy: p?.paymentEditedBy ?? null,
})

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
