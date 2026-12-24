export type ErrorCategory = 'permissions' | 'database' | 'auth' | 'network' | 'http';
export type ErrorSeverity = 'info' | 'warning' | 'critical';

export interface ErrorDictionaryEntry {
  code: string;
  category: ErrorCategory;
  severity: ErrorSeverity;
  title: string;
  meaning: string;
  likelyCause: string;
  adminAction: string;
}

export const ERROR_DICTIONARY: ReadonlyArray<ErrorDictionaryEntry> = [
  {
    code: 'PT403',
    category: 'permissions',
    severity: 'warning',
    title: 'Access Denied by School Policy',
    meaning: 'The database rejected a read or write request because the signed-in user role is not permitted to modify that record.',
    likelyCause: 'A teacher or learner tried to update a school-wide document (such as school settings, staff contacts, or the shared address book), or tried to edit another class.',
    adminAction: 'Check the user role and class assignment under Staff & Roles. Personal profile updates are now saved directly to the user account so teachers should not see PT403 when updating their own details.',
  },
  {
    code: '42501',
    category: 'permissions',
    severity: 'warning',
    title: 'PostgreSQL Insufficient Privilege (RLS)',
    meaning: 'Row-Level Security (RLS) blocked the query or mutation for the current account.',
    likelyCause: 'Missing school assignment, wrong role claim, or attempting to write to an admin-only table or document path.',
    adminAction: 'Verify the user belongs to the active school and holds the right role (Admin, Head Teacher, Class Teacher, or Subject Teacher).',
  },
  {
    code: 'PGRST301',
    category: 'auth',
    severity: 'warning',
    title: 'Expired or Invalid Session Token',
    meaning: 'The security token attached to the request has expired or cannot be verified.',
    likelyCause: 'The device was idle for too long, the clock drifted, or the user signed out in another tab.',
    adminAction: 'Ask the user to sign out and sign back in. Confirm the device date and time are set automatically.',
  },
  {
    code: 'AUTH_SESSION_EXPIRED',
    category: 'auth',
    severity: 'info',
    title: 'Session Timed Out',
    meaning: 'The active sign-in session ended and must be renewed before saving more changes.',
    likelyCause: 'Normal security expiration after inactivity or password change on another device.',
    adminAction: 'Sign in again to resume. Unsaved drafts held in memory on the open form should be re-entered if cleared.',
  },
  {
    code: 'AUTH_INVALID_CREDENTIALS',
    category: 'auth',
    severity: 'info',
    title: 'Incorrect Login Credentials',
    meaning: 'The username/email or password did not match any active account.',
    likelyCause: 'Typo in username/password, Caps Lock enabled, or account password was reset by the Head Teacher.',
    adminAction: 'Verify the username spelling. Head Teachers, DOS, and Admins can reset via Email OTP; teachers and learners request a reset through the Head Teacher.',
  },
  {
    code: 'PGRST116',
    category: 'database',
    severity: 'info',
    title: 'Record Not Found (Single Row Expected)',
    meaning: 'A query expected exactly one matching record, but zero or multiple records were returned.',
    likelyCause: 'A document was deleted or not yet created for this school.',
    adminAction: 'Refresh the page. If it persists on a specific school record, run the System Audit to check for missing setup docs.',
  },
  {
    code: 'PGRST202',
    category: 'database',
    severity: 'critical',
    title: 'Missing Database Function (RPC)',
    meaning: 'The app called a backend database function that does not exist or has a different parameter signature.',
    likelyCause: 'A recent frontend update expects a newer database migration that has not been applied yet.',
    adminAction: 'Contact the platform administrator to run pending Supabase SQL migrations.',
  },
  {
    code: 'PGRST204',
    category: 'database',
    severity: 'warning',
    title: 'Missing Column in Schema Cache',
    meaning: 'A field sent to the database is not present on that table or PostgREST schema cache is stale.',
    likelyCause: 'Optional column (e.g., tsc, last_seen, or recovery_email) has not been added to the table yet.',
    adminAction: 'Run pending database migrations or reload the Supabase schema cache in Project Settings.',
  },
  {
    code: 'PGRST205',
    category: 'database',
    severity: 'critical',
    title: 'Missing Database Table',
    meaning: 'The requested table does not exist in the exposed API schema.',
    likelyCause: 'New feature table has not been created yet or the API schema cache needs a refresh.',
    adminAction: 'Notify the platform administrator to apply the required table migration.',
  },
  {
    code: 'PGRST102',
    category: 'database',
    severity: 'warning',
    title: 'Invalid Request Body',
    meaning: 'The payload sent to the data API was malformed or empty.',
    likelyCause: 'Corrupted local form state or interrupted upload.',
    adminAction: 'Have the user reload the page and submit the form again.',
  },
  {
    code: '42703',
    category: 'database',
    severity: 'warning',
    title: 'Undefined Column',
    meaning: 'A SQL query referenced a column name that does not exist in the target table.',
    likelyCause: 'Database schema is behind the deployed app version.',
    adminAction: 'Run the latest migrations and click Refresh in System Audit.',
  },
  {
    code: '23505',
    category: 'database',
    severity: 'info',
    title: 'Duplicate Record (Unique Violation)',
    meaning: 'A record with the same unique key (such as username, admission number, or path) already exists.',
    likelyCause: 'Trying to create a user, learner, or document that was already added.',
    adminAction: 'Search for the existing record and edit it instead of creating a duplicate.',
  },
  {
    code: '23503',
    category: 'database',
    severity: 'warning',
    title: 'Missing Linked Record (Foreign Key)',
    meaning: 'The record references a parent school, class, or user that does not exist.',
    likelyCause: 'The linked record was removed or the wrong school ID is active.',
    adminAction: 'Confirm the active school selector is set correctly and re-select the linked record.',
  },
  {
    code: '23502',
    category: 'database',
    severity: 'warning',
    title: 'Required Field Missing (NOT NULL)',
    meaning: 'A mandatory database column received no value.',
    likelyCause: 'A form was submitted with a required field left blank.',
    adminAction: 'Ensure all fields marked with an asterisk (*) are filled in before saving.',
  },
  {
    code: '22P02',
    category: 'database',
    severity: 'info',
    title: 'Invalid Data Format',
    meaning: 'A value did not match the expected type (for example, letters in a number or invalid UUID).',
    likelyCause: 'Incorrectly formatted score, ID, or pasted text.',
    adminAction: 'Check numbers, dates, and code fields for stray spaces or letters and retry.',
  },
  {
    code: '22001',
    category: 'database',
    severity: 'info',
    title: 'Text Too Long',
    meaning: 'One of the text fields exceeded the maximum allowed character length.',
    likelyCause: 'Very long pasted note, description, or image data URL.',
    adminAction: 'Shorten the text (or re-upload a smaller JPG/PNG/WebP photo) and save again.',
  },
  {
    code: 'HTTP 400',
    category: 'http',
    severity: 'info',
    title: 'Bad Request',
    meaning: 'The server could not process the request due to invalid input.',
    likelyCause: 'Invalid email format, unsupported photo type, or missing required parameter.',
    adminAction: 'Review the error message shown on the form and correct the highlighted field.',
  },
  {
    code: 'HTTP 401',
    category: 'auth',
    severity: 'warning',
    title: 'Unauthorized',
    meaning: 'No valid sign-in session was sent with the request.',
    likelyCause: 'User session expired or token missing.',
    adminAction: 'Ask the user to sign in again.',
  },
  {
    code: 'HTTP 403',
    category: 'permissions',
    severity: 'warning',
    title: 'Forbidden',
    meaning: 'The server understood the request but refused it based on role permissions.',
    likelyCause: 'Non-admin user attempted an admin-only action or OTP reset restricted to leadership roles.',
    adminAction: 'Confirm whether this role should have access; for staff/learner password resets, use the Head Teacher reset queue.',
  },
  {
    code: 'HTTP 404',
    category: 'http',
    severity: 'warning',
    title: 'Endpoint or Resource Not Found',
    meaning: 'The requested API route or record does not exist on the active host.',
    likelyCause: 'Static frontend deployment without the Node backend route, or deleted record.',
    adminAction: 'Verify the backend server is reachable if using AI/export endpoints, or refresh the page.',
  },
  {
    code: 'HTTP 405',
    category: 'http',
    severity: 'warning',
    title: 'Method Not Allowed',
    meaning: 'The endpoint does not accept the HTTP method used (e.g., POST sent to a static page).',
    likelyCause: 'API route is handled by a different origin than the static hosting provider.',
    adminAction: 'Check server routing configuration so /api/* requests reach the Express backend.',
  },
  {
    code: 'HTTP 429',
    category: 'network',
    severity: 'warning',
    title: 'Too Many Requests (Rate Limited)',
    meaning: 'Too many requests were sent in a short window and the service paused further attempts.',
    likelyCause: 'Repeated rapid OTP requests, sign-in retries, or AI calls.',
    adminAction: 'Wait 1–2 minutes before retrying the action.',
  },
  {
    code: 'HTTP 500',
    category: 'http',
    severity: 'critical',
    title: 'Internal Server Error',
    meaning: 'An unexpected error occurred on the server while handling the request.',
    likelyCause: 'Temporary database issue, missing environment variable, or server exception.',
    adminAction: 'Wait a moment and retry. If repeated, check server logs and System Audit.',
  },
  {
    code: 'HTTP 502',
    category: 'network',
    severity: 'critical',
    title: 'Bad Gateway',
    meaning: 'The upstream server or database gateway returned an invalid response.',
    likelyCause: 'Brief service restart or temporary Supabase/host outage.',
    adminAction: 'Wait 30–60 seconds and retry.',
  },
  {
    code: 'HTTP 503',
    category: 'network',
    severity: 'critical',
    title: 'Service Unavailable',
    meaning: 'The backend service is temporarily busy or under maintenance.',
    likelyCause: 'High traffic or ongoing maintenance window.',
    adminAction: 'Wait briefly and refresh; offline saves will retry automatically when back online.',
  },
  {
    code: 'NETWORK_OFFLINE',
    category: 'network',
    severity: 'info',
    title: 'Device Offline / Connection Lost',
    meaning: 'The browser could not reach the server over the internet.',
    likelyCause: 'Mobile data exhausted, weak signal, or captive Wi-Fi portal.',
    adminAction: 'Reconnect to mobile data or Wi-Fi. Pending changes retry automatically once online.',
  },
  {
    code: 'API_NON_JSON',
    category: 'network',
    severity: 'warning',
    title: 'Non-JSON API Response',
    meaning: 'An API call returned an HTML web page instead of structured JSON data.',
    likelyCause: 'Static host returned index.html fallback because the /api/* backend route is unavailable on this domain.',
    adminAction: 'Verify the server origin or API proxy for /api/* routes (e.g., Wafula AI and server exports).',
  },
];

export function lookupErrorCode(rawCode?: string | null): ErrorDictionaryEntry | null {
  if (!rawCode) return null;
  const normalized = rawCode.trim().toUpperCase();
  if (!normalized) return null;
  const exact = ERROR_DICTIONARY.find((entry) => entry.code.toUpperCase() === normalized);
  if (exact) return exact;
  if (/^\d{3}$/.test(normalized)) {
    return (
      ERROR_DICTIONARY.find((entry) => entry.code.toUpperCase() === `HTTP ${normalized}`) ?? null
    );
  }
  return null;
}

export function searchErrorDictionary(
  query: string,
  category: ErrorCategory | 'all' = 'all'
): ErrorDictionaryEntry[] {
  const q = query.trim().toLowerCase();
  return ERROR_DICTIONARY.filter((entry) => {
    if (category !== 'all' && entry.category !== category) return false;
    if (!q) return true;
    return [
      entry.code,
      entry.category,
      entry.title,
      entry.meaning,
      entry.likelyCause,
      entry.adminAction,
    ]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });
}
