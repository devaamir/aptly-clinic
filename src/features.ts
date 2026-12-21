/**
 * Per-clinic feature switches. The backend decides which features each clinic
 * has (GET /clinics/me/features, see docs/clinic-features-backend-spec.md).
 *
 * Safety rule: anything the backend doesn't say is OFF counts as ON — a failed
 * request, an older backend or a newly added key never hides a feature.
 * Exception: OPT_IN_KEYS, which need an explicit true.
 * A child key (e.g. "queue.skip") is off whenever its parent ("queue") is off.
 *
 * Adding a feature: add its key here and to the backend catalog (aptly-server
 * src/utils/featureCatalog.js), then gate the UI with useFeature('<key>').
 * Sudo needs no change: it reads the catalog from the feature_catalog table.
 */

export const FEATURE_KEYS = [
  // Pages (menu items)
  'dashboard',
  'queue',
  'queue.skip',
  'queue.instantPause',
  'queue.scheduledPause',
  'appointments',
  'appointments.reschedule',
  'patients',
  'patients.history',
  'doctors',
  'doctors.schedules',
  'doctors.autoAddSpecialties',
  'doctors.disable',
  'leave',
  'analytics',
  'comingSoon',
  // Used on several pages, so not tied to one page's switch
  'booking',
  'booking.unconfirmed',
  'editPatient',
  'printOpSheet',
  'payments',
  'payments.refunds',
  'payments.credits',
  'payments.editFee',
  'followUps',
  'clinicPhotos',
  'clinicLogo',
  'open24Hours',
] as const

export type FeatureKey = (typeof FEATURE_KEYS)[number]

/**
 * Opt-in features: on only when the backend explicitly says true. A missing key
 * (older backend, failed request) keeps them hidden, so the app never calls
 * endpoints that don't exist yet.
 */
const OPT_IN_KEYS: ReadonlySet<FeatureKey> = new Set<FeatureKey>(['booking.unconfirmed', 'clinicPhotos', 'clinicLogo', 'doctors.disable', 'payments.editFee'])

/** Raw map from the backend. Missing keys are treated as enabled (except opt-in keys). */
export type FeatureMap = Partial<Record<string, boolean>>

/** True unless this key or any parent is explicitly false. Opt-in keys must be explicitly true. */
export const isFeatureEnabled = (map: FeatureMap, key: FeatureKey): boolean => {
  if (OPT_IN_KEYS.has(key) && map[key] !== true) return false
  const parts = key.split('.')
  for (let i = 1; i <= parts.length; i++) {
    if (map[parts.slice(0, i).join('.')] === false) return false
  }
  return true
}
