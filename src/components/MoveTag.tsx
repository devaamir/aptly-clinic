import type { FC } from 'react'
import type { MoveInfo } from '../services/types'
import { moveLinkFull, moveLinkLabel } from '../utils/move'
import './FollowUpModal.css'

/**
 * "Moved → Token 05, 15 Dec" on the old token, "Moved from Token 01, 12 Dec" on the new one.
 * Renders nothing for a token that was never moved.
 */
const MoveTag: FC<{ info: MoveInfo; side?: 'to' | 'from' | 'both' }> = ({ info, side = 'both' }) => {
  if (info.movedTo && side !== 'from') {
    return <span className="fu-tag mv-tag mv-tag--out" title={`Moved to ${moveLinkFull(info.movedTo)}${info.moveNote ? `. Note: ${info.moveNote}` : ''}`}>Moved → {moveLinkLabel(info.movedTo)}</span>
  }
  if (info.movedFrom && side !== 'to') {
    return <span className="fu-tag mv-tag" title={`Moved from ${moveLinkFull(info.movedFrom)}`}>Moved from {moveLinkLabel(info.movedFrom)}</span>
  }
  return null
}

export default MoveTag
