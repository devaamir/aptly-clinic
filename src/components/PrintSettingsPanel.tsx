import type { FC } from 'react'
import { PRINT_FIELD_LABELS, DEFAULT_PRINT_SETTINGS } from '../utils/prescriptionPrint'
import type { PrintSettings, PaperSize, PrintField } from '../utils/prescriptionPrint'

interface PrintSettingsPanelProps {
  settings: PrintSettings
  onChange: (s: PrintSettings) => void
}

const num = (v: string, fallback: number) => {
  const n = parseFloat(v)
  return isNaN(n) || n < 0 ? fallback : n
}

/** Per-browser prescription print setup: paper size, letterhead margin, fields */
const PrintSettingsPanel: FC<PrintSettingsPanelProps> = ({ settings: s, onChange }) => {
  const set = (patch: Partial<PrintSettings>) => onChange({ ...s, ...patch })

  return (
    <div className="prn-settings">
      <div className="prn-row">
        <label className="prn-label">Paper</label>
        <select className="prn-input" value={s.paper} onChange={e => set({ paper: e.target.value as PaperSize })}>
          <option value="A5">Half A4 (A5 · 148×210 mm)</option>
          <option value="A4">A4 (210×297 mm)</option>
          <option value="custom">Custom size</option>
        </select>
      </div>

      {s.paper === 'custom' && (
        <div className="prn-row">
          <label className="prn-label">Size (mm)</label>
          <div className="prn-pair">
            <input className="prn-input" type="number" min={50} value={s.widthMm} onChange={e => set({ widthMm: num(e.target.value, s.widthMm) })} aria-label="Width in mm" />
            <span>×</span>
            <input className="prn-input" type="number" min={50} value={s.heightMm} onChange={e => set({ heightMm: num(e.target.value, s.heightMm) })} aria-label="Height in mm" />
          </div>
        </div>
      )}

      <div className="prn-row">
        <label className="prn-label">Letterhead space (top)</label>
        <div className="prn-pair">
          <input className="prn-input" type="number" min={0} value={s.topMarginMm} onChange={e => set({ topMarginMm: num(e.target.value, s.topMarginMm) })} />
          <span>mm</span>
        </div>
      </div>

      <div className="prn-row">
        <label className="prn-label">Side margin</label>
        <div className="prn-pair">
          <input className="prn-input" type="number" min={0} value={s.sideMarginMm} onChange={e => set({ sideMarginMm: num(e.target.value, s.sideMarginMm) })} />
          <span>mm</span>
        </div>
      </div>

      <div className="prn-fields">
        {(Object.keys(PRINT_FIELD_LABELS) as PrintField[]).map(k => (
          <label key={k} className="prn-check">
            <input type="checkbox" checked={s.fields[k]} onChange={e => set({ fields: { ...s.fields, [k]: e.target.checked } })} />
            {PRINT_FIELD_LABELS[k]}
          </label>
        ))}
      </div>

      <button type="button" className="prn-reset" onClick={() => onChange(DEFAULT_PRINT_SETTINGS)}>Reset to default</button>
    </div>
  )
}

export default PrintSettingsPanel
