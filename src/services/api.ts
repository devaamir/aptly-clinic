import axios from "axios";
import type {
  LoginResponse,
  RegisterResponse,
  AppointmentsResponse,
  ContextsResponse,
  SwitchContextResponse,
  DoctorScheduleResponse,
  DoctorsResponse,
  GetDoctorResponse,
  SpecialtiesResponse,
  MedicalSystemsResponse,
  QualificationsResponse,
  CreateDoctorResponse,
  PatientsResponse,
  QueueSSEData,
  DoctorsListResponse,
  PatientSearchResponse,
  CreateAppointmentRequest,
  CreateAppointmentResponse,
} from "./types";

export type {
  LoginResponse,
  RegisterResponse,
  AppointmentsResponse,
  ContextsResponse,
  SwitchContextResponse,
  DoctorScheduleResponse,
  DoctorsResponse,
  GetDoctorResponse,
  SpecialtiesResponse,
  MedicalSystemsResponse,
  QualificationsResponse,
  CreateDoctorResponse,
  PatientsResponse,
  QueueSSEData,
  DoctorsListResponse,
  PatientSearchResponse,
  CreateAppointmentRequest,
  CreateAppointmentResponse,
};
export * from "./types";

const baseURL = import.meta.env.VITE_LIVE_BASE_URL;

const client = axios.create({
  baseURL: baseURL ?? "",
  headers: { "Content-Type": "application/json" },
});

client.interceptors.request.use((config) => {
  const token = localStorage.getItem("accessToken");
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

client.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    // Don't try to refresh or redirect for auth endpoints themselves
    const isAuthEndpoint =
      original?.url?.includes("/auth/login") ||
      original?.url?.includes("/auth/refresh-token");
    if (error.response?.status === 401 && !original._retry && !isAuthEndpoint) {
      original._retry = true;
      try {
        const refreshToken = localStorage.getItem("refreshToken");
        const { data } = await axios.post(`${baseURL}/auth/refresh-token`, {
          refreshToken,
        });
        localStorage.setItem("accessToken", data.data.accessToken);
        localStorage.setItem("refreshToken", data.data.refreshToken);
        original.headers.Authorization = `Bearer ${data.data.accessToken}`;
        return client(original);
      } catch {
        localStorage.removeItem("accessToken");
        localStorage.removeItem("refreshToken");
        localStorage.removeItem("pendingClinicSetup");
        const publicPaths = ["/set-password", "/register", "/delete-account"];
        if (!publicPaths.includes(window.location.pathname)) {
          window.location.href = "/";
        }
      }
    }
    return Promise.reject(error);
  }
);

export const api = {
  get: <T>(endpoint: string) => client.get<T>(endpoint).then((r) => r.data),
  post: <T>(endpoint: string, body: unknown) =>
    client.post<T>(endpoint, body).then((r) => r.data),
  put: <T>(endpoint: string, body: unknown) =>
    client.put<T>(endpoint, body).then((r) => r.data),
  patch: <T>(endpoint: string, body: unknown) =>
    client.patch<T>(endpoint, body).then((r) => r.data),
  delete: <T>(endpoint: string) =>
    client.delete<T>(endpoint).then((r) => r.data),
};

export const login = (emailAddress: string, password: string) =>
  api.post<LoginResponse>("/auth/login", { emailAddress, password });

export const register = (
  emailAddress: string,
  role: "doctor" | "medical-center-manager"
) => api.post<RegisterResponse>("/auth/register", { emailAddress, role });

// Filters run on the server, so pagination counts match what's shown. Dates are YYYY-MM-DD.
export const getAppointments = (
  page = 1,
  limit = 20,
  filters: {
    paymentStatus?: import("./types").PaymentStatus;
    refundPending?: boolean;
    openCredit?: boolean;
    moved?: boolean; // true = only tokens moved out
    startDate?: string;
    endDate?: string;
    search?: string; // 2–100 characters; leave out otherwise (1 character → 400)
    // Unconfirmed bookings: only send when useFeature('booking.unconfirmed') is true
    type?: "all" | "unconfirmed";
    unconfirmedStatus?: import("./types").UnconfirmedStatus[];
  } = {}
) => {
  const q = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (filters.paymentStatus) q.set("paymentStatus", filters.paymentStatus);
  if (filters.refundPending) q.set("refundPending", "true");
  if (filters.openCredit) q.set("openCredit", "true");
  if (filters.moved !== undefined) q.set("moved", String(filters.moved));
  if (filters.startDate) q.set("startDate", filters.startDate);
  if (filters.endDate) q.set("endDate", filters.endDate);
  if (filters.search) q.set("search", filters.search);
  if (filters.type) q.set("type", filters.type);
  if (filters.type && filters.unconfirmedStatus?.length) q.set("unconfirmedStatus", filters.unconfirmedStatus.join(","));
  return api.get<AppointmentsResponse>(`/appointments/medical-center?${q}`);
};

