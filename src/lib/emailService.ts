import { SUPABASE_ANON_KEY, isSupabaseConfigured, supabase } from './supabase';

export type TicketPriority = 'NORMAL' | 'IMPORTANT' | 'URGENT' | 'CRITICAL';

export type TicketStatus =
  | 'OPEN'
  | 'ACKNOWLEDGED'
  | 'IN_PROGRESS'
  | 'WAITING_FOR_USER'
  | 'RESOLVED'
  | 'CLOSED';

export type TicketCategory =
  | 'account'
  | 'technical'
  | 'billing'
  | 'security'
  | 'general'
  | 'complaint';

export type TicketDepartment =
  | 'technical'
  | 'customer_service'
  | 'complaints'
  | 'general';

export interface TicketAttachmentMeta {
  name: string;
  size?: number;
  type?: string;
  url?: string;
}

export interface SupportTicketSummary {
  id: string;
  number: string;
  category: TicketCategory | string;
  department: TicketDepartment | string;
  subject: string;
  description?: string;
  priority: TicketPriority;
  status: TicketStatus;
  user_id: string;
  user_role: string;
  school_id: string | null;
  contact_email?: string | null;
  assigned_to: string | null;
  attachments?: TicketAttachmentMeta[];
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  survey_sent_at?: string | null;
}

export interface SupportMessageItem {
  id: number;
  ticket_id: string;
  sender_id: string;
  sender_role: string;
  body: string;
  internal: boolean;
  attachments?: TicketAttachmentMeta[];
  created_at: string;
}

export interface CustomerFeedbackItem {
  id: number;
  ticket_id: string;
  user_id: string;
  rating: number;
  comment: string | null;
  created_at: string;
}

export interface SupportTicketDetailResponse {
  ok: true;
  ticket: SupportTicketSummary;
  messages: SupportMessageItem[];
  feedback: CustomerFeedbackItem | null;
}

export interface NotificationPreferencesRecord {
  user_id: string;
  school_id: string | null;
  email_results: boolean;
  email_announcements: boolean;
  email_support: boolean;
  email_surveys: boolean;
  updated_at?: string;
}

export type EmailQueueStatus =
  | 'QUEUED'
  | 'PROCESSING'
  | 'SENT'
  | 'FAILED'
  | 'RETRYING'
  | 'CANCELLED';

export interface EmailProviderStatusInfo {
  provider: string;
  host?: string;
  port?: number;
  secure?: boolean;
  username_set?: boolean;
  password_set?: boolean;
  [key: string]: unknown;
}

export interface EmailAdminStatusResponse {
  ok: true;
  provider: EmailProviderStatusInfo;
  config_missing: string | null;
  connection: {
    ok: boolean;
    detail: string;
  };
  email_enabled: boolean;
  queue: Record<string, number>;
}

export interface EmailAliasRecord {
  key: string;
  address: string;
  purpose: string;
  display_name: string;
  enabled: boolean;
  verified: boolean;
}

export interface EmailQueueItem {
  id: string;
  recipient_email: string;
  sender_alias: string;
  template_key: string | null;
  subject: string;
  payload?: Record<string, unknown> | null;
  priority: number;
  status: EmailQueueStatus | string;
  idempotency_key?: string | null;
  attempt_count: number;
  max_attempts: number;
  scheduled_at?: string;
  next_attempt_at?: string;
  claimed_at?: string | null;
  sent_at?: string | null;
  last_error?: string | null;
  reply_to?: string | null;
  ref?: string | null;
  created_by?: string | null;
  created_at: string;
}

export interface EmailDeliveryLogItem {
  id: number;
  queue_id: string;
  recipient: string;
  sender: string;
  provider: string | null;
  provider_message_id: string | null;
  delivery_status: string;
  attempt_number: number;
  error_message: string | null;
  created_at: string;
}

export interface EdgeCallResult<T> {
  ok: boolean;
  data: T | null;
  status: number;
  code: string;
  message: string;
}

