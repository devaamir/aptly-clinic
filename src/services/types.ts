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
export type PaymentStatus = 'unpaid' | 'paid'
export type PaymentMethod = 'cash' | 'upi' | 'card'
export type StaffRole = 'medical-center-manager' | 'staff-member' | 'doctor'
export interface PaymentInfo {
  paymentStatus?: PaymentStatus
  paymentAmount?: number | null   // null when unpaid, or when the doctor has no fee set
  paidAt?: string | null          // ISO, UTC
  paidBy?: { id: string; name: string; role: StaffRole } | null
  paymentMethod?: PaymentMethod | null  // null when unpaid
  paymentNote?: string | null           // optional, max 200 chars
  // Last edit of method/note on a token that was already paid; null until then. paidAt/paidBy never change on an edit.
  paymentEditedAt?: string | null
  paymentEditedBy?: { id: string; name: string; role: StaffRole } | null
}
// cashCollected is the total of all methods (name kept from the cash-only first version)
export interface PaymentSummary {
  cashCollected: number; paidCount: number; unpaidCount: number
  byMethod?: Record<PaymentMethod, number>
}
export interface PaymentSettings { paymentRoles: StaffRole[] }

export interface Appointment extends PaymentInfo {
  id: string; referenceId: string; tokenNumber: number; appointmentDate: string
  tokenStatus: string; creatorRole: string; cancellerRole: string; createdAt: string; updatedAt: string
  doctor: AppointmentDoctor; patient: AppointmentPatient
  creator: AppointmentUser; canceller: AppointmentUser
  schedule: AppointmentSchedule
}
export interface Pagination {
  totalItems: number; totalPages: number; currentPage: number; limit: number; hasNextPage: boolean
}
export interface AppointmentsResponse { success: boolean; data: Appointment[]; pagination: Pagination }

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
}
export interface PatientsResponse { success: boolean; data: Patient[] }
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
}
export interface CreatedAppointment extends PaymentInfo {
  id: string; referenceId: string; tokenNumber: number; appointmentDate: string
  tokenStatus: string; creatorRole: string; cancellerRole: string; createdAt: string; updatedAt: string
  doctor: AppointmentDoctor; patient: AppointmentPatient
  creator: AppointmentUser; canceller: AppointmentUser
  schedule: AppointmentSchedule & { deletedAt: null | string }
  medicalCenter: UserMedicalCenter & { isVerified: boolean; deletedAt: null | string }
}
export interface CreateAppointmentResponse { success: boolean; data: CreatedAppointment }

// Doctors
export interface DoctorsResponse { success: boolean; data: AppointmentDoctor[] }
export interface DoctorMedicalCenter extends UserMedicalCenter {
  isVerified: boolean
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
export interface CreateDoctorResponse { success: boolean; data: AppointmentDoctor }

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
export interface QueueAppointment extends PaymentInfo {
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
  id: string; name: string; type: string; phoneNumber: string; emailAddress: string
  latitude: number; longitude: number; address: string; district: string; state: string
  country: string; about: string; alternatePhoneNumber: string; websiteUrl: string
  profilePicture: string; isVerified: boolean; createdAt: string; updatedAt: string
  specialties: Speciality[]; medicalSystem: MedicalSystem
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
