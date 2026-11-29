import {
  AdminSession,
  Customer,
  Booking,
  Plot,
  PaymentType,
  AccountStatus,
  InstallmentPlanConfig,
} from '../mock/types';
import { getActiveSession, handleMemberSessionExpired } from './auth';
import { apiGet, apiPost, apiPatch, apiDelete } from '../api';
import { computePlotLedger } from '../ledger/plotLedger';
import { fetchWith60sCache, clearCachePrefix } from './apiCache';
import { formatCnic } from '../utils/cnic';

export interface CustomerDisambiguation {
  id: string;
  membershipNo: string;
  fullName: string;
  fatherOrHusbandName?: string;
  cnic: string;
  phone: string;
  email?: string;
  mailingAddress?: string;
  accountStatus: AccountStatus;
  propertiesCount: number;
  bookings?: any[];
  city?: string;
  registrationStatus?: 'minimal' | 'complete';
}

export interface CreateCustomerWithBookingInput {
  plotId: string;
  paymentType: PaymentType;
  paperInstallmentRef?: string;
  membershipNo: string;
  fullName: string;
  fatherOrHusbandName: string;
  cnic: string;
  phone: string;
  email?: string;
  mailingAddress: string;
  nokName: string;
  nokCnic: string;
  applicantPhotoUrl?: string;
  cnicCopyUrl?: string;
  nokCnicCopyUrl?: string;
  portalPassword?: string;
  lockToken?: string;
  reservationId?: string;
  installmentPlan?: InstallmentPlanConfig;
  customerId?: string;
  plotPrice?: number;
}

export interface AddBookingToCustomerInput {
  customerId: string;
  plotId: string;
  paymentType: PaymentType;
  paperInstallmentRef?: string;
  lockToken?: string;
  reservationId?: string;
  installmentPlan?: InstallmentPlanConfig;
  plotPrice?: number;
  applicantPhotoUrl?: string;
  nokName?: string;
  nokCnic?: string;
  fatherOrHusbandName?: string;
  mailingAddress?: string;
  city?: string;
  phone?: string;
  email?: string;
}

export interface CustomerDirectoryPlot {
  bookingId: string;
  plotId: string;
  plotNumber: string;
  blockId: string;
  blockName: string;
  category: string;
  size: string;
  price: number;
  paymentType: PaymentType;
  bookingDate: string;
  hasPaymentPlan?: boolean;
  billsCount?: number;
  installmentPlan?: any;
  paperInstallmentRef?: string;
}

export interface SetPaymentPlanInput {
  paymentType: 'one_time' | 'installment';
  installmentPlan?: InstallmentPlanConfig;
  paperInstallmentRef?: string;
  plotPrice?: number;
  applicantPhotoUrl?: string;
}


export interface CustomerDirectoryEntry {
  id: string;
  membershipNo: string;
  fullName: string;
  fatherOrHusbandName?: string;
  cnic: string;
  email: string;
  phone: string;
  city: string;
  mailingAddress: string;
  nokName?: string;
  nokCnic?: string;
  applicantPhotoUrl?: string;
  accountStatus: AccountStatus;
  registrationStatus: 'minimal' | 'complete';
  credentialsPending: boolean;
  createdDate: string;
  lastLogin?: string;
  strikeCount: number;
  strikeHistory: Array<{
    id: string;
    reason: string;
    assignedBy: string;
    assignedAt: string;
    receiptId?: string;
    status?: 'active' | 'revoked';
    revokedAt?: string | null;
    revokedBy?: string | null;
    revokedById?: string | null;
    revokedByName?: string | null;
    revokedReason?: string | null;
  }>;
  suspensionReason?: string | null;
  suspensionHistory?: Array<{
    id: string;
    action: 'CUSTOMER_SUSPENDED' | 'CUSTOMER_REINSTATED';
    status: 'suspended' | 'active';
    reason: string;
    assignedBy: string;
    assignedAt: string;
  }>;
  plots: CustomerDirectoryPlot[];
  plotsCount: number;
  installmentsPaidCount: number;
  installmentsDueCount: number;
  totalPaidAmount: number;
  totalOutstandingAmount: number;
}