export const SUPPORT_CATEGORY_OPTIONS: ReadonlyArray<{
  value: TicketCategory;
  label: string;
  defaultDepartment: TicketDepartment;
  description: string;
}> = [
  {
    value: 'account',
    label: 'Login and account access',
    defaultDepartment: 'technical',
    description: 'Sign-in issues, password reset, or role access',
  },
  {
    value: 'technical',
    label: 'Technical errors & bugs',
    defaultDepartment: 'technical',
    description: 'App crashes, sync issues, or APK update help',
  },
  {
    value: 'billing',
    label: 'Payments, wallet & SMS',
    defaultDepartment: 'customer_service',
    description: 'M-Pesa top-ups, coupons, SMS bundles, or billing',
  },
  {
    value: 'security',
    label: 'Account security & privacy',
    defaultDepartment: 'technical',
    description: 'Suspicious access, OTP alerts, or permissions',
  },
  {
    value: 'general',
    label: 'General inquiries & results portal',
    defaultDepartment: 'customer_service',
    description: 'Results links, parent access, school setup, or how-to questions',
  },
  {
    value: 'complaint',
    label: 'Formal complaint',
    defaultDepartment: 'complaints',
    description: 'Escalate an unresolved service or school concern',
  },
];

export const SUPPORT_DEPARTMENT_OPTIONS: ReadonlyArray<{
  value: TicketDepartment;
  label: string;
  aliasKey: string;
  fallbackAddress: string;
}> = [
  {
    value: 'technical',
    label: 'Technical Support',
    aliasKey: 'supportdesk',
    fallbackAddress: 'supportdesk@mwalimuhubkenya.co.ke',
  },
  {
    value: 'customer_service',
    label: 'Customer Service',
    aliasKey: 'customerservice',
    fallbackAddress: 'customerservice@mwalimuhubkenya.co.ke',
  },
  {
    value: 'complaints',
    label: 'Complaints Desk',
    aliasKey: 'complaints',
    fallbackAddress: 'complaints@mwalimuhubkenya.co.ke',
  },
  {
    value: 'general',
    label: 'General Inquiries',
    aliasKey: 'info',
    fallbackAddress: 'info@mwalimuhubkenya.co.ke',
  },
];

export const TICKET_PRIORITY_META: Record<
  TicketPriority,
  { label: string; tone: 'neutral' | 'me' | 'ae' | 'be'; description: string }
> = {
  NORMAL: { label: 'Normal', tone: 'neutral', description: 'Standard queue response' },
  IMPORTANT: { label: 'Important', tone: 'me', description: 'Prioritized review' },
  URGENT: { label: 'Urgent', tone: 'ae', description: 'Fast escalation needed' },
  CRITICAL: { label: 'Critical', tone: 'be', description: 'Immediate admin attention' },
};

export const TICKET_STATUS_META: Record<
  TicketStatus,
  { label: string; tone: 'neutral' | 'me' | 'ae' | 'ee' | 'be' }
> = {
  OPEN: { label: 'Open', tone: 'ae' },
  ACKNOWLEDGED: { label: 'Acknowledged', tone: 'me' },
  IN_PROGRESS: { label: 'In Progress', tone: 'me' },
  WAITING_FOR_USER: { label: 'Waiting for you', tone: 'ae' },
  RESOLVED: { label: 'Resolved', tone: 'ee' },
  CLOSED: { label: 'Closed', tone: 'neutral' },
};

export const SUPPORT_BUCKET_MISSING_MESSAGE =
  'The support-attachments bucket is provisioned, but direct file uploads await storage RLS policy and backend ticket attachment support. Include details or links in your description.';

async function invokeEmailEdge<T>(
  functionName: string,
  body: Record<string, unknown>
): Promise<EdgeCallResult<T>> {
  if (!isSupabaseConfigured || !SUPABASE_ANON_KEY) {
    return {
      ok: false,
      data: null,
      status: 503,
      code: 'supabase_not_configured',
      message: 'Supabase client is not configured in this environment.',
    };
  }

  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    return {
      ok: false,
      data: null,
      status: 401,
      code: 'not_signed_in',
      message: 'Please sign in again',
    };
  }

  try {
    const { data, error } = await supabase.functions.invoke(functionName, { body });
    if (error) {
      const errObj = error as {
        name?: string;
        message?: string;
        context?: { json?: () => Promise<unknown>; status?: number };
      };
      const ctx = errObj.context;
      const parsed = (await ctx?.json?.().catch(() => null)) as Record<string, unknown> | null;
      const status = typeof ctx?.status === 'number' ? ctx.status : 0;

      if (errObj.name === 'FunctionsFetchError' || (status === 0 && !parsed)) {
        return {
          ok: false,
          data: null,
          status: 0,
          code: 'network_error',
          message: 'Could not reach the email service. Check your internet connection and retry.',
        };
      }

      return {
        ok: false,
        data: null,
        status: status || 500,
        code: typeof parsed?.error === 'string' ? parsed.error : 'request_failed',
        message:
          typeof parsed?.message === 'string' && parsed.message.trim()
            ? parsed.message.trim()
            : errObj.message || 'The server could not complete this request.',
      };
    }

    if (data && typeof data === 'object') {
      const rec = data as Record<string, unknown>;
      if (rec.ok === false || typeof rec.error === 'string') {
        return {
          ok: false,
          data: null,
          status: typeof rec.status === 'number' ? rec.status : 400,
          code: typeof rec.error === 'string' ? rec.error : 'request_failed',
          message:
            typeof rec.message === 'string' && rec.message.trim()
              ? rec.message.trim()
              : 'Request rejected by the server.',
        };
      }
    }

    return {
      ok: true,
      data: data as T,
      status: 200,
      code: '',
      message: '',
    };
  } catch (err) {
    return {
      ok: false,
      data: null,
      status: 500,
      code: 'unexpected_error',
      message: err instanceof Error ? err.message : 'Unexpected email service error.',
    };
  }
}

