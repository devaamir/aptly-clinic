import type { FC } from 'react'
import './ImageCompressing.css'

/** Covers a picture while a big photo is being shrunk before upload. The parent must be position: relative. */
const ImageCompressing: FC<{ round?: boolean; label?: string }> = ({ round, label = 'Compressing photo…' }) => (
  <div className={`ic-overlay${round ? ' ic-round' : ''}`} role="status" aria-live="polite">
    <span className="ic-spinner" />
    <span className="ic-label">{label}</span>
  </div>
)

export default ImageCompressing
