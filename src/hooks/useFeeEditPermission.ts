import { useCallback, useEffect, useState } from 'react'
import { useAppContext } from '../context/AppContext'
import { useFeature } from '../context/FeaturesContext'
import { getFeeEditSettings } from '../services/api'

// One request per person, clinic and role, shared by every screen and row that asks.
// Kept for 30 seconds, so a screen opened later (e.g. the booking form) sees a change the
// manager made from another device without a page reload.
const MAX_AGE_MS = 30_000
const cache = new Map<string, { at: number; p: Promise<boolean> }>()
const listeners = new Set<() => void>()

const load = (key: string) => {
  const hit = cache.get(key)
  if (hit && Date.now() - hit.at < MAX_AGE_MS) return hit.p
  const p = getFeeEditSettings()
    .then(r => !!(r.success && r.data?.canEditFee))
    // Fail closed: no edit option when we can't tell
    .catch(() => { cache.delete(key); return false })
  cache.set(key, { at: Date.now(), p })
  return p
}

/** Ask the server again everywhere, e.g. after a 403 FEE_EDIT_NOT_ALLOWED or a change to the editor list */
export const refreshFeeEditPermission = () => {
  cache.clear()
  listeners.forEach(l => l())
}

/**
 * Whether the signed-in person can change one appointment's consultation fee.
 * False (and no request) unless the clinic has payments.editFee switched on.
 */
export const useFeeEditPermission = () => {
  const { activeContext, user, accessToken } = useAppContext()
  const clinicId = activeContext?.medicalCenter?.id
  // A different login or role at the same clinic can have a different answer
  const key = clinicId ? `${clinicId}:${activeContext?.role ?? ''}:${user?.id ?? accessToken ?? ''}` : null
  const featureOn = useFeature('payments.editFee')
  const [canEditFee, setCanEditFee] = useState(false)
  const [version, setVersion] = useState(0)

  useEffect(() => {
    const l = () => setVersion(v => v + 1)
    listeners.add(l)
    return () => { listeners.delete(l) }
  }, [])

  useEffect(() => {
    setCanEditFee(false)
    if (!featureOn || !key) return
    let stale = false
    load(key).then(v => { if (!stale) setCanEditFee(v) })
    return () => { stale = true }
  }, [featureOn, key, version])

  const refresh = useCallback(() => refreshFeeEditPermission(), [])
  return { canEditFee: featureOn && canEditFee, refresh }
}
