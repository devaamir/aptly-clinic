import type { FC } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getClinicLogo, uploadClinicLogo, deleteClinicLogo } from '../services/api'
import type { ClinicLogo as Logo } from '../services/types'
import { useAppContext } from '../context/AppContext'
import { useFeatures } from '../context/FeaturesContext'
import Modal from './Modal'
import { MAX_IMAGE_MB, needsCompression, prepareLogo } from '../utils/image'
import './ClinicPhotos.css'

const ALLOWED_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml']

type ApiError = { code?: string; message: string }
const parseError = (err: unknown): ApiError => {
  const r = (err as { response?: { data?: { code?: string; message?: string } } })?.response
  if (!r) return { message: 'Could not reach the server. Check your connection and try again.' }
  return { code: r.data?.code, message: r.data?.message || 'Something went wrong. Please try again.' }
}

type Status = { kind: 'idle' } | { kind: 'compressing'; preview: string } | { kind: 'uploading'; preview: string; progress: number }

const ClinicLogo: FC = () => {
  const { activeContext, setActiveContext } = useAppContext()
  const { refresh: refreshFeatures } = useFeatures()
  const canEdit = activeContext?.role === 'medical-center-manager'

  // Render straight away from the login/context data, then load the fresh logo
  const cached = activeContext?.medicalCenter.logo
  const [logo, setLogo] = useState<Logo | null>(cached ?? null)
  const [loading, setLoading] = useState(cached === undefined)
  const [status, setStatus] = useState<Status>({ kind: 'idle' })
  const [error, setError] = useState<string | null>(null)
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [viewing, setViewing] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Keep the header/context copy in step, so other screens see the new logo without a reload
  const ctxRef = useRef(activeContext)
  ctxRef.current = activeContext
  const applyLogo = useCallback((next: Logo | null) => {
    setLogo(next)
    const ctx = ctxRef.current
    if (ctx) setActiveContext({ ...ctx, medicalCenter: { ...ctx.medicalCenter, logo: next } })
  }, [setActiveContext])

  /** FEATURE_DISABLED: the card goes away once the switches are reloaded. Returns true when handled. */
  const handleCommon = useCallback((e: ApiError) => {
    if (e.code === 'FEATURE_DISABLED') { refreshFeatures(); return true }
    return false
  }, [refreshFeatures])

  useEffect(() => {
    getClinicLogo()
      .then(res => { if (res.success) setLogo(res.data) })
      .catch(err => { const e = parseError(err); if (!handleCommon(e)) setError(e.message) })
      .finally(() => setLoading(false))
  }, [handleCommon])

  const busy = status.kind !== 'idle' || removing

  useEffect(() => {
    if (!viewing) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setViewing(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [viewing])

  const upload = async (picked: File) => {
    setError(null)
    if (!ALLOWED_TYPES.includes(picked.type)) { setError('Logo must be a PNG, JPG, WebP or SVG file.'); return }
    const preview = URL.createObjectURL(picked)
    // Over the limit: shrink in the browser first, the same as clinic photos
    setStatus(needsCompression(picked) ? { kind: 'compressing', preview } : { kind: 'uploading', preview, progress: 0 })
    try {
      const { file, error: prepError } = await prepareLogo(picked)
      if (!file) { setError(prepError); return }
      setStatus({ kind: 'uploading', preview, progress: 0 })
      const res = await uploadClinicLogo(file, file.name, pct => setStatus({ kind: 'uploading', preview, progress: pct }))
      applyLogo(res.data)
    } catch (err) {
      const e = parseError(err)
      if (!handleCommon(e)) setError(e.message)
    } finally {
      URL.revokeObjectURL(preview)
      setStatus({ kind: 'idle' })
    }
  }

  const doRemove = async () => {
    setRemoving(true)
    setError(null)
    try {
      await deleteClinicLogo()
      applyLogo(null)
      setConfirmRemove(false)
    } catch (err) {
      const e = parseError(err)
      if (handleCommon(e)) { setConfirmRemove(false); return }
      setError(e.message)
      setConfirmRemove(false)
    } finally {
      setRemoving(false)
    }
  }

  const shown = status.kind !== 'idle' ? status.preview : logo ? logo.thumbnailUrl || logo.url : null

  return (
    <div className="st-card">
      <div className="cl-row">
        {shown ? (
          <button
            type="button"
            className={`cl-box${status.kind !== 'idle' ? ' cl-busy' : ''}`}
            disabled={status.kind !== 'idle'}
            onClick={() => setViewing(true)}
            aria-label="View logo"
            title="View logo"
          >
            <img src={shown} alt="Clinic logo" />
            {status.kind === 'compressing' && (
              <div className="cl-overlay"><span className="cp-spinner" /></div>
            )}
            {status.kind === 'uploading' && (
              <div className="cl-overlay">
                <span className="cp-upload-msg">{status.progress}%</span>
                <div className="cp-bar"><span style={{ width: `${status.progress}%` }} /></div>
              </div>
            )}
          </button>
        ) : (
          <button
            type="button"
            className="cl-box cl-placeholder"
            disabled={!canEdit || loading}
            onClick={() => fileInputRef.current?.click()}
            aria-label={canEdit ? 'Upload logo' : 'No logo'}
            title={canEdit ? 'Upload logo' : undefined}
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <rect x="3" y="3" width="18" height="18" rx="3" />
              <circle cx="8.5" cy="8.5" r="1.5" />
              <path d="M21 15l-5-5L5 21" />
            </svg>
            {canEdit && !loading && <span>Add</span>}
          </button>
        )}

        <div className="cl-text">
          <span className="st-card-title">Clinic Logo</span>
          <span className="cp-muted">
            {canEdit
              ? `Shown next to your clinic name in the Aptly app. PNG, JPG, WebP or SVG, at least 128×128 px, auto-compressed over ${MAX_IMAGE_MB} MB. Square with a transparent background works best.`
              : 'Shown next to your clinic name in the Aptly app. Only the clinic manager can change it.'}
          </span>
        </div>

        {canEdit && (
          <div className="cl-btns">
            {logo && (
              <button type="button" className="cl-btn" disabled={busy} onClick={() => setConfirmRemove(true)}>Remove</button>
            )}
            <button type="button" className="cl-btn" disabled={busy || loading} onClick={() => fileInputRef.current?.click()}>
              {status.kind === 'compressing' ? 'Compressing…' : status.kind === 'uploading' ? 'Uploading…' : logo ? 'Replace' : 'Upload logo'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept={ALLOWED_TYPES.join(',')}
              hidden
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) upload(f) }}
            />
          </div>
        )}
      </div>

      {error && <div className="cp-error cl-error" role="alert">{error}<button type="button" aria-label="Dismiss" onClick={() => setError(null)}>✕</button></div>}

      {viewing && logo && (
        <div className="cp-viewer" onClick={() => setViewing(false)}>
          <div className="cp-viewer-inner" onClick={e => e.stopPropagation()}>
            <button type="button" className="cp-viewer-close" aria-label="Close" onClick={() => setViewing(false)}>✕</button>
            <img src={logo.url} alt="Clinic logo" className="cl-viewer-img" />
            <span className="cl-viewer-meta">{logo.width} × {logo.height} px</span>
          </div>
        </div>
      )}

      {confirmRemove && logo && (
        <Modal onClose={() => !removing && setConfirmRemove(false)} autoSize>
          <div className="cp-confirm">
            <div className="cp-confirm-title">Remove the clinic logo?</div>
            <img src={logo.thumbnailUrl || logo.url} alt="" className="cl-confirm-img" />
            <div className="cp-muted">Patients won't see it any more. You can upload a new one at any time.</div>
            <div className="cp-confirm-btns">
              <button className="st-cancel-btn" onClick={() => setConfirmRemove(false)} disabled={removing}>Cancel</button>
              <button className="cp-danger-btn" onClick={doRemove} disabled={removing}>{removing ? 'Removing…' : 'Remove'}</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

export default ClinicLogo
