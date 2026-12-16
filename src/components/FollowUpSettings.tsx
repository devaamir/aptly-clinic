import type { FC } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { getDoctors, getFollowUpSettings, updateFollowUpSettings } from '../services/api'
import type { AppointmentDoctor, FollowUpFeeType, FollowUpRule, FollowUpSettings as Settings } from '../services/types'
import { useAppContext } from '../context/AppContext'
import Toast from './Toast'
import './FollowUpSettings.css'

const DEFAULT_RULE: FollowUpRule = { enabled: true, feeType: 'free', feeValue: null, validDays: 7, sameDoctorOnly: true, maxPerVisit: 1 }

const FEE_TYPES: { key: FollowUpFeeType; label: string }[] = [
  { key: 'free', label: 'Free' },
  { key: 'fixed', label: 'Fixed ₹' },
  { key: 'percent', label: '% of fee' },
  { key: 'full', label: 'Full fee' },
]

/** "Free within 7 days, same doctor only, 1 per visit. After that: full fee." */
export const ruleSummary = (r: FollowUpRule) => {
  if (!r.enabled || r.feeType === 'full') return "Follow-ups charge the doctor's full fee."
  const price = r.feeType === 'free' ? 'Free' : r.feeType === 'fixed' ? `₹${r.feeValue ?? '?'}` : `${r.feeValue ?? '?'}% of the fee`
  const parts = [
    `${price} within ${r.validDays} day${r.validDays === 1 ? '' : 's'} of the visit`,
    r.sameDoctorOnly ? 'same doctor only' : 'any doctor',
    r.maxPerVisit == null ? 'no limit per visit' : `${r.maxPerVisit} per visit`,
  ]
  return `${parts.join(', ')}. After that: full fee.`
}

/** Client checks matching the server's (the server still validates) */
const ruleError = (r: FollowUpRule): string | null => {
  if (r.feeType === 'fixed' && (r.feeValue == null || !Number.isInteger(r.feeValue) || r.feeValue < 0)) return 'Enter a fixed fee in whole rupees.'
  if (r.feeType === 'percent' && (r.feeValue == null || !Number.isInteger(r.feeValue) || r.feeValue < 1 || r.feeValue > 100)) return 'Enter a percentage from 1 to 100.'
  if (!Number.isInteger(r.validDays) || r.validDays < 1 || r.validDays > 365) return 'Days must be from 1 to 365.'
  if (r.maxPerVisit != null && (!Number.isInteger(r.maxPerVisit) || r.maxPerVisit < 1)) return 'The limit must be 1 or more.'
  return null
}

const num = (v: string) => (v.trim() === '' ? NaN : Number(v))

