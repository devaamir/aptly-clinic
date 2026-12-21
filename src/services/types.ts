// Auth
export interface RegisterResponse {
  success: boolean
  message: string
  data: {
    expiresAt: string
    resendWaitTime: number
    token?: string
  }
}

export interface LoginResponse {
  success: boolean
  message: string
  data: {
    accessToken: string
    refreshToken: string
    user: {
      id: string
      name: string
      phoneNumber: string
      emailAddress: string
      createdAt: string
      updatedAt: string
      role: string
      medicalCenterId: string
    }
    context: {
      role: string
      medicalCenterId: string | null
    }
    hasMultipleContexts: boolean
  }
}

// Appointments
export interface Speciality { id: string; name: string; description: string; icon: string; createdAt: string; updatedAt: string }
export interface Qualification { id: string; name: string; createdAt: string; updatedAt: string }
export interface MedicalSystem { id: string; name: string; description: string; createdAt: string; updatedAt: string }
export interface AppointmentDoctor {
  id: string; name: string; referenceId: string; phoneNumber: string; emailAddress: string; yearsOfExperience: number
  advanceBookingLimit: number; estimateConsultationTime: number; latitude: number; longitude: number
  address: string; district: string; state: string; country: string; about: string
  consultationFee: number; profilePicture: string; createdAt: string; updatedAt: string
  specialties: Speciality[]; medicalSystem: MedicalSystem; qualifications: Qualification[]
  // GET /doctors/medical-center only. Missing on an older backend: treat as active, no appointments.
  invitationStatus?: 'accepted' | 'pending'
  status?: DoctorClinicStatus
  hasAppointments?: boolean
  disabledAt?: string | null
  disabledBy?: StatusActor | null
  disableReason?: string | null
}
/** A doctor's status in one clinic. Inactive = disabled: no bookings, kept for history and analytics. */
export type DoctorClinicStatus = 'active' | 'inactive'
export interface StatusActor { id: string; name: string; role: StaffRole }
/** GET /doctors/:id/medical-center/disable-preview: what disabling would cancel */
export interface DoctorDisablePreview { upcomingAppointmentCount: number; todayAppointmentCount: number }
/** PATCH /doctors/:id/medical-center/status */
export interface DoctorStatusResult {
  doctorId: string; status: DoctorClinicStatus
  disabledAt: string | null; disabledBy: StatusActor | null; disableReason: string | null
  cancelledAppointmentCount: number
}
/** GET /doctors/:id/medical-center/status-history, newest first */
export interface DoctorStatusLog {
  action: 'disabled' | 'enabled'; reason: string | null; performedBy: StatusActor | null
  cancelledAppointmentCount: number; createdAt: string
}
// gender and dateOfBirth are optional for clinic (phone) bookings, so they can be null
export type PatientGender = 'male' | 'female'
export interface AppointmentPatient {
  id: string; name: string; referenceId: string; phoneNumber: string
  gender: string | null; dateOfBirth: string | null; createdAt: string; updatedAt: string; deletedAt: null | string
}
export interface AppointmentUser { id: string; name: string; phoneNumber: string; emailAddress: string; createdAt: string; updatedAt: string }
// Session status for a schedule on a given date (backend, 2026-11).
// live = running, not_started = not started yet, ended = stopped today, upcoming = future date
export type SessionStatus = 'live' | 'not_started' | 'ended' | 'upcoming'

export interface AppointmentSchedule {
  id: string; dayOfWeek: string; startTime: string; stopTime: string
  tokenLimit: number; createdAt: string; updatedAt: string
  isLive?: boolean; sessionStatus?: SessionStatus
}
// Payment tracking, Phase 1 (cash only, backend 2026-12). It only records whether the clinic
// received the fee; it never blocks booking, printing or queue actions.
// Fields can be missing right after a deploy (cached queue data), so they are optional; treat missing as unpaid.
export type PaymentStatus = 'unpaid' | 'paid' | 'refunded'
/** Why a token was cancelled; null = cancelled before reasons existed */
export type CancelReason =
  | 'patient_app' | 'patient_request'
  | 'doctor_leave' | 'session_cancelled' | 'schedule_changed' | 'doctor_removed' | 'doctor_disabled' | 'clinic_other'
