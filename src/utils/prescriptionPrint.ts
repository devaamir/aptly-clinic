import type { CreatedAppointment } from '../services/api'
import { getPrintSettings, updatePrintSettings } from '../services/api'
import { ageFromDob, ageMonthsFromDob } from './patient'

// Prints patient details onto a clinic's pre-printed letterhead.
// Settings are stored on the server, one set per clinic (see resolvePrintSettings).

export type PaperSize = 'B5' | 'A3' | 'A4' | 'A5' | 'B1' | 'B2' | 'custom'

export type PrintField =
  | 'name' | 'phone' | 'ageGender' | 'patientId'
  | 'doctor' | 'department' | 'token' | 'dateSession'

export const PRINT_FIELD_LABELS: Record<PrintField, string> = {
  name: 'Name',
  phone: 'Phone',
  ageGender: 'Age / Gender',
  patientId: 'Patient ID',
  doctor: 'Doctor',
  department: 'Department',
  token: 'Token',
  dateSession: 'Date & Time',
}

/** Max fields per printed column */
export const FIELDS_PER_SIDE = 4

export interface PrintLayout {
  left: PrintField[]
  right: PrintField[]
}

export interface PrintSettings {
  paper: PaperSize
  widthMm: number
  heightMm: number
  /** Blank space left at the top for the letterhead */
  topMarginMm: number
  sideMarginMm: number
  fields: Record<PrintField, boolean>
  /** Print the "Token:" label but leave the number blank */
  hideTokenNumber: boolean
  /** Which column each field prints in, top to bottom */
  layout: PrintLayout
}

const PAPER_MM: Record<Exclude<PaperSize, 'custom'>, [number, number]> = {
  B5: [182, 257],
  A3: [297, 420],
  A4: [210, 297],
  A5: [148, 210], // half of A4
  B1: [707, 1000],
  B2: [500, 707],
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paper: 'B5',
  widthMm: 182,
  heightMm: 257,
  topMarginMm: 45, // clears a ~40 mm letterhead band
  sideMarginMm: 10,
  fields: {
    name: true, phone: true, ageGender: true, patientId: true,
    doctor: true, department: true, token: true, dateSession: true,
  },
  hideTokenNumber: false,
  layout: {
    left: ['name', 'phone', 'ageGender', 'patientId'],
    right: ['doctor', 'department', 'token', 'dateSession'],
  },
}

const ALL_FIELDS = Object.keys(PRINT_FIELD_LABELS) as PrintField[]

/** A saved layout is only kept if it still places every field exactly once within the per-side limit */
const isValidLayout = (l: unknown): l is PrintLayout => {
  if (!l || typeof l !== 'object') return false
  const { left, right } = l as PrintLayout
  if (!Array.isArray(left) || !Array.isArray(right)) return false
  if (left.length > FIELDS_PER_SIDE || right.length > FIELDS_PER_SIDE) return false
  const all = [...left, ...right]
  return all.length === ALL_FIELDS.length && ALL_FIELDS.every(f => all.includes(f))
}

/** Coerces anything that looks like settings (old browser copy, server data) into a complete, valid object */
export const normalizePrintSettings = (raw: unknown): PrintSettings => {
  const saved = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = DEFAULT_PRINT_SETTINGS
  const numAtLeast = (v: unknown, min: number, fallback: number) => {
    const n = typeof v === 'string' ? parseFloat(v) : v
    return typeof n === 'number' && Number.isFinite(n) && n >= min ? n : fallback
  }
  const savedFields = (saved.fields && typeof saved.fields === 'object' ? saved.fields : {}) as Record<string, unknown>
  const fields = { ...d.fields }
  for (const k of ALL_FIELDS) if (typeof savedFields[k] === 'boolean') fields[k] = savedFields[k] as boolean
  const paper = (Object.keys(PAPER_MM) as PaperSize[]).concat('custom').includes(saved.paper as PaperSize)
    ? (saved.paper as PaperSize) : d.paper
  return {
    paper,
    widthMm: numAtLeast(saved.widthMm, 50, d.widthMm),
    heightMm: numAtLeast(saved.heightMm, 50, d.heightMm),
    topMarginMm: numAtLeast(saved.topMarginMm, 0, d.topMarginMm),
    sideMarginMm: numAtLeast(saved.sideMarginMm, 0, d.sideMarginMm),
    fields,
    hideTokenNumber: saved.hideTokenNumber === true,
    layout: isValidLayout(saved.layout)
      ? { left: [...saved.layout.left], right: [...saved.layout.right] }
      : d.layout,
  }
}

export const samePrintSettings = (a: PrintSettings, b: PrintSettings) =>
  JSON.stringify(normalizePrintSettings(a)) === JSON.stringify(normalizePrintSettings(b))

