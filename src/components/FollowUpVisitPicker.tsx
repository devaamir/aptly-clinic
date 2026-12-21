import type { FC } from 'react'
import { useEffect, useState } from 'react'
import { getFollowUpQuote, getFollowUpSettings, getPatientAppointments } from '../services/api'
import type { FollowUpLink, FollowUpQuote, FollowUpSettings, PatientHistoryAppointment } from '../services/types'
import { useAppContext } from '../context/AppContext'
import { isFreeFollowUp, isPaid, paidAmountLabel } from '../utils/payment'

export const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
/** "Tue 01 Dec" */
export const fuDay = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', weekday: 'short', day: '2-digit', month: 'short' })
/** "01 Dec" */
export const fuShort = (ymd: string) =>
  new Date(`${ymd}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: '2-digit', month: 'short' })

export type DueFollowUp = FollowUpLink & { tokenStatus: string }
/** A follow-up of this visit that is already booked for today or later (not yet seen) */
export const dueFollowUp = (v: PatientHistoryAppointment): DueFollowUp | null =>
  (v.followUps ?? []).find(f => (f.tokenStatus === 'pending' || f.tokenStatus === 'ongoing') && f.appointmentDate >= todayIST()) ?? null

/** Only seen visits can have a follow-up (the server refuses others) */
const MAX_VISITS = 5
/** Recent seen visits checked for a follow-up (one quote call each) */
const MAX_CHECKED = 10

interface Props {
  patientId: string
  patientName: string
  selectedId: string | null
  onSelect: (visit: PatientHistoryAppointment | null) => void
  onNewConsultation: () => void
  /** Visit picked up front (listed even without a free period), e.g. the token the desk booked it from.
   *  Without it nothing is picked: the desk chooses. */
  preferId?: string
}

type Badge = { cls: 'free' | 'expired'; text: string }
const visitBadge = (q: FollowUpQuote | undefined): Badge | null => {
  if (!q) return null
  if (q.ruleApplies && q.lastFreeDate) return { cls: 'free', text: `${q.fee === 0 ? 'Free' : 'Reduced fee'} till ${fuShort(q.lastFreeDate)}` }
  if (q.whyNot === 'too_late' && q.lastFreeDate) return { cls: 'expired', text: `Expired ${fuShort(q.lastFreeDate)}` }
  return null
}

const visitSub = (v: PatientHistoryAppointment) => {
  const kind = v.followUpOf ? 'Follow-up' : 'New consultation'
  if (v.tokenStatus === 'ongoing') return `${kind} · in consultation now`
  const pay = isPaid(v) ? `paid ${paidAmountLabel(v)}` : isFreeFollowUp(v) ? 'free' : v.paymentStatus === 'unpaid' ? 'unpaid' : ''
  return pay ? `${kind} · ${pay}` : kind
}

// ---------- Badges without a quote call per visit ----------
// The clinic's follow-up rules are read once (any staff role may read them) and the badge is
// worked out here, the same way the server does: validDays and maxPerVisit count from the first
// visit of the chain. A visit we can't work out (a follow-up whose first visit isn't in the
// loaded history, or no rules) falls back to the server's quote.
let settingsCache: { clinicId: string; at: number; p: Promise<FollowUpSettings | null> } | null = null
const SETTINGS_TTL = 5 * 60_000
const loadSettings = (clinicId: string) => {
  if (!settingsCache || settingsCache.clinicId !== clinicId || Date.now() - settingsCache.at > SETTINGS_TTL) {
    settingsCache = { clinicId, at: Date.now(), p: getFollowUpSettings().then(r => (r.success ? r.data : null)).catch(() => null) }
  }
  return settingsCache.p
}

/** A patient's list, kept briefly so switching between family members doesn't reload it */
type Loaded = { seen: PatientHistoryAppointment[]; badges: Record<string, Badge> }
const listCache = new Map<string, { at: number; data: Loaded }>()
const LIST_TTL = 30_000

const addDays = (ymd: string, n: number) => {
  const d = new Date(`${ymd}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10)
}

/** Badge from the rules; undefined = can't tell here (ask the server) */
const localBadge = (v: PatientHistoryAppointment, all: PatientHistoryAppointment[], s: FollowUpSettings): Badge | null | undefined => {
  const rule = s.doctors[v.doctor.id] ?? s.default
  if (!rule.enabled) return null
  // The chain's first visit: the visit itself, or its root if it's in the loaded history
  const root = v.followUpOf ? all.find(a => a.id === v.followUpRootId) : v
  if (!root) return undefined
  // Follow-ups in the chain that are still booked or seen (cancelled / moved ones don't count)
  const used = all.filter(a => a.followUpRootId === root.id && a.tokenStatus !== 'cancelled').length
  if (rule.maxPerVisit != null && used >= rule.maxPerVisit) return null
  const lastFree = addDays(root.appointmentDate, rule.validDays)
  return lastFree >= todayIST()
    ? { cls: 'free', text: `${rule.feeType === 'free' ? 'Free' : 'Reduced fee'} till ${fuShort(lastFree)}` }
    : { cls: 'expired', text: `Expired ${fuShort(lastFree)}` }
}

