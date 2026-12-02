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
