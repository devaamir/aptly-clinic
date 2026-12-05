import { useState } from 'react'
import type { FC } from 'react'
import { PRINT_FIELD_LABELS, DEFAULT_PRINT_SETTINGS } from '../utils/prescriptionPrint'
import type { PrintSettings, PaperSize, PrintField, PrintLayout } from '../utils/prescriptionPrint'

interface PrintSettingsPanelProps {
  settings: PrintSettings
  onChange: (s: PrintSettings) => void
  /** Shown under the panel when saving to the server failed */
  error?: string | null
}

const num = (v: string, fallback: number) => {
  const n = parseFloat(v)
  return isNaN(n) || n < 0 ? fallback : n
}

type Side = keyof PrintLayout

/** Swaps two fields, whether they are on the same side or opposite sides */
const swapFields = (l: PrintLayout, a: PrintField, b: PrintField): PrintLayout => {
  const next: PrintLayout = { left: [...l.left], right: [...l.right] }
  const find = (f: PrintField): [Side, number] =>
    next.left.includes(f) ? ['left', next.left.indexOf(f)] : ['right', next.right.indexOf(f)]
  const [sa, ia] = find(a)
  const [sb, ib] = find(b)
  next[sa][ia] = b
  next[sb][ib] = a
  return next
}

/** Clinic-wide OP sheet print setup (saved to the server): paper size, letterhead margin, fields */
const PrintSettingsPanel: FC<PrintSettingsPanelProps> = ({ settings: s, onChange, error }) => {
  const set = (patch: Partial<PrintSettings>) => onChange({ ...s, ...patch })
  const [dragging, setDragging] = useState<PrintField | null>(null)
  const [over, setOver] = useState<PrintField | null>(null)

  const endDrag = () => { setDragging(null); setOver(null) }
  const drop = (target: PrintField) => {
    if (dragging && dragging !== target) set({ layout: swapFields(s.layout, dragging, target) })
    endDrag()
  }

  const renderSide = (side: Side, title: string) => (
    <div className="prn-side">
      <div className="prn-side-title">{title}</div>
      {s.layout[side].map(k => (
        <div
          key={k}
          className={`prn-field${dragging === k ? ' dragging' : ''}${over === k && dragging !== k ? ' over' : ''}`}
          draggable
          onDragStart={e => { setDragging(k); e.dataTransfer.effectAllowed = 'move' }}
          onDragEnter={() => setOver(k)}
          onDragOver={e => { e.preventDefault(); e.dataTransfer.dropEffect = 'move' }}
          onDrop={e => { e.preventDefault(); drop(k) }}
          onDragEnd={endDrag}
        >
          <span className="prn-grip" aria-hidden="true">⋮⋮</span>
          <label className="prn-check">
            <input type="checkbox" checked={s.fields[k]} onChange={e => set({ fields: { ...s.fields, [k]: e.target.checked } })} />
            {PRINT_FIELD_LABELS[k]}
          </label>
          {k === 'token' && s.fields.token && (
            <label className="prn-check prn-subcheck" title="Print the Token label without the number">
              <input type="checkbox" checked={s.hideTokenNumber} onChange={e => set({ hideTokenNumber: e.target.checked })} />
              Hide no.
            </label>
          )}
        </div>
      ))}
    </div>
  )

  return (
    <div className="prn-settings">
      <div className="prn-row">
        <label className="prn-label">Paper</label>
        <select className="prn-input" value={s.paper} onChange={e => set({ paper: e.target.value as PaperSize })}>
          <option value="B5">B5 (182×257 mm) · Default</option>
          <option value="A3">A3 (297×420 mm)</option>
          <option value="A4">A4 (210×297 mm)</option>
          <option value="A5">A5 · Half A4 (148×210 mm)</option>
          <option value="B1">B1 (707×1000 mm)</option>
          <option value="B2">B2 (500×707 mm)</option>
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

      <div className="prn-fields-hint">Drag a field onto another to swap them</div>
      <div className="prn-fields">
        {renderSide('left', 'Left side')}
        {renderSide('right', 'Right side')}
      </div>

      <button type="button" className="prn-reset" onClick={() => onChange(DEFAULT_PRINT_SETTINGS)}>Reset to default</button>
      {error && <div className="prn-save-error" role="alert">{error}</div>}
    </div>
  )
}

export default PrintSettingsPanel
