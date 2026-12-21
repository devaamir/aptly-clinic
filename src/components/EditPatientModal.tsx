import type { FC } from 'react'
import { useState } from 'react'
import Modal from './Modal'
import FormField from './FormField'
import { updatePatient } from '../services/api'
import type { Patient, PatientGender, UpdatePatientRequest } from '../services/types'
import { AGE_INPUT_ERROR, MAX_AGE, ageInputFromDob, dobFromAgeInput, parseAgeInput } from '../utils/patient'
import './InstantPauseModal.css'
// sch-* modal styles are shared from the Appointments page
import '../pages/Appointments.css'

export interface EditablePatient {
  id: string
  name: string
  phoneNumber: string
  gender: string | null
  dateOfBirth: string | null
}

interface EditPatientModalProps {
  patient: EditablePatient
  /** The appointment the edit was opened from; the backend checks its status */
  appointmentId: string
  onClose: () => void
  /** Called with the updated patient from the response */
  onSaved: (patient: Patient) => void
  /** 409: the consultation started while the form was open. Parent closes and refreshes the row. */
  onConflict: (message: string) => void
}

type FieldErrors = Partial<Record<'name' | 'age' | 'gender', string>>
type ApiError = { response?: { status?: number; data?: { message?: string; errors?: { field: string; message: string }[] } } }

const EditPatientModal: FC<EditPatientModalProps> = ({ patient, appointmentId, onClose, onSaved, onConflict }) => {
  // "25", or "0.8" for a baby of 8 months (the part after the dot is months)
  const initialAge = ageInputFromDob(patient.dateOfBirth)
  const initialGender = patient.gender === 'male' || patient.gender === 'female' ? patient.gender : ''

  const [name, setName] = useState(patient.name)
  const [age, setAge] = useState(initialAge)
  const [gender, setGender] = useState<PatientGender | ''>(initialGender)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  // Build a body with only the fields that changed
  const buildChanges = (): Omit<UpdatePatientRequest, 'appointmentId'> => {
    const changes: Omit<UpdatePatientRequest, 'appointmentId'> = {}
    if (name.trim() !== patient.name) changes.name = name.trim()
    // Only touch the DOB when the age itself changed, so an exact DOB isn't overwritten by Jan 1
    const typed = age.trim() === '' ? null : parseAgeInput(age)
    const before = initialAge === '' ? null : parseAgeInput(initialAge)
    const same = typed && before ? typed.years === before.years && typed.months === before.months : typed === before
    if (!same && (typed || age.trim() === '')) changes.dateOfBirth = typed ? dobFromAgeInput(typed) : null
    if (gender !== initialGender) changes.gender = gender || null
    return changes
  }

  const validate = (): FieldErrors => {
    const e: FieldErrors = {}
    if (!name.trim()) e.name = 'Name is required'
    if (age.trim() !== '') {
      if (!parseAgeInput(age)) e.age = AGE_INPUT_ERROR
    }
    return e
  }

  const changes = buildChanges()
  const hasChanges = Object.keys(changes).length > 0

  const handleSave = async () => {
    const v = validate()
    setErrors(v)
    setFormError(null)
    if (Object.keys(v).length > 0 || !hasChanges) return
    setSaving(true)
    try {
      const res = await updatePatient(patient.id, { appointmentId, ...changes })
      if (res.success) onSaved(res.data)
      else setFormError(res.message ?? 'Could not save changes.')
    } catch (err) {
      const status = (err as ApiError).response?.status
      const data = (err as ApiError).response?.data
      if (status === 409) {
        onConflict(data?.message ?? 'Patient details can no longer be edited.')
        return
      }
      if (status === 400 && data?.errors?.length) {
        const mapped: FieldErrors = {}
        const unmapped: string[] = []
        for (const e of data.errors) {
          if (e.field === 'name') mapped.name = e.message
          else if (e.field === 'dateOfBirth') mapped.age = e.message
          else if (e.field === 'gender') mapped.gender = e.message
          else unmapped.push(e.message)
        }
        setErrors(mapped)
        if (unmapped.length) setFormError(unmapped.join(' · '))
      } else {
        setFormError(data?.message ?? 'Something went wrong. Please try again.')
      }
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal onClose={onClose} autoSize>
      <div style={{ width: 480, maxWidth: '100%' }}>
        <div className="sch-header">
          <h2 className="sch-title">Edit Patient Details</h2>
          <button className="sch-close" onClick={onClose}>✕</button>
        </div>
        <div className="sch-divider" />
        <div className="sch-body modal-body-scroll">
          <div className="sch-form-row">
            <FormField label="Phone Number" prefix="+91" value={patient.phoneNumber} readOnly disabled showRequired={false} />
            <FormField
              label="Name"
              placeholder="Enter name"
              value={name}
              error={errors.name}
              onChange={e => { setName((e.target as HTMLInputElement).value); setErrors(p => ({ ...p, name: undefined })) }}
            />
          </div>
          <div className="sch-form-row">
            <FormField
              as="select"
              label="Gender"
              showRequired={false}
              value={gender}
              error={errors.gender}
              options={[{ label: 'Male', value: 'male' }, { label: 'Female', value: 'female' }]}
              onChange={e => { setGender((e.target as HTMLSelectElement).value as PatientGender | ''); setErrors(p => ({ ...p, gender: undefined })) }}
            />
            <FormField
              label="Age"
              placeholder="Enter age"
              type="number"
              min={0}
              max={MAX_AGE}
              step="any"
              inputMode="decimal"
              title="Years, or years.months (0.8 = 8 months)"
              hint="e.g. 0.8 = 8 months, 2.7 = 2y 7m"
              showRequired={false}
              value={age}
              error={errors.age}
              onChange={e => { setAge((e.target as HTMLInputElement).value); setErrors(p => ({ ...p, age: undefined })) }}
            />
          </div>
          <p style={{ margin: 0, fontFamily: 'Manrope', fontSize: 12, color: '#636A79' }}>
            To change the phone number, doctor or session, cancel this appointment and book again.
          </p>
        </div>
        {formError && (
          <div style={{ padding: '0 24px', fontFamily: 'Manrope', fontSize: 12, color: '#F04438' }}>{formError}</div>
        )}
        <div className="ip-actions" style={{ padding: '16px 24px' }}>
          <button className="ip-btn ip-cancel" onClick={onClose} disabled={saving}>Cancel</button>
          <button className="ip-btn ip-submit" onClick={handleSave} disabled={saving || !hasChanges || !name.trim()}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </Modal>
  )
}

export default EditPatientModal
