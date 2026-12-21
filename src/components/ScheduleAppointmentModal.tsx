import type { FC } from 'react'
import { useState, useRef, useEffect } from 'react'
import Modal from './Modal'
import FormField from './FormField'
import Badge from './Badge'
import PrintSettingsPanel from './PrintSettingsPanel'
import { printPrescription, opSheetFromAppointment } from '../utils/prescriptionPrint'
import { usePrintSettings } from '../hooks/usePrintSettings'
import { usePaymentPermission } from '../hooks/usePaymentPermission'
import { useFeeEditPermission } from '../hooks/useFeeEditPermission'
import { useFeatures } from '../context/FeaturesContext'
import { useAppContext } from '../context/AppContext'
import { searchPatients, getDoctors, getDoctorSchedule, createAppointment, createPatient, getPaymentCredits, updateAppointmentPayment, getUnconfirmedBookings, createUnconfirmedBooking, confirmUnconfirmedBooking, createFollowUp, getFollowUpQuote, rescheduleAppointment } from '../services/api'
import type { FollowUpQuote, PatientHistoryAppointment, PaymentCredit, PaymentMethod, UnconfirmedBooking } from '../services/types'
import FollowUpVisitPicker, { clearFollowUpVisitCache, dueFollowUp, fuDay, fuShort } from './FollowUpVisitPicker'
import { ageShortFromDob } from '../utils/patient'
import './ScheduleFollowUp.css'
import { UNCONFIRMED_NOTE_MAX, parseUnconfirmedError, timeAgo, dayLabel, sessionLabel } from '../utils/unconfirmed'
import { FEE_REASON_MAX, apiErrorCode, parseFee, PAYMENT_METHODS, PAYMENT_NOTE_MAX, formatRupees, isPaid, methodLabel, paidAmountLabel, paymentErrorMessage, pickPayment, tokenDateLabel } from '../utils/payment'
import type { Patient, AppointmentDoctor, DoctorSchedule, CreatedAppointment, CreatePatientRequest } from '../services/api'
import { AGE_INPUT_ERROR, MAX_AGE, ageInputFromDob, dobFromAgeInput, parseAgeInput } from '../utils/patient'
import calendarIcon from '../assets/icons/calendar.svg'
import doctorProfileImg from '../assets/images/doctor-profile.png'
import userProfileImg from '../assets/images/user-profile.png'
// Modal styles (sch-*, doc-name-*) live with the Appointments page and are shared
import '../pages/Appointments.css'
import './PaymentToggle.css'
import './UnconfirmedPanel.css'
import { bookableDoctors } from '../utils/doctor'

