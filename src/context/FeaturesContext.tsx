import type { FC, ReactNode } from 'react'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useAppContext } from './AppContext'
import { getClinicFeatures } from '../services/api'
import { isFeatureEnabled } from '../features'
import type { FeatureKey, FeatureMap } from '../features'

const REFRESH_THROTTLE_MS = 5 * 60 * 1000
const storageKey = (clinicId: string) => `aptly.features.${clinicId}`

const readCached = (clinicId: string | undefined): FeatureMap => {
  if (!clinicId) return {}
  try {
    const raw = localStorage.getItem(storageKey(clinicId))
    const parsed = raw ? JSON.parse(raw) : null
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

const writeCached = (clinicId: string, map: FeatureMap) => {
  try { localStorage.setItem(storageKey(clinicId), JSON.stringify(map)) } catch { /* storage blocked */ }
}

/** Keeps only boolean values so a malformed response can't hide anything. */
const sanitize = (raw: unknown): FeatureMap => {
  const out: FeatureMap = {}
  if (raw && typeof raw === 'object') {
    for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
      if (typeof v === 'boolean') out[k] = v
    }
  }
  return out
}

interface FeaturesValue {
  isEnabled: (key: FeatureKey) => boolean
  refresh: () => void
}

const FeaturesContext = createContext<FeaturesValue>({ isEnabled: key => isFeatureEnabled({}, key), refresh: () => {} })

export const FeaturesProvider: FC<{ children: ReactNode }> = ({ children }) => {
  const { accessToken, activeContext } = useAppContext()
  const clinicId = activeContext?.medicalCenter?.id
  const [map, setMap] = useState<FeatureMap>(() => readCached(clinicId))
  const lastFetchRef = useRef(0)

  const refresh = useCallback(() => {
    if (!accessToken || !clinicId) return
    lastFetchRef.current = Date.now()
    getClinicFeatures()
      .then(r => {
        if (!r.success || !r.data?.features) return
        const next = sanitize(r.data.features)
        writeCached(clinicId, next)
        setMap(next)
      })
      .catch(() => { /* endpoint missing / offline — keep last known (default: all on) */ })
  }, [accessToken, clinicId])

  // Clinic switched or logged in: show this clinic's cached switches, then fetch.
  useEffect(() => {
    setMap(readCached(clinicId))
    refresh()
  }, [clinicId, refresh])

  // Pick up changes made in the admin dashboard when the tab is used again.
  useEffect(() => {
    const onFocus = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastFetchRef.current < REFRESH_THROTTLE_MS) return
      refresh()
    }
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener('focus', onFocus)
    const interval = setInterval(onFocus, REFRESH_THROTTLE_MS)
    return () => {
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener('focus', onFocus)
      clearInterval(interval)
    }
  }, [refresh])

  const value = useMemo<FeaturesValue>(() => ({
    isEnabled: (key: FeatureKey) => isFeatureEnabled(map, key),
    refresh,
  }), [map, refresh])

  return <FeaturesContext.Provider value={value}>{children}</FeaturesContext.Provider>
}

export const useFeatures = () => useContext(FeaturesContext)

/** Whether a feature is on for the active clinic (on unless the backend says off; opt-in keys need an explicit true). */
export const useFeature = (key: FeatureKey): boolean => useFeatures().isEnabled(key)
