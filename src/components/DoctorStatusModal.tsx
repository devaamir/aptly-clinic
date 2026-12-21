import type { FC } from 'react'
import { useEffect, useState } from 'react'
import Modal from './Modal'
import { getDoctorDisablePreview, setDoctorClinicStatus } from '../services/api'
import type { DoctorDisablePreview, DoctorStatusResult } from '../services/types'
import { apiError } from '../utils/doctor'

const REASON_MAX = 255

/** Errors that mean the list on screen is out of date: close, tell the user, reload */
const STALE_CODES = ['DOCTOR_ALREADY_INACTIVE', 'DOCTOR_ALREADY_ACTIVE', 'DOCTOR_NOT_IN_CLINIC', 'DOCTOR_NOT_FOUND', 'DOCTOR_INVITATION_PENDING', 'FEATURE_DISABLED', 'FORBIDDEN']

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

interface Props {
  doctor: { doctorUuid: string; name: string }
  mode: 'disable' | 'enable'
  onClose: () => void
  onDone: (result: DoctorStatusResult) => void
  /** The list is out of date (already changed, feature switched off…): show the message and reload */
  onStale: (message: string, code?: string) => void
}

const DoctorStatusModal: FC<Props> = ({ doctor, mode, onClose, onDone, onStale }) => {
  const disabling = mode === 'disable'
  const [preview, setPreview] = useState<DoctorDisablePreview | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewKey, setPreviewKey] = useState(0)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // How many upcoming tokens disabling would cancel, so the manager sees it before confirming
  useEffect(() => {
    if (!disabling) return
    let stale = false
    setPreview(null)
    setPreviewError(null)
    getDoctorDisablePreview(doctor.doctorUuid)
      .then(r => { if (!stale) setPreview(r.data) })
      .catch(err => {
        if (stale) return
        const e = apiError(err, "Couldn't check upcoming appointments. Check your connection.")
        if (e.code && STALE_CODES.includes(e.code)) onStale(e.message, e.code)
        else setPreviewError(e.message)
      })
    return () => { stale = true }
  }, [disabling, doctor.doctorUuid, previewKey])

  const confirm = async () => {
    setBusy(true)
    setError(null)
    try {
      const trimmed = reason.trim()
      const res = await setDoctorClinicStatus(doctor.doctorUuid, disabling
        ? { status: 'inactive', ...(trimmed && { reason: trimmed }) }
        : { status: 'active' })
      onDone(res.data)
    } catch (err) {
      const e = apiError(err, `Couldn't ${mode} the doctor. Check your connection and try again.`)
      if (e.code && STALE_CODES.includes(e.code)) onStale(e.message, e.code)
      else setError(e.message)
      setBusy(false)
    }
  }

  const upcoming = preview?.upcomingAppointmentCount ?? 0
  const today = preview?.todayAppointmentCount ?? 0
  const ready = !disabling || (preview !== null && !busy)

  return (
    <Modal onClose={busy ? () => {} : onClose} autoSize>
      <div className="doc-status-modal">
        <h3 className="doc-status-modal-title">{disabling ? 'Disable Doctor' : 'Enable Doctor'}</h3>

        {disabling ? (
          <>
            <p className="doc-status-modal-text">
              <strong>{doctor.name}</strong> won't take new bookings at this clinic. Their past appointments, payments and analytics stay. You can enable them again any time.
            </p>

            {preview === null && !previewError && <p className="doc-status-modal-note">Checking upcoming appointments…</p>}
            {previewError && (
              <p className="doc-status-modal-error">
                {previewError} <button type="button" className="doc-status-link" onClick={() => setPreviewKey(k => k + 1)}>Try again</button>
              </p>
            )}
            {preview && upcoming > 0 && (
              <div className="doc-status-warning">
                <strong>{plural(upcoming, 'upcoming appointment')}</strong>{today > 0 ? ` (${today} today)` : ''} will be cancelled. Patients get a notification, and paid tokens show under refunds pending.
              </div>
            )}
            {preview && upcoming === 0 && <p className="doc-status-modal-note">No upcoming appointments to cancel.</p>}

            <label className="doc-status-label" htmlFor="doc-disable-reason">Reason <span className="doc-status-opt">(optional)</span></label>
            <textarea
              id="doc-disable-reason"
              className="doc-status-reason"
              rows={2}
              maxLength={REASON_MAX}
              placeholder="e.g. Left the clinic"
              value={reason}
              onChange={e => setReason(e.target.value)}
              disabled={busy}
            />
          </>
        ) : (
          <p className="doc-status-modal-text">
            <strong>{doctor.name}</strong> can take bookings at this clinic again and their schedules come back. Appointments cancelled when they were disabled stay cancelled.
          </p>
        )}

        {error && <p className="doc-status-modal-error">{error}</p>}

        <div className="doc-status-actions">
          <button className="ip-btn ip-cancel" onClick={onClose} disabled={busy}>Cancel</button>
          <button
            className={`ip-btn ip-submit${disabling ? ' doc-status-danger' : ''}`}
            onClick={confirm}
            disabled={!ready || busy || (disabling && !!previewError)}
          >
            {busy ? (disabling ? 'Disabling…' : 'Enabling…') : disabling && upcoming > 0 ? 'Disable & cancel' : disabling ? 'Disable' : 'Enable'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export default DoctorStatusModal