export interface CreateMinimalBookingInput {
  plotId: string;
  customerName: string;
  phone?: string;
  email?: string;
  city: string;
  cnic?: string;
  nokCnic?: string;
  paymentReference?: string;
  paymentMethod?: 'Cash' | 'Bank' | 'Cheque';
  initialPaymentType?: 'Full Payment' | 'Halfyear Payment' | 'Down Payment';
  receiptFileUrl?: string;
  receiptStorageKey?: string;
  lockToken?: string;
  reservationId?: string;
  customerId?: string;
  matchedCustomerId?: string;
  plotPrice?: number;
}

export interface CompleteMemberRegistrationInput {
  customerId: string;
  cnic?: string;
  bookingId?: string;
  plotId?: string;
  city?: string;
  membershipNo: string;
  fatherOrHusbandName: string;
  phone: string;
  email?: string;
  mailingAddress: string;
  nokName: string;
  nokCnic: string;
  paymentType: 'one_time' | 'installment';
  portalPassword?: string;
  installmentPlan?: InstallmentPlanConfig;
  paperInstallmentRef?: string;
  applicantPhotoUrl?: string;
  cnicCopyUrl?: string;
  nokCnicCopyUrl?: string;
  plotPrice?: number;
  linkToCustomerId?: string;
  confirmMerge?: boolean;
}

// In-memory plot cache to support synchronous plot verification
let registeredPlotsCache: Plot[] = [];

export function setRegisteredPlotsCache(plots: Plot[]) {
  registeredPlotsCache = plots;
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem('pv_cached_plots', JSON.stringify(plots));
    } catch {
      // Storage unavailable or full
    }
  }
}

/**
 * Verify if a plot is officially registered in the Master Plan map.
 * Section 2.2.1 Prerequisite Check.
 */
export function verifyPlotRegistered(plotId: string): { exists: boolean; plot?: Plot } {
  const trimmed = plotId.trim().toLowerCase();
  if (!trimmed) return { exists: false };

  // Check in-memory cache
  let plot = registeredPlotsCache.find(
    (p) => p.id?.toLowerCase() === trimmed || p.plotNumber?.toLowerCase() === trimmed
  );

  // Fallback to session storage if cache empty in browser
  if (!plot && typeof window !== 'undefined') {
    try {
      const stored = sessionStorage.getItem('pv_cached_plots');
      if (stored) {
        registeredPlotsCache = JSON.parse(stored);
        plot = registeredPlotsCache.find(
          (p) => p.id?.toLowerCase() === trimmed || p.plotNumber?.toLowerCase() === trimmed
        );
      }
    } catch {
      // Ignore sessionStorage parsing errors
    }
  }

  return { exists: Boolean(plot), plot };
}

/**
 * Search existing customers by Name, Phone, or CNIC with disambiguating details.
 * Exception 4.9: Prevents attaching booking to the wrong "Muhammad Ali".
 */
export async function searchCustomers(
  session: AdminSession,
  query: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; customers: CustomerDisambiguation[]; error?: string; message?: string }> {
  const q = query.trim().toLowerCase();
  if (!q) {
    return { ok: true, customers: [] };
  }

  const res = await apiGet<any>(`/customers?search=${encodeURIComponent(q)}&pageSize=10`, session?.token, signal);
  if (!res.ok || !res.data || !res.data.customers) {
    return { ok: false, customers: [], error: res.error, message: res.error };
  }

  const matches = res.data.customers;

  const disambiguated: CustomerDisambiguation[] = matches.map((c: any) => {
    const propertiesCount = c.plotCount || 0;

    return {
      id: c.id,
      membershipNo: c.membershipNo || '',
      fullName: c.fullName,
      fatherOrHusbandName: c.fatherOrHusbandName,
      cnic: c.cnic,
      phone: c.phone || '',
      email: c.email || '',
      mailingAddress: c.mailingAddress || '',
      accountStatus: c.accountStatus || 'active',
      propertiesCount,
    };
  });

  return { ok: true, customers: disambiguated };
}

export interface PickerMember {
  id: string;
  fullName: string;
  membershipNo: string;
  cnic: string;
  phone: string;
  email: string;
  city: string;
  nokCnic?: string;
  nokName?: string;
  plotCount: number;
  registrationStatus?: 'minimal' | 'complete';
}

/**
 * Live Member Picker Search:
 * Matches full name, membership number, CNIC, and phone across all society members.
 * Accessible to both super_admin and sub_admin with booking/reserving permissions.
 */
