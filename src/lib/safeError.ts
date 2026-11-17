/**
 * Frontend Error Sanitizer
 *
 * Ensures no raw database sentences, Prisma exceptions, SQL fragments,
 * or raw stack traces appear on screen across the admin and member portals,
 * while preserving meaningful, actionable messages for users and reference IDs
 * for developer support.
 */

export const GENERAL_SAFE_ERROR = 'Something went wrong. Please try again.';
export const NETWORK_ERROR_MESSAGE = 'Unable to connect to the server. Please check your internet connection.';
export const TIMEOUT_ERROR_MESSAGE = 'Request timed out. Please try again.';
export const SERVICE_UNAVAILABLE_MESSAGE = 'The service is temporarily under heavy load. Please try again shortly.';

const KNOWN_BUSINESS_CODES: Record<string, string> = {
  LOCKED_BY_ANOTHER: 'This plot is currently locked by another administrator. Please choose another plot or try again shortly.',
  PLOT_ALREADY_BOOKED: 'This plot has already been committed to another owner.',
  PLOT_RESERVED: 'This plot is currently reserved. Resolve the reservation in Sort Reservations before proceeding.',
  AMENITY_NOT_SELLABLE: 'Amenity utility plots cannot be booked or sold.',
  PLOT_UNDER_ADJUSTMENT: 'This plot is under administrative adjustment/re-survey and cannot be booked.',
  MEMBERSHIP_EXISTS: 'This Membership Number is already assigned to another customer.',
  CUSTOMER_NOT_FOUND: 'Customer record not found.',
  PLOT_NOT_FOUND: 'Plot record not found.',
  INVALID_PLOT_PRICE: 'Plot price must end in 0 (e.g. 2,500,000) and contain no decimals.',
  CANNOT_MODIFY_PRICE_WITH_PAID_RECORDS: 'Cannot change plot price because plot money has already been paid.',
  PRICE_CHANGE_FORBIDDEN: 'Cannot change plot price because plot money has already been paid.',
  BILLS_ALREADY_EXIST: 'This plot already has an active payment plan and bills generated.',
  RECORD_CONFLICT: 'A record with these details already exists.',
  VALIDATION_FAILED: 'Please correct the highlighted fields.',
  IDOR_FORBIDDEN: 'You do not have permission to access records in this block.',
  OUT_OF_SCOPE: 'This plot is outside your assigned administrative block scope.',
  CUSTOMER_HAS_LIVE_PLOTS: 'Member has an active booked or allotted plot and cannot be deleted.',
  CUSTOMER_HAS_LEDGER: 'Member has verified payments on record and cannot be deleted.',
  MEMBER_REGISTRATION_MINIMAL: 'Customer registration is minimal. Complete Member Registration first.',
  FILE_TOO_LARGE: 'File exceeds the permitted size limit (5MB). Please upload a smaller file.',
  INVALID_DATA_URL: 'Uploaded document format is invalid. Please select a valid photo or PDF.',
  SLIP_NUMBER_ALREADY_EXISTS: 'Deposit slip number is already registered for this plot. Please enter a unique slip number.',
  SLIP_NUMBER_COLLISION_EXHAUSTED: 'Unable to reserve a unique slip number after multiple attempts. Please retry.',
  ALREADY_CANCELLED: 'This receipt has already been cancelled.',
  PERMISSION_DENIED: 'You do not have permission to perform this action.',
  FORBIDDEN: 'You do not have permission to perform this action.',
  UNAUTHORIZED: 'Your session has expired. Please sign in again.',
  INVALID_CREDENTIALS: 'Incorrect username or password. Please check your credentials and try again.',
  ACCOUNT_LOCKED: 'Account locked due to too many failed attempts.',
};

export function extractReferenceId(text: string): string | null {
  if (!text || typeof text !== 'string') return null;
  const match = text.match(/\bPV-[A-Z0-9]+-[A-Z0-9]+\b/);
  return match ? match[0] : null;
}