// Payment tracking (Phase 1). paymentMethod is required when marking paid. Sending a different
// method or note for a token that's already paid updates only those two fields; unpaid clears everything.
export type UpdatePaymentBody =
  | { paymentStatus: "paid"; paymentMethod: import("./types").PaymentMethod; paymentNote?: string | null }
  | { paymentStatus: "unpaid" }   // mistakes only; refused on a refunded token
  | { paymentStatus: "refunded"; refundMethod?: import("./types").PaymentMethod; refundNote?: string | null }
  | { paymentStatus: "paid"; undoRefund: true }
  // Use a carried credit; paymentMethod is for the extra when the fee is higher than the credit
  | { paymentStatus: "paid"; useCreditFrom: string; paymentMethod?: import("./types").PaymentMethod; paymentNote?: string | null }
  // paid + cancelled only. carry: reason optional; other: reason required
  | { keep: true; keepType: import("./types").KeepType; keptReason?: string };

export const getPaymentCredits = (patientId: string) =>
  api.get<{ success: boolean; data: { totalRemaining: number; credits: import("./types").PaymentCredit[] } }>(
    `/patients/${patientId}/payment-credits`
  );

export const updateAppointmentPayment = (appointmentId: string, body: UpdatePaymentBody) =>
  api.patch<{ success: boolean; data: import("./types").PaymentInfo }>(
    `/appointments/${appointmentId}/payment`,
    body
  );

// Which roles can mark payments. GET for everyone, PUT is manager-only.
export const getPaymentSettings = () =>
  api.get<{ success: boolean; data: import("./types").PaymentSettings }>(
    "/clinics/me/payment-settings"
  );

// Consultation fee edit for one appointment (switch payments.editFee). Always 200; canEditFee is for the signed-in user.
export const getFeeEditSettings = () =>
  api.get<{ success: boolean; data: import("./types").FeeEditSettings }>("/clinics/me/fee-edit-settings");
/** Manager only. Replaces the whole list. 400 INVALID_EDITOR comes with invalidUserIds */
export const updateFeeEditSettings = (editorUserIds: string[]) =>
  api.put<{ success: boolean; data: import("./types").FeeEditSettings }>("/clinics/me/fee-edit-settings", { editorUserIds });
/** Manager only: the staff and doctors who can be picked */
export const getFeeEditPeople = () =>
  api.get<{ success: boolean; data: import("./types").FeeEditPerson[] }>("/clinics/me/fee-edit-settings/people");
/** Unpaid, not cancelled, not a follow-up (400 FOLLOW_UP_FEE: use updateFollowUpFee). Returns id + payment + fee fields */
export const updateAppointmentFee = (appointmentId: string, fee: number, reason?: string) =>
  api.patch<{ success: boolean; data: import("./types").PaymentInfo & { id: string } }>(
    `/appointments/${appointmentId}/fee`, { fee, ...(reason ? { reason } : {}) }
  );

// Clinic photo gallery (feature "clinicPhotos"). Upload/delete/reorder are manager-only.
// Errors: { success: false, code, message } with code PHOTO_LIMIT, INVALID_FILE_TYPE,
// FILE_TOO_LARGE, INVALID_ORDER, FEATURE_DISABLED or NOT_FOUND.
export const getClinicImages = () =>
  api.get<{ success: boolean; data: import("./types").ClinicImage[] }>("/clinics/me/images");