function unwrapEdgeOrThrow<T>(res: EdgeCallResult<T>): T {
  if (!res.ok || !res.data) {
    const err = new Error(res.message || 'Email service request failed.') as Error & {
      code?: string;
      status?: number;
    };
    err.code = res.code;
    err.status = res.status;
    throw err;
  }
  return res.data;
}

// ============================================================================
// Support, Customer Service, Complaints & Post-Resolution Feedback Surveys
// ============================================================================

export async function listSupportTickets(filters: {
  status?: string;
  priority?: string;
  department?: string;
  category?: string;
  school_id?: string;
  search?: string;
} = {}): Promise<SupportTicketSummary[]> {
  const payload: Record<string, unknown> = { action: 'list' };
  if (filters.status && filters.status !== 'ALL') payload.status = filters.status;
  if (filters.priority && filters.priority !== 'ALL') payload.priority = filters.priority;
  if (filters.department && filters.department !== 'ALL') payload.department = filters.department;
  if (filters.category && filters.category !== 'ALL') payload.category = filters.category;
  if (filters.school_id && filters.school_id !== 'ALL') payload.school_id = filters.school_id;
  if (filters.search?.trim()) payload.search = filters.search.trim();

  const res = await invokeEmailEdge<{ ok: true; tickets: SupportTicketSummary[] }>(
    'support-ticket',
    payload
  );
  const data = unwrapEdgeOrThrow(res);
  return Array.isArray(data.tickets) ? data.tickets : [];
}

export async function getSupportTicketDetail(
  ticketId: string
): Promise<SupportTicketDetailResponse> {
  const res = await invokeEmailEdge<SupportTicketDetailResponse>('support-ticket', {
    action: 'get',
    ticket_id: ticketId,
  });
  return unwrapEdgeOrThrow(res);
}

export async function createSupportTicket(params: {
  subject: string;
  description: string;
  category: TicketCategory;
  department: TicketDepartment;
  priority: TicketPriority;
  contact_email?: string;
  school_id?: string | null;
}): Promise<{
  ticket: {
    id: string;
    number: string;
    status: TicketStatus;
    priority: TicketPriority;
    department: TicketDepartment;
    created_at: string;
  };
  acknowledgment_email: boolean;
}> {
  const payload: Record<string, unknown> = {
    action: 'create',
    subject: params.subject.trim(),
    description: params.description.trim(),
    category: params.category,
    department: params.department,
    priority: params.priority,
  };
  if (params.contact_email?.trim()) payload.contact_email = params.contact_email.trim();
  if (params.school_id) payload.school_id = params.school_id;

  const res = await invokeEmailEdge<{
    ok: true;
    ticket: {
      id: string;
      number: string;
      status: TicketStatus;
      priority: TicketPriority;
      department: TicketDepartment;
      created_at: string;
    };
    acknowledgment_email: boolean;
  }>('support-ticket', payload);
  return unwrapEdgeOrThrow(res);
}

export async function replySupportTicket(params: {
  ticket_id: string;
  body: string;
  internal?: boolean;
}): Promise<{ ok: true; message_id: number }> {
  const res = await invokeEmailEdge<{ ok: true; message_id: number }>('support-ticket', {
    action: 'reply',
    ticket_id: params.ticket_id,
    body: params.body.trim(),
    internal: Boolean(params.internal),
  });
  return unwrapEdgeOrThrow(res);
}

export async function updateSupportTicket(params: {
  ticket_id: string;
  status?: TicketStatus;
  priority?: TicketPriority;
  assigned_to?: string | null;
  department?: TicketDepartment;
}): Promise<{ ok: true }> {
  const payload: Record<string, unknown> = {
    action: 'update',
    ticket_id: params.ticket_id,
  };
  if (params.status) payload.status = params.status;
  if (params.priority) payload.priority = params.priority;
  if (params.assigned_to !== undefined) payload.assigned_to = params.assigned_to;
  if (params.department) payload.department = params.department;

  const res = await invokeEmailEdge<{ ok: true }>('support-ticket', payload);
  return unwrapEdgeOrThrow(res);
}

