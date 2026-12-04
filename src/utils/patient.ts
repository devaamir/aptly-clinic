// Shared helpers for patient fields that may be missing.
// dateOfBirth and gender are optional for clinic (phone) bookings, so they can be null.

/** Whole years since the DOB, or null when the DOB is missing/invalid */
export const ageFromDob = (dob: string | null | undefined): number | null => {
  if (!dob) return null
  const d = new Date(dob)
  if (isNaN(d.getTime())) return null
  const now = new Date()
  let age = now.getFullYear() - d.getFullYear()
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) age--
  return age >= 0 ? age : null
}

/** Age converted to a DOB (Jan 1 of the birth year), the same rule the booking form uses */
export const dobFromAge = (age: number): string => `${new Date().getFullYear() - age}-01-01`

export const MAX_AGE = 120
export const AGE_INPUT_ERROR = 'Enter years, or years.months (0.8 = 8 months, 1.6 = 1 yr 6 months)'

/**
 * Age typed in a form. The part after the dot is MONTHS, not a fraction of a year:
 * "25" = 25 years, "0.8" = 8 months, "0.11" = 11 months, "1.6" = 1 year 6 months.
 * Returns null when it isn't a valid age (months must be 0–11).
 */
export const parseAgeInput = (raw: string): { years: number; months: number } | null => {
  const m = raw.trim().match(/^(\d{1,3})(?:\.(\d{1,2})?)?$/)
  if (!m) return null
  const years = Number(m[1])
  const months = m[2] ? Number(m[2]) : 0
  if (months > 11 || years > MAX_AGE || (years === MAX_AGE && months > 0)) return null
  return { years, months }
}

const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

/**
 * DOB for a typed age. Whole years keep the Jan 1 rule. With months, it's today minus that
 * many years and months, so a baby's age in months stays right. "0" alone means a newborn (today).
 */
export const dobFromAgeInput = ({ years, months }: { years: number; months: number }): string => {
  const now = new Date()
  if (months === 0 && years > 0) return dobFromAge(years)
  const first = new Date(now.getFullYear() - years, now.getMonth() - months, 1)
  const lastDay = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate()
  first.setDate(Math.min(now.getDate(), lastDay))
  return ymd(first)
}

/** Whole months since the DOB (for babies under 1), or null when the DOB is missing/invalid */
export const ageMonthsFromDob = (dob: string | null | undefined): number | null => {
  if (!dob) return null
  const d = new Date(dob)
  if (isNaN(d.getTime())) return null
  const now = new Date()
  let months = (now.getFullYear() - d.getFullYear()) * 12 + now.getMonth() - d.getMonth()
  if (now.getDate() < d.getDate()) months--
  return months >= 0 ? months : null
}

/** The value to put back in an age input: "25", or "0.8" for a baby of 8 months */
export const ageInputFromDob = (dob: string | null | undefined): string => {
  const years = ageFromDob(dob)
  if (years == null) return ''
  if (years >= 1) return String(years)
  const months = ageMonthsFromDob(dob) ?? 0
  return months > 0 ? `0.${months}` : '0'
}

/** "25 yrs", "8 mo" for babies under 1, or "—" */
export const ageTextFromDob = (dob: string | null | undefined): string => {
  const years = ageFromDob(dob)
  if (years == null) return '—'
  return years >= 1 ? `${years} ${years === 1 ? 'yr' : 'yrs'}` : `${ageMonthsFromDob(dob) ?? 0} mo`
}

/** Table cell: "25", "8 mo" for babies under 1, or "—" */
export const ageShortFromDob = (dob: string | null | undefined): string => {
  const years = ageFromDob(dob)
  if (years == null) return '—'
  return years >= 1 ? String(years) : `${ageMonthsFromDob(dob) ?? 0} mo`
}

export const formatAge = (age: number | null): string => (age == null ? '—' : `${age} yrs`)

export const formatGender = (g: string | null | undefined): string =>
  g ? g.charAt(0).toUpperCase() + g.slice(1) : '—'

export const formatDob = (dob: string | null | undefined): string => {
  if (!dob) return '—'
  const d = new Date(dob)
  return isNaN(d.getTime()) ? '—' : d.toLocaleDateString('en-US', { month: 'short', day: '2-digit', year: 'numeric' })
}

const CLINIC_CREATOR_ROLES = ['medical-center-manager', 'staff-member', 'doctor']
const EDITABLE_TOKEN_STATUSES = ['pending', 'skipped']

/** Patient details can be edited only for clinic bookings that haven't reached the doctor yet */
export const canEditPatient = (creatorRole: string | null | undefined, tokenStatus: string | null | undefined): boolean =>
  !!creatorRole && CLINIC_CREATOR_ROLES.includes(creatorRole) &&
  !!tokenStatus && EDITABLE_TOKEN_STATUSES.includes(tokenStatus)
