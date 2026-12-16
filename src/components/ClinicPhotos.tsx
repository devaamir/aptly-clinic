import type { FC, DragEvent } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { getClinicImages, uploadClinicImage, deleteClinicImage, reorderClinicImages } from '../services/api'
import type { ClinicImage } from '../services/types'
import { useAppContext } from '../context/AppContext'
import { useFeatures } from '../context/FeaturesContext'
import Modal from './Modal'
import { MAX_IMAGE_MB as MAX_MB, needsCompression, prepareImage } from '../utils/image'
import './ClinicPhotos.css'

/** Photos over MAX_MB are shrunk in the browser before upload (see utils/image prepareImage) */
const MAX_PHOTOS = 10
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

type ApiError = { code?: string; message: string }
const parseError = (err: unknown): ApiError => {
  const r = (err as { response?: { status?: number; data?: { code?: string; message?: string } } })?.response
  if (!r) return { message: 'Could not reach the server. Check your connection and try again.' }
  return { code: r.data?.code, message: r.data?.message || 'Something went wrong. Please try again.' }
}

/** A readable reason the file can't be uploaded, else null */
const typeError = (type: string): string | null =>
  ALLOWED_TYPES.includes(type) ? null : 'Please choose a JPEG, PNG or WebP image.'

interface Upload {
  key: string
  file: File
  preview: string
  status: 'queued' | 'compressing' | 'uploading' | 'failed'
  progress: number
  error?: string
}

let uploadSeq = 0

