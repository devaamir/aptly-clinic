import type { FC } from 'react'
import type { KeepType } from '../services/types'
import { PAYMENT_NOTE_MAX } from '../utils/payment'

interface KeepFieldsProps {
  id: string
  keepType: KeepType
  onKeepType: (t: KeepType) => void
  note: string
  onNote: (n: string) => void
  /** false when the clinic has carried credits switched off: only "Other reason" */
  allowCarry?: boolean
}

/** Keeping the money on a cancelled token: carried to the next visit (a credit), or kept for another reason */
const KeepFields: FC<KeepFieldsProps> = ({ id, keepType, onKeepType, note, onNote, allowCarry = true }) => (
  <>
    {allowCarry && <span className="pay-pop-label" id={`${id}-kt`}>Why is it kept?</span>}
    {allowCarry && <div className="pay-methods" role="radiogroup" aria-labelledby={`${id}-kt`}>
      <button type="button" role="radio" aria-checked={keepType === 'carry'} className={`pay-method${keepType === 'carry' ? ' on' : ''}`} onClick={() => onKeepType('carry')}>
        Carry to next visit
      </button>
      <button type="button" role="radio" aria-checked={keepType === 'other'} className={`pay-method${keepType === 'other' ? ' on' : ''}`} onClick={() => onKeepType('other')}>
        Other reason
      </button>
    </div>}
    {keepType === 'carry' && (
      <p className="pay-pop-sub">It becomes a credit for this patient. The desk will see it when they book or pay next time.</p>
    )}
    <label className="pay-pop-label" htmlFor={`${id}-kn`}>
      {keepType === 'other' ? 'Reason' : <>Note <span className="pay-opt">(optional)</span></>}
    </label>
    <textarea
      id={`${id}-kn`}
      className="pay-note-input"
      rows={2}
      maxLength={PAYMENT_NOTE_MAX}
      placeholder={keepType === 'other' ? 'e.g. late cancellation fee' : 'e.g. patient will come on 8 Dec'}
      value={note}
      onChange={e => onNote(e.target.value)}
    />
  </>
)

export default KeepFields