export async function searchMembersForPicker(
  session: AdminSession | null,
  query: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; members: PickerMember[]; error?: string }> {
  const q = (query || '').trim();
  if (q.length < 2) {
    return { ok: true, members: [] };
  }

  if (signal?.aborted) {
    return { ok: false, members: [], error: 'REQUEST_ABORTED' };
  }

  // 1. Primary endpoint: /customers/picker-search
  const res = await apiGet<{ members: PickerMember[] }>(
    `/customers/picker-search?q=${encodeURIComponent(q)}`,
    session?.token,
    signal
  );

  if (res.ok && res.data && Array.isArray(res.data.members)) {
    return { ok: true, members: res.data.members };
  }

  if (res.error === 'REQUEST_ABORTED' || signal?.aborted) {
    return { ok: false, members: [], error: 'REQUEST_ABORTED' };
  }

  // 2. Resilient fallback: /customers?search= (only if not aborted)
  if (!signal?.aborted) {
    try {
      const fallbackRes = await apiGet<any>(
        `/customers?search=${encodeURIComponent(q)}&pageSize=8`,
        session?.token,
        signal
      );
      if (fallbackRes.ok && fallbackRes.data && Array.isArray(fallbackRes.data.customers)) {
        const mapped: PickerMember[] = fallbackRes.data.customers.map((c: any) => ({
          id: c.id,
          fullName: c.fullName,
          membershipNo: c.membershipNo || '',
          cnic: c.cnic,
          phone: c.phone || '',
          email: c.email || '',
          city: c.city || c.mailingAddress || '',
          nokCnic: c.nokCnic || '',
          nokName: c.nokName || '',
          plotCount: c.plotCount || c.propertiesCount || c.bookings?.length || 0,
          registrationStatus: c.registrationStatus || 'minimal',
        }));
        return { ok: true, members: mapped };
      }
    } catch {
      // Ignore fallback failure
    }
  }

  return { ok: false, members: [], error: res.error || 'Failed to search members' };
}

/**
 * Path A: Create new Customer account and attach first Plot Booking.
 */
export async function createCustomerWithBooking(
  session: AdminSession,
  input: CreateCustomerWithBookingInput
): Promise<{
  ok: boolean;
  customer?: Customer;
  booking?: Booking;
  plot?: any;
  receipt?: any;
  credentials?: { username: string; password: string };
  credentialsPending?: boolean;
  error?: string;
  reason?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  referenceId?: string;
}> {
  const payload = {
    plotId: input.plotId,
    paymentType: input.paymentType,
    membershipNo: input.membershipNo,
    fullName: input.fullName,
    fatherOrHusbandName: input.fatherOrHusbandName,
    cnic: input.cnic,
    phone: input.phone,
    email: input.email?.trim() || undefined,
    mailingAddress: input.mailingAddress,
    nokName: input.nokName,
    nokCnic: input.nokCnic,
    installmentPlan: input.installmentPlan,
    portalPassword: input.portalPassword,
    paperInstallmentRef: input.paperInstallmentRef,
    lockToken: input.lockToken,
    reservationId: input.reservationId,
    applicantPhotoUrl: input.applicantPhotoUrl,
    cnicCopyUrl: input.cnicCopyUrl,
    nokCnicCopyUrl: input.nokCnicCopyUrl,
    plotPrice: input.plotPrice,
  };

  const res = await apiPost<any>('/customers', payload, session?.token);
  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      reason: res.error,
      message: res.message || res.error || 'Failed to create customer with booking.',
      fieldErrors: res.fieldErrors,
      referenceId: res.referenceId,
    };
  }

  clearCachePrefix('/customers');
  clearCachePrefix('/me/plots');
  return {
    ok: true,
    customer: res.data.customer,
    booking: res.data.booking,
    plot: res.data.plot,
    receipt: res.data.receipt,
    credentials: res.data.credentials,
  };
}

/**
 * Path B: Add additional Plot Booking to an existing customer account.
 */