/** One file per request; onProgress gets 0–100. */
export const uploadClinicImage = (file: File | Blob, fileName: string, onProgress?: (pct: number) => void) => {
  const fd = new FormData();
  fd.append("image", file, fileName);
  return client
    .post<{ success: boolean; data: import("./types").ClinicImage }>("/clinics/me/images", fd, {
      headers: { "Content-Type": "multipart/form-data" },
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
      },
    })
    .then((r) => r.data);
};

export const deleteClinicImage = (imageId: string) =>
  api.delete<{ success: boolean }>(`/clinics/me/images/${imageId}`);

/** Send every id, in the new order. The first becomes the cover. */
export const reorderClinicImages = (ids: string[]) =>
  api.patch<{ success: boolean; data?: import("./types").ClinicImage[] }>("/clinics/me/images/order", { ids });

// Clinic logo (feature "clinicLogo"). Upload/delete are manager-only; staff can read.
// Errors: { success: false, code, message } with code NO_FILE, INVALID_FILE_TYPE, FILE_TOO_LARGE,
// IMAGE_TOO_SMALL, INVALID_IMAGE, UPLOAD_FAILED or FEATURE_DISABLED. The message is shown as is.
export const getClinicLogo = () =>
  api.get<{ success: boolean; data: import("./types").ClinicLogo | null }>("/clinics/me/logo");

/** Replaces the current logo. onProgress gets 0–100. */
export const uploadClinicLogo = (file: File | Blob, fileName: string, onProgress?: (pct: number) => void) => {
  const fd = new FormData();
  fd.append("logo", file, fileName);
  return client
    .put<{ success: boolean; data: import("./types").ClinicLogo }>("/clinics/me/logo", fd, {
      headers: { "Content-Type": "multipart/form-data" },
      onUploadProgress: (e) => {
        if (onProgress && e.total) onProgress(Math.round((e.loaded / e.total) * 100));
      },
    })
    .then((r) => r.data);
};

/** Always succeeds, even when there's no logo. */
export const deleteClinicLogo = () => api.delete<{ success: boolean }>("/clinics/me/logo");

// Per-clinic feature switches (docs/clinic-features-backend-spec.md). Missing keys = on.
export const getClinicFeatures = () =>
  api.get<{ success: boolean; data: { features: Record<string, boolean>; updatedAt: string | null } }>(
    "/clinics/me/features"
  );

export const createAppointment = (body: CreateAppointmentRequest) =>
  api.post<CreateAppointmentResponse>("/appointments", body);

// ---------- Follow-ups ----------
export const getFollowUpSettings = () =>
  api.get<{ success: boolean; data: import("./types").FollowUpSettings }>("/clinics/me/follow-up-settings");
/** Manager only. doctors is merged; { [id]: null } removes that doctor's rule */
export const updateFollowUpSettings = (body: {
  default?: import("./types").FollowUpRule;
  doctors?: Record<string, import("./types").FollowUpRule | null>;
}) => api.put<{ success: boolean; data: import("./types").FollowUpSettings }>("/clinics/me/follow-up-settings", body);
/** 400 when the source token isn't done or ongoing */
export const getFollowUpQuote = (appointmentId: string, date: string, doctorId?: string) => {
  const q = new URLSearchParams({ date });
  if (doctorId) q.set("doctorId", doctorId);
  return api.get<{ success: boolean; data: import("./types").FollowUpQuote }>(`/appointments/${appointmentId}/follow-up-quote?${q}`);
};
/** Same response and booking errors as createAppointment. fee only when canEditFee (403 FEE_EDIT_NOT_ALLOWED otherwise) */
export const createFollowUp = (appointmentId: string, body: import("./types").CreateFollowUpRequest) =>
  api.post<CreateAppointmentResponse>(`/appointments/${appointmentId}/follow-up`, body);
/** Move a waiting / skipped token to another date, session or doctor (clinic users only) */
export const rescheduleAppointment = (appointmentId: string, body: import("./types").RescheduleRequest) =>
  api.post<{ success: boolean; data: import("./types").RescheduleResult }>(`/appointments/${appointmentId}/reschedule`, body);
/** canEditFee only (403 FEE_EDIT_NOT_ALLOWED), unpaid tokens only */
export const updateFollowUpFee = (appointmentId: string, fee: number, reason?: string) =>
  api.patch<{ success: boolean; data: import("./types").PaymentInfo }>(`/appointments/${appointmentId}/follow-up-fee`, { fee, ...(reason ? { reason } : {}) });

