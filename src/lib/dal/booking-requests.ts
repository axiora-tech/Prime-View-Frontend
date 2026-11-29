import { AdminSession } from '@/lib/mock/types';
import { apiGet, apiPost } from '@/lib/api';

export interface BookingRequestItem {
  id: string;
  plotId: string;
  plotNumber?: string;
  blockName?: string;
  plotSize?: string;
  plotPrice?: number;
  officialPriceAtSubmission?: number;
  priceChangeReason?: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail?: string | null;
  customerCnic?: string | null;
  customerCity: string;
  price: number;
  paymentReference: string;
  paymentMethod?: string | null;
  initialPaymentType?: string | null;
  receiptFileUrl?: string | null;
  matchedCustomerId?: string | null;
  reservationId?: string | null;
  requestedByAdminId: string;
  requestedByAdminName?: string;
  status: 'pending' | 'approved' | 'rejected' | 'cancelled';
  rejectionReason?: string | null;
  createdAt: string;
  updatedAt: string;
  decidedAt?: string | null;
  decidedByAdminId?: string | null;
  decidedByAdminName?: string | null;
  bookingId?: string | null;
}

export interface CreateBookingRequestInput {
  plotId: string;
  customerName: string;
  phone: string;
  email?: string;
  city: string;
  cnic?: string;
  paymentReference?: string;
  paymentMethod?: 'Cash' | 'Bank' | 'Cheque';
  initialPaymentType?: 'Full Payment' | 'Halfyear Payment' | 'Down Payment';
  receiptFileUrl?: string;
  receiptStorageKey?: string;
  price: number;
  priceChangeReason?: string;
  matchedCustomerId?: string;
  lockToken?: string;
  reservationId?: string;
}

export interface BookingRequestsListResponse {
  ok: boolean;
  requests: BookingRequestItem[];
  total: number;
  pendingCount?: number;
  error?: string;
  message?: string;
}

/**
 * Sub-admin: submit a new booking request for super-admin review.
 */
export async function createBookingRequest(
  session: AdminSession,
  input: CreateBookingRequestInput
): Promise<{
  ok: boolean;
  request?: BookingRequestItem;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  referenceId?: string;
}> {
  const res = await apiPost<{ ok: boolean; request: BookingRequestItem }>(
    '/booking-requests',
    input,
    session?.token
  );
  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      message: res.message || res.error || 'Failed to submit booking request.',
      fieldErrors: res.fieldErrors,
      referenceId: res.referenceId,
    };
  }

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({
        type: 'BOOKING_REQUEST_CREATED',
        requestId: res.data.request?.id,
        plotId: res.data.request?.plotId,
      });
      channel.close();
    } catch {}
  }

  return {
    ok: true,
    request: res.data.request,
  };
}

/**
 * Sub-admin: get booking requests created by current sub-admin.
 */
export async function getMyBookingRequests(
  session: AdminSession,
  params?: { status?: string; page?: number; pageSize?: number },
  signal?: AbortSignal
): Promise<BookingRequestsListResponse> {
  const query = new URLSearchParams();
  if (params?.status && params.status !== 'all') query.set('status', params.status);
  if (params?.page) query.set('page', String(params.page));
  if (params?.pageSize) query.set('pageSize', String(params.pageSize));

  const res = await apiGet<any>(
    `/booking-requests/my?${query.toString()}`,
    session?.token,
    signal
  );
  if (!res.ok || !res.data) {
    return {
      ok: false,
      requests: [],
      total: 0,
      error: res.error,
      message: res.error || 'Failed to fetch your booking requests.',
    };
  }
  return {
    ok: true,
    requests: res.data.requests || [],
    total: res.data.total || 0,
    pendingCount: res.data.pendingCount,
  };
}

/**
 * Super-admin: get all booking requests with filtering & pagination.
 */
export async function getAllBookingRequests(
  session: AdminSession,
  params?: { status?: string; page?: number; pageSize?: number },
  signal?: AbortSignal
): Promise<BookingRequestsListResponse> {
  const query = new URLSearchParams();
  if (params?.status && params.status !== 'all') query.set('status', params.status);
  if (params?.page) query.set('page', String(params.page));
  if (params?.pageSize) query.set('pageSize', String(params.pageSize));

  const res = await apiGet<any>(
    `/booking-requests?${query.toString()}`,
    session?.token,
    signal
  );
  if (!res.ok || !res.data) {
    return {
      ok: false,
      requests: [],
      total: 0,
      error: res.error,
      message: res.error || 'Failed to fetch booking requests.',
    };
  }
  return {
    ok: true,
    requests: res.data.requests || [],
    total: res.data.total || 0,
    pendingCount: res.data.pendingCount,
  };
}

/**
 * Sub-admin: cancel an active pending request.
 */
export async function cancelBookingRequest(
  session: AdminSession,
  requestId: string
): Promise<{ ok: boolean; error?: string; message?: string }> {
  const res = await apiPost<{ ok: boolean; message?: string }>(
    `/booking-requests/${requestId}/cancel`,
    {},
    session?.token
  );
  if (!res.ok) {
    return { ok: false, error: res.error, message: res.error || 'Failed to cancel request.' };
  }

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({
        type: 'BOOKING_REQUEST_CANCELLED',
        requestId,
      });
      channel.close();
    } catch {}
  }

  return { ok: true, message: res.data?.message };
}

/**
 * Super-admin: approve booking request idempotently.
 */
export async function approveBookingRequest(
  session: AdminSession,
  requestId: string
): Promise<{ ok: boolean; bookingId?: string; customerId?: string; alreadyApproved?: boolean; status?: number; error?: string; message?: string }> {
  const res = await apiPost<{ ok: boolean; bookingId?: string; customerId?: string; alreadyApproved?: boolean; message?: string }>(
    `/booking-requests/${requestId}/approve`,
    {},
    session?.token
  );
  if (!res.ok) {
    const errorMsg =
      (res.details && typeof res.details === 'object' && ((res.details as any).message || (res.details as any).error)) ||
      res.message ||
      res.error ||
      'Failed to approve request.';
    return {
      ok: false,
      status: res.status,
      error: (res.details as any)?.error || res.error,
      message: errorMsg,
    };
  }

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({
        type: 'BOOKING_REQUEST_APPROVED',
        requestId,
        bookingId: res.data?.bookingId,
      });
      channel.close();
    } catch {}
  }

  return {
    ok: true,
    bookingId: res.data?.bookingId,
    customerId: res.data?.customerId,
    alreadyApproved: Boolean(res.data?.alreadyApproved),
    message: res.data?.message,
  };
}

/**
 * Super-admin: reject booking request with required reason.
 */
export async function rejectBookingRequest(
  session: AdminSession,
  requestId: string,
  reason: string
): Promise<{ ok: boolean; error?: string; message?: string }> {
  const res = await apiPost<{ ok: boolean; message?: string }>(
    `/booking-requests/${requestId}/reject`,
    { reason },
    session?.token
  );
  if (!res.ok) {
    return { ok: false, error: res.error, message: res.error || 'Failed to reject request.' };
  }

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({
        type: 'BOOKING_REQUEST_REJECTED',
        requestId,
      });
      channel.close();
    } catch {}
  }

  return { ok: true, message: res.data?.message };
}