export async function addBookingToCustomer(
  session: AdminSession,
  input: AddBookingToCustomerInput
): Promise<{
  ok: boolean;
  booking?: Booking;
  plot?: any;
  receipt?: any;
  error?: string;
  reason?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  referenceId?: string;
}> {
  const payload = {
    plotId: input.plotId,
    paymentType: input.paymentType,
    installmentPlan: input.installmentPlan,
    paperInstallmentRef: input.paperInstallmentRef,
    lockToken: input.lockToken,
    reservationId: input.reservationId,
    plotPrice: input.plotPrice,
    applicantPhotoUrl: input.applicantPhotoUrl,
    nokName: input.nokName,
    nokCnic: input.nokCnic,
    fatherOrHusbandName: input.fatherOrHusbandName,
    mailingAddress: input.mailingAddress,
    city: input.city,
    phone: input.phone,
    email: input.email,
  };

  const res = await apiPost<any>(`/customers/${input.customerId}/bookings`, payload, session?.token);
  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      reason: res.error,
      message: res.message || res.error || 'Failed to add booking to customer.',
      fieldErrors: res.fieldErrors,
      referenceId: res.referenceId,
    };
  }

  clearCachePrefix('/customers');
  clearCachePrefix('/me/plots');
  return {
    ok: true,
    booking: res.data.booking,
    plot: res.data.plot,
    receipt: res.data.receipt,
  };
}

/**
 * Fetch profile for the currently logged-in customer.
 */
export async function getCustomerProfile(signal?: AbortSignal): Promise<{
  ok: boolean;
  data?: Customer;
  error?: string;
}> {
  const session = getActiveSession();
  if (!session || session.role !== 'customer') {
    return { ok: false, error: 'UNAUTHORIZED' };
  }

  const cacheKey = `/customers/${session.customerId}`;
  return fetchWith60sCache(
    cacheKey,
    async () => {
      const res = await apiGet<Customer>(`/customers/${session.customerId}`, session.token);
      if (!res.ok || !res.data) {
        if (res.status === 401) {
          handleMemberSessionExpired();
          throw new Error('MEMBER_SESSION_EXPIRED');
        }
        if (res.error === 'REQUEST_ABORTED') {
          throw new Error('REQUEST_ABORTED');
        }
        // Throw so the failed response is never cached
        throw new Error(res.error || 'FETCH_FAILED');
      }
      return { ok: true, data: res.data };
    },
    signal
  ).catch((err: any) => {
    if (err?.message === 'MEMBER_SESSION_EXPIRED') {
      return { ok: false, error: 'UNAUTHORIZED' } as { ok: boolean; error: string };
    }
    if (err?.message === 'REQUEST_ABORTED') {
      return { ok: false, error: 'REQUEST_ABORTED' } as { ok: boolean; error: string };
    }
    return { ok: false, error: err?.message || 'FETCH_FAILED' } as { ok: boolean; error: string };
  });
}

/**
 * Customer self-service profile update.
 */
export async function updateProfile(
  updates: Partial<Customer>
): Promise<{ ok: boolean; data?: Customer; error?: string; message?: string }> {
  const session = getActiveSession();
  if (!session || session.role !== 'customer') {
    return {
      ok: false,
      error: 'UNAUTHORIZED',
      message: 'You must be logged in as a member to update your profile.',
    };
  }

  const res = await apiPatch<any>(
    `/customers/${session.customerId}/profile`,
    updates,
    session.token
  );

  if (!res.ok) {
    return { ok: false, error: res.error, message: res.message || res.error };
  }

  clearCachePrefix(`/customers/${session.customerId}`);
  clearCachePrefix('/customers');
  return { ok: true, data: res.data?.customer || res.data };
}

/**
 * Customer password change.
 */
export async function changeCustomerPassword(
  customerId: string,
  currentPass: string,
  newPass: string
): Promise<{ ok: boolean; error?: string; message?: string }> {
  const session = getActiveSession();
  if (!session) {
    return {
      ok: false,
      error: 'UNAUTHORIZED',
      message: 'You must be logged in to change your password.',
    };
  }

  const res = await apiPost<{ ok: boolean; message?: string }>(
    `/customers/${customerId}/change-password`,
    { oldPassword: currentPass, newPassword: newPass },
    session.token
  );

  if (!res.ok) {
    return { ok: false, error: res.error, message: res.message || res.error };
  }

  return { ok: true, message: res.data?.message || 'Password changed successfully.' };
}

/**
 * Record first-login Terms & Conditions acceptance by the member.
 */
export async function acceptTermsAndConditions(
  customerId: string
): Promise<{ ok: boolean; error?: string }> {
  const session = getActiveSession();
  const res = await apiPost<any>(
    `/customers/${customerId}/accept-terms`,
    {},
    session?.token
  );
  if (!res.ok) {
    return { ok: false, error: res.error || 'Failed to record acceptance.' };
  }
  clearCachePrefix(`/customers/${customerId}`);
  clearCachePrefix('/customers');
  return { ok: true };
}

