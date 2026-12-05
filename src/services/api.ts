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
    startDate?: string;
    endDate?: string;
    search?: string; // 2–100 characters; leave out otherwise (1 character → 400)
  } = {}
) => {
  const q = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (filters.paymentStatus) q.set("paymentStatus", filters.paymentStatus);
  if (filters.startDate) q.set("startDate", filters.startDate);
  if (filters.endDate) q.set("endDate", filters.endDate);
  if (filters.search) q.set("search", filters.search);
  return api.get<AppointmentsResponse>(`/appointments/medical-center?${q}`);
};

// Payment tracking (Phase 1). paymentMethod is required when marking paid. Sending a different
// method or note for a token that's already paid updates only those two fields; unpaid clears everything.
export type UpdatePaymentBody =
  | { paymentStatus: "paid"; paymentMethod: import("./types").PaymentMethod; paymentNote?: string | null }
  | { paymentStatus: "unpaid" };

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

export const createAppointment = (body: CreateAppointmentRequest) =>
  api.post<CreateAppointmentResponse>("/appointments", body);

export const getContexts = () => api.get<ContextsResponse>("/auth/contexts");

export const switchContext = (role: string, medicalCenterId: string) =>
  api.post<SwitchContextResponse>("/auth/switch-context", {
    role,
    medicalCenterId,
    refreshToken: localStorage.getItem("refreshToken"),
  });

export const getPatients = () => api.get<PatientsResponse>("/patients");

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
      console.log(e.data);
      onMessage(JSON.parse(e.data));
    } catch {
      console.log(e.data);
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

export const updateAppointmentStatus = (
  appointmentId: string,
  tokenStatus: "pending" | "done" | "cancelled" | "skipped" | "ongoing"
) =>
  api.patch<{ success: boolean }>(`/appointments/${appointmentId}/status`, {
    tokenStatus,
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
  todayAppointmentCounts: { confirmedCount: number; cancelledCount: number };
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

export const getDashboard = (medicalCenterId: string) =>
  api.get<{ success: boolean; data: DashboardData }>(
    `/ui/dashboard?medicalCenterId=${medicalCenterId}`
  );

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
