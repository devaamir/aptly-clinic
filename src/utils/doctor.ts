/**
 * The doctor's main specialty name for display. The server doesn't keep a fixed order for
 * doctor.specialties (or qualifications), so pick by name: the same one shows on every load.
 */
export const firstSpecialtyName = (list?: { name: string }[] | null): string | undefined =>
  list?.length ? [...list].sort((a, b) => a.name.localeCompare(b.name))[0]?.name : undefined

/** { code, message } from a failed API call; code is undefined for network errors or older endpoints */
export const apiError = (err: unknown, fallback: string): { code?: string; message: string } => {
  const data = (err as { response?: { data?: { code?: string; message?: string } } })?.response?.data
  return { code: data?.code, message: data?.message || fallback }
}

/** "16 Dec 2026, 7:14 PM" in local time */
export const formatDateTime = (iso: string) => {
  const d = new Date(iso)
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`
}

export const roleLabel = (r: string | undefined) =>
  r === 'medical-center-manager' ? 'Manager' : r === 'staff-member' ? 'Staff' : r === 'doctor' ? 'Doctor' : ''

/** Drops doctors disabled at this clinic: they can't take bookings, follow-ups or reschedules */
export const bookableDoctors = <T extends { status?: string; id?: string }>(list: T[]): T[] =>
  // Not disabled, and each doctor once (the server sends one row per pending invitation)
  list.filter((d, i) => d.status !== 'inactive' && (d.id == null || list.findIndex(x => x.id === d.id) === i))
