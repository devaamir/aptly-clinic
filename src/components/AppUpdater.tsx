import type { FC } from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'
import Modal from './Modal'
import { APP_VERSION, compareVersions, isPatchRelease, releases } from '../releases'
import type { Release } from '../releases'
import './AppUpdater.css'

/**
 * Keeps open tabs on the latest release.
 *
 * - Polls /version.json (every 5 min, and when the tab regains focus).
 * - New build found + nothing in progress (no modal/panel open, no field focused)
 *   → reloads straight away. Releases go out off-hours, so this is the usual path.
 * - Something in progress → shows a "New version available" bar; reloads when
 *   the user clicks Refresh, or by itself once it's safe and the tab is hidden.
 * - Release marked force: true → reloads immediately with a full-screen notice.
 * - After a minor/major update, shows the release notes once ("What's new").
 *   Patch releases stay silent; their notes are shown with the next feature release.
 */

const CHECK_INTERVAL_MS = 5 * 60 * 1000
const FOCUS_THROTTLE_MS = 60 * 1000
const SAFE_RECHECK_MS = 30 * 1000
const SW_WAIT_MS = 15 * 1000
const LAST_SEEN_KEY = 'aptly.lastSeenVersion'

type Status = 'idle' | 'available' | 'updating' | 'forcing'

interface VersionFile {
  buildId: string
  version: string
  forceSince: string | null
}

const isSafeToReload = (): boolean => {
  if (document.querySelector('.modal-overlay, .slide-overlay')) return false
  const el = document.activeElement as HTMLElement | null
  if (!el) return true
  const tag = el.tagName
  return !(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable)
}

const readLastSeen = (): string | null => {
  try { return localStorage.getItem(LAST_SEEN_KEY) } catch { return null }
}

const writeLastSeen = (v: string) => {
  try { localStorage.setItem(LAST_SEEN_KEY, v) } catch { /* storage blocked */ }
}

const isLoggedIn = (): boolean => {
  try { return !!localStorage.getItem('accessToken') } catch { return false }
}

/**
 * Releases to show in "What's new": everything newer than what this browser last
 * saw (only the latest on a first visit). Returns [] when the unseen releases are
 * all patches — lastSeen is left as is, so those notes appear with the next
 * minor/major release.
 */
const unseenReleases = (): Release[] => {
  const lastSeen = readLastSeen()
  if (lastSeen === APP_VERSION) return []
  if (lastSeen && compareVersions(APP_VERSION, lastSeen) < 0) {
    writeLastSeen(APP_VERSION) // rolled back — nothing new to show
    return []
  }
  const list = lastSeen
    ? releases.filter(r => compareVersions(r.version, lastSeen) > 0)
    : releases.slice(0, 1)
  return list.some(r => !isPatchRelease(r.version)) ? list : []
}