export type PaymentMethod = 'cash' | 'upi' | 'card'
/** What the server stores: 'credit' = a carried credit covered the whole fee (never sent by us) */
export type StoredPaymentMethod = PaymentMethod | 'credit'
export type KeepType = 'carry' | 'other'
/** Where a credit went, or where it came from */
export interface CreditLink { appointmentId: string; tokenNumber: number; appointmentDate: string; amount: number }
/** An open carried credit of a patient at this clinic (GET /patients/:id/payment-credits) */
export interface PaymentCredit {
  appointmentId: string; tokenNumber: number; appointmentDate: string
  doctor: { id: string; name: string } | null
  paymentAmount: number; paymentMethod: StoredPaymentMethod | null; creditRemaining: number
  paymentKeptAt: string | null; paymentKeptBy: { id: string; name: string; role: StaffRole } | null
}
export type StaffRole = 'medical-center-manager' | 'staff-member' | 'doctor'
export interface PaymentInfo {
  paymentStatus?: PaymentStatus
  paymentAmount?: number | null   // null when unpaid, or when the doctor has no fee set
  paidAt?: string | null          // ISO, UTC
  paidBy?: { id: string; name: string; role: StaffRole } | null
  paymentMethod?: StoredPaymentMethod | null  // null when unpaid; 'credit' when a carried credit covered it all
  paymentNote?: string | null           // optional, max 200 chars
  // Last edit of method/note on a token that was already paid; null until then. paidAt/paidBy never change on an edit.
  paymentEditedAt?: string | null
  paymentEditedBy?: { id: string; name: string; role: StaffRole } | null
  // Refunded: the original payment above is kept, these are added
  refundedAt?: string | null
  refundedBy?: { id: string; name: string; role: StaffRole } | null
  refundMethod?: PaymentMethod | null
  refundNote?: string | null
  // Paid + cancelled, and the clinic kept the money
  paymentKeptAt?: string | null
  paymentKeptBy?: { id: string; name: string; role: StaffRole } | null
  paymentKeptReason?: string | null
  paymentKeepType?: KeepType | null
  // Carried credit, on the cancelled source token: what's left, and the tokens that used it
  creditRemaining?: number | null
  creditUses?: CreditLink[]
  // On a token that used a credit. inUse is false once the credit went back (refund / cancel / unpaid)
  creditFrom?: (CreditLink & { inUse: boolean }) | null
  creditAmount?: number | null
  /** New money taken on this token (paymentAmount − creditAmount) */
  paidNowAmount?: number | null
  /** The patient's open credit at this clinic, on clinic responses */
  openCreditTotal?: number
  /** Server-computed: cancelled + paid + not kept. Missing on servers before refunds. */
  refundPending?: boolean
  /** Appointment field, carried here so the payment control can tell a clinic cancellation */
  cancelReason?: CancelReason | null
  /** Follow-up tokens: the fee fixed at booking (0 = free follow-up: never unpaid, Mark paid is a 400) */
  followUpFee?: number | null
  followUpFeeReason?: FollowUpFeeReason | null
  followUpFeeOverrideReason?: string | null
  // Consultation fee of this appointment (switch payments.editFee). The doctor's own fee never changes.
  // feeReason null = an older row, same as 'default'
  consultationFee?: number | null
  feeReason?: FeeReason | null
  feeOverrideReason?: string | null
  feeOverriddenBy?: { id: string; name: string } | null
  feeOverriddenAt?: string | null
}
export type FeeReason = 'default' | 'override'

// Follow-ups (backend 2026-12). A follow-up is a real token booked from a done / ongoing one.
export type FollowUpFeeReason = 'rule' | 'full' | 'override'
export interface FollowUpLink {
  id: string; tokenNumber: number; appointmentDate: string
  doctor: { id: string; name: string }
}
export interface FollowUpInfo {
  /** The visit this follows up; null for a normal token */
  followUpOf?: FollowUpLink | null
  followUpNote?: string | null
  /** Follow-ups booked from this token, latest first, cancelled included */
  followUps?: (FollowUpLink & { tokenStatus: string })[]
  followUpRootId?: string | null
}
// Reschedule (move a token, backend 2026-12). The old token is cancelled with movedTo set; the new
// one has movedFrom. Missing (not null) on servers without reschedule: then the Move action is hidden.
export interface MoveLink {
  appointmentId: string; tokenNumber: number; appointmentDate: string
  doctor: { id: string; name: string }
}
export interface MoveInfo {
  movedTo?: MoveLink | null
  movedFrom?: MoveLink | null
  /** The desk's note, on the old token (not sent to patients) */
  moveNote?: string | null
}
export interface RescheduleRequest {
  doctorScheduleId: string
  appointmentDate: string
  reason: Exclude<CancelReason, 'patient_app'>
  note?: string
}
export interface RescheduleResult {
  appointment: CreatedAppointment
  from: {
    appointmentId: string; tokenNumber: number; appointmentDate: string
    tokenStatus: 'cancelled'; cancelReason: CancelReason
    doctor: { id: string; name: string }
  }
  payment: { moved: boolean; creditApplied: number; creditLeft: number; amountDue: number }
}
export type RescheduleErrorCode =
  | 'VALIDATION' | 'NO_SESSION' | 'DOCTOR_ON_LEAVE' | 'CANT_MOVE' | 'SAME_SESSION' | 'PAST_DATE'
  | 'FORBIDDEN' | 'NOT_FOUND' | 'ALREADY_MOVED' | 'ALREADY_HAS_TOKEN' | 'SERVER_ERROR'