const ClinicPhotos: FC = () => {
  const { activeContext } = useAppContext()
  const { refresh: refreshFeatures } = useFeatures()
  const canEdit = activeContext?.role === 'medical-center-manager'

  // Render straight away from the login/context data, then load the fresh list
  const [images, setImages] = useState<ClinicImage[]>(() => activeContext?.medicalCenter.images ?? [])
  const [loading, setLoading] = useState(!activeContext?.medicalCenter.images)
  const [error, setError] = useState<string | null>(null)
  const [uploads, setUploads] = useState<Upload[]>([])
  const [viewIndex, setViewIndex] = useState<number | null>(null)
  const [confirmDelete, setConfirmDelete] = useState<ClinicImage | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [dragId, setDragId] = useState<string | null>(null)
  const [dropId, setDropId] = useState<string | null>(null)
  const [reordering, setReordering] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const runningRef = useRef(false)

  /** Handles errors every call can get. Returns true when handled. */
  const handleCommon = useCallback((e: ApiError) => {
    if (e.code === 'FEATURE_DISABLED') { refreshFeatures(); return true }
    return false
  }, [refreshFeatures])

  const reload = useCallback(async () => {
    try {
      const res = await getClinicImages()
      if (res.success) setImages(res.data)
    } catch (err) {
      const e = parseError(err)
      if (!handleCommon(e)) setError(e.message)
    } finally {
      setLoading(false)
    }
  }, [handleCommon])

  useEffect(() => { reload() }, [reload])

  // Free the preview URLs when the tiles go away
  const previewsRef = useRef<string[]>([])
  useEffect(() => () => previewsRef.current.forEach(u => URL.revokeObjectURL(u)), [])

  const pendingCount = uploads.filter(u => u.status !== 'failed').length
  const remaining = MAX_PHOTOS - images.length - pendingCount
  const busy = pendingCount > 0 || reordering

  const patchUpload = (key: string, patch: Partial<Upload>) =>
    setUploads(list => list.map(u => (u.key === key ? { ...u, ...patch } : u)))

  const removeUpload = (key: string) =>
    setUploads(list => {
      const u = list.find(x => x.key === key)
      if (u) URL.revokeObjectURL(u.preview)
      return list.filter(x => x.key !== key)
    })

  /** Upload queued files one at a time, so they're added in the order picked */
  const [queueTick, setQueueTick] = useState(0)
  useEffect(() => {
    if (runningRef.current) return
    const item = uploads.find(u => u.status === 'queued')
    if (!item) return
    runningRef.current = true
    const big = needsCompression(item.file)
    patchUpload(item.key, { status: big ? 'compressing' : 'uploading', progress: 0, error: undefined })
    ;(async () => {
      try {
        const { file, error } = await prepareImage(item.file)
        if (!file) { patchUpload(item.key, { status: 'failed', error }); return }
        const bad = typeError(file.type)
        if (bad) { patchUpload(item.key, { status: 'failed', error: bad }); return }
        if (big) patchUpload(item.key, { status: 'uploading' })
        const res = await uploadClinicImage(file, file.name, pct => patchUpload(item.key, { progress: pct }))
        setImages(imgs => [...imgs, res.data])
        removeUpload(item.key)
      } catch (err) {
        const e = parseError(err)
        if (handleCommon(e)) return
        patchUpload(item.key, { status: 'failed', error: e.message })
      } finally {
        runningRef.current = false
        setQueueTick(t => t + 1)
      }
    })()
  }, [uploads, queueTick, handleCommon])

  const addFiles = (files: File[]) => {
    setError(null)
    if (files.length === 0) return
    if (remaining <= 0) { setError(`You can add up to ${MAX_PHOTOS} photos.`); return }
    const accepted = files.slice(0, remaining)
    const skipped = files.length - accepted.length
    if (skipped > 0) setError(`Only ${remaining} more photo${remaining === 1 ? '' : 's'} can be added, so ${skipped} ${skipped === 1 ? 'was' : 'were'} left out.`)
    const fresh: Upload[] = accepted.map(file => {
      const preview = URL.createObjectURL(file)
      previewsRef.current.push(preview)
      const bad = typeError(file.type)
      return {
        key: `u${++uploadSeq}`, file, preview, progress: 0,
        status: bad ? 'failed' : 'queued', error: bad ?? undefined,
      }
    })
    setUploads(list => [...list, ...fresh])
  }

  const retry = (key: string) => {
    if (remaining <= 0) { setError(`You can add up to ${MAX_PHOTOS} photos.`); return }
    setError(null)
    patchUpload(key, { status: 'queued', progress: 0, error: undefined })
  }

  const doDelete = async () => {
    if (!confirmDelete) return
    setDeleting(true)
    try {
      await deleteClinicImage(confirmDelete.id)
      setImages(imgs => imgs.filter(i => i.id !== confirmDelete.id))
      setConfirmDelete(null)
    } catch (err) {
      const e = parseError(err)
      if (handleCommon(e)) return
      if (e.code === 'NOT_FOUND') setConfirmDelete(null)
      else setError(e.message)
    } finally {
      setDeleting(false)
      reload() // the rest are renumbered
    }
  }

  const saveOrder = async (next: ClinicImage[]) => {
    const before = images
    setImages(next)
    setReordering(true)
    setError(null)
    try {
      const res = await reorderClinicImages(next.map(i => i.id))
      if (res.data) setImages(res.data)
    } catch (err) {
      const e = parseError(err)
      if (handleCommon(e)) return
      setImages(before)
      if (e.code === 'INVALID_ORDER') { setError('Someone else changed the photos. The list has been refreshed.'); reload() }
      else setError(e.message)
    } finally {
      setReordering(false)
    }
  }

  const move = (from: number, to: number) => {
    if (to < 0 || to >= images.length || from === to) return
    const next = [...images]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    saveOrder(next)
  }

  const onDrop = (e: DragEvent, targetId: string) => {
    e.preventDefault()
    const from = images.findIndex(i => i.id === dragId)
    const to = images.findIndex(i => i.id === targetId)
    setDragId(null); setDropId(null)
    if (from >= 0 && to >= 0) move(from, to)
  }

  // Keyboard in the full view: arrows to move, Esc to close
  useEffect(() => {
    if (viewIndex == null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setViewIndex(null)
      if (e.key === 'ArrowRight') setViewIndex(i => (i == null ? i : Math.min(images.length - 1, i + 1)))
      if (e.key === 'ArrowLeft') setViewIndex(i => (i == null ? i : Math.max(0, i - 1)))
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [viewIndex, images.length])

  const viewing = viewIndex != null ? images[viewIndex] : null
  const isEmpty = !loading && images.length === 0 && uploads.length === 0

  return (
    <div className="st-card">
      <div className="st-card-header">
        <div>
          <span className="st-card-title">Clinic Photos</span>
          <p className="st-subtitle" style={{ margin: '2px 0 0' }}>Patients see these when they open your clinic in the Aptly app</p>
        </div>
        <span className="cp-count">{images.length} / {MAX_PHOTOS} photos</span>
      </div>
      <div className="st-card-divider" />

      {!canEdit && <div className="cp-note">Only the clinic manager can add, remove or reorder photos.</div>}
      {error && <div className="cp-error" role="alert">{error}<button type="button" aria-label="Dismiss" onClick={() => setError(null)}>✕</button></div>}

      <div className="st-section">
        {loading && images.length === 0 ? (
          <div className="cp-muted">Loading photos…</div>
        ) : isEmpty && !canEdit ? (
          <div className="cp-empty">No photos yet.</div>
        ) : (
          <>
            {isEmpty && <div className="cp-empty">No photos yet. Add photos so patients can see your clinic.</div>}
            <ul className="cp-grid">
              {images.map((img, idx) => (
                <li
                  key={img.id}
                  className={`cp-tile${dragId === img.id ? ' cp-dragging' : ''}${dropId === img.id && dragId !== img.id ? ' cp-drop' : ''}`}
                  draggable={canEdit && !busy}
                  onDragStart={e => { setDragId(img.id); e.dataTransfer.effectAllowed = 'move' }}
                  onDragEnd={() => { setDragId(null); setDropId(null) }}
                  onDragOver={e => { if (dragId) { e.preventDefault(); setDropId(img.id) } }}
                  onDrop={e => onDrop(e, img.id)}
                >
                  <button type="button" className="cp-thumb" onClick={() => setViewIndex(idx)} aria-label={`View photo ${idx + 1}`}>
                    <img src={img.thumbnailUrl || img.url} alt={`Clinic photo ${idx + 1}`} loading="lazy" draggable={false} />
                  </button>
                  {idx === 0 && <span className="cp-cover">Cover</span>}
                  {canEdit && (
                    <div className="cp-actions">
                      <button type="button" title="Move left" aria-label="Move left" disabled={busy || idx === 0} onClick={() => move(idx, idx - 1)}>‹</button>
                      <button type="button" title="Move right" aria-label="Move right" disabled={busy || idx === images.length - 1} onClick={() => move(idx, idx + 1)}>›</button>
                      <button type="button" title="Delete" aria-label="Delete photo" className="cp-del" disabled={busy} onClick={() => setConfirmDelete(img)}>✕</button>
                    </div>
                  )}
                </li>
              ))}

              {uploads.map(u => (
                <li key={u.key} className={`cp-tile cp-upload${u.status === 'failed' ? ' cp-failed' : ''}`}>
                  <img src={u.preview} alt="" className="cp-upload-img" />
                  <div className="cp-upload-overlay">
                    {u.status === 'failed' ? (
                      <>
                        <span className="cp-upload-msg">{u.error}</span>
                        <div className="cp-upload-btns">
                          <button type="button" onClick={() => retry(u.key)}>Retry</button>
                          <button type="button" onClick={() => removeUpload(u.key)}>Remove</button>
                        </div>
                      </>
                    ) : u.status === 'compressing' ? (
                      <>
                        <span className="cp-spinner" />
                        <span className="cp-upload-msg">Compressing photo…</span>
                      </>
                    ) : (
                      <>
                        <span className="cp-upload-msg">{u.status === 'queued' ? 'Waiting…' : `${u.progress}%`}</span>
                        <div className="cp-bar"><span style={{ width: `${u.progress}%` }} /></div>
                      </>
                    )}
                  </div>
                </li>
              ))}

              {canEdit && (
                <li className="cp-tile">
                  <button
                    type="button"
                    className="cp-add"
                    disabled={remaining <= 0}
                    title={remaining <= 0 ? `You can add up to ${MAX_PHOTOS} photos.` : undefined}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    <span className="cp-add-plus">+</span>
                    <span>Add photos</span>
                    <span className="cp-muted">JPG, PNG, WebP · auto-compressed over {MAX_MB} MB</span>
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={ALLOWED_TYPES.join(',')}
                    multiple
                    hidden
                    onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ''; addFiles(files) }}
                  />
                </li>
              )}
            </ul>
            {canEdit && images.length > 1 && <div className="cp-muted">Drag photos to change the order. The first photo is the cover.</div>}
          </>
        )}
      </div>

      {viewing && (
        <div className="cp-viewer" onClick={() => setViewIndex(null)}>
          <div className="cp-viewer-inner" onClick={e => e.stopPropagation()}>
            <button type="button" className="cp-viewer-close" aria-label="Close" onClick={() => setViewIndex(null)}>✕</button>
            <img src={viewing.url} alt={`Clinic photo ${viewIndex! + 1}`} />
            {images.length > 1 && (
              <div className="cp-viewer-nav">
                <button type="button" aria-label="Previous" disabled={viewIndex === 0} onClick={() => setViewIndex(i => Math.max(0, (i ?? 0) - 1))}>‹</button>
                <span>{viewIndex! + 1} / {images.length}</span>
                <button type="button" aria-label="Next" disabled={viewIndex === images.length - 1} onClick={() => setViewIndex(i => Math.min(images.length - 1, (i ?? 0) + 1))}>›</button>
              </div>
            )}
          </div>
        </div>
      )}

      {confirmDelete && (
        <Modal onClose={() => !deleting && setConfirmDelete(null)} autoSize>
          <div className="cp-confirm">
            <div className="cp-confirm-title">Delete this photo?</div>
            <img src={confirmDelete.thumbnailUrl || confirmDelete.url} alt="" />
            <div className="cp-muted">Patients won't see it any more. This can't be undone.</div>
            <div className="cp-confirm-btns">
              <button className="st-cancel-btn" onClick={() => setConfirmDelete(null)} disabled={deleting}>Cancel</button>
              <button className="cp-danger-btn" onClick={doDelete} disabled={deleting}>{deleting ? 'Deleting…' : 'Delete'}</button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  )
}

export default ClinicPhotos