const to12h = (t: string) => {
  const [h, m] = t.slice(0, 5).split(':').map(Number)
  const ampm = h >= 12 ? 'PM' : 'AM'
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${ampm}`
}

interface ScheduleAppointmentModalProps {
  /** Doctor to pre-select; the user can still change it */
  initialDoctorId?: string
  onClose: () => void
  onCreated?: (appointment: CreatedAppointment) => void
  /** Saved as an unconfirmed booking (no token) */
  onUnconfirmedSaved?: () => void
  /** Patient to pre-select (e.g. from Patient Details); the user can still clear it */
  initialPatient?: Patient
  /** Open on the Follow-up tab for this earlier appointment (its visit is picked) */
  followUpOf?: string
  /** Phone to start with when the patient record isn't at hand (the follow-up tab picks the patient) */
  initialPhone?: string
}

interface ScheduleAppointmentFormProps extends ScheduleAppointmentModalProps {
  /** Start a fresh booking (the parent remounts the form with clean state) */
  onNext: () => void
}

const ScheduleAppointmentForm: FC<ScheduleAppointmentFormProps> = ({ initialDoctorId, initialPatient, followUpOf, initialPhone, onClose, onCreated, onUnconfirmedSaved, onNext }) => {
  const { activeContext, activeDoctor, specialties: contextSpecialties } = useAppContext()
  const isDoctor = activeContext?.role?.toLowerCase() === 'doctor'
  const specialties = activeContext?.medicalCenter?.specialties?.length
    ? activeContext.medicalCenter.specialties
    : contextSpecialties

  const [selectedSpecialty, setSelectedSpecialty] = useState('')
  const [selectedDoctor, setSelectedDoctor] = useState(isDoctor && activeDoctor ? activeDoctor.id : initialDoctorId ?? '')
  const [selectedDate, setSelectedDate] = useState<string>(new Date().toDateString())
  const [selectedSession, setSelectedSession] = useState<string | null>(null)
  const [submitted, setSubmitted] = useState(false)
  const [patientName, setPatientName] = useState(initialPatient?.name ?? '')
  const [patientPhone, setPatientPhone] = useState(initialPatient?.phoneNumber ?? initialPhone ?? '')
  const [patientGender, setPatientGender] = useState(initialPatient?.gender ?? '')
  const [patientDob, setPatientDob] = useState(initialPatient?.dateOfBirth ?? '') // kept for backend; not shown in UI
  const [patientAge, setPatientAge] = useState(() => initialPatient ? ageInputFromDob(initialPatient.dateOfBirth) : '') // shown in UI; converted to DOB on submit
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(initialPatient ?? null)
  const [phoneResults, setPhoneResults] = useState<Patient[]>([])
  const [phoneSearchLoading, setPhoneSearchLoading] = useState(false)
  const [phoneError, setPhoneError] = useState('')
  const phoneSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const phoneInputRef = useRef<HTMLDivElement>(null)
  const nameFieldRef = useRef<HTMLDivElement>(null)
  const ageFieldRef = useRef<HTMLDivElement>(null)

  const [clinicDoctors, setClinicDoctors] = useState<AppointmentDoctor[]>([])
  const [doctorSchedules, setDoctorSchedules] = useState<DoctorSchedule[]>([])
  const [scheduleLoading, setScheduleLoading] = useState(false)

  useEffect(() => {
    // Doctors book only for themselves; the dropdown is hidden for them
    if (isDoctor) return
    getDoctors(activeContext?.medicalCenter.id).then(res => { if (res.success) setClinicDoctors(bookableDoctors(res.data)) }).catch(() => { })
  }, [activeContext?.medicalCenter.id, isDoctor])

  // Existing-patient list under the phone field. Hidden when the phone field
  // loses focus (e.g. user moves to Name/Age to add a new patient with the same
  // number), shown again when the phone field is focused/clicked.
  const [phoneDropdownOpen, setPhoneDropdownOpen] = useState(false)

  // The number the last search finished for (follow-up tab: "no patient with this number")
  const [phoneSearchedFor, setPhoneSearchedFor] = useState('')
  useEffect(() => {
    if (phoneSearchTimer.current) clearTimeout(phoneSearchTimer.current)
    if (!patientPhone.trim()) { setPhoneResults([]); return }
    phoneSearchTimer.current = setTimeout(() => {
      setPhoneSearchLoading(true)
      searchPatients(patientPhone)
        .then(res => { if (res.success) { setPhoneResults(res.data); setPhoneSearchedFor(patientPhone) } })
        .catch(() => { })
        .finally(() => setPhoneSearchLoading(false))
    }, 350)
    return () => { if (phoneSearchTimer.current) clearTimeout(phoneSearchTimer.current) }
  }, [patientPhone])

  // ---------- Visit type: new consultation or follow-up ----------
  const { isEnabled: featureOn } = useFeatures()
  const followUpsOn = featureOn('followUps')
  const rescheduleOn = featureOn('appointments.reschedule')
  const [visitType, setVisitType] = useState<'new' | 'followup'>(followUpOf ? 'followup' : 'new')
  const isFollowUp = followUpsOn && visitType === 'followup'
  // Patients on this exact number (the search also matches partial numbers)
  const phoneValid = /^[6-9]\d{9}$/.test(patientPhone.trim())
  // Only patients with a seen visit can have a follow-up (visitCount missing on older servers: keep them)
  const fuPatients = isFollowUp && phoneValid ? phoneResults.filter(p => p.phoneNumber === patientPhone && (p.visitCount == null || p.visitCount > 0)) : []
  const fuNoPatient = isFollowUp && phoneValid && !phoneSearchLoading && phoneSearchedFor === patientPhone && fuPatients.length === 0
  const [fuVisit, setFuVisit] = useState<PatientHistoryAppointment | null>(null)
  const [fuQuote, setFuQuote] = useState<FollowUpQuote | null>(null)
  const [fuQuoteError, setFuQuoteError] = useState<string | null>(null)

  const pickPatient = (p: Patient) => {
    setSelectedPatient(p)
    setPatientPhone(p.phoneNumber)
    setPatientName(p.name)
    setPatientGender(p.gender ?? '')
    setPatientDob(p.dateOfBirth ?? '')
    setPatientAge(ageInputFromDob(p.dateOfBirth))
  }
  // Follow-up tab: one patient on the number is picked straight away; with several, the desk picks
  // from the list under the phone field. A picked patient who can't have a follow-up is cleared.
  useEffect(() => {
    if (!isFollowUp || fuPatients.length === 0) return
    if (selectedPatient && fuPatients.some(p => p.id === selectedPatient.id)) return
    if (fuPatients.length === 1) pickPatient(fuPatients[0])
    else if (selectedPatient) { setSelectedPatient(null); setPatientName('') }
  }, [isFollowUp, fuPatients.map(p => p.id).join(','), selectedPatient?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!isFollowUp || !selectedPatient) setFuVisit(null) }, [isFollowUp, selectedPatient?.id])

  useEffect(() => {
    if (!selectedDoctor || !activeContext) { setDoctorSchedules([]); return }
    const dateStr = new Date(selectedDate).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
    // A slower answer for a date or doctor that is no longer picked must not replace the current one
    let stale = false
    setDoctorSchedules([])
    setScheduleLoading(true)
    getDoctorSchedule(selectedDoctor, dateStr, activeContext.medicalCenter.id)
      .then(res => {
        if (stale || !res.success) return
        setDoctorSchedules(res.data)
        // Only one session that day → pick it automatically
        if (res.data.length === 1) setSelectedSession(res.data[0].id)
      })
      .catch(() => { if (!stale) setDoctorSchedules([]) })
      .finally(() => { if (!stale) setScheduleLoading(false) })
    return () => { stale = true }
  }, [selectedDoctor, selectedDate, activeContext])

  const dateScrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!dateScrollRef.current) return
    const selected = dateScrollRef.current.querySelector('.sch-date-card.selected') as HTMLElement
    if (selected) selected.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
  }, [selectedDate])

  const datePickerRef = useRef<HTMLInputElement>(null)

  const next30Days = Array.from({ length: 30 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() + i)
    return d
  })

  const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  const maxDateStr = (() => { const d = new Date(); d.setDate(d.getDate() + 29); return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }) })()

  const doctorMatchesSpecialty = (d: AppointmentDoctor, specialtyId: string) =>
    !specialtyId || d.specialties.some(s => s.id === specialtyId)
  const filteredDoctors = clinicDoctors.filter(d => doctorMatchesSpecialty(d, selectedSpecialty))

  const [submitLoading, setSubmitLoading] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [createdAppointment, setCreatedAppointment] = useState<CreatedAppointment | null>(null)

  const { settings: printSettings, update: updatePrintSettings, canEdit: canEditPrintSettings, saveError: printSaveError } = usePrintSettings()
  const [showPrintSettings, setShowPrintSettings] = useState(false)

  // Optional: picking a method marks the token paid right after booking. Nothing is picked by default
  // (tap the chosen one again to clear it), and the booking never depends on it.
  const { canMark: canMarkRole } = usePaymentPermission()
  const { isEnabled } = useFeatures()
  // No "paid at booking" when the clinic has payments switched off
  const canMarkPayment = canMarkRole && isEnabled('payments')
  const creditsOn = isEnabled('payments.credits')
  const [payMethod, setPayMethod] = useState<PaymentMethod | null>(null)
  const [payNote, setPayNote] = useState('')
  // Pay later books the token unpaid; Pay now offers method + note
  const [payWhen, setPayWhen] = useState<'now' | 'later'>('now')
  const [paymentError, setPaymentError] = useState<string | null>(null)
  // The selected patient's carried credits (money from a cancelled visit). The oldest is picked by
  // default, since the patient has already paid; payMethod is then only for any extra.
  const [credits, setCredits] = useState<PaymentCredit[]>([])
  const [useCredit, setUseCredit] = useState<string | null>(null)
  useEffect(() => {
    setCredits([]); setUseCredit(null)
    if (!selectedPatient?.id || !(selectedPatient.openCreditTotal ?? 0) || !canMarkPayment || !creditsOn) return
    let stale = false
    getPaymentCredits(selectedPatient.id).then(res => {
      if (stale || !res.success) return
      const list = res.data.credits.filter(c => c.creditRemaining > 0)
      setCredits(list)
      setUseCredit(list[0]?.appointmentId ?? null)
    }).catch(() => { /* booking works without it */ })
    return () => { stale = true }
  }, [selectedPatient?.id, canMarkPayment, creditsOn]) // eslint-disable-line react-hooks/exhaustive-deps

  // Unconfirmed bookings ("I'll call on the day"): no token, doesn't use the limit. Opt-in per clinic.
  // Not offered for follow-ups: a follow-up is always a confirmed token
  const unconfirmedOn = isEnabled('booking.unconfirmed') && !isFollowUp
  const [unconfMode, setUnconfMode] = useState(false)
  const [unconfNote, setUnconfNote] = useState('')
  const [savedUnconf, setSavedUnconf] = useState<UnconfirmedBooking | null>(null)
  // The picked patient already has an open unconfirmed booking for this session: Submit confirms it
  const [existingUnconf, setExistingUnconf] = useState<UnconfirmedBooking | null>(null)
  const selectedDateYmd = new Date(selectedDate).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
  useEffect(() => {
    setExistingUnconf(null)
    if (!unconfirmedOn || !selectedPatient?.id || !selectedSession) return
    let stale = false
    getUnconfirmedBookings({ date: selectedDateYmd, doctorScheduleId: selectedSession, status: ['open'] })
      .then(res => { if (!stale && res.success) setExistingUnconf(res.data.find(b => b.patient.id === selectedPatient.id) ?? null) })
      .catch(() => { /* booking works without it */ })
    return () => { stale = true }
  }, [unconfirmedOn, selectedPatient?.id, selectedSession, selectedDateYmd])
  const savingUnconf = unconfirmedOn && unconfMode && !existingUnconf

  // Follow-up already booked from the picked visit: the desk sees it straight away. Picking
  // another date moves it (reschedule); the same date means there's nothing to book.
  const fuDue = isFollowUp && fuVisit ? dueFollowUp(fuVisit) : null
  const fuAlreadyBooked = !!fuDue && (fuDue.tokenStatus === 'ongoing' || fuDue.appointmentDate === selectedDateYmd || !rescheduleOn)
  const fuMoving = !!fuDue && !fuAlreadyBooked
  const sameDoctorAsVisit = !!fuVisit && selectedDoctor === fuVisit.doctor.id

  const chooseVisit = (v: PatientHistoryAppointment | null) => {
    setFuVisit(v)
    if (!v) return
    // Same doctor as the earlier visit by default (doctor logins always book for themselves)
    if (!isDoctor && v.doctor.id !== selectedDoctor) { setSelectedSpecialty(''); setSelectedDoctor(v.doctor.id); setSelectedSession(null) }
    const due = dueFollowUp(v)
    if (due) { setSelectedDate(new Date(`${due.appointmentDate}T00:00:00`).toDateString()); setSelectedSession(null) }
  }

  // What this follow-up costs on the picked date and doctor (the server decides)
  const fuDoctorId = isDoctor ? activeDoctor?.id ?? '' : selectedDoctor
  useEffect(() => {
    setFuQuote(null); setFuQuoteError(null)
    if (!isFollowUp || !fuVisit || !fuDoctorId) return
    let stale = false
    getFollowUpQuote(fuVisit.id, selectedDateYmd, fuDoctorId !== fuVisit.doctor.id ? fuDoctorId : undefined)
      .then(r => { if (!stale && r.success) setFuQuote(r.data) })
      .catch(err => {
        if (stale) return
        setFuQuoteError((err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? "Couldn't work out the fee. Check your connection.")
      })
    return () => { stale = true }
  }, [isFollowUp, fuVisit?.id, fuDoctorId, selectedDateYmd]) // eslint-disable-line react-hooks/exhaustive-deps
  const consultFee = clinicDoctors.find(d => d.id === selectedDoctor)?.consultationFee

  // Change the fee for this booking only (switch payments.editFee, and the person is allowed).
  // New consultation: the consultation fee. Follow-up: the quoted follow-up fee. Same rule for both.
  // Not for confirming an unconfirmed booking, saving one as not confirmed, or moving a follow-up.
  const { canEditFee, refresh: refreshFeeEdit } = useFeeEditPermission()
  const canEditFeeHere = canEditFee && isEnabled('payments') && !savingUnconf && !existingUnconf && (isFollowUp
    ? !!fuVisit && !fuAlreadyBooked && !fuMoving && !!fuQuote
    : !!selectedDoctor)
  const baseFee = isFollowUp ? fuQuote?.fee ?? null : consultFee ?? null
  const [feeEditOpen, setFeeEditOpen] = useState(false)
  const [feeInput, setFeeInput] = useState('')
  const [feeReason, setFeeReason] = useState('')
  const closeFeeEdit = () => { setFeeEditOpen(false); setFeeInput(''); setFeeReason('') }
  // Another doctor, visit or visit type has another fee: start again
  useEffect(() => { closeFeeEdit() }, [selectedDoctor, isFollowUp, fuVisit?.id])
  const editingFee = canEditFeeHere && feeEditOpen
  const editedFee = editingFee ? parseFee(feeInput) : null
  const feeInvalid = editingFee && feeInput.trim() !== '' && editedFee == null
  // Sent only when it really differs from the usual fee
  const feeOverride = editedFee != null && editedFee !== baseFee ? editedFee : null

  const fuFree = isFollowUp && !fuMoving && (feeOverride ?? fuQuote?.fee) === 0
  const fuFeeText = feeOverride != null ? formatRupees(feeOverride)
    : fuQuote ? (fuQuote.fee == null ? 'No fee set' : formatRupees(fuQuote.fee)) : fuQuoteError ? '—' : '…'
  const shownFee = feeOverride ?? consultFee
  const feeHead = (
    <div className="sch-fee-head">
      <span>{isFollowUp ? 'Follow-up fee' : 'Consultation fee'}</span>
      <span className="sch-fee-amount">
        {isFollowUp
          ? <span>{fuFeeText}</span>
          : shownFee != null && (shownFee > 0 || feeOverride != null) && <span>{formatRupees(shownFee)}</span>}
        {canEditFeeHere && !feeEditOpen && (
          <button type="button" className="pay-link" onClick={() => { setFeeEditOpen(true); setFeeInput(baseFee != null ? String(baseFee) : '') }}>Edit</button>
        )}
      </span>
    </div>
  )
  const feeEditor = editingFee && (
    <div className="sch-fee-body">
      <div className="pay-fee-fields">
        <label>Fee (₹)
          <input type="number" inputMode="numeric" min={0} step={1} value={feeInput} autoFocus
            onChange={e => setFeeInput(e.target.value)} aria-invalid={feeInvalid} />
        </label>
        <label><span>Reason <span className="pay-opt">(optional)</span></span>
          <input type="text" maxLength={FEE_REASON_MAX} value={feeReason} placeholder={isFollowUp ? 'e.g. Senior citizen' : 'e.g. Staff family'} onChange={e => setFeeReason(e.target.value)} />
        </label>
      </div>
      <p className="sch-pay-hint">
        {feeInvalid ? 'Enter a whole amount from ₹0 to ₹1,00,000.'
          : isFollowUp ? "For this follow-up only. Enter 0 to make it free. The clinic's follow-up rules don't change."
            : "For this visit only. The doctor's usual fee doesn't change."}{' '}
        <button type="button" className="pay-link" onClick={closeFeeEdit}>{isFollowUp ? 'Use quoted fee' : 'Use usual fee'}</button>
      </p>
    </div>
  )
  // The payment card with Pay now / Pay later (a follow-up's fee shows in its header)
  const showPayForm = canMarkPayment && !savingUnconf && (!isFollowUp || (!!fuVisit && !fuAlreadyBooked && !fuMoving && !fuFree))

  // "0.8" = 8 months, "1.6" = 1 year 6 months (see parseAgeInput)
  const parsedAge = patientAge.trim() === '' ? null : parseAgeInput(patientAge)
  const ageError = !selectedPatient && patientAge.trim() !== '' && !parsedAge ? AGE_INPUT_ERROR : undefined

  const handleSubmit = async () => {
    if (!selectedSession || !selectedDate || !/^[6-9]\d{9}$/.test(patientPhone.trim()) || !patientName.trim() || ageError) return
    setSubmitLoading(true)
    setSubmitError(null)
    if (isFollowUp) {
      try {
        if (!fuVisit || fuAlreadyBooked) return
        let created: CreatedAppointment
        if (fuMoving && fuDue) {
          // Move the follow-up that's already booked; its fee and payment go with it
          const r = await rescheduleAppointment(fuDue.id, { doctorScheduleId: selectedSession, appointmentDate: selectedDateYmd, reason: 'patient_request' })
          if (!r.success) return
          created = r.data.appointment
        } else {
          const r = await createFollowUp(fuVisit.id, {
            appointmentDate: selectedDateYmd,
            doctorScheduleId: selectedSession,
            ...(fuDoctorId && fuDoctorId !== fuVisit.doctor.id ? { doctorId: fuDoctorId } : {}),
            ...(feeOverride != null ? { fee: feeOverride, ...(feeReason.trim() ? { feeOverrideReason: feeReason.trim() } : {}) } : {}),
          })
          if (!r.success) return
          created = r.data
          // A free follow-up is never marked paid (the server refuses it)
          if (canMarkPayment && !fuFree && (payMethod || useCredit)) {
            try {
              const pay = await updateAppointmentPayment(created.id, useCredit
                ? { paymentStatus: 'paid', useCreditFrom: useCredit, ...(payMethod ? { paymentMethod: payMethod } : {}), paymentNote: payNote.trim() || null }
                : { paymentStatus: 'paid', paymentMethod: payMethod!, paymentNote: payNote.trim() || null })
              if (pay.success) created = { ...created, ...pickPayment(pay.data) }
            } catch (err) {
              setPaymentError(`Follow-up booked, but it was not marked paid: ${paymentErrorMessage(err)} You can mark it from the list.`)
            }
          }
        }
        clearFollowUpVisitCache()
        setCreatedAppointment(created)
        onCreated?.(created)
        setSubmitted(true)
      } catch (err: unknown) {
        setSubmitError((err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? 'Something went wrong. Please try again.')
        if (apiErrorCode(err) === 'FEE_EDIT_NOT_ALLOWED') { closeFeeEdit(); refreshFeeEdit() }
      } finally { setSubmitLoading(false) }
      return
    }
    try {
      let patientId = selectedPatient?.id
      if (!patientId) {
        // Only name and phone are required. Age and gender are sent only when filled in;
        // whole years become a DOB of Jan 1 of the birth year; years.months give an exact month. Never send a placeholder date.
        const body: CreatePatientRequest = { name: patientName.trim(), phoneNumber: patientPhone }
        if (parsedAge) body.dateOfBirth = dobFromAgeInput(parsedAge)
        else if (patientDob) body.dateOfBirth = patientDob
        if (patientGender === 'male' || patientGender === 'female') body.gender = patientGender
        const pr = await createPatient(body)
        if (!pr.success) { setSubmitError(pr.message || 'Could not add the patient. Please try again.'); return }
        patientId = pr.data.id
        // Keep the new patient so a retry doesn't create them twice
        setSelectedPatient(pr.data)
      }
      if (savingUnconf) {
        try {
          const ur = await createUnconfirmedBooking({
            patientId, doctorScheduleId: selectedSession, appointmentDate: selectedDateYmd,
            ...(unconfNote.trim() ? { note: unconfNote.trim() } : {}),
          })
          if (ur.success) { setSavedUnconf(ur.data); onUnconfirmedSaved?.() }
        } catch (err) {
          const e = parseUnconfirmedError(err)
          setSubmitError(e.code === 'ALREADY_HAS_TOKEN' && e.tokenNumber ? `${e.message} (token ${e.tokenNumber})` : e.message)
        }
        return
      }
      let res: { success: boolean; data: CreatedAppointment }
      if (existingUnconf) {
        // Confirm the saved unconfirmed booking instead of booking a second time
        try {
          const cr = await confirmUnconfirmedBooking(existingUnconf.id)
          res = { success: cr.success, data: cr.data.appointment }
        } catch (err) {
          const e = parseUnconfirmedError(err)
          if (e.code === 'ALREADY_CONFIRMED' || e.code === 'EXPIRED' || e.code === 'NOT_OPEN' || e.code === 'NOT_FOUND') setExistingUnconf(null)
          setSubmitError(e.code === 'ALREADY_CONFIRMED' && e.appointment ? `Already confirmed: token ${e.appointment.tokenNumber}` : e.message)
          return
        }
      } else {
        res = await createAppointment({
          appointmentDate: selectedDateYmd,
          doctorScheduleId: selectedSession,
          patientId,
          ...(feeOverride != null ? { fee: feeOverride, ...(feeReason.trim() ? { feeOverrideReason: feeReason.trim() } : {}) } : {}),
        })
      }
      if (res.success) {
        let created = res.data
        if (canMarkPayment && (payMethod || useCredit)) {
          // The token is already booked; a failed payment call only shows a note on the confirmation
          try {
            const pay = await updateAppointmentPayment(created.id, useCredit
              ? { paymentStatus: 'paid', useCreditFrom: useCredit, ...(payMethod ? { paymentMethod: payMethod } : {}), paymentNote: payNote.trim() || null }
              : { paymentStatus: 'paid', paymentMethod: payMethod!, paymentNote: payNote.trim() || null })
            if (pay.success) created = { ...created, ...pickPayment(pay.data) }
          } catch (err) {
            setPaymentError(useCredit
              ? `Token booked, but the carried credit wasn't used: ${paymentErrorMessage(err)} You can use it from Mark paid in the list.`
              : `Token booked, but it was not marked paid: ${paymentErrorMessage(err)} You can mark it from the list.`)
          }
        }
        setCreatedAppointment(created)
        onCreated?.(created)
        setSubmitted(true)
      }
    } catch (err: unknown) {
      const message =
        (err as { response?: { data?: { message?: string } } })?.response?.data?.message
        ?? 'Something went wrong. Please try again.'
      setSubmitError(message)
      // Permission removed meanwhile: hide the fee edit and go back to the usual fee
      if (apiErrorCode(err) === 'FEE_EDIT_NOT_ALLOWED') { closeFeeEdit(); refreshFeeEdit() }
    } finally { setSubmitLoading(false) }
  }

  const sessionRanges: Record<string, [number, number]> = {
    '9am-1pm': [9, 13],
    '2pm-4pm': [14, 16],
  }
  const isLive = (() => {
    if (!selectedSession || selectedDate !== new Date().toDateString()) return false
    const [start, end] = sessionRanges[selectedSession] ?? [0, 0]
    const h = new Date().getHours()
    return h >= start && h < end
  })()

  // Today's session is past its stop time. Staff can still book a confirmed token (walk-ins),
  // but an unconfirmed booking is refused by the server ("already ended"), so it isn't offered.
  const selectedScheduleRow = doctorSchedules.find(s => s.id === selectedSession)
  const sessionEnded = !!selectedScheduleRow && (() => {
    const [h, m] = selectedScheduleRow.stopTime.split(':').map(Number)
    const stop = new Date(selectedDate); stop.setHours(h, m, 0, 0)
    return new Date() > stop
  })()
  useEffect(() => { if (sessionEnded) setUnconfMode(false) }, [sessionEnded])

  return (
    <Modal onClose={onClose}>
      <div style={{ width: 564 }}>
        {savedUnconf ? (
          <div className="sch-unconf-done">
            <h2>Saved as not confirmed</h2>
            <p>No token yet, and it doesn't use the token limit. When {savedUnconf.patient.name} calls on the day (or you call them), confirm it from the queue's Not confirmed list to give the next token.</p>
            <dl>
              <dt>Patient</dt><dd>{savedUnconf.patient.name} · +91 {savedUnconf.patient.phoneNumber}</dd>
              <dt>Doctor</dt><dd>{savedUnconf.doctor.name}</dd>
              <dt>Date</dt><dd>{dayLabel(savedUnconf.appointmentDate)}</dd>
              <dt>Session</dt><dd>{sessionLabel(savedUnconf)}</dd>
              {savedUnconf.note && <><dt>Note</dt><dd>{savedUnconf.note}</dd></>}
            </dl>
            <div className="sch-confirm-actions" style={{ marginTop: 12 }}>
              <button className="sch-confirm-btn sch-confirm-btn--secondary" onClick={onNext}>Next</button>
              <button className="sch-confirm-done" onClick={onClose}>Done</button>
            </div>
          </div>
        ) : submitted ? (
          <div className="sch-confirm">
            <div className="sch-confirm-token-half">
              {isLive && (
                <span style={{ position: 'absolute', top: 14, left: 14 }}>
                  <Badge text="Live" bgColor="rgba(255,255,255,0.2)" textColor="#fff" dotColor="#fff" />
                </span>
              )}
              <span className="sch-confirm-token-label">Token Number</span>
              <span className="sch-confirm-token-number">{createdAppointment?.tokenNumber ?? '—'}</span>
            </div>
            <div className="sch-confirm-details">
              <div className="sch-confirm-patient">
                <img src={userProfileImg} alt={createdAppointment?.patient.name} className="sch-confirm-avatar" />
                <div>
                  <div className="sch-confirm-name">{createdAppointment?.patient.name ?? '—'}</div>
                  <div className="sch-confirm-phone">+91 {createdAppointment?.patient.phoneNumber ?? '—'}</div>
                </div>
              </div>
              {canEditPrintSettings && showPrintSettings ? (
                <PrintSettingsPanel settings={printSettings} onChange={updatePrintSettings} error={printSaveError} />
              ) : (
              <div className="sch-confirm-info-list">
                {[
                  { label: 'Appointment Date', value: createdAppointment?.appointmentDate ?? '—' },
                  { label: 'Session', value: createdAppointment ? `${to12h(createdAppointment.schedule.startTime)} – ${to12h(createdAppointment.schedule.stopTime)}` : '—' },
                  { label: 'Doctor', value: createdAppointment?.doctor.name ?? '—' },
                  ...(createdAppointment?.followUpOf
                    ? [{ label: 'Follow-up of', value: `Token ${String(createdAppointment.followUpOf.tokenNumber).padStart(2, '0')} · ${fuDay(createdAppointment.followUpOf.appointmentDate)}${createdAppointment.followUpFee === 0 ? ' · free' : ''}` }]
                    : []),
                  { label: 'Booked Date & Time', value: createdAppointment ? new Date(createdAppointment.createdAt).toLocaleString('en-US', { month: 'short', day: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—' },
                  ...(createdAppointment && isPaid(createdAppointment)
                    ? [{ label: 'Payment', value: ['Paid', paidAmountLabel(createdAppointment), (createdAppointment.creditAmount ?? 0) > 0 && createdAppointment.paymentMethod !== 'credit'
                        ? `${formatRupees(createdAppointment.creditAmount!)} carried + ${methodLabel(createdAppointment.paymentMethod)}`
                        : methodLabel(createdAppointment.paymentMethod)].join(' · ') }]
                    : []),
                ].map((item, i, arr) => (
                  <div key={item.label}>
                    <div className="sch-confirm-info-row">
                      <span className="sch-confirm-info-label">{item.label}</span>
                      <span className="sch-confirm-info-value">{item.value}</span>
                    </div>
                    {i < arr.length - 1 && <div className="sch-confirm-divider" />}
                  </div>
                ))}
              </div>
              )}
              {paymentError && <div className="sch-pay-error">{paymentError}</div>}
              <div className="sch-confirm-actions">
                {isEnabled('printOpSheet') && <div className="sch-confirm-print-group">
                  <button
                    className="sch-confirm-btn sch-confirm-btn--secondary"
                    disabled={!createdAppointment}
                    onClick={() => createdAppointment && printPrescription(opSheetFromAppointment(createdAppointment), printSettings)}
                  >Print</button>
                  {canEditPrintSettings && (
                    <button
                      className={`sch-confirm-btn sch-confirm-btn--secondary sch-confirm-gear${showPrintSettings ? ' active' : ''}`}
                      title="Print settings"
                      aria-label="Print settings"
                      onClick={() => setShowPrintSettings(v => !v)}
                    >⚙</button>
                  )}
                </div>}
                <button className="sch-confirm-btn sch-confirm-btn--secondary" onClick={onNext}>Next</button>
                <button className="sch-confirm-done" onClick={onClose}>Done</button>
              </div>
            </div>
          </div>
        ) : (
          <>
            <div className="sch-header">
              <h2 className="sch-title">Schedule Appointment</h2>
              <button className="sch-close" onClick={onClose}>✕</button>
            </div>
            <div className="sch-divider" />
            <div className="modal-body-scroll">
              <div className={`sch-body${followUpsOn ? " sch-body--vt" : ""}`} style={{ marginBottom: selectedDoctor ? 32 : 62 }}>
                {followUpsOn && (
                  <div className="sch-vt-block">
                    <div className="sch-vt" role="tablist" aria-label="Visit type">
                      <button type="button" role="tab" aria-selected={visitType === 'new'} className={visitType === 'new' ? 'on' : ''}
                        onClick={() => { setVisitType('new'); setSubmitError(null) }}>New consultation</button>
                      <button type="button" role="tab" aria-selected={visitType === 'followup'} className={visitType === 'followup' ? 'on' : ''}
                        onClick={() => { setVisitType('followup'); setSubmitError(null); setPhoneDropdownOpen(false) }}>Follow-up</button>
                    </div>
                    <p className="sch-vt-hint">
                      {isFollowUp
                        ? 'A follow-up continues an earlier appointment. Enter the patient’s number to pick it.'
                        : 'A first visit, or a new problem. For a return visit, use Follow-up.'}
                    </p>
                  </div>
                )}
                <div className="sch-pi">
                <h3 className="sch-section-title sch-pi-title">Patient Information</h3>
                <div className={`sch-form-row${isFollowUp ? " sch-form-row--fu" : ""}`}>
                  <div className="form-field">
                    <label className="form-field-label">Phone Number<span className="form-field-required"> *</span></label>
                    <div className={`form-field-input-wrap${phoneError ? ' form-field-wrap--error' : ''}`} ref={phoneInputRef}>
                      <span className="form-field-prefix">+91</span>
                      <input
                        className={`form-field-input${phoneError ? ' form-field-input--error' : ''}`}
                        type="tel"
                        placeholder="Enter phone"
                        value={patientPhone}
                        onChange={e => {
                          const v = e.target.value.replace(/\D/g, '').slice(0, 10)
                          setPatientPhone(v)
                          setPhoneError('')
                          setPhoneDropdownOpen(true)
                          if (selectedPatient) { setSelectedPatient(null); setPatientName(''); setPatientGender(''); setPatientDob(''); setPatientAge('') }
                        }}
                        onFocus={() => setPhoneDropdownOpen(true)}
                        onClick={() => setPhoneDropdownOpen(true)}
                        onBlur={() => {
                          setPhoneDropdownOpen(false)
                          if (patientPhone && !/^[6-9]\d{9}$/.test(patientPhone)) setPhoneError('Enter a valid 10-digit mobile number')
                        }}
                        onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setPhoneDropdownOpen(false) } if (e.key === 'Enter') { e.preventDefault(); nameFieldRef.current?.querySelector('input')?.focus() } }}
                      />
                      {phoneSearchLoading && <span className="doc-name-search-spinner" />}
                      {selectedPatient && <button className="doc-name-clear-btn" onMouseDown={() => { setSelectedPatient(null); setPatientPhone(''); setPatientName(''); setPatientGender(''); setPatientDob(''); setPatientAge(''); setPhoneResults([]); setPhoneError('') }}>✕</button>}
                    </div>
                    {phoneError && <span className="form-field-error-msg">{phoneError}</span>}
                    {phoneDropdownOpen && (isFollowUp ? fuPatients : phoneResults).length > 0 && phoneInputRef.current && (() => {
                      const r = phoneInputRef.current!.getBoundingClientRect()
                      return (
                        <ul className="doc-name-dropdown" style={{ top: r.bottom + 4, left: r.left, width: r.width }}
                          // Keep focus on the phone input while clicking/scrolling the list
                          onMouseDown={e => e.preventDefault()}>
                          {(isFollowUp ? fuPatients : phoneResults).map(p => (
                            <li key={p.id} className="doc-name-dropdown-item"
                              onMouseDown={() => {
                                setSelectedPatient(p)
                                setPatientPhone(p.phoneNumber)
                                setPatientName(p.name)
                                setPatientGender(p.gender ?? '')
                                setPatientDob(p.dateOfBirth ?? '')
                                // Compute age from stored DOB for display (DOB may be missing)
                                setPatientAge(ageInputFromDob(p.dateOfBirth))
                                // Follow-up keeps the list, so the desk can switch to another family member
                                if (!isFollowUp) setPhoneResults([])
                                setPhoneDropdownOpen(false)
                              }}>
                              <img src={userProfileImg} alt={p.name} className="doc-name-dropdown-avatar" />
                              <div className="doc-name-dropdown-info">
                                <span className="doc-name-dropdown-name">
                                  {p.name}
                                  {(p.openCreditTotal ?? 0) > 0 && <span className="pay-credit-badge" style={{ marginLeft: 6 }}>{formatRupees(p.openCreditTotal!)} credit</span>}
                                </span>
                                <span className="doc-name-dropdown-specialties">{isFollowUp ? [p.gender ? p.gender.charAt(0).toUpperCase() : "", p.dateOfBirth ? ageShortFromDob(p.dateOfBirth) : "", p.phoneNumber].filter(Boolean).join(" · ") : p.phoneNumber}</span>
                              </div>
                            </li>
                          ))}
                        </ul>
                      )
                    })()}
                  </div>
                  <div ref={nameFieldRef}>
                    {isFollowUp ? (
                      <FormField label="Name" showRequired={false} placeholder="Found from the number" value={selectedPatient ? patientName : ''} readOnly
                        hint={selectedPatient ? [selectedPatient.gender ? selectedPatient.gender.charAt(0).toUpperCase() : '', selectedPatient.dateOfBirth ? ageShortFromDob(selectedPatient.dateOfBirth) : ''].filter(Boolean).join(' · ') || undefined : undefined} />
                    ) : (
                      <FormField label="Name" placeholder="Enter name" value={patientName} readOnly={!!selectedPatient} onChange={e => !selectedPatient && setPatientName((e.target as HTMLInputElement).value)} onKeyDown={(e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); ageFieldRef.current?.querySelector('input')?.focus() } }} />
                    )}
                  </div>
                </div>
                </div>
                {isFollowUp && fuPatients.length > 1 && !selectedPatient && (
                  <p className="sch-fu-sub sch-fu-section">{fuPatients.length} patients on this number. Pick one from the list under the phone field.</p>
                )}
                {fuNoPatient && (
                  <div className="sch-fu-banner warn sch-fu-section">
                    No patient with this number. A follow-up needs an earlier appointment.
                    <button type="button" className="sch-fu-link" onClick={() => setVisitType('new')}>Book a new consultation instead</button>
                  </div>
                )}
                {isFollowUp && selectedPatient && (
                  <div className="sch-fu-section">
                    <h3 className="sch-section-title">Follow-up for</h3>
                    <FollowUpVisitPicker
                      patientId={selectedPatient.id}
                      patientName={selectedPatient.name}
                      selectedId={fuVisit?.id ?? null}
                      preferId={followUpOf}
                      onSelect={chooseVisit}
                      onNewConsultation={() => setVisitType('new')}
                    />
                    {fuVisit && (() => {
                      if (fuDue && fuAlreadyBooked) return (
                        <div className="sch-fu-banner info">
                          <strong>Already booked{fuDue.tokenStatus === 'ongoing' ? ' and in the queue now' : ''}:</strong> token {String(fuDue.tokenNumber).padStart(2, '0')} on {fuDay(fuDue.appointmentDate)} with {fuDue.doctor.name}.
                          {fuDue.tokenStatus !== 'ongoing' && (rescheduleOn ? ' Pick another date to move it.' : ' No need to book again.')}
                        </div>
                      )
                      if (fuDue && fuMoving) return (
                        <div className="sch-fu-banner info">
                          Follow-up (token {String(fuDue.tokenNumber).padStart(2, '0')}) moves from <strong>{fuDay(fuDue.appointmentDate)}</strong> to <strong>{fuDay(selectedDateYmd)}</strong>. Tell the patient the new date.
                        </div>
                      )
                      if (fuQuoteError) return <div className="sch-fu-banner warn">{fuQuoteError}</div>
                      if (!fuQuote) return null
                      if (fuQuote.fee === 0) return <div className="sch-fu-banner free"><strong>Free follow-up.</strong> {fuQuote.label}</div>
                      if (fuQuote.whyNot === 'too_late' && fuQuote.lastFreeDate) return (
                        <div className="sch-fu-banner warn">
                          <strong>Free period ended on {fuDay(fuQuote.lastFreeDate)}.</strong> This follow-up is charged {fuQuote.fee != null ? formatRupees(fuQuote.fee) : 'the full fee'}.
                        </div>
                      )
                      return <div className={`sch-fu-banner${fuQuote.ruleApplies ? ' free' : ' warn'}`}>{fuQuote.label}</div>
                    })()}
                  </div>
                )}
                {!isFollowUp && <div className="sch-form-row">
                  <FormField as="select" label="Gender" showRequired={false} value={patientGender} options={[{ label: 'Male', value: 'male' }, { label: 'Female', value: 'female' }]} disabled={!!selectedPatient} onChange={e => !selectedPatient && setPatientGender((e.target as HTMLSelectElement).value)} />
                  <div ref={ageFieldRef}>
                    <FormField label="Age" placeholder={selectedPatient ? '—' : 'Enter age'} type="number" min={0} max={MAX_AGE} step="any" inputMode="decimal" title="Years, or years.months (0.8 = 8 months)" hint={selectedPatient ? undefined : 'e.g. 0.8 = 8 months, 2.7 = 2y 7m'} showRequired={false} value={patientAge} error={ageError} readOnly={!!selectedPatient} onChange={e => !selectedPatient && setPatientAge((e.target as HTMLInputElement).value)} />
                  </div>
                </div>}
                <div className="sch-pi">
                <h3 className="sch-section-title sch-pi-title">Doctor Assign</h3>
                <div className="sch-form-row">
                  {!isDoctor && (
                    <div className="sch-specialty-field">
                      <FormField
                        as="select"
                        label="Specialty"
                        showRequired={false}
                        value={selectedSpecialty}
                        onChange={e => {
                          const specialtyId = (e.target as HTMLSelectElement).value
                          setSelectedSpecialty(specialtyId)
                          // Keep the chosen doctor if they still match the new filter
                          const current = clinicDoctors.find(d => d.id === selectedDoctor)
                          if (!current || !doctorMatchesSpecialty(current, specialtyId)) {
                            setSelectedDoctor('')
                            setSelectedSession(null)
                          }
                        }}
                        options={specialties.map(s => ({ label: s.name, value: s.id }))}
                        selectPlaceholder="All"
                      />
                    </div>
                  )}
                  {!isDoctor && (
                    <FormField
                      as="select"
                      label="Doctor"
                      value={selectedDoctor}
                      onChange={e => { setSelectedDoctor((e.target as HTMLSelectElement).value); setSelectedSession(null) }}
                      options={filteredDoctors.map(d => ({ label: d.name, value: d.id }))}
                      selectPlaceholder={filteredDoctors.length > 0 ? 'Select' : selectedSpecialty ? 'No doctors found for this specialty' : 'No doctors available'}
                      disabled={filteredDoctors.length === 0}
                    />
                  )}
                  {isDoctor && activeDoctor && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '8px 0' }}>
                      <img src={activeDoctor.profilePicture || doctorProfileImg} alt={activeDoctor.name} style={{ width: 32, height: 32, borderRadius: '50%', objectFit: 'cover' }} />
                      <span style={{ fontFamily: 'Manrope', fontSize: 14, fontWeight: 600, color: '#1A1D1F' }}>{activeDoctor.name}</span>
                    </div>
                  )}
                </div>
                </div>
                {isFollowUp && fuVisit && !isDoctor && selectedDoctor && (
                  <p className="sch-fu-doctor-hint">
                    {sameDoctorAsVisit ? 'Same doctor as the earlier appointment' : `Different doctor. Still linked to the ${fuShort(fuVisit.appointmentDate)} visit with ${fuVisit.doctor.name}.`}
                  </p>
                )}
                <h3 className="sch-section-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  Select a date
                  <span style={{ cursor: 'pointer', display: 'flex' }} onClick={() => datePickerRef.current?.showPicker()}>
                    <img src={calendarIcon} alt="" style={{ width: 16, height: 16 }} />
                  </span>
                  <input
                    ref={datePickerRef}
                    type="date"
                    min={todayStr}
                    max={maxDateStr}
                    style={{ position: 'absolute', opacity: 0, width: 0, height: 0, pointerEvents: 'none' }}
                    onChange={e => {
                      const d = new Date(e.target.value)
                      setSelectedDate(d.toDateString())
                      setSelectedSession(null)
                    }}
                  />
                </h3>
                <div className="sch-date-scroll" ref={dateScrollRef}>
                  {next30Days.map(d => {
                    const key = d.toDateString()
                    const isSelected = selectedDate === key
                    const day = d.toLocaleDateString('en-US', { weekday: 'short' })
                    const dateStr = d.toLocaleDateString('en-US', { day: '2-digit', month: 'short' })
                    const ymd = d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' })
                    const isDue = !!fuDue && fuDue.appointmentDate === ymd
                    return (
                      <div
                        key={key}
                        className={`sch-date-card ${isSelected ? 'selected' : ''}${isDue ? ' sch-date-due' : ''}`}
                        onClick={() => { setSelectedDate(key); setSelectedSession(null) }}
                      >
                        <span className="sch-date-day">{day}</span>
                        <span className="sch-date-val">{dateStr}</span>
                      </div>
                    )
                  })}
                </div>
                {selectedDoctor && (
                  <div className="sch-session-picker">
                    <h3 className="sch-section-title" style={{ marginBottom: 12 }}>Select Session</h3>
                    <div className="sch-session-options">
                      {scheduleLoading
                        ? <span className="doc-name-search-spinner" style={{ margin: '4px 0' }} />
                        : doctorSchedules.length === 0
                          ? <span style={{ fontSize: 13, color: '#9AA0AC', fontFamily: 'Manrope' }}>No sessions available</span>
                          : doctorSchedules.map(s => (
                            <label key={s.id} className={`sch-session-option ${selectedSession === s.id ? 'selected' : ''}`}>
                              <span className={`sch-radio ${selectedSession === s.id ? 'checked' : ''}`} />
                              <input
                                type="radio"
                                name="session"
                                value={s.id}
                                checked={selectedSession === s.id}
                                onChange={() => setSelectedSession(s.id)}
                                style={{ display: 'none' }}
                              />
                              {to12h(s.startTime)} – {to12h(s.stopTime)}
                              {s.remainingTokenCount !== undefined && (
                                <span style={{ marginLeft: 8, fontSize: 11, color: '#636A79' }}>({s.remainingTokenCount} left)</span>
                              )}
                            </label>
                          ))}
                    </div>
                  </div>
                )}
                {unconfirmedOn && selectedSession && (
                  <div className="sch-unconf" style={{ marginTop: 20 }}>
                    {existingUnconf ? (
                      <div className="sch-unconf-banner" role="status">
                        {existingUnconf.patient.name} has a not confirmed booking for this session (added {timeAgo(existingUnconf.createdAt)}). Submit confirms it and gives the next token.
                      </div>
                    ) : (
                      <>
                        <h3 className="sch-section-title" style={{ marginBottom: 4 }}>Booking type</h3>
                        <div className="sch-unconf-choice" role="radiogroup" aria-label="Booking type">
                          <button type="button" role="radio" aria-checked={!unconfMode}
                            className={`sch-unconf-card${!unconfMode ? ' on' : ''}`} onClick={() => setUnconfMode(false)}>
                            <span className={`sch-radio ${!unconfMode ? 'checked' : ''}`} />
                            <span className="sch-unconf-card-text">
                              <strong>Confirmed booking</strong>
                              <span>Assigns the next available token now</span>
                            </span>
                          </button>
                          <button type="button" role="radio" aria-checked={unconfMode} disabled={sessionEnded}
                            className={`sch-unconf-card sch-unconf-card--maybe${unconfMode ? ' on' : ''}${sessionEnded ? ' sch-unconf-card--off' : ''}`}
                            onClick={() => { if (!sessionEnded) setUnconfMode(true) }}>
                            <span className={`sch-radio ${unconfMode ? 'checked' : ''}`} />
                            <span className="sch-unconf-card-text">
                              <strong>Not confirmed booking</strong>
                              <span>{sessionEnded ? 'Not available: this session has ended for today' : 'No token yet. Confirm with the patient on the day of the visit'}</span>
                            </span>
                          </button>
                        </div>
                        {sessionEnded && (
                          <p className="sch-unconf-hint">This session has ended. You can still book a confirmed token, or pick another day for a not confirmed booking.</p>
                        )}
                        {unconfMode && (
                          <input
                            className="sch-unconf-note"
                            maxLength={UNCONFIRMED_NOTE_MAX}
                            placeholder="Note (optional), e.g. will call after 10am"
                            value={unconfNote}
                            onChange={e => setUnconfNote(e.target.value)}
                          />
                        )}
                      </>
                    )}
                  </div>
                )}
                {isFollowUp && fuVisit && !fuAlreadyBooked && isEnabled('payments') && !showPayForm && (
                  <div className="sch-pay">
                    <h3 className="sch-section-title" style={{ marginBottom: 12 }}>Payment</h3>
                    <div className="sch-fee-card">
                      {fuMoving ? (
                        <div className="sch-fee-head">
                          <span>Follow-up fee</span>
                          <span>As booked</span>
                        </div>
                      ) : feeHead}
                      {!fuMoving && feeEditor}
                      {fuMoving ? (
                        <div className="sch-fee-body"><div className="sch-fu-banner">The fee and any payment stay with the moved token.</div></div>
                      ) : fuFree ? (
                        <div className="sch-fee-body"><div className="sch-fu-banner free">No fee. Free follow-up, the token confirms right away.</div></div>
                      ) : !canMarkPayment && fuQuote ? (
                        <div className="sch-fee-body"><div className="sch-fu-banner">Collect at the counter.</div></div>
                      ) : null}
                    </div>
                  </div>
                )}
                {!showPayForm && !isFollowUp && canEditFeeHere && (
                  <div className="sch-pay">
                    <h3 className="sch-section-title" style={{ marginBottom: 12 }}>Payment</h3>
                    <div className="sch-fee-card">
                      {feeHead}
                      {feeEditor}
                    </div>
                  </div>
                )}
                {showPayForm && (
                  <div className="sch-pay">
                    <h3 className="sch-section-title" style={{ marginBottom: 12 }}>Payment</h3>
                    <div className="sch-fee-card">
                      {feeHead}
                      {feeEditor}
                      <div className="sch-fee-body sch-pay-body">
                        <span className="sch-pay-label">When does the patient pay?</span>
                        <div className="sch-vt" role="tablist" aria-label="When does the patient pay">
                          <button type="button" role="tab" aria-selected={payWhen === 'now'} className={payWhen === 'now' ? 'on' : ''}
                            onClick={() => setPayWhen('now')}>Pay now</button>
                          <button type="button" role="tab" aria-selected={payWhen === 'later'} className={payWhen === 'later' ? 'on' : ''}
                            onClick={() => { setPayWhen('later'); setPayMethod(null); setUseCredit(null); setPayNote('') }}>Pay later</button>
                        </div>
                        {payWhen === 'later' ? (
                          <p className="sch-pay-soon">Coming soon</p>
                        ) : (
                          <>
                            {credits.length > 0 && (
                              <div className="sch-credit-banner" role="status">
                                This patient has {formatRupees(credits.reduce((sum, c) => sum + c.creditRemaining, 0))} carried from an earlier visit.
                              </div>
                            )}
                            {credits.length > 0 && (
                              <div className="pay-credit-list" role="radiogroup" aria-label="Carried credit">
                                {credits.map(c => (
                                  <button key={c.appointmentId} type="button" role="radio" aria-checked={useCredit === c.appointmentId}
                                    className={`pay-choice${useCredit === c.appointmentId ? ' on' : ''}`}
                                    onClick={() => setUseCredit(cur => (cur === c.appointmentId ? null : c.appointmentId))}>
                                    <strong>Use carried {formatRupees(c.creditRemaining)}</strong>
                                    <span>From {tokenDateLabel(c)}{c.doctor?.name ? ` · ${c.doctor.name}` : ''}</span>
                                  </button>
                                ))}
                              </div>
                            )}
                            {useCredit && <span className="pay-pop-label" style={{ margin: 0 }}>If the fee is more, the rest was paid by <span className="pay-opt">(only if needed)</span></span>}
                            <span className="sch-pay-label">Method</span>
                            <div className="pay-methods" role="radiogroup" aria-label="Payment method">
                              {PAYMENT_METHODS.map(m => (
                                <button
                                  key={m}
                                  type="button"
                                  role="radio"
                                  aria-checked={payMethod === m}
                                  className={`pay-method${payMethod === m ? ' on' : ''}`}
                                  onClick={() => setPayMethod(cur => (cur === m ? null : m))}
                                >{methodLabel(m)}</button>
                              ))}
                            </div>
                            {!payMethod && !useCredit && <p className="sch-pay-hint">Pick how they paid. Without one, it's booked as unpaid.</p>}
                            <span className="sch-pay-label">Payment note <span className="pay-opt">(optional)</span></span>
                            <textarea
                              className="pay-note-input"
                              rows={2}
                              maxLength={PAYMENT_NOTE_MAX}
                              placeholder="e.g. paid with medicine bill"
                              aria-label="Payment note"
                              value={payNote}
                              disabled={!payMethod && !useCredit}
                              onChange={e => setPayNote(e.target.value)}
                            />
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                )}
                <div />
              </div>
            </div>
            <div className="sch-divider" />
            {(() => {
              const activeSchedule = doctorSchedules.find(s => s.id === selectedSession)
              const isStaffRole = !isDoctor && activeContext?.role?.toLowerCase() !== 'patient'
              const isExpired = activeSchedule && !isStaffRole ? (() => {
                const [h, m] = activeSchedule.stopTime.split(':').map(Number)
                const stop = new Date(selectedDate); stop.setHours(h, m, 0, 0)
                return new Date() > stop
              })() : false
              // An unconfirmed booking doesn't use a token, so a full session is fine for it
              const noTokens = activeSchedule && !isStaffRole && !savingUnconf ? activeSchedule.remainingTokenCount === 0 : false
              const blockReason = isExpired ? 'Session time has passed' : noTokens ? 'No tokens left' : null
              return (
                <>
                  {blockReason && (
                    <div style={{ padding: '8px 24px 0', fontFamily: 'Manrope', fontSize: 12, color: '#F04438' }}>{blockReason}</div>
                  )}
                  {submitError && (
                    <div style={{ padding: '8px 24px 0', fontFamily: 'Manrope', fontSize: 12, color: '#F04438' }}>{submitError}</div>
                  )}
                  <div className="ip-actions" style={{ padding: '16px 24px' }}>
                    <button className="ip-btn ip-cancel" onClick={onClose}>Cancel</button>
                    <button className={`ip-btn ip-submit${savingUnconf ? ' sch-unconf-btn' : ''}`} onClick={handleSubmit} disabled={submitLoading || feeInvalid || !/^[6-9]\d{9}$/.test(patientPhone.trim()) || !patientName.trim() || !!ageError || !selectedDoctor || !selectedSession || !!blockReason || (isFollowUp && (!selectedPatient || !fuVisit || fuAlreadyBooked))}>
                      {submitLoading
                        ? (savingUnconf ? 'Saving...' : 'Submitting...')
                        : isFollowUp
                          ? fuMoving ? 'Move follow-up'
                            : fuFree ? 'Submit · free follow-up'
                              : canMarkPayment && (payMethod || useCredit) ? 'Submit & mark paid' : 'Submit'
                          : savingUnconf ? 'Save as not confirmed' : existingUnconf ? 'Confirm token' : 'Submit'}
                    </button>
                  </div>
                </>
              )
            })()}
          </>
        )}
      </div>
    </Modal>
  )
}

// "Next" closes the confirmation and reopens a blank Schedule Appointment form
// by remounting it under a new key.
const ScheduleAppointmentModal: FC<ScheduleAppointmentModalProps> = props => {
  const [formKey, setFormKey] = useState(0)
  // The pre-selected patient is only for the first booking; "Next" starts blank
  const first = formKey === 0
  return <ScheduleAppointmentForm key={formKey} {...props} initialPatient={first ? props.initialPatient : undefined}
    followUpOf={first ? props.followUpOf : undefined} initialPhone={first ? props.initialPhone : undefined} onNext={() => setFormKey(k => k + 1)} />
}

export default ScheduleAppointmentModal
