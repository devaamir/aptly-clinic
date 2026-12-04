import { useCallback, useEffect, useRef, useState } from 'react'
import { useAppContext } from '../context/AppContext'
import { updatePrintSettings } from '../services/api'
import {
  cachePrintSettings,
  initialPrintSettings,
  normalizePrintSettings,
  resolvePrintSettings,
  toServerPrintSettings,
} from '../utils/prescriptionPrint'
import type { PrintSettings } from '../utils/prescriptionPrint'

const SAVE_DELAY_MS = 600

const saveErrorMessage = (err: unknown): string => {
  const data = (err as { response?: { status?: number; data?: { message?: string; errors?: { message: string }[] } } })?.response
  if (data?.status === 403) return 'Only a manager can change print settings.'
  if (data?.data?.errors?.length) return data.data.errors.map(e => e.message).join('. ')
  return data?.data?.message || 'Could not save print settings. Check your connection and try again.'
}

/**
 * The clinic's OP sheet print settings. Fetched fresh each time a print screen opens,
 * so changes saved on another computer show up. Only managers can edit; edits are
 * saved to the server after a short pause.
 */
export const usePrintSettings = () => {
  const { activeContext } = useAppContext()
  const clinicId = activeContext?.medicalCenter?.id
  const canEdit = activeContext?.role === 'medical-center-manager'

  const [settings, setSettings] = useState<PrintSettings>(() => initialPrintSettings(clinicId))
  const [saveError, setSaveError] = useState<string | null>(null)
  const pending = useRef<PrintSettings | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const edited = useRef(false)

  useEffect(() => {
    if (!clinicId) return
    let alive = true
    edited.current = false
    setSettings(initialPrintSettings(clinicId))
    resolvePrintSettings(clinicId, canEdit).then(s => {
      // Don't overwrite changes the user already started making
      if (alive && !edited.current) setSettings(s)
    })
    return () => { alive = false }
  }, [clinicId, canEdit])

  const flush = useCallback(() => {
    if (timer.current) { clearTimeout(timer.current); timer.current = null }
    const s = pending.current
    pending.current = null
    if (!s || !clinicId) return
    const body = toServerPrintSettings(s)
    if (typeof body === 'string') { setSaveError(body); return }
    updatePrintSettings(body)
      .then(r => { cachePrintSettings(clinicId, normalizePrintSettings(r.data)); setSaveError(null) })
      .catch(err => setSaveError(saveErrorMessage(err)))
  }, [clinicId])

  // Save anything still waiting when the print screen closes
  useEffect(() => flush, [flush])

  const update = useCallback((s: PrintSettings) => {
    if (!canEdit) return
    edited.current = true
    setSettings(s)
    pending.current = s
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(flush, SAVE_DELAY_MS)
  }, [canEdit, flush])

  return { settings, update, canEdit, saveError }
}