export type FollowUpFeeType = 'free' | 'fixed' | 'percent' | 'full'
export interface FollowUpRule {
  enabled: boolean
  feeType: FollowUpFeeType
  feeValue: number | null
  validDays: number
  sameDoctorOnly: boolean
  maxPerVisit: number | null
}
export interface FollowUpSettings { default: FollowUpRule; doctors: Record<string, FollowUpRule> }
export interface FollowUpQuote {
  fee: number | null; fullFee: number | null
  reason: 'rule' | 'full'
  /** Show as is, e.g. "Free follow-up (within 7 days of 4 Dec)" */
  label: string
  ruleApplies: boolean
  whyNot: 'too_late' | 'other_doctor' | 'limit_reached' | 'disabled' | null
  lastFreeDate: string | null
  usedCount: number
  maxPerVisit: number | null
}
export interface CreateFollowUpRequest {
  appointmentDate: string; doctorScheduleId: string; doctorId?: string
  note?: string; fee?: number; feeOverrideReason?: string
}
// cashCollected is the total of all methods (name kept from the cash-only first version)
export interface PaymentSummary {
  cashCollected: number; paidCount: number; unpaidCount: number   // paid only (refunded excluded)
  byMethod?: Record<PaymentMethod, number>
  refundedAmount?: number; refundedCount?: number; refundsPendingCount?: number
  carriedAmount?: number; carriedCount?: number   // credits used this session (not in cashCollected)
  movedCount?: number   // tokens moved out of this session
}
export interface PaymentSettings { paymentRoles: StaffRole[] }
// Who can change one appointment's consultation fee (switch payments.editFee). editors is only filled for managers.
export interface FeeEditPerson { userId: string; name: string; role: StaffRole }
export interface FeeEditSettings { canEditFee: boolean; editors: FeeEditPerson[] }

export interface Appointment extends PaymentInfo, FollowUpInfo, MoveInfo {
  id: string; referenceId: string; tokenNumber: number; appointmentDate: string
  /** Only when the list was asked with ?type= (unconfirmed bookings switch on). Missing = token */
  kind?: 'token' | 'unconfirmed'
  /** Only on kind: "unconfirmed" rows. There, id is the unconfirmed booking id, tokenNumber and referenceId are null */
  unconfirmed?: UnconfirmedRowInfo
  tokenStatus: string; creatorRole: string; cancellerRole: string; createdAt: string; updatedAt: string
  doctor: AppointmentDoctor; patient: AppointmentPatient
  creator: AppointmentUser; canceller: AppointmentUser | null
  /** When it was cancelled (ISO). Not sent by the server yet; don't use updatedAt (payment changes move it) */
  cancelledAt?: string | null
  schedule: AppointmentSchedule
}
export interface Pagination {
  totalItems: number; totalPages: number; currentPage: number; limit: number; hasNextPage: boolean
}
export interface AppointmentsResponse {
  success: boolean; data: Appointment[]; pagination: Pagination
  /** Only when ?type= is sent */
  counts?: { unconfirmedOpen: number }
}

// Auth Contexts
export interface MedicalCenterCreator { id: string; name: string; phoneNumber: string; emailAddress: string; createdAt: string; updatedAt: string }
export interface MedicalCenterCreatorManager { id: string; name: string; referenceId: string; emailAddress: string; phoneNumber: string; createdAt: string; updatedAt: string; deletedAt: string | null }