export const getContexts = () => api.get<ContextsResponse>("/auth/contexts");

export const switchContext = (role: string, medicalCenterId: string) =>
  api.post<SwitchContextResponse>("/auth/switch-context", {
    role,
    medicalCenterId,
    refreshToken: localStorage.getItem("refreshToken"),
  });

export const getPatients = () => api.get<PatientsResponse>("/patients");

// One patient's tokens at the active clinic. summary is the same for every filter / doctor / page.
export const getPatientAppointments = (
  patientId: string,
  { filter = "all", doctorId, page = 1, limit = 20 }: {
    filter?: import("./types").PatientHistoryFilter; doctorId?: string; page?: number; limit?: number
  } = {}
) => {
  const q = new URLSearchParams({ filter, page: String(page), limit: String(limit) });
  if (doctorId) q.set("doctorId", doctorId);
  return api.get<import("./types").PatientHistoryResponse>(`/patients/${patientId}/appointments?${q}`);
};

export const searchPatients = (phoneNumber: string) =>
  api.get<PatientSearchResponse>(
    `/patients?phoneNumber=${encodeURIComponent(phoneNumber)}`
  );

// OP sheet print settings, one set per clinic (the clinic in the token).
// GET returns data: null when the clinic has never saved any. PUT is manager-only and replaces everything.
export const getPrintSettings = () =>
  api.get<{ success: boolean; data: import("../utils/prescriptionPrint").PrintSettings | null }>(
    "/clinics/me/print-settings"
  );

export const updatePrintSettings = (body: import("../utils/prescriptionPrint").PrintSettings) =>
  api.put<{ success: boolean; data: import("../utils/prescriptionPrint").PrintSettings }>(
    "/clinics/me/print-settings",
    body
  );

export const createPatient = (body: import("./types").CreatePatientRequest) =>
  api.post<import("./types").CreatePatientResponse>("/patients", body);

export const updatePatient = (patientId: string, body: import("./types").UpdatePatientRequest) =>
  api.patch<import("./types").UpdatePatientResponse>(`/patients/${encodeURIComponent(patientId)}`, body);

export const getDoctors = (medicalCenterId?: string) =>
  api.get<DoctorsResponse>(
    `/doctors/medical-center${
      medicalCenterId ? `?medicalCenterId=${medicalCenterId}` : ""
    }`
  );

export const getDoctorsList = (
  params: { search?: string; page?: number; limit?: number } = {}
) => {
  const query = new URLSearchParams();
  if (params.search) query.set("search", params.search);
  if (params.page != null) query.set("page", String(params.page));
  if (params.limit != null) query.set("limit", String(params.limit));
  const qs = query.toString();
  return api.get<DoctorsListResponse>(`/doctors${qs ? `?${qs}` : ""}`);
};

export const getDoctor = (id: string) =>
  api.get<GetDoctorResponse>(`/doctors/${id}`);

export const getSpecialties = () =>
  api.get<SpecialtiesResponse>("/metadata/specialties");

export const getMedicalSystems = () =>
  api.get<MedicalSystemsResponse>("/metadata/medical-systems");

export const getQualifications = () =>
  api.get<QualificationsResponse>("/metadata/qualifications");

export const createDoctor = (
  body: import("./types").CreateDoctorRequest | FormData
) =>
  body instanceof FormData
    ? client
        .post<CreateDoctorResponse>("/doctors", body, {
          headers: { "Content-Type": "multipart/form-data" },
        })
        .then((r) => r.data)
    : api.post<CreateDoctorResponse>("/doctors", body);

export const updateDoctor = (
  doctorId: string,
  body: import("./types").UpdateDoctorRequest | FormData
) =>
  body instanceof FormData
    ? client
        .patch<CreateDoctorResponse>(`/doctors/${doctorId}`, body, {
          headers: { "Content-Type": "multipart/form-data" },
        })
        .then((r) => r.data)
    : api.patch<CreateDoctorResponse>(`/doctors/${doctorId}`, body);

export const deleteDoctor = (doctorId: string, medicalCenterId: string) =>
  client
    .delete<{ success: boolean }>(`/doctors/${doctorId}/medical-center`, {
      data: {},
    })
    .then((r) => r.data);