export async function submitTicketFeedback(params: {
  ticket_id: string;
  rating: number;
  comment?: string;
}): Promise<{ ok: true }> {
  const res = await invokeEmailEdge<{ ok: true }>('support-ticket', {
    action: 'survey',
    ticket_id: params.ticket_id,
    rating: params.rating,
    comment: params.comment?.trim() || undefined,
  });
  return unwrapEdgeOrThrow(res);
}

export async function listCustomerFeedback(): Promise<CustomerFeedbackItem[]> {
  const { data, error } = await supabase
    .from('customer_feedback')
    .select('id,ticket_id,user_id,rating,comment,created_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (error) throw new Error(error.message);
  return (data ?? []) as CustomerFeedbackItem[];
}

// ============================================================================
// User Notification Preferences (`notification_preferences` RLS table)
// ============================================================================

export async function getMyNotificationPreferences(): Promise<NotificationPreferencesRecord | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user?.id) return null;

  const { data, error } = await supabase
    .from('notification_preferences')
    .select('user_id,school_id,email_results,email_announcements,email_support,email_surveys,updated_at')
    .eq('user_id', session.user.id)
    .maybeSingle();

  if (error) throw new Error(error.message);
  return (data as NotificationPreferencesRecord | null) ?? null;
}

export async function saveMyNotificationPreferences(prefs: {
  school_id?: string | null;
  email_results: boolean;
  email_announcements: boolean;
  email_support: boolean;
  email_surveys: boolean;
}): Promise<NotificationPreferencesRecord> {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (!session?.user?.id) {
    throw new Error('Sign in required to update notification preferences.');
  }

  const { data, error } = await supabase
    .from('notification_preferences')
    .upsert(
      {
        user_id: session.user.id,
        school_id: prefs.school_id ?? null,
        email_results: prefs.email_results,
        email_announcements: prefs.email_announcements,
        email_support: prefs.email_support,
        email_surveys: prefs.email_surveys,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' }
    )
    .select('user_id,school_id,email_results,email_announcements,email_support,email_surveys,updated_at')
    .single();

  if (error) throw new Error(error.message);
  return data as NotificationPreferencesRecord;
}

// ============================================================================
// Supabase Auth Email Recovery & 6-Digit OTP (`noreply@mwalimuhubkenya.co.ke`)
// ============================================================================

export function isEmailOtpAuthRateLimit(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('rate limit') ||
    lower.includes('too many') ||
    lower.includes('for security purposes') ||
    lower.includes('after ')
  );
}

export async function sendSupabaseEmailRecoveryOtp(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail);
  if (error) {
    if (isEmailOtpAuthRateLimit(error.message)) {
      throw new Error('Too many OTP requests. Please wait a minute before trying again.');
    }
    throw new Error(error.message);
  }
}

export async function verifySupabaseRecoveryOtpAndUpdatePassword(params: {
  email: string;
  otp: string;
  newPassword: string;
}): Promise<void> {
  const cleanEmail = params.email.trim().toLowerCase();
  const cleanOtp = params.otp.trim();
  if (!/^\d{6}$/.test(cleanOtp)) {
    throw new Error('Enter the 6-digit OTP code from your email.');
  }
  if (params.newPassword.length < 6) {
    throw new Error('New password must be at least 6 characters.');
  }

  const { data, error } = await supabase.auth.verifyOtp({
    email: cleanEmail,
    token: cleanOtp,
    type: 'recovery',
  });

  if (error) {
    const lower = error.message.toLowerCase();
    if (lower.includes('expired')) {
      throw new Error('This OTP code has expired. Tap Resend code to get a new 6-digit code.');
    }
    if (lower.includes('invalid') || lower.includes('token')) {
      throw new Error('Invalid 6-digit OTP code. Check the code and try again.');
    }
    if (isEmailOtpAuthRateLimit(error.message)) {
      throw new Error('Too many verification attempts. Please wait briefly and try again.');
    }
    throw new Error(error.message);
  }

  if (!data?.session) {
    throw new Error('Verification succeeded but session was not established. Try requesting a fresh code.');
  }

  const { error: updateErr } = await supabase.auth.updateUser({
    password: params.newPassword,
  });
  if (updateErr) {
    throw new Error(updateErr.message);
  }
}