export interface UserMedicalCenter {
  id: string; name: string; type: string; phoneNumber: string; emailAddress: string
  latitude: number; longitude: number; address: string; district: string; state: string
  country: string; about: string; alternatePhoneNumber: string; websiteUrl: string
  profilePicture: string; createdAt: string; updatedAt: string
  creator: MedicalCenterCreator
  creatorManager: MedicalCenterCreatorManager | null
  specialties: Speciality[]
  medicalSystem?: MedicalSystem
  /** Clinic never closes (beds / emergency). Display only. Optional only because older cached contexts lack it. */
  isOpen24Hours?: boolean
  /** Clinic photo gallery, in order (first = cover). Only sent when the clinicPhotos feature exists. */
  images?: ClinicImage[]
  /** Clinic logo, null when none is set. Missing only in older cached contexts. */
  logo?: ClinicLogo | null
}
/** Clinic logo. url is uncropped (long side up to 1024px); thumbnailUrl is a 256x256 PNG with the logo fitted inside. */
export interface ClinicLogo {
  url: string; thumbnailUrl: string; width: number; height: number; updatedAt: string
}
/** One photo in the clinic gallery. Separate from profilePicture, which stays the avatar. */
export interface ClinicImage {
  id: string; url: string; thumbnailUrl: string; sortOrder: number; uploadedBy: string; createdAt: string
}
export interface UserContext { role: string; medicalCenter: UserMedicalCenter }
export interface ContextsResponse { success: boolean; data: UserContext[] }

// Switch Context
export interface SwitchContextResponse {
  success: boolean
  message: string
  data: {
    accessToken: string
    refreshToken: string
    medicalCenter: UserMedicalCenter & { isVerified: boolean; deletedAt: string | null }
    doctor: { id: string; name: string; referenceId: string; phoneNumber: string; emailAddress: string; profilePicture: string; isVerified: boolean; deletedAt: string | null } | null
  }
}

// Patients
export interface Patient {
  id: string; name: string; referenceId: string; phoneNumber: string
  gender: string | null; dateOfBirth: string | null; createdAt: string; updatedAt: string; deletedAt: null | string
  creator: AppointmentUser; creatorRole: string
  openCreditTotal?: number
  /** Completed visits at this clinic */
  visitCount?: number
  /** Latest completed visit (YYYY-MM-DD), null if none. Use this for "Last visit", not updatedAt */
  lastVisitDate?: string | null
}
export interface PatientsResponse { success: boolean; data: Patient[] }

// Patient history at the active clinic: GET /patients/:id/appointments. Doctor logins get only
// their own tokens. Payment fields (and totalPaid / unpaidCount / openCreditTotal) are sent only
// to roles in the clinic's paymentRoles; hide the payment UI when they're missing.
export type PatientHistoryFilter = 'all' | 'upcoming' | 'past' | 'cancelled'
export interface PatientHistoryAppointment extends PaymentInfo, FollowUpInfo, MoveInfo {
  id: string; referenceId: string; tokenNumber: number; appointmentDate: string
  tokenStatus: string
  /** Pending token from an earlier day: never seen */
  missed: boolean
  doctor: { id: string; name: string; profilePicture?: string | null; specialties?: { id: string; name: string }[] }
  schedule: { id: string; startTime: string; stopTime: string } | null
  createdAt: string; creatorRole: string | null; creator: { id: string; name: string } | null
  /** Approximate for tokens cancelled before the history release */
  cancelledAt?: string | null
  canceller?: { id: string; name: string } | null; cancellerRole?: string | null
}
export interface PatientHistorySummary {
  totalCount: number; visitCount: number; upcomingCount: number; cancelledCount: number
  skippedCount: number; missedCount: number
  /** Moved to another day or doctor; not in cancelledCount */
  movedCount?: number
  firstVisitDate: string | null; lastVisitDate: string | null
  lastVisitDoctor: { id: string; name: string } | null
  nextAppointment: { id: string; appointmentDate: string; tokenNumber: number; doctorName: string; startTime: string } | null
  totalPaid?: number; unpaidCount?: number; openCreditTotal?: number
  /** For the doctor dropdown, sorted by count */
  doctors: { id: string; name: string; count: number }[]
}
export interface PatientHistoryResponse {
  success: boolean
  data: { summary: PatientHistorySummary; appointments: PatientHistoryAppointment[]; pagination: Pagination }
}
export interface PatientSearchResponse { success: boolean; data: Patient[] }
// Only name and phoneNumber are required. Leave the others out (or null); never send a placeholder date.
export interface CreatePatientRequest { name: string; phoneNumber: string; gender?: PatientGender | null; dateOfBirth?: string | null }
export interface CreatePatientResponse { success: boolean; message: string; data: Patient }
// PATCH /patients/:id — send only changed fields (at least one); null clears DOB/gender.
// Any other field (phoneNumber, doctor, token, ...) is rejected with a 400.
export interface UpdatePatientRequest {
  appointmentId: string
  name?: string
  dateOfBirth?: string | null
  gender?: PatientGender | null
}
export interface UpdatePatientResponse { success: boolean; message?: string; data: Patient }