const FollowUpVisitPicker: FC<Props> = ({ patientId, patientName, selectedId, onSelect, onNewConsultation, preferId }) => {
  const { activeContext } = useAppContext()
  const clinicId = activeContext?.medicalCenter?.id ?? ''
  const [visits, setVisits] = useState<PatientHistoryAppointment[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [badges, setBadges] = useState<Record<string, Badge>>({})
  // Once a visit is picked only that one shows; Change brings the list back
  const [expanded, setExpanded] = useState(false)

  useEffect(() => {
    let stale = false
    const show = ({ seen, badges: b }: Loaded) => {
      // Listed: still free ("to use") or expired. A used follow-up is left out, unless it's
      // booked for today or later (shown as Due). The preferred visit is always listed.
      const list = seen.filter(v => v.id === preferId || dueFollowUp(v) || b[v.id]).slice(0, MAX_VISITS)
      setBadges(b); setVisits(list); setExpanded(false); onSelect(list.find(v => v.id === preferId) ?? null)
    }
    const key = `${clinicId}:${patientId}`
    const hit = listCache.get(key)
    if (hit && Date.now() - hit.at < LIST_TTL) { setError(null); show(hit.data); return }

    setVisits(null); setError(null); setBadges({})
    Promise.all([getPatientAppointments(patientId, { filter: 'all', limit: 20 }), loadSettings(clinicId)])
      .then(async ([r, settings]) => {
        if (stale || !r.success) return
        const all = r.data.appointments
        const seen = all.filter(a => a.tokenStatus === 'done' || a.tokenStatus === 'ongoing').slice(0, MAX_CHECKED)
        const b: Record<string, Badge> = {}
        const ask: PatientHistoryAppointment[] = []
        seen.forEach(v => {
          const local = settings ? localBadge(v, all, settings) : undefined
          if (local === undefined) ask.push(v)
          else if (local) b[v.id] = local
        })
        // Only the visits the rules can't settle here cost a quote call (usually none)
        const today = todayIST()
        const got = await Promise.all(ask.map(v => getFollowUpQuote(v.id, today).then(q => (q.success ? q.data : null)).catch(() => null)))
        if (stale) return
        ask.forEach((v, i) => { const badge = visitBadge(got[i] ?? undefined); if (badge) b[v.id] = badge })
        const data = { seen, badges: b }
        listCache.set(key, { at: Date.now(), data })
        show(data)
      })
      .catch(() => {
        if (stale) return
        setVisits([]); setError("Couldn't load this patient's visits. Check your connection.")
        onSelect(null)
      })
    return () => { stale = true }
  }, [patientId, clinicId]) // eslint-disable-line react-hooks/exhaustive-deps

  if (visits === null) return <div className="sch-fu-muted"><span className="doc-name-search-spinner" style={{ position: 'static' }} /> Loading visits…</div>
  if (error) return <div className="sch-fu-banner warn">{error}</div>
  if (visits.length === 0) return (
    <div className="sch-fu-banner warn">
      {patientName} has no earlier visit open for a follow-up (none seen yet, or each one's follow-up is used).
      <button type="button" className="sch-fu-link" onClick={onNewConsultation}>Book a new consultation instead</button>
    </div>
  )

  const picked = visits.find(v => v.id === selectedId) ?? null
  const shown = picked && !expanded ? [picked] : visits

  return (
    <div className="sch-fu-visits" role="radiogroup" aria-label="Follow-up for">
      {!picked && <p className="sch-fu-pick-hint">Pick the visit this follow-up is for.</p>}
      {shown.map(v => {
        const badge = badges[v.id]
        const due = dueFollowUp(v)
        return (
          <button key={v.id} type="button" role="radio" aria-checked={selectedId === v.id}
            className={`sch-fu-visit${selectedId === v.id ? ' on' : ''}`} onClick={() => { setExpanded(false); onSelect(v) }}>
            <span className="sch-fu-token">{String(v.tokenNumber).padStart(2, '0')}</span>
            <span className="sch-fu-visit-text">
              <strong>{fuDay(v.appointmentDate)} · {v.doctor.name}</strong>
              <span>{visitSub(v)}</span>
            </span>
            <span className="sch-fu-badges">
              {badge && <span className={`sch-fu-badge ${badge.cls}`}>{badge.text}</span>}
              {due && <span className="sch-fu-badge due">{due.tokenStatus === 'ongoing' ? 'In queue now' : `Due ${fuShort(due.appointmentDate)}`}</span>}
            </span>
          </button>
        )
      })}
      {picked && !expanded && visits.length > 1 && (
        <button type="button" className="sch-fu-link sch-fu-change" onClick={() => setExpanded(true)}>
          Change visit ({visits.length - 1} more)
        </button>
      )}
    </div>
  )
}

export default FollowUpVisitPicker

/** Call after booking or moving a follow-up, so the next list isn't a stale copy */
export const clearFollowUpVisitCache = () => listCache.clear()