export async function resetCustomerPassword(
  session: AdminSession,
  customerId: string,
  _newPassword?: string // ignore; server generates
): Promise<{ ok: boolean; username?: string; newPassword?: string; error?: string; message?: string }> {
  const res = await apiPost<{ ok: boolean; username?: string; newPassword?: string }>(
    `/customers/${customerId}/reset-password`,
    {},
    session?.token
  );
  if (!res.ok) {
    return { ok: false, error: res.error, message: res.message || res.error };
  }
  return {
    ok: true,
    newPassword: (res.data as any)?.newPassword,
    username: (res.data as any)?.username,
  };
}

export async function getCustomersDirectory(
  session: AdminSession,
  params?: { page?: number; pageSize?: number; search?: string; status?: string },
  signal?: AbortSignal
): Promise<{ ok: boolean; customers: CustomerDirectoryEntry[]; total?: number; page?: number; pageSize?: number; counts?: { needsRegistration: number; setPlan: number }; error?: string; message?: string }> {
  const isSuper = session.role === 'super_admin';
  const hasViewPerm = Boolean(
    session.permissions?.can_view_customers || session.permissions?.can_create_customer
  );

  if (!isSuper && !hasViewPerm) {
    return {
      ok: false,
      customers: [],
      error: 'FORBIDDEN',
      message: 'You do not have permission to access the customer directory.',
    };
  }

  const queryParams = new URLSearchParams();
  if (params?.page) queryParams.append('page', params.page.toString());
  if (params?.pageSize) queryParams.append('pageSize', params.pageSize.toString());
  if (params?.search) queryParams.append('search', params.search);
  if (params?.status && params.status !== 'all') queryParams.append('status', params.status);

  const path = `/customers?${queryParams.toString()}`;
  const res = await apiGet<any>(path, session?.token, signal);
  if (!res.ok || !res.data) {
    return {
      ok: false,
      customers: [],
      error: res.error,
      message: res.error || 'Failed to fetch customer directory.',
    };
  }

  const enrichedList: CustomerDirectoryEntry[] = [];
  const serverCustomers = res.data.customers || [];

  for (const customer of serverCustomers) {
    enrichedList.push({
      id: customer.id,
      membershipNo:
        customer.membershipNo ||
        (customer.registrationStatus === 'minimal' ? 'PENDING' : ''),
      fullName: customer.fullName,
      fatherOrHusbandName: customer.fatherOrHusbandName,
      cnic: customer.cnic,
      email: customer.email || '',
      phone: customer.phone || '',
      city: customer.city || '',
      mailingAddress: customer.mailingAddress || '',
      nokName: customer.nokName,
      nokCnic: customer.nokCnic,
      applicantPhotoUrl: customer.applicantPhotoUrl,
      accountStatus: customer.accountStatus || 'active',
      registrationStatus: customer.registrationStatus || 'complete',
      credentialsPending: Boolean(customer.credentialsPending),
      createdDate: customer.createdDate || new Date().toISOString(),
      lastLogin: customer.lastLogin,
      strikeCount: customer.strikeCount || 0,
      strikeHistory: customer.strikeHistory || [],
      suspensionReason: customer.suspensionReason || null,
      suspensionHistory: customer.suspensionHistory || [],
      plots: customer.plots || [],
      plotsCount: customer.plotCount || (customer.plots?.length || 0),
      installmentsPaidCount: customer.installmentsPaidCount || 0,
      installmentsDueCount: customer.installmentsDueCount || 0,
      totalPaidAmount: customer.totalPaid || 0,
      totalOutstandingAmount: customer.outstandingTotal || 0,
    });
  }

  return { 
    ok: true, 
    customers: enrichedList,
    total: res.data.total,
    page: res.data.page,
    pageSize: res.data.pageSize,
    counts: res.data.counts || undefined,
  };
}

/**
 * Fetch a single customer by ID (Super Admin / Admin view).
 */
export async function getAdminCustomerById(
  session: AdminSession,
  customerId: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; data?: any; error?: string }> {
  const res = await apiGet<any>(`/customers/${customerId}`, session?.token, signal);
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error || 'Failed to fetch customer.' };
  }
  return { ok: true, data: res.data };
}

/**
 * Assign an administrative strike to a customer.
 */