// Create Appointment
export interface CreateAppointmentRequest {
  appointmentDate: string
  doctorScheduleId: string
  patientId: string
  /** Only when the fee was changed, and only by people allowed to (payments.editFee) */
  fee?: number
  feeOverrideReason?: string
}
export interface CreatedAppointment extends PaymentInfo, FollowUpInfo, MoveInfo {
  id: string; referenceId: string; tokenNumber: number; appointmentDate: string
  tokenStatus: string; creatorRole: string; cancellerRole: string; createdAt: string; updatedAt: string
  doctor: AppointmentDoctor; patient: AppointmentPatient
  creator: AppointmentUser; canceller: AppointmentUser | null
  /** When it was cancelled (ISO). Not sent by the server yet; don't use updatedAt (payment changes move it) */
  cancelledAt?: string | null
  schedule: AppointmentSchedule & { deletedAt: null | string }
  medicalCenter: UserMedicalCenter & { isVerified: boolean; deletedAt: null | string }
}
export interface CreateAppointmentResponse { success: boolean; data: CreatedAppointment }

// Doctors
export interface DoctorsResponse { success: boolean; data: AppointmentDoctor[] }
export interface DoctorMedicalCenter extends UserMedicalCenter {
  isVerified: boolean
  status?: DoctorClinicStatus  // staff view of GET /doctors/:id; missing = active
  schedules: AppointmentSchedule[]
}
export interface DoctorDetail {
  id: string; name: string; referenceId: string; phoneNumber: string; emailAddress: string
  yearsOfExperience: number; advanceBookingLimit: number; estimateConsultationTime: number
  latitude: number; longitude: number; address: string; district: string; state: string
  country: string; about: string; consultationFee: number; profilePicture: string
  createdAt: string; updatedAt: string
  specialties: Speciality[]; medicalSystem: MedicalSystem; qualifications: Qualification[]
  medicalCenters: DoctorMedicalCenter[]
}
export interface GetDoctorResponse { success: boolean; data: DoctorDetail }
export interface SpecialtiesResponse { success: boolean; data: Speciality[] }
export interface MedicalSystemsResponse { success: boolean; data: MedicalSystem[] }
export interface QualificationsResponse { success: boolean; data: Qualification[] }

export interface UpdateScheduleRequest {
  toAdd: { dayOfWeek: string; startTime: string; stopTime: string; tokenLimit: number }[]
  toUpdate: { id: string; startTime: string; stopTime: string; tokenLimit: number }[]
  toRemove: string[]
  force: boolean
}
export interface UpdateScheduleResponse { success: boolean; data: AppointmentSchedule[] }
export interface CreateDoctorRequest {
  phoneNumber: string
  emailAddress?: string
  about?: string
  consultationFee?: number
  yearsOfExperience: number
  advanceBookingLimit?: number
  estimateConsultationTime?: number
  latitude?: number
  longitude?: number
  address?: string
  district?: string
  state?: string
  country?: string
  profilePicture?: string
  medicalSystemId: string
  qualificationIds: string[]
  specialtyIds: string[]
}
/** addedClinicSpecialties: specialties this save added to the active clinic's list (empty when none) */
export interface CreateDoctorResponse { success: boolean; data: AppointmentDoctor & { addedClinicSpecialties?: Speciality[] } }

export interface UpdateDoctorRequest {
  name?: string
  emailAddress?: string
  about?: string
  consultationFee?: number
  yearsOfExperience?: number
  advanceBookingLimit?: number
  estimateConsultationTime?: number
  medicalSystemId?: string
  qualificationIds?: string[]
  specialtyIds?: string[]
}

