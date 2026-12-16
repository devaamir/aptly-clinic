import type { UnconfirmedBooking, UnconfirmedCallResult, UnconfirmedCancelReason } from '../services/types'

export const UNCONFIRMED_NOTE_MAX = 200

/** Server error codes for unconfirmed bookings. Decide on the code, never on the message text. */
export type UnconfirmedErrorCode =
  | 'FEATURE_DISABLED' | 'FORBIDDEN' | 'NOT_FOUND' | 'PATIENT_NOT_FOUND' | 'VALIDATION'
  | 'NO_SESSION' | 'DOCTOR_ON_LEAVE' | 'PAST_DATE' | 'OUTSIDE_BOOKING_WINDOW'
  | 'DUPLICATE_UNCONFIRMED' | 'ALREADY_HAS_TOKEN' | 'SESSION_FULL' | 'ALREADY_CONFIRMED'
  | 'NOT_OPEN' | 'EXPIRED' | 'CHANGED' | 'SERVER_ERROR'

export interface UnconfirmedError {
  status?: number
  code?: UnconfirmedErrorCode
  message: string
  field?: string
  tokenNumber?: number
  appointment?: { id: string; tokenNumber: number }
}

type RawError = {
  response?: {
    status?: number
    data?: {
      code?: UnconfirmedErrorCode; message?: string; field?: string; tokenNumber?: number
      appointment?: { id: string; tokenNumber: number }; errors?: { field?: string; message: string }[]
    }
  }
}

export const parseUnconfirmedError = (err: unknown): UnconfirmedError => {
  const r = (err as RawError)?.response
  const d = r?.data
  if (!r) return { message: 'Could not reach the server. Check your connection and try again.' }
  const message = d?.message
    || (d?.errors?.length ? d.errors.map(e => e.message).join('. ') : '')
    || (r.status === 404 ? 'This booking could not be found.' : 'Something went wrong. Please try again.')
  return { status: r.status, code: d?.code, message, field: d?.field, tokenNumber: d?.tokenNumber, appointment: d?.appointment }
}

/** After these, what's on screen is stale: refresh the list */
export const shouldRefreshAfter = (code?: UnconfirmedErrorCode) =>
  code === 'NOT_FOUND' || code === 'ALREADY_CONFIRMED' || code === 'NOT_OPEN' || code === 'EXPIRED' || code === 'CHANGED'

export const CALL_RESULT_LABELS: Record<UnconfirmedCallResult, string> = {
  no_answer: 'No answer',
  will_call_back: 'Will call back',
  not_coming: 'Not coming',
}

export const CANCEL_REASON_LABELS: Record<UnconfirmedCancelReason, string> = {
  not_coming: 'Not coming',
  booked_elsewhere: 'Booked elsewhere',
  wrong_entry: 'Wrong entry',
  other: 'Other',
}

export const to12h = (t: string) => {
  const [h, m] = t.slice(0, 5).split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

export const sessionLabel = (b: Pick<UnconfirmedBooking, 'schedule'>) =>
  `${to12h(b.schedule.startTime)} – ${to12h(b.schedule.stopTime)}`

/** "Today", "Tomorrow" or "Mon, 15 Dec" for a YYYY-MM-DD date */
export const dayLabel = (ymd: string) => {
  const today = todayYmd()
  if (ymd === today) return 'Today'
  if (ymd === addDays(today, 1)) return 'Tomorrow'
  return new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
}

export const todayYmd = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })

export const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export const timeAgo = (iso: string) => {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const h = Math.round(mins / 60)
  if (h < 24) return `${h} h ago`
  return new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