// ============================================================================
// Platform Admin Email Management & Monitoring (`email-admin` Edge Function)
// ============================================================================

export async function getEmailAdminStatus(): Promise<EmailAdminStatusResponse> {
  const res = await invokeEmailEdge<EmailAdminStatusResponse>('email-admin', {
    action: 'status',
  });
  return unwrapEdgeOrThrow(res);
}

export async function listEmailQueue(filters: {
  status?: string;
  limit?: number;
} = {}): Promise<EmailQueueItem[]> {
  const payload: Record<string, unknown> = { action: 'list_queue' };
  if (filters.status && filters.status !== 'ALL') payload.status = filters.status;
  if (typeof filters.limit === 'number') payload.limit = filters.limit;

  const res = await invokeEmailEdge<{ ok: true; queue: EmailQueueItem[] }>(
    'email-admin',
    payload
  );
  const data = unwrapEdgeOrThrow(res);
  return Array.isArray(data.queue) ? data.queue : [];
}

export async function getEmailDeliveryLogsForQueueItem(
  queueId: string
): Promise<EmailDeliveryLogItem[]> {
  const res = await invokeEmailEdge<{
    ok: true;
    logs?: EmailDeliveryLogItem[];
    delivery_logs?: EmailDeliveryLogItem[];
  }>('email-admin', {
    action: 'delivery_log',
    id: queueId,
  });
  const data = unwrapEdgeOrThrow(res);
  if (Array.isArray(data.logs)) return data.logs;
  if (Array.isArray(data.delivery_logs)) return data.delivery_logs;
  return [];
}

export async function listEmailAliases(): Promise<EmailAliasRecord[]> {
  const res = await invokeEmailEdge<{ ok: true; aliases: EmailAliasRecord[] }>(
    'email-admin',
    { action: 'aliases' }
  );
  const data = unwrapEdgeOrThrow(res);
  return Array.isArray(data.aliases) ? data.aliases : [];
}

export async function updateEmailAlias(params: {
  key: string;
  enabled?: boolean;
  verified?: boolean;
}): Promise<{ ok: true }> {
  const res = await invokeEmailEdge<{ ok: true }>('email-admin', {
    action: 'set_alias',
    ...params,
  });
  return unwrapEdgeOrThrow(res);
}

export async function setActiveEmailProvider(params: {
  provider: 'spacemail' | 'smtp' | 'resend';
  label?: string;
  settings?: Record<string, unknown>;
}): Promise<{ ok: true }> {
  const res = await invokeEmailEdge<{ ok: true }>('email-admin', {
    action: 'set_provider',
    ...params,
  });
  return unwrapEdgeOrThrow(res);
}

export async function verifyEmailProviderConnection(): Promise<{
  ok: boolean;
  detail: string;
}> {
  const res = await invokeEmailEdge<{
    ok: true;
    result: { ok: boolean; detail: string };
  }>('email-admin', { action: 'verify_connection' });
  const data = unwrapEdgeOrThrow(res);
  return data.result ?? { ok: false, detail: 'No provider response returned.' };
}

export async function sendAdminTestEmail(params: {
  to: string;
  alias?: string;
}): Promise<{ ok: boolean; message?: string; queued?: boolean }> {
  const res = await invokeEmailEdge<{ ok: boolean; message?: string; queued?: boolean }>(
    'email-admin',
    {
      action: 'test_send',
      to: params.to.trim(),
      ...(params.alias ? { alias: params.alias } : {}),
    }
  );
  return unwrapEdgeOrThrow(res);
}

export async function retryEmailQueueItem(id: string): Promise<{ ok: true }> {
  const res = await invokeEmailEdge<{ ok: true }>('email-admin', {
    action: 'retry',
    id,
  });
  return unwrapEdgeOrThrow(res);
}

export async function cancelEmailQueueItem(id: string): Promise<{ ok: true }> {
  const res = await invokeEmailEdge<{ ok: true }>('email-admin', {
    action: 'cancel',
    id,
  });
  return unwrapEdgeOrThrow(res);
}

export function isSecurityOtpEmailItem(item: Pick<EmailQueueItem, 'template_key' | 'subject' | 'sender_alias'>): boolean {
  const tpl = String(item.template_key ?? '').toLowerCase();
  const subj = String(item.subject ?? '').toLowerCase();
  return (
    tpl.includes('otp') ||
    tpl.includes('reset') ||
    tpl.includes('verify') ||
    subj.includes('otp') ||
    subj.includes('verification code')
  );
}

export function buildComplaintReferenceLabel(ticketNumber: string): string {
  return ticketNumber || 'Pending reference';
}