const AppUpdater: FC = () => {
  const [status, setStatus] = useState<Status>('idle')
  const [whatsNew, setWhatsNew] = useState<Release[]>([])

  const statusRef = useRef<Status>('idle')
  const regRef = useRef<ServiceWorkerRegistration | null>(null)
  const updateSWRef = useRef<((reload?: boolean) => Promise<void>) | null>(null)
  const swWaitingRef = useRef(false)
  const swWaitersRef = useRef<Array<() => void>>([])
  const lastCheckRef = useRef(0)

  const setStatusBoth = (s: Status) => {
    statusRef.current = s
    setStatus(s)
  }

  /** Activates the new service worker (if any) and reloads onto the new build. */
  const applyUpdate = useCallback(async (force = false) => {
    if (statusRef.current === 'updating' || statusRef.current === 'forcing') return
    setStatusBoth(force ? 'forcing' : 'updating')

    const hardReload = () => window.location.reload()
    const reg = regRef.current

    if (!swWaitingRef.current && reg) {
      // Ask the browser to fetch the new service worker, then wait for it to install.
      try { await reg.update() } catch { /* offline etc. */ }
      if (!swWaitingRef.current && (reg.installing || reg.waiting)) {
        await new Promise<void>(resolve => {
          swWaitersRef.current.push(resolve)
          setTimeout(resolve, SW_WAIT_MS)
        })
      }
    }

    if (swWaitingRef.current && updateSWRef.current) {
      // skipWaiting → new worker takes control → onNeedReload reloads the page.
      setTimeout(hardReload, SW_WAIT_MS) // fallback if 'controlling' never fires
      await updateSWRef.current(true)
    } else {
      hardReload()
    }
  }, [])

  const onUpdateFound = useCallback((force: boolean) => {
    if (force) { applyUpdate(true); return }
    if (statusRef.current !== 'idle') return
    if (isSafeToReload()) applyUpdate()
    else setStatusBoth('available')
  }, [applyUpdate])

  const checkVersion = useCallback(async () => {
    if (!import.meta.env.PROD) return
    if (statusRef.current === 'updating' || statusRef.current === 'forcing') return
    lastCheckRef.current = Date.now()
    try {
      const res = await fetch(`/version.json?t=${Date.now()}`, { cache: 'no-store' })
      if (!res.ok) return
      const data = (await res.json()) as VersionFile
      if (!data.buildId || data.buildId === __BUILD_ID__) return
      const force = !!data.forceSince && compareVersions(data.forceSince, APP_VERSION) > 0
      onUpdateFound(force)
    } catch { /* offline — try again next time */ }
  }, [onUpdateFound])

  // Service worker registration (prompt mode: new worker waits for us).
  useEffect(() => {
    updateSWRef.current = registerSW({
      immediate: true,
      onRegisteredSW: (_url, reg) => { regRef.current = reg ?? null },
      onNeedRefresh: () => {
        swWaitingRef.current = true
        swWaitersRef.current.splice(0).forEach(fn => fn())
        onUpdateFound(false)
      },
      // New worker took control (this tab or another tab applied the update).
      onNeedReload: () => {
        if (statusRef.current === 'updating' || statusRef.current === 'forcing' || isSafeToReload()) {
          window.location.reload()
        } else {
          setStatusBoth('available')
        }
      },
    })
  }, [onUpdateFound])

  // Polling + focus checks.
  useEffect(() => {
    checkVersion()
    const interval = setInterval(checkVersion, CHECK_INTERVAL_MS)
    const onFocus = () => {
      if (document.visibilityState !== 'visible') return
      if (Date.now() - lastCheckRef.current < FOCUS_THROTTLE_MS) return
      checkVersion()
    }
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onFocus)
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onFocus)
    }
  }, [checkVersion])

  // While the bar is showing, update by itself once it's safe and nobody is looking.
  useEffect(() => {
    if (status !== 'available') return
    const tryApply = () => {
      if (document.visibilityState === 'hidden' && isSafeToReload()) applyUpdate()
    }
    const t = setInterval(tryApply, SAFE_RECHECK_MS)
    document.addEventListener('visibilitychange', tryApply)
    return () => {
      clearInterval(t)
      document.removeEventListener('visibilitychange', tryApply)
    }
  }, [status, applyUpdate])

  // "What's new" once per release, for signed-in users.
  useEffect(() => {
    if (!isLoggedIn()) return
    const list = unseenReleases()
    if (list.length) setWhatsNew(list)
  }, [])

  const closeWhatsNew = () => {
    writeLastSeen(APP_VERSION)
    setWhatsNew([])
  }

  return (
    <>
      {status === 'available' && (
        <div className="au-bar" role="status">
          <span className="au-dot" />
          <span className="au-bar-text">A new version of Aptly is available.</span>
          <button className="au-bar-btn" onClick={() => applyUpdate()}>Refresh</button>
        </div>
      )}

      {(status === 'updating' || status === 'forcing') && (
        <div className="au-screen" role="alert">
          <div className="au-spinner" />
          <p className="au-screen-title">Updating Aptly…</p>
          {status === 'forcing' && (
            <p className="au-screen-sub">A required update is being installed. This takes a few seconds.</p>
          )}
        </div>
      )}

      {whatsNew.length > 0 && status === 'idle' && (
        <Modal onClose={closeWhatsNew} autoSize>
          <div className="au-wn">
            <div className="au-wn-header">
              <h2 className="au-wn-title">What's new</h2>
              <button className="au-wn-close" onClick={closeWhatsNew} aria-label="Close">✕</button>
            </div>
            <div className="au-wn-list modal-body-scroll">
              {whatsNew.map(r => (
                <section key={r.version} className="au-wn-release">
                  <div className="au-wn-meta">
                    {r.title && <span className="au-wn-rtitle">{r.title}</span>}
                    <span className="au-wn-date">
                      {new Date(r.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}
                    </span>
                  </div>
                  <ul className="au-wn-notes">
                    {r.notes.map((n, i) => <li key={i}>{n}</li>)}
                  </ul>
                </section>
              ))}
            </div>
            <button className="au-wn-ok" onClick={closeWhatsNew}>Got it</button>
          </div>
        </Modal>
      )}
    </>
  )
}

export default AppUpdater
