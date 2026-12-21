import type { FC } from 'react'
import { useEffect, useMemo, useState } from 'react'
import { getFeeEditPeople, getFeeEditSettings, updateFeeEditSettings } from '../services/api'
import type { FeeEditPerson, StaffRole } from '../services/types'
import { useAppContext } from '../context/AppContext'
import { refreshFeeEditPermission } from '../hooks/useFeeEditPermission'
import Toast from './Toast'
import './FollowUpSettings.css'

const ROLE_LABEL: Record<StaffRole, string> = { 'medical-center-manager': 'Manager', 'staff-member': 'Staff', doctor: 'Doctor' }
const ROLE_ORDER: StaffRole[] = ['staff-member', 'doctor', 'medical-center-manager']

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x))

/**
 * Manager only (switch payments.editFee): who besides managers can change one appointment's
 * consultation fee. Saving replaces the whole list.
 */
const FeeEditSettings: FC = () => {
  const { activeContext } = useAppContext()
  const clinicId = activeContext?.medicalCenter?.id

  const [people, setPeople] = useState<FeeEditPerson[]>([])
  const [saved, setSaved] = useState<string[]>([])
  const [draft, setDraft] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [invalidIds, setInvalidIds] = useState<string[]>([])
  const [toast, setToast] = useState<string | null>(null)

  const load = () => {
    setLoading(true)
    setLoadError(false)
    Promise.all([getFeeEditSettings(), getFeeEditPeople()])
      .then(([s, p]) => {
        const ids = s.success ? s.data.editors.map(e => e.userId) : []
        // Editors missing from the people list (left the clinic) still show, so they can be removed
        const list = p.success ? p.data : []
        const extra = s.success ? s.data.editors.filter(e => !list.some(x => x.userId === e.userId)) : []
        setPeople([...list, ...extra])
        setSaved(ids); setDraft(ids)
      })
      .catch(() => setLoadError(true))
      .finally(() => setLoading(false))
  }
  useEffect(load, [clinicId])

  const dirty = !sameSet(saved, draft)
  const rows = useMemo(() => people
    .filter(p => p.role !== 'medical-center-manager')
    .sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || a.name.localeCompare(b.name)), [people])

  const toggle = (id: string) => {
    setError(null)
    setDraft(d => (d.includes(id) ? d.filter(x => x !== id) : [...d, id]))
  }

  const save = async () => {
    setSaving(true)
    setError(null)
    setInvalidIds([])
    try {
      const r = await updateFeeEditSettings(draft)
      if (r.success) {
        const ids = r.data.editors.map(e => e.userId)
        setSaved(ids); setDraft(ids)
        refreshFeeEditPermission()
        setToast('Saved. The change applies right away.')
      }
    } catch (err) {
      const d = (err as { response?: { data?: { message?: string; invalidUserIds?: string[]; errors?: { message: string }[] } } })?.response?.data
      setInvalidIds(d?.invalidUserIds ?? [])
      setError(d?.message ?? d?.errors?.map(e => e.message).join('. ') ?? "Couldn't save. Check your connection and try again.")
    } finally {
      setSaving(false)
    }
  }

  if (loading) return <div className="st-card"><div className="fus-pad fus-muted">Loading…</div></div>
  if (loadError) return (
    <div className="st-card"><div className="fus-pad">
      <p className="fus-muted">Couldn't load who can change the fee.</p>
      <button type="button" className="st-edit-btn" onClick={load}>Try again</button>
    </div></div>
  )

  return (
    <>
      <div className="st-card">
        <div className="st-card-header">
          <div>
            <span className="st-card-title">Who can change the consultation fee</span>
            <p className="st-subtitle" style={{ margin: '2px 0 0' }}>
              They can change the fee of one appointment when booking, or later while it's unpaid. The doctor's usual fee never changes. Managers can always do this.
            </p>
          </div>
        </div>
        <div className="st-card-divider" />
        <div className="fus-pad">
          {rows.length === 0 ? <p className="fus-muted">No staff or doctors yet.</p> : (
            <ul className="fus-docs">
              {rows.map(p => (
                <li key={p.userId} className="fus-doc">
                  <label className="fus-doc-row" style={{ cursor: 'pointer' }}>
                    <div className="fus-doc-main">
                      <span className="fus-doc-name">{p.name}</span>
                      <span className="fus-doc-sum" style={invalidIds.includes(p.userId) ? { color: '#B42318' } : undefined}>
                        {invalidIds.includes(p.userId) ? 'No longer part of this clinic' : ROLE_LABEL[p.role] ?? p.role}
                      </span>
                    </div>
                    <input type="checkbox" checked={draft.includes(p.userId)} onChange={() => toggle(p.userId)} aria-label={`${p.name} can change the fee`} />
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="fus-footer">
          {error && <span className="fus-error">{error}</span>}
          {dirty && !error && <span className="fus-muted">Unsaved changes</span>}
          <button type="button" className="st-cancel-btn" disabled={!dirty || saving} onClick={() => { setDraft(saved); setError(null); setInvalidIds([]) }}>Discard</button>
          <button type="button" className="st-edit-btn" disabled={!dirty || saving} onClick={save}>{saving ? 'Saving…' : 'Save changes'}</button>
        </div>
      </div>
      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </>
  )
}

export default FeeEditSettings
