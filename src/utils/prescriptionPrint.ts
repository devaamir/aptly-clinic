import type { CreatedAppointment } from '../services/api'

// Prints patient details onto a clinic's pre-printed letterhead.
// Settings are per browser (localStorage) for now — will move to the backend later.

export type PaperSize = 'A4' | 'A5' | 'custom'

export type PrintField =
  | 'name' | 'phone' | 'ageGender' | 'patientId'
  | 'doctor' | 'department' | 'token' | 'dateSession' | 'rx'

export const PRINT_FIELD_LABELS: Record<PrintField, string> = {
  name: 'Name',
  phone: 'Phone',
  ageGender: 'Age / Gender',
  patientId: 'Patient ID',
  doctor: 'Doctor',
  department: 'Department',
  token: 'Token',
  dateSession: 'Date & Session',
  rx: 'Rx symbol',
}

export interface PrintSettings {
  paper: PaperSize
  widthMm: number
  heightMm: number
  /** Blank space left at the top for the letterhead */
  topMarginMm: number
  sideMarginMm: number
  fields: Record<PrintField, boolean>
}

const PAPER_MM: Record<Exclude<PaperSize, 'custom'>, [number, number]> = {
  A4: [210, 297],
  A5: [148, 210], // half of A4
}

export const DEFAULT_PRINT_SETTINGS: PrintSettings = {
  paper: 'A5',
  widthMm: 148,
  heightMm: 210,
  topMarginMm: 45, // clears a ~40 mm letterhead band on half-A4 sheets
  sideMarginMm: 10,
  fields: {
    name: true, phone: true, ageGender: true, patientId: true,
    doctor: true, department: true, token: true, dateSession: true, rx: true,
  },
}

const STORAGE_KEY = 'aptly.prescriptionPrintSettings'

export const loadPrintSettings = (): PrintSettings => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_PRINT_SETTINGS
    const saved = JSON.parse(raw) as Partial<PrintSettings>
    return { ...DEFAULT_PRINT_SETTINGS, ...saved, fields: { ...DEFAULT_PRINT_SETTINGS.fields, ...saved.fields } }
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

const to12h = (t: string) => {
  const [h, m] = t.slice(0, 5).split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`
}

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

const formatDate = (iso: string) => {
  const d = new Date(iso)
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

export const buildPrescriptionHtml = (a: CreatedAppointment, s: PrintSettings): string => {
  const [w, h] = pageSize(s)
  const f = s.fields
  const p = a.patient
  const department = (a.doctor.specialties ?? []).map(sp => sp.name).join(', ')
  const ageGender = [ageFromDob(p.dateOfBirth), genderShort(p.gender)].filter(Boolean).join(' / ')

  const rows: [string, string][] = []
  if (f.name) rows.push(['Name', p.name])
  if (f.ageGender) rows.push(['Age / Sex', ageGender || '—'])
  if (f.phone) rows.push(['Phone', `+91 ${p.phoneNumber}`])
  if (f.patientId) rows.push(['Patient ID', p.referenceId || '—'])
  if (f.doctor) rows.push(['Doctor', a.doctor.name])
  if (f.department) rows.push(['Department', department || '—'])
  if (f.dateSession) rows.push(['Date', `${formatDate(a.appointmentDate)}, ${to12h(a.schedule.startTime)} – ${to12h(a.schedule.stopTime)}`])
  if (f.token) rows.push(['Token', String(a.tokenNumber)])

  const cells = rows
    .map(([k, v]) => `<div class="cell"><span class="k">${esc(k)}:</span> <span class="v">${esc(v)}</span></div>`)
    .join('')

  return `<!doctype html><html><head><meta charset="utf-8"><title>Prescription - ${esc(p.name)}</title>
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
    display: grid; grid-template-columns: 1fr 1fr; column-gap: 6mm; row-gap: 1.8mm;
    padding-bottom: 2.5mm; border-bottom: 0.3mm solid #000;
  }
  .cell { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .k { font-weight: 700; }
  .rx { font-family: Georgia, 'Times New Roman', serif; font-size: 22pt; font-weight: 700; margin-top: 3mm; }
</style></head><body>
  <div class="details">${cells}</div>
  ${f.rx ? '<div class="rx">&#8478;</div>' : ''}
</body></html>`
}

/** Prints through a hidden iframe so no popup window is needed */
export const printPrescription = (a: CreatedAppointment, s: PrintSettings = loadPrintSettings()) => {
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  Object.assign(iframe.style, { position: 'fixed', right: '0', bottom: '0', width: '0', height: '0', border: '0' })
  document.body.appendChild(iframe)

  const doc = iframe.contentDocument
  const win = iframe.contentWindow
  if (!doc || !win) { iframe.remove(); return }
  doc.open()
  doc.write(buildPrescriptionHtml(a, s))
  doc.close()

  let removed = false
  const cleanup = () => { if (!removed) { removed = true; setTimeout(() => iframe.remove(), 500) } }
  win.addEventListener('afterprint', cleanup)
  setTimeout(cleanup, 60_000) // fallback if afterprint never fires
  // Give the iframe a tick to lay out before opening the print dialog
  setTimeout(() => { win.focus(); win.print() }, 100)
}
