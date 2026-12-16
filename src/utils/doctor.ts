/**
 * The doctor's main specialty name for display. The server doesn't keep a fixed order for
 * doctor.specialties (or qualifications), so pick by name: the same one shows on every load.
 */
export const firstSpecialtyName = (list?: { name: string }[] | null): string | undefined =>
  list?.length ? [...list].sort((a, b) => a.name.localeCompare(b.name))[0]?.name : undefined