// Disable / enable a doctor in the active clinic (manager only, feature 'doctors.disable')
export const getDoctorDisablePreview = (doctorId: string) =>
  api.get<{ success: boolean; data: import("./types").DoctorDisablePreview }>(
    `/doctors/${doctorId}/medical-center/disable-preview`
  );

export const setDoctorClinicStatus = (
  doctorId: string,
  body: { status: import("./types").DoctorClinicStatus; reason?: string }
) =>
  api.patch<{ success: boolean; data: import("./types").DoctorStatusResult }>(
    `/doctors/${doctorId}/medical-center/status`,
    body
  );

export const getDoctorStatusHistory = (doctorId: string) =>
  api.get<{ success: boolean; data: import("./types").DoctorStatusLog[] }>(
    `/doctors/${doctorId}/medical-center/status-history`
  );

export const updateDoctorSchedule = (
  doctorId: string,
  body: import("./types").UpdateScheduleRequest
) =>
  api.post<import("./types").UpdateScheduleResponse>(
    `/doctors/${doctorId}/schedule`,
    body
  );

// Leave Management
export const getLeaves = (params: import("./types").GetLeavesParams = {}) => {
  const query = new URLSearchParams();
  if (params.doctorId) query.set("doctorId", params.doctorId);
  if (params.status) query.set("status", params.status);
  if (params.search) query.set("search", params.search);
  if (params.page != null) query.set("page", String(params.page));
  if (params.limit != null) query.set("limit", String(params.limit));
  const qs = query.toString();
  return api.get<import("./types").LeavesResponse>(
    `/leaves${qs ? `?${qs}` : ""}`
  );
};

export const applyLeave = (body: import("./types").ApplyLeaveRequest) =>
  api.post<import("./types").LeaveResponse>("/leaves", body);

export const editLeave = (leaveId: string, body: import("./types").EditLeaveRequest) =>
  api.put<import("./types").LeaveResponse>(`/leaves/${leaveId}`, body);

export const deleteLeave = (leaveId: string) =>
  api.delete<import("./types").DeleteLeaveResponse>(`/leaves/${leaveId}`);

export const cancelLeave = (leaveId: string) =>
  api.patch<import("./types").LeaveStatusUpdateResponse>(
    `/leaves/${leaveId}/cancel`,
    {}
  );

export const approveLeave = (leaveId: string) =>
  api.patch<import("./types").LeaveStatusUpdateResponse>(
    `/leaves/${leaveId}/approve`,
    {}
  );

export const rejectLeave = (leaveId: string, rejectionReason?: string) =>
  api.patch<import("./types").LeaveStatusUpdateResponse>(
    `/leaves/${leaveId}/reject`,
    rejectionReason ? { rejectionReason } : {}
  );

// SSE
import { EventSourcePolyfill } from "event-source-polyfill";

export const createSSE = (
  endpoint: string,
  onMessage: (data: unknown) => void,
  onError?: (e: Event) => void
): EventSource => {
  const token = localStorage.getItem("accessToken");
  const base = (baseURL ?? "").replace(/\/$/, "");
  const path = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
  const url = `${base}${path}`;
  const es = new EventSourcePolyfill(url, {
    headers: { Authorization: `Bearer ${token}` },
  }) as unknown as EventSource;
  es.onmessage = (e) => {
    try {
      onMessage(JSON.parse(e.data));
    } catch {
      onMessage(e.data);
    }
  };
  if (onError) es.onerror = onError;
  return es;
};

export const getDoctorSchedule = (
  doctorId: string,
  date: string,
  medicalCenterId: string
) =>
  api.get<DoctorScheduleResponse>(
    `/doctors/${doctorId}/schedule?date=${date}&medicalCenterId=${medicalCenterId}`
  );

export const subscribeQueue = (
  doctorScheduleId: string,
  onData: (data: QueueSSEData) => void,
  onError?: (e: Event) => void
): EventSource =>
  createSSE(
    `/appointments/queue?doctorScheduleId=${doctorScheduleId}`,
    onData as (d: unknown) => void,
    onError
  );