export function toSafeErrorMessage(input: unknown): string {
  if (!input) {
    return GENERAL_SAFE_ERROR;
  }

  // Extract raw string representation
  let text = '';
  let refId: string | null = null;

  if (typeof input === 'string') {
    text = input;
  } else if (typeof input === 'object') {
    const obj = input as any;
    refId = obj.referenceId || null;
    if (obj.message && typeof obj.message === 'string') {
      text = obj.message;
    } else if (obj.error && typeof obj.error === 'string') {
      text = obj.error;
    } else if (Array.isArray(obj.message)) {
      text = obj.message.join(', ');
    } else if (input instanceof Error) {
      text = input.message;
    }
  }

  text = text.trim();
  if (!text) {
    return refId ? `We couldn't complete your request. Please contact support with reference ID: ${refId}.` : GENERAL_SAFE_ERROR;
  }

  if (!refId) {
    refId = extractReferenceId(text);
  }

  const lower = text.toLowerCase();

  // 1. Executable content upload rejection
  if (
    lower.includes('disallowed_executable_content') ||
    lower.includes('disallowed executable') ||
    lower.includes('program content')
  ) {
    return 'This file was not accepted. A receipt must be a photo or a PDF. This file contains program content, so it cannot be uploaded.';
  }

  // 2. Known Uppercase Business Error Codes
  const trimmedUpper = text.toUpperCase().trim();
  if (KNOWN_BUSINESS_CODES[trimmedUpper]) {
    return KNOWN_BUSINESS_CODES[trimmedUpper];
  }

  // 2b. Authentication and Credential Failures
  if (
    lower.includes('invalid credentials') ||
    lower.includes('invalid admin credentials') ||
    lower.includes('incorrect username or password') ||
    lower.includes('invalid credential')
  ) {
    return 'Incorrect username or password. Please check your credentials and try again.';
  }

  if (lower.includes('account locked')) {
    return 'Account locked due to too many failed attempts.';
  }

  // 3. Network / fetch / browser errors
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('fetch failed') ||
    lower.includes('econnrefused')
  ) {
    return NETWORK_ERROR_MESSAGE;
  }

  // 4. Request timeout / aborted
  if (lower.includes('abort') || lower.includes('etimedout') || lower.includes('timeout')) {
    return TIMEOUT_ERROR_MESSAGE;
  }

  // 5. Service overloaded
  if (lower.includes('heavy load') || lower.includes('service unavailable') || lower.includes('service_overload')) {
    return SERVICE_UNAVAILABLE_MESSAGE;
  }

  // 6. Database / Prisma / Postgres raw dumps / Stack traces
  if (
    lower.includes('prisma') ||
    lower.includes('connectorerror') ||
    lower.includes('connecterror') ||
    lower.includes('postgresql') ||
    lower.includes('postgres') ||
    lower.includes('pgbouncer') ||
    lower.includes('prepared statement') ||
    lower.includes('syntax error') ||
    lower.includes('errcode') ||
    lower.includes('sqlstate') ||
    lower.includes('select ') ||
    lower.includes('insert ') ||
    lower.includes('update ') ||
    lower.includes('delete ') ||
    lower.includes('violates foreign key') ||
    lower.includes('duplicate key value') ||
    text.includes('    at ') ||
    text.includes('node:internal') ||
    text.includes('.ts:') ||
    text.includes('.js:') ||
    text.includes('/src/') ||
    text.includes('/dist/') ||
    text.includes('/node_modules/')
  ) {
    return refId
      ? `We couldn't complete your request right now. Please contact support with reference ID: ${refId}.`
      : "We couldn't complete your request right now. Please try again shortly.";
  }

  // 7. Security guards / RLS / Policies
  if (
    lower.includes('guard') ||
    lower.includes('trigger') ||
    lower.includes('policy') ||
    lower.includes('row security') ||
    lower.includes('rls') ||
    lower.includes('schema')
  ) {
    return 'You do not have permission to perform this action.';
  }

  // Return the user-facing message intact
  return text;
}