// ─── Browser storage ─────────────────────────────────────────────────────────
// Settings now live on the server, one set per clinic. The browser keeps:
// - LEGACY_KEY: the old per-browser settings from before the server existed. Used until the
//   clinic has server settings, and uploaded once by a manager. Renamed after a successful upload.
// - a per-clinic cache of the last server settings, used only when the server can't be reached.

const LEGACY_KEY = 'aptly.prescriptionPrintSettings'
const LEGACY_MIGRATED_KEY = 'aptly.prescriptionPrintSettings.migrated'
const cacheKey = (clinicId: string) => `aptly.opPrintSettings.${clinicId}`

const readJson = (key: string): unknown => {
  try {
    const raw = localStorage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const writeJson = (key: string, v: unknown) => {
  try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* storage unavailable */ }
}

/** The old per-browser settings, if this browser ever saved any and they haven't been uploaded yet */
export const loadLegacyPrintSettings = (): PrintSettings | null => {
  const raw = readJson(LEGACY_KEY)
  return raw ? normalizePrintSettings(raw) : null
}

/** Keep the old copy under another key (as a backup) so it is never uploaded again */
const markLegacyMigrated = () => {
  try {
    const raw = localStorage.getItem(LEGACY_KEY)
    if (raw) localStorage.setItem(LEGACY_MIGRATED_KEY, raw)
    localStorage.removeItem(LEGACY_KEY)
  } catch { /* storage unavailable */ }
}

export const loadCachedPrintSettings = (clinicId: string): PrintSettings | null => {
  const raw = readJson(cacheKey(clinicId))
  return raw ? normalizePrintSettings(raw) : null
}

export const cachePrintSettings = (clinicId: string, s: PrintSettings) => writeJson(cacheKey(clinicId), s)

/** Best guess before the server answers: last server copy, else the old browser copy, else defaults */
export const initialPrintSettings = (clinicId: string | undefined): PrintSettings =>
  (clinicId && loadCachedPrintSettings(clinicId)) || loadLegacyPrintSettings() || DEFAULT_PRINT_SETTINGS

/**
 * What the server should store. Preset papers always send their own size; a custom size
 * under 50 mm returns an error message instead (the user is probably still typing).
 */
export const toServerPrintSettings = (s: PrintSettings): PrintSettings | string => {
  if (s.paper !== 'custom') {
    const [widthMm, heightMm] = PAPER_MM[s.paper]
    return normalizePrintSettings({ ...s, widthMm, heightMm })
  }
  if (!(s.widthMm >= 50) || !(s.heightMm >= 50)) return 'Custom width and height must be at least 50 mm'
  return normalizePrintSettings(s)
}

// ─── Server ──────────────────────────────────────────────────────────────────

const migrationFailed = new Set<string>()
const inFlight = new Map<string, Promise<PrintSettings>>()

/**
 * Loads the clinic's settings from the server, falling back to this browser's copies.
 * For a manager whose clinic has nothing saved yet, uploads the old browser copy once
 * (only after the server has said it has nothing, so other computers can never be overwritten).
 */
export const resolvePrintSettings = (clinicId: string, isManager: boolean): Promise<PrintSettings> => {
  const key = `${clinicId}:${isManager}`
  const pending = inFlight.get(key)
  if (pending) return pending
  const run = (async () => {
    let server: unknown
    try {
      server = (await getPrintSettings()).data
    } catch {
      return initialPrintSettings(clinicId) // offline: last known copy
    }
    if (server) {
      const s = normalizePrintSettings(server)
      cachePrintSettings(clinicId, s)
      return s
    }
    const legacy = loadLegacyPrintSettings()
    if (!legacy) return DEFAULT_PRINT_SETTINGS
    const body = toServerPrintSettings(legacy)
    if (!isManager || migrationFailed.has(clinicId) || typeof body === 'string'
      || samePrintSettings(body, DEFAULT_PRINT_SETTINGS)) return legacy
    try {
      const saved = normalizePrintSettings((await updatePrintSettings(body)).data)
      markLegacyMigrated()
      cachePrintSettings(clinicId, saved)
      return saved
    } catch (err) {
      migrationFailed.add(clinicId) // don't retry this session
      console.error('[print settings] one-time upload of browser settings failed', err)
      return legacy
    }
  })()
  inFlight.set(key, run)
  run.finally(() => inFlight.delete(key))
  return run
}

const pageSize = (s: PrintSettings): [number, number] =>
  s.paper === 'custom' ? [s.widthMm, s.heightMm] : PAPER_MM[s.paper]

const esc = (v: string) =>
  v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

const ageLabel = (dob: string | null): string => {
  const age = ageFromDob(dob)
  if (age == null) return ''
  return age >= 1 ? `${age} Y` : `${ageMonthsFromDob(dob) ?? 0} Mo`   // babies: "8 Mo"; not "M", which reads as Male
}

const genderShort = (g: string | null) => {
  const v = (g || '').toLowerCase()
  if (v.startsWith('m')) return 'M'
  if (v.startsWith('f')) return 'F'
  return g || ''
}

/** e.g. "30 Nov 2026, 8:45 PM" — the moment the sheet is printed */
const formatPrintedAt = (d: Date) =>
  `${d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`

/** Everything an OP sheet needs, independent of where the appointment came from */
export interface OpSheetData {
  name: string
  phoneNumber: string
  dateOfBirth: string | null
  gender: string | null
  patientId?: string
  doctorName: string
  department: string
  tokenNumber: number | string
}

export const opSheetFromAppointment = (a: CreatedAppointment): OpSheetData => ({
  name: a.patient.name,
  phoneNumber: a.patient.phoneNumber,
  dateOfBirth: a.patient.dateOfBirth,
  gender: a.patient.gender,
  patientId: a.patient.referenceId,
  doctorName: a.doctor.name,
  department: (a.doctor.specialties ?? []).map(sp => sp.name).join(', '),
  tokenNumber: a.tokenNumber,
})

/** Label + printed value for every field, keyed by field */
export const opSheetValues = (d: OpSheetData, printedAt: Date = new Date()): Record<PrintField, [string, string]> => {
  const ageGender = [ageLabel(d.dateOfBirth), genderShort(d.gender)].filter(Boolean).join(' / ')
  return {
    name: ['Name', d.name],
    ageGender: ['Age / Sex', ageGender || '—'],
    phone: ['Phone', `+91 ${d.phoneNumber}`],
    patientId: ['Patient ID', d.patientId || '—'],
    doctor: ['Doctor', d.doctorName],
    department: ['Department', d.department || '—'],
    dateSession: ['Date', formatPrintedAt(printedAt)],
    token: ['Token', String(d.tokenNumber)],
  }
}

export const buildPrescriptionHtml = (d: OpSheetData, s: PrintSettings): string => {
  const [w, h] = pageSize(s)
  const f = s.fields
  const values = opSheetValues(d)
  if (s.hideTokenNumber) values.token = [values.token[0], '']

  const column = (keys: PrintField[]) => keys
    .filter(k => f[k])
    .map(k => `<div class="cell"><span class="k">${esc(values[k][0])}:</span> <span class="v">${esc(values[k][1])}</span></div>`)
    .join('')

  return `<!doctype html><html><head><meta charset="utf-8"><title>OP Sheet - ${esc(d.name)}</title>
<style>
  @page { size: ${w}mm ${h}mm; margin: 0; }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    width: ${w}mm;
    padding: ${s.topMarginMm}mm ${s.sideMarginMm}mm 0;
    font-family: Arial, Helvetica, sans-serif;
    color: #000;
    font-size: ${w < 180 ? 10 : 11.5}pt;
    -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  .details {
    display: grid; grid-template-columns: 1fr 1fr; column-gap: 6mm;
    padding-bottom: 2.5mm;
  }
  .col { display: flex; flex-direction: column; gap: 1.8mm; min-width: 0; }
  .cell { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .k { font-weight: 700; }
  .vitals { width: 100%; border-collapse: collapse; table-layout: fixed; }
  .vitals td {
    border: 0.3mm solid #000; padding: 1mm 1.5mm; height: 7mm;
    vertical-align: top; font-weight: 700;
  }
</style></head><body>
  <div class="details"><div class="col">${column(s.layout.left)}</div><div class="col">${column(s.layout.right)}</div></div>
  <table class="vitals"><tr><td>Temp:</td><td>Weight:</td><td>BP:</td><td>Pulse:</td></tr></table>
</body></html>`
}

/** Prints through a hidden iframe so no popup window is needed */
export const printPrescription = (d: OpSheetData, s: PrintSettings) => {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
  document.body.appendChild(iframe)

  const doc = iframe.contentDocument
  const win = iframe.contentWindow
  if (!doc || !win) { iframe.remove(); return }
  doc.open()
  doc.write(buildPrescriptionHtml(d, s))
  doc.close()

  let removed = false
  const cleanup = () => { if (!removed) { removed = true; setTimeout(() => iframe.remove(), 500) } }
  win.addEventListener('afterprint', cleanup)
  setTimeout(cleanup, 60_000) // fallback if afterprint never fires
  // Give the iframe a tick to lay out before opening the print dialog
  setTimeout(() => { win.focus(); win.print() }, 100)
}