// Cancel extras: cancel and settle the money in one transaction. On a 400 nothing changes.
export interface CancelOptions {
  cancelReason?: import("./types").CancelReason;
  paymentAction?: "refund" | "keep";
  paymentActionNote?: string;   // keep (other): required reason; keep (carry) / refund: optional
  keepType?: import("./types").KeepType;   // required with keep
  refundMethod?: import("./types").PaymentMethod;
}
export interface StatusUpdateResult {
  tokenStatus: string;
  cancelReason?: import("./types").CancelReason | null;
  paymentActionApplied?: boolean;
  payment?: import("./types").PaymentInfo;
}

export const updateAppointmentStatus = (
  appointmentId: string,
  tokenStatus: "pending" | "done" | "cancelled" | "skipped" | "ongoing",
  cancel?: CancelOptions
) =>
  api.patch<{ success: boolean; data?: StatusUpdateResult }>(`/appointments/${appointmentId}/status`, {
    tokenStatus,
    ...(tokenStatus === "cancelled" ? cancel : {}),
  });

export const pauseSchedule = (
  scheduleId: string,
  body: { date: string; startTime: string; stopTime: string }
) =>
  api.post<import("./types").PauseScheduleResponse>(
    `/doctors/schedules/${scheduleId}/pause`,
    body
  );

export const cancelSchedulePause = (pauseId: string) =>
  api.patch<import("./types").PauseScheduleResponse>(
    `/doctors/schedules/pauses/${pauseId}/cancel`,
    {}
  );

// Queue Session Management
export const openQueueSession = (doctorScheduleId: string) =>
  client
    .post<import("./types").OpenSessionResponse>(
      `/doctors/schedules/${doctorScheduleId}/session`,
      {}
    )
    .then((r) => r.data);

export const closeQueueSession = (doctorScheduleId: string) =>
  client
    .patch<import("./types").CloseSessionResponse>(
      `/doctors/schedules/${doctorScheduleId}/session`,
      {}
    )
    .then((r) => r.data);

export const setPassword = (token: string, password: string) =>
  api.post<{ success: boolean }>("/auth/set-password", { token, password });

export const createClinic = (body: FormData) =>
  client
    .post<import("./types").CreateClinicResponse>("/clinics", body, {
      headers: { "Content-Type": "multipart/form-data" },
    })
    .then((r) => r.data);

// ─── Subscription ─────────────────────────────────────────────────────────────

export const createSubscriptionCheckout = (plan: "monthly" | "annually") =>
  api.post<{ success: boolean; data: { checkoutUrl: string } }>(
    "/subscriptions/checkout",
    { plan }
  );

export const getSubscriptionStatus = () =>
  api.get<{
    success: boolean;
    data: { trialExpiresAt: string; subscriptionStatus: string };
  }>("/subscriptions/status");

export interface DashboardData {
  todayAppointmentCounts: { confirmedCount: number; cancelledCount: number; movedCount?: number };
  monthlyAppointments: {
    currentCount: number;
    previousCount: number;
    growthPercentage: number;
  };
  patients: {
    currentCount: number;
    previousCount: number;
    growthPercentage: number;
  };
  yearlyAppointments: {
    month: string;
    confirmedCount: number;
    cancelledCount: number;
    movedCount?: number; // not in cancelledCount
  }[];
  todayDoctors: {
    id: string;
    name: string;
    profilePicture: string | null;
    isOnLeave: boolean;
    specialties: { id: string; name: string }[];
    schedules: {
      id: string;
      dayOfWeek: string;
      startTime: string;
      stopTime: string;
      tokenLimit: number;
      isLive: boolean;
      sessionStatus?: import("./types").SessionStatus;
    }[];
  }[];
  todayAppointments: {
    id: string;
    patient: { id: string; name: string };
    doctor: { id: string; name: string };
  }[];
  /** Missing for roles not in the clinic's paymentRoles */
  revenue?: import("./types").DashboardRevenue;
}

// Doctor Schedules screen
export const getDoctorSchedules = (params: {
  startDate: string
  endDate: string
  medicalCenterId?: string
  specialtyId?: string
  doctorId?: string
  search?: string
}) => {
  const query = new URLSearchParams()
  Object.entries(params).forEach(([k, v]) => { if (v) query.set(k, v) })
  return api.get<import("./types").DoctorSchedulesResponse>(`/ui/doctor-schedules?${query.toString()}`)
}