// Doctor Schedule
export interface DoctorSchedule {
  id: string; dayOfWeek: string; startTime: string; stopTime: string
  tokenLimit: number; createdAt: string; updatedAt: string; deletedAt: null | string; remainingTokenCount: number
  isLive?: boolean; sessionStatus?: SessionStatus
}
export interface DoctorScheduleResponse { success: boolean; data: DoctorSchedule[] }

// Queue SSE
export interface QueueAppointment extends PaymentInfo, FollowUpInfo, MoveInfo {
  id: string
  tokenNumber: number
  tokenStatus: string
  createdAt: string
  updatedAt: string
  // id and creatorRole are needed for "Edit patient details"; the Edit action is hidden when they're missing
  creatorRole?: string
  patient: { id?: string; name: string; phoneNumber: string; gender: string | null; dateOfBirth: string | null; referenceId?: string }
  doctor: { estimateConsultationTime: number }
}
export interface ActivePause {
  id: string; date: string; startTime: string; stopTime: string
  status: string; createdAt: string; updatedAt: string
}
export interface PauseScheduleResponse { success: boolean; data: ActivePause }

// Queue Session (new — backend PR 2026-11-13)
export interface SessionUser {
  id: string
  name: string
  emailAddress: string
}
export interface DoctorScheduleSession {
  id: string
  sessionDate: string                // "YYYY-MM-DD"
  status: 'open' | 'closed'
  openedAt: string                   // ISO 8601
  closedAt: string | null
  openedByRole: 'doctor' | 'medical-center-manager' | 'staff-member'
  closedByRole: 'doctor' | 'medical-center-manager' | 'staff-member' | null
  opener: SessionUser
  closer: SessionUser | null
  createdAt: string
  updatedAt: string
}
export interface OpenSessionResponse {
  success: boolean
  message?: string
  data: DoctorScheduleSession
}
export interface CloseSessionResponse {
  success: boolean
  message?: string
  data: DoctorScheduleSession
}
export type QueueScreenState = 'NOT_STARTED' | 'OPEN' | 'CLOSED'

export interface QueueSSEData {
  session: DoctorScheduleSession | null   // null = session not opened today
  appointments: QueueAppointment[]
  activePauses: ActivePause[]
  paymentSummary?: PaymentSummary         // missing on cached data right after deploy
}

// Doctors List (public search)
export interface DoctorListMedicalCenterSchedule {
  id: string; dayOfWeek: string; startTime: string; stopTime: string
  tokenLimit: number; createdAt: string; updatedAt: string; deletedAt: null | string
}
export interface DoctorListMedicalCenter {
  id: string; name: string; type: string; phoneNumber: string; emailAddress: string
  latitude: number; longitude: number; address: string; district: string; state: string
  country: string; about: string; alternatePhoneNumber: string; websiteUrl: string
  profilePicture: string; isVerified: boolean; createdAt: string; updatedAt: string; deletedAt: null | string
  distanceInMeters: number; nextSchedule: DoctorListMedicalCenterSchedule | null
}
export interface DoctorListItem {
  id: string; name: string; referenceId: string; phoneNumber: string; emailAddress: string
  yearsOfExperience: number; advanceBookingLimit: number; estimateConsultationTime: number
  latitude: number; longitude: number; address: string; district: string; state: string
  country: string; about: string; consultationFee: number; profilePicture: string
  createdAt: string; updatedAt: string; deletedAt: null | string
  specialties: Speciality[]; medicalCenters: DoctorListMedicalCenter[]
  medicalSystem: MedicalSystem; qualifications: Qualification[]
}
export interface DoctorsListResponse { success: boolean; data: DoctorListItem[]; pagination: Pagination }

// Create Clinic
export interface ClinicData {
  /** Clinic logo (null when none). Older backends leave it out. */
  logo?: ClinicLogo | null
  id: string; name: string; type: string; phoneNumber: string; emailAddress: string
  latitude: number; longitude: number; address: string; district: string; state: string
  country: string; about: string; alternatePhoneNumber: string; websiteUrl: string
  profilePicture: string; isVerified: boolean; createdAt: string; updatedAt: string
  specialties: Speciality[]; medicalSystem: MedicalSystem
  isOpen24Hours?: boolean
}
export interface CreateClinicResponse { success: boolean; data: ClinicData }

// Leave Management
export type LeaveStatus = 'Pending' | 'Approved' | 'Rejected' | 'Cancelled'
export type LeaveSession = 'morning' | 'afternoon'