export async function assignCustomerStrike(
  session: AdminSession,
  input: { customerId: string; reason: string; receiptId?: string }
): Promise<{ ok: boolean; customer?: Customer; error?: string; message?: string }> {
  const res = await apiPost<any>(
    `/customers/${input.customerId}/strikes`,
    { reason: input.reason, receiptId: input.receiptId },
    session?.token
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      message: res.error || 'Failed to assign strike.',
    };
  }

  return {
    ok: true,
    message: res.data.message || 'Strike assigned successfully.',
  };
}

/**
 * Revoke an individual administrative strike from a customer.
 */
export async function revokeCustomerStrike(
  session: AdminSession,
  input: { customerId: string; strikeId: string; reason: string }
): Promise<{ ok: boolean; strike?: any; strikeCount?: number; error?: string; message?: string }> {
  const res = await apiPost<any>(
    `/customers/${input.customerId}/strikes/${input.strikeId}/revoke`,
    { reason: input.reason },
    session?.token
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      message: res.error || 'Failed to revoke strike.',
    };
  }

  return {
    ok: true,
    strike: res.data.strike,
    strikeCount: res.data.strikeCount,
    message: res.data.message || 'Strike revoked successfully.',
  };
}

/**
 * Suspend or reactivate a Customer Portal account.
 */
export async function toggleCustomerSuspension(
  session: AdminSession,
  customerId: string,
  action: 'suspend' | 'activate',
  reason?: string
): Promise<{ ok: boolean; customer?: Customer; error?: string; message?: string }> {
  const res = await apiPost<any>(
    `/customers/${customerId}/suspend`,
    { action, reason },
    session?.token
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      message: res.error || 'Failed to modify suspension status.',
    };
  }

  return {
    ok: true,
    customer: res.data.customer,
    message: res.data.message || 'Customer account status updated successfully.',
  };
}

export async function issuePortalCredentials(
  session: AdminSession,
  customerId: string
): Promise<{
  ok: boolean;
  username?: string;
  password?: string;
  customer?: Customer;
  error?: string;
  reason?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  referenceId?: string;
}> {
  const res = await apiPost<{ ok: boolean; username?: string; password?: string }>(
    `/customers/${customerId}/issue-credentials`,
    {},
    session?.token
  );
  if (!res.ok) {
    return { ok: false, error: res.error, message: res.message || res.error };
  }
  return {
    ok: true,
    username: (res.data as any)?.username,
    password: (res.data as any)?.password,
  };
}

export async function deleteCustomer(
  session: AdminSession,
  customerId: string
): Promise<{ ok: boolean; error?: string; message?: string }> {
  const res = await apiDelete<{ ok: boolean; deletedId?: string }>(
    `/customers/${customerId}`,
    session?.token
  );
  if (!res.ok) {
    return { ok: false, error: res.error, message: res.message || res.error };
  }
  return { ok: true };
}

/**
 * Sub Admin Quick Booking Flow (Minimal Customer Registration).
 */
export async function createMinimalBooking(
  session: AdminSession,
  input: CreateMinimalBookingInput
): Promise<{
  ok: boolean;
  status?: number;
  customer?: Customer;
  booking?: Booking;
  error?: string;
  reason?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  referenceId?: string;
}> {
  const payload = {
    ...input,
    cnic: input.cnic ? formatCnic(input.cnic) : input.cnic,
    nokCnic: input.nokCnic ? formatCnic(input.nokCnic) : undefined,
  };
  const res = await apiPost<any>('/customers/minimal-booking', payload, session?.token);
  if (!res.ok || !res.data) {
    return {
      ok: false,
      status: res.status,
      error: res.error,
      reason: res.error,
      message: res.message || res.error || 'Failed to create minimal booking.',
      fieldErrors: res.fieldErrors,
      referenceId: res.referenceId,
    };
  }

  return {
    ok: true,
    customer: res.data.customer,
    booking: res.data.booking,
  };
}

/**
 * Super Admin Action: Complete Member Registration.
 */