// Change sessions for one date only
export const updateDoctorScheduleForDate = (
  doctorId: string,
  date: string,
  body: import("./types").DateScheduleRequest
) =>
  api.put<import("./types").DateScheduleResponse>(`/doctors/${doctorId}/schedule/date/${date}`, body)

// Reset one date back to the regular weekly schedule
export const resetDoctorScheduleForDate = (doctorId: string, date: string, force = false) =>
  api.delete<import("./types").DateScheduleResponse>(
    `/doctors/${doctorId}/schedule/date/${date}${force ? "?force=true" : ""}`
  )

// revenueMonth (YYYY-MM) only changes revenue.selectedMonth; a future month is a 400
export const getDashboard = (medicalCenterId: string, revenueMonth?: string) =>
  api.get<{ success: boolean; data: DashboardData }>(
    `/ui/dashboard?medicalCenterId=${medicalCenterId}${revenueMonth ? `&revenueMonth=${revenueMonth}` : ""}`
  );

// Revenue analytics for the active clinic. Defaults: 1st of this month → today. Max 366 days; 403 without payment access.
export const getRevenueAnalytics = (params: {
  startDate?: string; endDate?: string; groupBy?: import("./types").RevenueGroupBy; doctorId?: string
} = {}) => {
  const q = new URLSearchParams();
  Object.entries(params).forEach(([k, v]) => { if (v) q.set(k, v) });
  return api.get<import("./types").RevenueAnalyticsResponse>(`/analytics/revenue?${q}`);
};

export const updateClinic = (body: FormData) =>
  client
    .patch<{ success: boolean; data: import("./types").ClinicData }>(
      "/clinics/me",
      body,
      {
        headers: { "Content-Type": "multipart/form-data" },
      }
    )
    .then((r) => r.data);

// ─── Unconfirmed bookings ("call me on the day") ─────────────────────────────
// Only call these when useFeature('booking.unconfirmed') is true; otherwise every one is a 403.

type UB = import("./types").UnconfirmedBooking;

export const createUnconfirmedBooking = (body: {
  patientId: string; doctorScheduleId: string; appointmentDate: string; note?: string
}) => api.post<{ success: boolean; data: UB }>("/unconfirmed-bookings", body);

export const getUnconfirmedBookings = (params: {
  date: string; doctorScheduleId?: string; doctorId?: string; status?: import("./types").UnconfirmedStatus[]
}) => {
  const q = new URLSearchParams({ date: params.date });
  if (params.doctorScheduleId) q.set("doctorScheduleId", params.doctorScheduleId);
  if (params.doctorId) q.set("doctorId", params.doctorId);
  if (params.status?.length) q.set("status", params.status.join(","));
  return api.get<{ success: boolean; data: UB[] }>(`/unconfirmed-bookings?${q}`);
};

/** One row per session that has any; a missing session means 0 */
export const getUnconfirmedSummary = (date: string) =>
  api.get<{ success: boolean; data: import("./types").UnconfirmedSummaryRow[] }>(
    `/unconfirmed-bookings/summary?date=${date}`
  );

/** Creates a real token exactly like POST /appointments. SESSION_FULL when there's no free token */
export const confirmUnconfirmedBooking = (id: string, note?: string) =>
  api.post<import("./types").ConfirmUnconfirmedResponse>(
    `/unconfirmed-bookings/${id}/confirm`,
    note ? { note } : {}
  );

export const logUnconfirmedCall = (id: string, result: import("./types").UnconfirmedCallResult) =>
  api.post<{ success: boolean; data: UB }>(`/unconfirmed-bookings/${id}/calls`, { result });

export const updateUnconfirmedBooking = (id: string, body: {
  doctorScheduleId?: string; appointmentDate?: string; note?: string | null
}) => api.patch<{ success: boolean; data: UB }>(`/unconfirmed-bookings/${id}`, body);

export const cancelUnconfirmedBooking = (id: string, reason: import("./types").UnconfirmedCancelReason, note?: string) =>
  api.post<{ success: boolean; data: UB }>(`/unconfirmed-bookings/${id}/cancel`, { reason, ...(note ? { note } : {}) });