export interface LeaveDoctor {
  id: string
  name: string
  profilePicture: string
  specialty: string | null
}

export interface Leave {
  id: string
  doctor: LeaveDoctor
  appliedDate: string
  startDate: string
  endDate: string
  duration: string
  isHalfDay: boolean
  session: LeaveSession | null
  reason: string
  status: LeaveStatus
  rejectionReason: string | null
  creatorRole: string          // 'doctor' | 'medical-center-manager' | 'staff-member'
  createdAt: string
  updatedAt: string
}

export interface LeavesResponse {
  success: boolean
  data: Leave[]
  pagination: Pagination
}

export interface LeaveResponse {
  success: boolean
  message: string
  data: Leave
}

export interface LeaveStatusUpdateResponse {
  success: boolean
  message: string
  data: {
    id: string
    status: LeaveStatus
    updatedAt: string
  }
}

export interface ApplyLeaveRequest {
  doctorId?: string          // omit when doctor is calling for themselves
  startDate: string          // YYYY-MM-DD
  endDate: string            // YYYY-MM-DD
  isHalfDay: boolean
  session: LeaveSession | null
  reason: string
}

export interface EditLeaveRequest {
  startDate: string          // YYYY-MM-DD
  endDate: string            // YYYY-MM-DD
  isHalfDay: boolean
  session: LeaveSession | null
  reason: string
}

export interface DeleteLeaveResponse {
  success: boolean
  message: string
}

export interface GetLeavesParams {
  /** Manager/staff: only this doctor's leaves in the active clinic (ignored for doctors) */
  doctorId?: string
  status?: LeaveStatus
  search?: string
  page?: number
  limit?: number
}

// ── Doctor Schedules screen (GET /ui/doctor-schedules, date overrides) ──
export type ScheduleSessionSource = 'weekly' | 'override' | 'one_off'
export type ScheduleDayStatus = 'available' | 'leave' | 'partial_leave' | 'none'

export interface ScheduleSession {
  id: string
  startTime: string            // "HH:mm:ss"
  stopTime: string
  tokenLimit: number
  bookedCount: number
  remainingTokenCount: number
  source: ScheduleSessionSource
  onLeave: boolean
  sessionStatus: 'live' | 'not_started' | 'ended' | null   // only for today
}

export interface ScheduleDayLeave {
  id: string
  isHalfDay: boolean
  session: LeaveSession | null
  status: 'Approved' | 'Pending'
}

export interface ScheduleDay {
  date: string                 // "YYYY-MM-DD"
  dayOfWeek: string            // "Wednesday"
  status: ScheduleDayStatus
  leave: ScheduleDayLeave | null
  sessions: ScheduleSession[]
}

export interface WeeklyScheduleItem {
  id: string
  dayOfWeek: string            // "wednesday"
  startTime: string
  stopTime: string
  tokenLimit: number
}

export interface ScheduleDoctor {
  id: string
  name: string
  profilePicture: string | null
  specialty: { id: string; name: string } | null
  weeklySchedule: WeeklyScheduleItem[]
  days: ScheduleDay[]
}

export interface DoctorSchedulesResponse {
  success: boolean
  data: { startDate: string; endDate: string; doctors: ScheduleDoctor[] }
}

export interface DateScheduleRequest {
  toAdd: { startTime: string; stopTime: string; tokenLimit: number }[]
  toUpdate: { id: string; startTime: string; stopTime: string; tokenLimit: number }[]
  toRemove: string[]
  force: boolean
}

export interface DateScheduleResponse { success: boolean; message?: string; data: ScheduleDay }

// Revenue (backend 2026-12). Net = collected − refunded is the headline everywhere. Money counts on
// the IST day it moved (paidAt / refundedAt), not the appointment date. Only roles in the clinic's
// paymentRoles get it; doctor logins see only their own tokens.
export interface RevenueMoney { net: number; collected: number; refunded: number; paidCount: number }
export interface DashboardRevenue {
  thisMonth: RevenueMoney & {
    startDate: string; endDate: string
    previousNet: number; previousStartDate: string; previousEndDate: string
    /** null when the previous amount is 0 */
    growthPercentage: number | null
    /** e.g. "vs 1–10 Nov" */
    compareLabel: string
  }
  selectedMonth: RevenueMoney & { month: string; label: string; daily: (RevenueMoney & { date: string })[] }
  /** Last 12 months, oldest first */
  months: (RevenueMoney & { month: string; label: string })[]
  /** YYYY-MM, newest first */
  availableMonths: string[]
}