export async function completeMemberRegistration(
  session: AdminSession,
  input: CompleteMemberRegistrationInput
): Promise<{
  ok: boolean;
  customer?: Customer;
  booking?: Booking;
  plot?: any;
  receipt?: any;
  credentials?: { username: string; password: string };
  error?: string;
  reason?: string;
  message?: string;
  details?: any;
  existingMember?: any;
  fieldErrors?: Record<string, string>;
  referenceId?: string;
}> {
  const { customerId, ...body } = input;
  const res = await apiPost<any>(
    `/customers/${customerId}/complete-registration`,
    body,
    session?.token
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      reason: res.error,
      message: res.error || 'Failed to complete member registration.',
      details: res.details,
      existingMember: res.details?.existingMember,
      fieldErrors: res.fieldErrors,
      referenceId: res.referenceId,
    };
  }

  clearCachePrefix('/customers');
  clearCachePrefix('/me/plots');
  return {
    ok: true,
    customer: res.data.customer,
    booking: res.data.booking,
    plot: res.data.plot,
    receipt: res.data.receipt,
    credentials: res.data.credentials,
    message: res.data.message,
  };
}


/**
 * Set payment plan on an existing held plot for an already registered member (Super Admin only).
 */
export async function setPaymentPlanForHeldPlot(
  session: AdminSession,
  customerId: string,
  plotId: string,
  input: SetPaymentPlanInput
): Promise<{ ok: boolean; data?: any; error?: string; message?: string; fieldErrors?: Record<string, string>; referenceId?: string }> {
  try {
    const res = await apiPost<any>(
      `/customers/${customerId}/plots/${plotId}/payment-plan`,
      input,
      session.token
    );
    if (res.data) {
      clearCachePrefix('/customers');
      clearCachePrefix('/me/plots');
      return { ok: true, data: res.data };
    }
    return {
      ok: false,
      error: res.error || 'FAILED_TO_SET_PLAN',
      message: res.message || 'Failed to set payment plan.',
      fieldErrors: res.fieldErrors,
      referenceId: res.referenceId,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err.error || 'FAILED_TO_SET_PLAN',
      message: err.message || 'Failed to set payment plan.',
      fieldErrors: err.fieldErrors,
      referenceId: err.referenceId,
    };
  }
}

export interface CustomerCandidate {
  id: string;
  fullName: string;
  membershipNo: string | null;
  cnic: string | null;
  phone: string | null;
  email: string | null;
  city: string | null;
  registrationStatus: string;
}

export interface CustomerMatchResponse {
  cnicMatch: CustomerCandidate | null;
  phoneMatch: CustomerCandidate | null;
  nameMatches: CustomerCandidate[];
}

export async function matchCustomer(
  session: AdminSession,
  query: { cnic?: string; phone?: string; name?: string },
  signal?: AbortSignal
): Promise<{ ok: boolean; data?: CustomerMatchResponse; error?: string }> {
  const params = new URLSearchParams();
  if (query.cnic) params.set('cnic', query.cnic);
  if (query.phone) params.set('phone', query.phone);
  if (query.name) params.set('name', query.name);

  const res = await apiGet<CustomerMatchResponse>(
    `/customers/match?${params.toString()}`,
    session?.token,
    signal
  );
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error || 'Failed to match member' };
  }
  return { ok: true, data: res.data };
}

/**
 * Fetch focused printable installment plan for a specific booking.
 */
export async function getBookingInstallmentPlan(
  session: AdminSession | null,
  customerId: string,
  bookingId: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; data?: any; error?: string; status?: number }> {
  const res = await apiGet<any>(
    `/customers/${customerId}/bookings/${bookingId}/plan`,
    session?.token,
    signal
  );
  if (!res.ok || !res.data) {
    return { ok: false, error: res.error || 'Failed to fetch installment plan.', status: res.status };
  }
  return { ok: true, data: res.data };
}

/**
 * Explicit, authorized recovery for a missing booking receipt.
 */
export async function recoverBookingReceipt(
  session: AdminSession | null,
  customerId: string,
  bookingId: string
): Promise<{ ok: boolean; receipt?: any; recovered?: boolean; error?: string; message?: string }> {
  try {
    const res = await apiPost<any>(
      `/customers/${customerId}/bookings/${bookingId}/receipt/recover`,
      {},
      session?.token
    );
    if (res.data?.ok && res.data.receipt) {
      clearCachePrefix('/customers');
      clearCachePrefix('/me/plots');
      return { ok: true, receipt: res.data.receipt, recovered: res.data.recovered };
    }
    return {
      ok: false,
      error: res.error || 'FAILED_TO_RECOVER_RECEIPT',
      message: res.message || 'Could not recover official receipt for this booking.',
    };
  } catch (err: any) {
    return {
      ok: false,
      error: 'NETWORK_ERROR',
      message: err.message || 'Network error during receipt recovery.',
    };
  }
}