const RuleEditor: FC<{ rule: FollowUpRule; onChange: (r: FollowUpRule) => void; readOnly: boolean; idPrefix: string }> = ({ rule, onChange, readOnly, idPrefix }) => {
  const set = (patch: Partial<FollowUpRule>) => onChange({ ...rule, ...patch })
  const on = rule.enabled && rule.feeType !== 'full'
  const err = ruleError(rule)
  return (
    <fieldset className="fus-rule" disabled={readOnly}>
      <label className="fus-switch">
        <input type="checkbox" checked={rule.enabled} onChange={e => set({ enabled: e.target.checked })} />
        <span className="fus-switch-track" aria-hidden="true"><span /></span>
        Give follow-ups a special price
      </label>

      {rule.enabled && (
        <>
          <div className="fus-field">
            <span className="fus-label">Price</span>
            <div className="fus-seg" role="radiogroup" aria-label="Follow-up price">
              {FEE_TYPES.map(f => (
                <button key={f.key} type="button" role="radio" aria-checked={rule.feeType === f.key}
                  className={rule.feeType === f.key ? 'on' : ''}
                  onClick={() => set({ feeType: f.key, feeValue: f.key === 'fixed' || f.key === 'percent' ? rule.feeValue ?? (f.key === 'percent' ? 50 : 100) : null })}>
                  {f.label}
                </button>
              ))}
            </div>
            {(rule.feeType === 'fixed' || rule.feeType === 'percent') && (
              <div className="fus-inline">
                {rule.feeType === 'fixed' && <span>₹</span>}
                <input id={`${idPrefix}-val`} type="number" min={rule.feeType === 'percent' ? 1 : 0} max={rule.feeType === 'percent' ? 100 : undefined} step={1}
                  value={rule.feeValue ?? ''} onChange={e => set({ feeValue: Number.isNaN(num(e.target.value)) ? null : num(e.target.value) })} />
                {rule.feeType === 'percent' && <span>% of the doctor's fee</span>}
              </div>
            )}
          </div>

          {on && (
            <>
              <div className="fus-field fus-inline">
                <span>Within</span>
                <input type="number" min={1} max={365} step={1} value={Number.isNaN(rule.validDays) ? '' : rule.validDays}
                  onChange={e => set({ validDays: num(e.target.value) })} aria-label="Days after the visit" />
                <span>days of the visit</span>
              </div>
              <label className="fus-check">
                <input type="checkbox" checked={rule.sameDoctorOnly} onChange={e => set({ sameDoctorOnly: e.target.checked })} />
                Only with the same doctor <span className="fus-muted">(another doctor charges the full fee)</span>
              </label>
              <div className="fus-field fus-inline">
                <span>Up to</span>
                <input type="number" min={1} step={1} disabled={rule.maxPerVisit == null || readOnly}
                  value={rule.maxPerVisit ?? ''} onChange={e => set({ maxPerVisit: num(e.target.value) })} aria-label="Follow-ups per visit" />
                <span>follow-up{rule.maxPerVisit === 1 ? '' : 's'} per visit</span>
                <label className="fus-check fus-check--inline">
                  <input type="checkbox" checked={rule.maxPerVisit == null} onChange={e => set({ maxPerVisit: e.target.checked ? null : 1 })} />
                  No limit
                </label>
              </div>
            </>
          )}
        </>
      )}

      <p className={`fus-summary${err ? ' bad' : ''}`}>{err ?? ruleSummary(rule)}</p>
    </fieldset>
  )
}

const FollowUpSettings: FC = () => {
  const { activeContext } = useAppContext()
  const isManager = activeContext?.role === 'medical-center-manager'
  const clinicId = activeContext?.medicalCenter?.id

  const [saved, setSaved] = useState<Settings | null>(null)
  const [draft, setDraft] = useState<Settings | null>(null)
  const [doctors, setDoctors] = useState<AppointmentDoctor[]>([])
  const [openDoctor, setOpenDoctor] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)

  const load = () => {
    setLoading(true)
    setLoadError(false)
    getFollowUpSettings()
      .then(r => { if (r.success) { const s = { default: r.data.default ?? DEFAULT_RULE, doctors: r.data.doctors ?? {} }; setSaved(s); setDraft(s) } })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }
  useEffect(load, [clinicId])
  useEffect(() => {
    if (!clinicId) return
    getDoctors(clinicId).then(r => { if (r.success) setDoctors(r.data) }).catch(() => { })
  }, [clinicId])

  const dirty = useMemo(() => JSON.stringify(saved) !== JSON.stringify(draft), [saved, draft])
  const invalid = !!draft && (!!ruleError(draft.default) || Object.values(draft.doctors).some(r => !!ruleError(r)))

  const save = async () => {
    if (!draft || !saved || invalid) return
    // doctors is merged on the server: send changed rules, and null for removed ones
    const doctorsPatch: Record<string, FollowUpRule | null> = {}
    for (const id of new Set([...Object.keys(saved.doctors), ...Object.keys(draft.doctors)])) {
      const before = saved.doctors[id], after = draft.doctors[id]
      if (!after) doctorsPatch[id] = null
      else if (JSON.stringify(before) !== JSON.stringify(after)) doctorsPatch[id] = after
    }
    setSaving(true)
    setError(null)
    try {
      const r = await updateFollowUpSettings({ default: draft.default, doctors: doctorsPatch })
      if (r.success) {
        const s = { default: r.data.default, doctors: r.data.doctors ?? {} }
        setSaved(s); setDraft(s)
        setToast('Follow-up fees saved. They apply to new follow-ups.')
      }
    } catch (err) {
      const d = (err as { response?: { data?: { message?: string; errors?: { message: string }[] } } })?.response?.data
      setError(d?.message ?? d?.errors?.map(e => e.message).join('. ') ?? "Couldn't save. Check your connection and try again.")
    } finally {
      setSaving(false)
    }
  }

  if (loading && !draft) return <div className="st-card"><div className="fus-pad fus-muted">Loading follow-up settings…</div></div>
  if (loadError || !draft) return (
    <div className="st-card"><div className="fus-pad">
      <p className="fus-muted">Couldn't load follow-up settings.</p>
      <button type="button" className="st-edit-btn" onClick={load}>Try again</button>
    </div></div>
  )

  const setDefault = (r: FollowUpRule) => setDraft(d => d && { ...d, default: r })
  const setDoctor = (id: string, r: FollowUpRule | null) => setDraft(d => {
    if (!d) return d
    const next = { ...d.doctors }
    if (r) next[id] = r; else delete next[id]
    return { ...d, doctors: next }
  })
  // Doctors with their own rule first, then by name; include rules for doctors no longer listed
  const doctorRows = [
    ...doctors.map(d => ({ id: d.id, name: d.name })),
    ...Object.keys(draft.doctors).filter(id => !doctors.some(d => d.id === id)).map(id => ({ id, name: 'Removed doctor' })),
  ].sort((a, b) => Number(!!draft.doctors[b.id]) - Number(!!draft.doctors[a.id]) || a.name.localeCompare(b.name))

  return (
    <>
      <div className="st-card">
        <div className="st-card-header">
          <div>
            <span className="st-card-title">Follow-up fees</span>
            <p className="st-subtitle" style={{ margin: '2px 0 0' }}>What a follow-up costs when it's booked from a visit. Changes apply to new follow-ups only.</p>
          </div>
        </div>
        <div className="st-card-divider" />
        {!isManager && <div className="fus-note">Only the clinic manager can change these.</div>}

        <div className="fus-pad">
          <h4 className="fus-h">Clinic default</h4>
          <p className="fus-muted fus-desc">Used for every doctor without their own rule.</p>
          <RuleEditor rule={draft.default} onChange={setDefault} readOnly={!isManager} idPrefix="def" />
        </div>

        <div className="st-card-divider" />
        <div className="fus-pad">
          <h4 className="fus-h">Doctor rules</h4>
          <p className="fus-muted fus-desc">A doctor's own rule replaces the clinic default for follow-ups with that doctor.</p>
          {doctorRows.length === 0 ? <p className="fus-muted">No doctors yet.</p> : (
            <ul className="fus-docs">
              {doctorRows.map(d => {
                const own = draft.doctors[d.id]
                const open = openDoctor === d.id
                return (
                  <li key={d.id} className={`fus-doc${open ? ' open' : ''}`}>
                    <div className="fus-doc-row">
                      <div className="fus-doc-main">
                        <span className="fus-doc-name">{d.name}</span>
                        <span className="fus-doc-sum">{own ? ruleSummary(own) : 'Uses the clinic default'}</span>
                      </div>
                      {isManager && (own ? (
                        <div className="fus-doc-actions">
                          <button type="button" className="fus-link" onClick={() => setOpenDoctor(open ? null : d.id)}>{open ? 'Done' : 'Edit'}</button>
                          <button type="button" className="fus-link danger" onClick={() => { setDoctor(d.id, null); if (open) setOpenDoctor(null) }}>Use default</button>
                        </div>
                      ) : (
                        <button type="button" className="fus-link" onClick={() => { setDoctor(d.id, { ...draft.default }); setOpenDoctor(d.id) }}>Set own rule</button>
                      ))}
                    </div>
                    {own && open && <RuleEditor rule={own} onChange={r => setDoctor(d.id, r)} readOnly={!isManager} idPrefix={`doc-${d.id}`} />}
                  </li>
                )
              })}
            </ul>
          )}
        </div>

        {isManager && (
          <div className="fus-footer">
            {error && <span className="fus-error">{error}</span>}
            {dirty && !error && <span className="fus-muted">Unsaved changes</span>}
            <button type="button" className="st-cancel-btn" disabled={!dirty || saving} onClick={() => { setDraft(saved); setError(null) }}>Discard</button>
            <button type="button" className="st-edit-btn" disabled={!dirty || saving || invalid} onClick={save}>{saving ? 'Saving…' : 'Save changes'}</button>
          </div>
        )}
      </div>
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  )
}

export default FollowUpSettings