export type RevenueGroupBy = 'day' | 'week' | 'month'
export interface RevenueTotals extends RevenueMoney {
  avgPerVisit: number | null
  refundedCount: number
  carriedUsed: number
  keptAmount: number; keptCount: number
  /** Tokens moved to another day or doctor (not in keptAmount / keptCount) */
  movedCount?: number
  pendingCount: number; pendingEstimate: number
}
export interface RevenueAnalytics {
  range: { startDate: string; endDate: string; days: number; groupBy: RevenueGroupBy; label: string }
  previousRange: { startDate: string; endDate: string; label: string }
  totals: RevenueTotals & { openCreditTotal: number }
  previous: RevenueTotals
  /** % change per totals field; null when the previous value is 0 */
  growth: Partial<Record<keyof RevenueTotals, number | null>>
  series: (RevenueMoney & { period: string; label: string })[]
  byMethod: { method: PaymentMethod; collected: number; refunded: number; net: number; count: number }[]
  byDoctor: (RevenueMoney & { id: string; name: string | null; avgPerVisit: number | null; pendingCount: number; pendingEstimate: number })[]
  byCollector: {
    id: string | null; name: string | null; role: StaffRole | null
    collected: number; cash: number; upi: number; card: number
    paymentCount: number; refunded: number
    refundedByMethod: Record<PaymentMethod, number>
    /** Cash taken − cash refunded by this person */
    cashInHand: number
  }[]
  /** Mon first; days = how many of that weekday the range has */
  byWeekday: (RevenueMoney & { weekday: number; name: string; days: number })[]
}
export interface RevenueAnalyticsResponse { success: boolean; data: RevenueAnalytics }

// ---------- Unconfirmed bookings ("call me on the day") ----------
// Separate from appointments: no token number, not in the token limit, queue or estimates
// until confirmed. Feature switch: booking.unconfirmed (opt-in).
export type UnconfirmedStatus = 'open' | 'confirmed' | 'cancelled' | 'expired'
export type UnconfirmedCallResult = 'no_answer' | 'will_call_back' | 'not_coming'
export type UnconfirmedCancelReason = 'not_coming' | 'booked_elsewhere' | 'wrong_entry' | 'other'

export interface UnconfirmedBooking {
  id: string
  status: UnconfirmedStatus
  appointmentDate: string            // YYYY-MM-DD
  note: string | null
  callAttempts: number
  lastCallResult: UnconfirmedCallResult | null
  lastCalledAt: string | null
  patient: { id: string; name: string; phoneNumber: string; gender: string | null; dateOfBirth: string | null; referenceId?: string }
  doctor: { id: string; name: string }
  /** The session as it runs that day (one-day time changes applied) */
  schedule: { id: string; startTime: string; stopTime: string }
  appointment: { id: string; tokenNumber: number; tokenStatus: string } | null
  creator: { id: string; name: string } | null
  createdRole: string
  createdAt: string
  confirmedAt: string | null
  cancelledAt: string | null
  cancelReason: UnconfirmedCancelReason | null
  cancelNote: string | null
  expiredAt: string | null
  /** Still open, but the doctor is on leave or the session was removed that day */
  sessionUnavailable: boolean
  reason: 'leave' | 'session_removed' | null
}

export interface UnconfirmedSummaryRow {
  doctorScheduleId: string
  doctorId: string
  open: number
  confirmed: number
  cancelled: number
  expired: number
}

export interface ConfirmUnconfirmedResponse {
  success: boolean
  data: { unconfirmedBooking: UnconfirmedBooking; appointment: CreatedAppointment }
}

/** The extra object on an unconfirmed row of GET /appointments/medical-center?type=… */
export interface UnconfirmedRowInfo {
  status: UnconfirmedStatus
  note: string | null
  callAttempts: number
  lastCallResult: UnconfirmedCallResult | null
  lastCalledAt: string | null
  sessionUnavailable: boolean
  reason: 'leave' | 'session_removed' | null
  /** Free tokens left in that session that day. Open bookings only */
  freeTokens: number | null
  appointment: { id: string; tokenNumber: number } | null
  confirmedAt: string | null
  cancelReason: UnconfirmedCancelReason | null
  cancelNote: string | null
  expiredAt: string | null
}
