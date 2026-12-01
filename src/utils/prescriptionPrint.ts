import type { CreatedAppointment } from '../services/api'

// Prints patient details onto a clinic's pre-printed letterhead.
// Settings are per browser (localStorage) for now — will move to the backend later.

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

const STORAGE_KEY = 'aptly.prescriptionPrintSettings'

export const loadPrintSettings = (): PrintSettings => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_PRINT_SETTINGS
    const saved = JSON.parse(raw) as Partial<PrintSettings>
    const fields = { ...DEFAULT_PRINT_SETTINGS.fields }
    for (const k of ALL_FIELDS) if (typeof saved.fields?.[k] === 'boolean') fields[k] = saved.fields[k]
    const layout = isValidLayout(saved.layout) ? saved.layout : DEFAULT_PRINT_SETTINGS.layout
    const hideTokenNumber = saved.hideTokenNumber === true
    return { ...DEFAULT_PRINT_SETTINGS, ...saved, fields, layout, hideTokenNumber }
  } catch {
    return DEFAULT_PRINT_SETTINGS
  }
}

export const savePrintSettings = (s: PrintSettings) => {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(s)) } catch { /* storage unavailable */ }
}

const pageSize = (s: PrintSettings): [number, number] =>
  s.paper === 'custom' ? [s.widthMm, s.heightMm] : PAPER_MM[s.paper]

const esc = (v: string) =>
  v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

const ageFromDob = (dob: string): string => {
  if (!dob) return ''
  const d = new Date(dob)
  if (isNaN(d.getTime())) return ''
  const now = new Date()
  let age = now.getFullYear() - d.getFullYear()
  if (now < new Date(now.getFullYear(), d.getMonth(), d.getDate())) age--
  return age >= 0 ? `${age} Y` : ''
}

const genderShort = (g: string) => {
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
  dateOfBirth: string
  gender: string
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
  const ageGender = [ageFromDob(d.dateOfBirth), genderShort(d.gender)].filter(Boolean).join(' / ')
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
export const printPrescription = (d: OpSheetData, s: PrintSettings = loadPrintSettings()) => {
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
