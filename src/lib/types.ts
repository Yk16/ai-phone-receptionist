export type UserRole = "ADMIN" | "RECEPTIONIST";

export type AppointmentStatus =
  | "PENDING"
  | "CONFIRMED"
  | "CANCELLED"
  | "COMPLETED"
  | "RESCHEDULED";

export type CallChannel = "BROWSER" | "PHONE" | "WHATSAPP";

export type CallStatus =
  | "INITIATED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "FAILED"
  | "ABANDONED";

export type MessageRole = "USER" | "ASSISTANT" | "SYSTEM" | "TOOL";

export type Sentiment = "POSITIVE" | "NEUTRAL" | "NEGATIVE";

export type HandoffStatus = "PENDING" | "ASSIGNED" | "RESOLVED" | "CANCELLED";

export type HandoffPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export interface AuthUser {
  id: string;
  businessId: string;
  role: UserRole;
  email: string;
  name: string;
  isActive?: boolean;
  createdAt?: string;
  lastLoginAt?: string | null;
  business?: Pick<Business, "id" | "name" | "timezone">;
}

export interface BusinessSettings {
  id: string;
  businessId: string;
  appointmentDuration: number;
  bufferMinutes: number;
  maxAdvanceDays: number;
  greetingMessage: string | null;
  afterHoursMessage: string | null;
  voiceSettings: Record<string, unknown>;
  aiSettings: Record<string, unknown>;
  notificationSettings: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessHour {
  id: string;
  businessId: string;
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Business {
  id: string;
  name: string;
  description: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  timezone: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  settings?: BusinessSettings | null;
  businessHours?: BusinessHour[];
}

export interface Service {
  id: string;
  businessId: string;
  name: string;
  description: string | null;
  durationMinutes: number;
  priceInPaise: number | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Faq {
  id: string;
  businessId: string;
  question: string;
  answer: string;
  category: string | null;
  sortOrder: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Customer {
  id: string;
  businessId: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  appointments?: Appointment[];
  callSessions?: CallSession[];
}

export interface Appointment {
  id: string;
  businessId: string;
  customerId: string;
  serviceId: string | null;
  title: string;
  description: string | null;
  startTime: string;
  endTime: string;
  status: AppointmentStatus;
  externalCalendarEventId: string | null;
  createdAt: string;
  updatedAt: string;
  customer?: Pick<Customer, "id" | "name" | "phone"> & {
    email?: string | null;
  };
  service?: Pick<Service, "id" | "name" | "durationMinutes"> | null;
}

export interface CallSession {
  live?: boolean;
  voiceHeartbeatAt?: string | null;
  endRequestedAt?: string | null;
  endReason?: string | null;
  id: string;
  businessId: string;
  customerId: string | null;
  sessionId: string;
  channel: CallChannel;
  status: CallStatus;
  startedAt: string;
  endedAt: string | null;
  durationSeconds: number | null;
  summary: string | null;
  sentiment: Sentiment | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  updatedAt: string;
  customer?: Pick<Customer, "id" | "name" | "phone"> | null;
  messages?: ConversationMessage[];
  handoffRequests?: HandoffRequest[];
  _count?: { messages: number; handoffRequests: number };
}

export interface ConversationMessage {
  id: string;
  callSessionId: string;
  role: MessageRole;
  content: string;
  timestamp: string;
  metadata: Record<string, unknown>;
}

export interface HandoffRequest {
  id: string;
  businessId: string;
  callSessionId: string;
  customerId: string | null;
  assignedUserId: string | null;
  reason: string;
  notes: string | null;
  status: HandoffStatus;
  priority: HandoffPriority;
  resolvedAt: string | null;
  createdAt: string;
  updatedAt: string;
  customer?: Pick<Customer, "id" | "name" | "phone"> | null;
  callSession?: Pick<CallSession, "id" | "sessionId" | "status">;
  assignedUser?: Pick<AuthUser, "id" | "name" | "email"> | null;
}

export interface AvailabilitySlot {
  startTime: string;
  endTime: string;
  available: boolean;
}

export interface Availability {
  date: string;
  timezone: string;
  closed: boolean;
  durationMinutes?: number;
  bufferMinutes?: number;
  slots: AvailabilitySlot[];
}

export interface PaginationMeta {
  liveCount?: number;
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface DashboardSummary {
  totals: {
    customers: number;
    appointmentsTotal: number;
    appointmentsUpcoming: number;
    callsTotal: number;
    callsToday: number;
    handoffsPending: number;
  };
  callsByDay: Array<{ date: string; calls: number }>;
  appointmentsByStatus: Record<string, number>;
  recentCalls: CallSession[];
  upcomingAppointments: Appointment[];
  generatedAt: string;
}

export interface ApiSuccess<T> {
  success: true;
  message: string;
  data: T;
  meta?: PaginationMeta;
}

export interface ApiFailure {
  success: false;
  message: string;
  error: { code: string; details?: unknown };
  requestId?: string;
}
