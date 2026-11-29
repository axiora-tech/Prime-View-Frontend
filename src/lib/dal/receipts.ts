import { AdminSession, ReceiptSubmission, ReceiptStatus } from '../mock/types';
import { apiGet, apiGetRaw, apiPost, getAdminToken, getMemberToken } from '../api';
import { handleMemberSessionExpired, getActiveSession } from './auth';
import { getCache, setCache, clearCachePrefix } from './apiCache';
import { compressImageFile } from '@/lib/utils/imageCompression';

export interface SubmitReceiptInput {
  plotId: string;
  paymentType: 'installment' | 'one_time';
  installmentNumber?: number;
  amount: number;
  depositoryBank: string;
  bankName?: string;
  transactionRef: string;
  paymentDate: string;
  receiptFileUrl: string;
  receiptFileName: string;
  notes?: string;
  paymentKind?: 'regular' | 'balloon';
  previewData?: any;
  replacesReceiptId?: string | null;
}

export const DISALLOWED_EXECUTABLE_MESSAGE =
  'This file was not accepted. A receipt must be a photo or a PDF. This file contains program content, so it cannot be uploaded.';

export async function isExecutableReceiptFile(file: File): Promise<boolean> {
  try {
    const slice = file.slice(0, 512);
    const buffer = await slice.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    // MZ header (EXE, DLL)
    if (bytes.length >= 2 && bytes[0] === 0x4d && bytes[1] === 0x5a) return true;
    // ELF header (Linux executable)
    if (bytes.length >= 4 && bytes[0] === 0x7f && bytes[1] === 0x45 && bytes[2] === 0x4c && bytes[3] === 0x46) return true;
    // Mach-O headers (macOS executable)
    if (bytes.length >= 4) {
      if (
        (bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && bytes[3] === 0xce) ||
        (bytes[0] === 0xce && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe) ||
        (bytes[0] === 0xfe && bytes[1] === 0xed && bytes[2] === 0xfa && bytes[3] === 0xcf) ||
        (bytes[0] === 0xcf && bytes[1] === 0xfa && bytes[2] === 0xed && bytes[3] === 0xfe)
      ) {
        return true;
      }
    }
    // Script / HTML detection
    const text = new TextDecoder().decode(bytes).toLowerCase();
    if (
      text.includes('<html') ||
      text.includes('<script') ||
      text.includes('<?php') ||
      text.includes('<svg') ||
      text.includes('javascript:')
    ) {
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

/**
 * Submit a customer payment receipt for verification.
 * Calls backend POST /receipts with member JWT token.
 */
export async function submitPaymentReceipt(
  _customerId: string,
  input: SubmitReceiptInput
): Promise<{
  ok: boolean;
  receipt?: ReceiptSubmission;
  error?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  referenceId?: string;
}> {
  const token = getMemberToken();
  const bank = (input.depositoryBank || input.bankName || '').trim();

  const payload = {
    plotId: input.plotId,
    paymentType: input.paymentType,
    installmentNumber: input.installmentNumber ? Number(input.installmentNumber) : undefined,
    amount: Number(input.amount),
    depositoryBank: bank,
    transactionRef: input.transactionRef.trim(),
    paymentDate: input.paymentDate,
    receiptFileUrl: input.receiptFileUrl,
    receiptFileName: input.receiptFileName,
    notes: input.notes?.trim(),
    paymentKind: input.paymentKind,
    previewData: input.previewData,
    replacesReceiptId: input.replacesReceiptId || undefined,
  };

  const res = await apiPost<{ receipt: ReceiptSubmission }>('/receipts', payload, token || undefined);

  if (!res.ok) {
    const rawMsg = `${res.message || ''} ${res.error || ''}`.toLowerCase();
    const isExec =
      rawMsg.includes('disallowed_executable_content') ||
      rawMsg.includes('program content') ||
      rawMsg.includes('disallowed executable');
    const msg = isExec ? DISALLOWED_EXECUTABLE_MESSAGE : (res.message || res.error || 'Failed to submit payment receipt.');
    return {
      ok: false,
      error: msg,
      message: msg,
      fieldErrors: res.fieldErrors,
      referenceId: res.referenceId,
    };
  }

  const receipt = (res.data as any)?.receipt || res.data;
  const cleanReceipt = cleanReceiptDate(receipt);

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({
        type: 'RECEIPT_SUBMITTED',
        receipt: cleanReceipt,
      });
      channel.close();
    } catch {
      // ignore
    }
  }

  if (cleanReceipt?.customerId) {
    clearMemberReceiptsCache(cleanReceipt.customerId);
  } else {
    clearMemberReceiptsCache();
  }

  return { ok: true, receipt: cleanReceipt };
}

export async function getBalloonPreview(plotId: string, amount: number, bookingId?: string, signal?: AbortSignal) {
  const token = getMemberToken();
  const params = new URLSearchParams();
  if (plotId) params.set('plotId', plotId);
  if (bookingId) params.set('bookingId', bookingId);
  params.set('amount', String(amount));
  const res = await apiGet<any>(`/receipts/balloon-preview?${params.toString()}`, token || undefined, signal);
  return res;
}

export function getMemberReceiptsCacheKey(customerId?: string): string | null {
  const cId = customerId || getActiveSession()?.customerId;
  return cId ? `/receipts/me:${cId}` : null;
}

export function getCachedMemberReceipts(customerId?: string): ReceiptSubmission[] | null {
  const key = getMemberReceiptsCacheKey(customerId);
  return key ? getCache<ReceiptSubmission[]>(key, true) : null;
}

export function clearMemberReceiptsCache(customerId?: string): void {
  const key = getMemberReceiptsCacheKey(customerId);
  if (key) {
    clearCachePrefix(key);
  } else {
    clearCachePrefix('/receipts/me:');
  }
}

function cleanReceiptDate(r: any): any {
  if (!r) return r;
  return {
    ...r,
    paymentDate: r.paymentDate ? String(r.paymentDate).split('T')[0] : '',
  };
}

/**
 * Get all receipts submitted by the authenticated customer.
 * Cached in apiCache keyed by customerId (/receipts/me:${customerId}).
 * Calls backend GET /receipts/me.
 */
export async function getCustomerReceipts(customerId?: string, signal?: AbortSignal): Promise<ReceiptSubmission[]> {
  const session = getActiveSession();
  const effectiveCustomerId = customerId || session?.customerId;
  const cacheKey = getMemberReceiptsCacheKey(effectiveCustomerId);

  const token = getMemberToken();
  const res = await apiGet<{ receipts: ReceiptSubmission[] }>('/receipts/me', token || undefined, signal);
  if (!res.ok || !res.data) {
    // 401 from server: session expired — sign out and redirect
    if (res.status === 401) {
      handleMemberSessionExpired();
      throw new Error('Your session has expired. Please sign in again.');
    }
    const errMsg = res.message || res.error || 'Failed to load receipts.';
    throw new Error(errMsg);
  }
  const list = Array.isArray(res.data) ? res.data : (res.data as any).receipts || [];
  const cleaned = list.map(cleanReceiptDate);

  if (cacheKey) {
    setCache(cacheKey, cleaned);
  }

  return cleaned;
}

/**
 * Get all receipts for admin verification (gated by Receipt Verification Authority).
 * Calls backend GET /receipts?status=...
 */
export async function getAdminReceipts(
  session: AdminSession,
  statusFilter?: ReceiptStatus | 'all',
  page?: number,
  pageSize?: number,
  search?: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; receipts?: ReceiptSubmission[]; totalCount?: number; error?: string; message?: string }> {
  const queryParams = new URLSearchParams();
  if (statusFilter && statusFilter !== ('all' as any)) queryParams.set('status', statusFilter);
  if (page) queryParams.set('page', page.toString());
  if (pageSize) queryParams.set('pageSize', pageSize.toString());
  if (search) queryParams.set('search', search);

  const queryString = queryParams.toString();
  const endpoint = queryString ? `/receipts?${queryString}` : '/receipts';

  const res = await apiGet<{ receipts: ReceiptSubmission[]; totalCount?: number; total?: number }>(
    endpoint,
    session.token || getAdminToken() || undefined,
    signal
  );

  if (!res.ok) {
    return {
      ok: false,
      receipts: [],
      error: res.error || 'FETCH_FAILED',
      message: res.message || 'Failed to fetch receipts.',
    };
  }

  const list = Array.isArray(res.data) ? res.data : (res.data as any)?.receipts || [];
  return { ok: true, receipts: list.map(cleanReceiptDate), totalCount: res.data?.totalCount || res.data?.total || 0 };
}

export interface RecordManualPaymentInput {
  customerId: string;
  plotId: string;
  amount: number;
  paymentDate: string;
  paymentMethod: 'cash' | 'bank';
  bankName?: string;
  transactionRef?: string;
  receiptFileUrl?: string;
  receiptFileName?: string;
  notes?: string;
}

/**
 * Record a manual payment directly from the Admin Receipt Verification Desk.
 * Calls backend POST /receipts/manual-payment.
 */
export async function recordManualPayment(
  session: AdminSession,
  input: RecordManualPaymentInput,
  idempotencyKey?: string
): Promise<{ ok: boolean; receipt?: any; error?: string; message?: string }> {
  const headers: Record<string, string> = {};
  if (idempotencyKey) {
    headers['Idempotency-Key'] = idempotencyKey;
  }
  const res = await apiPost<{ receipt: any }>(
    '/receipts/manual-payment',
    input,
    session.token || getAdminToken() || undefined,
    headers
  );
  if (!res.ok) {
    return {
      ok: false,
      error: res.error || res.message || 'Failed to record manual payment.',
      message: res.message || res.error || 'Failed to record manual payment.',
    };
  }
  const cleanReceipt = cleanReceiptDate((res.data as any)?.receipt || res.data);
  clearCachePrefix('/receipts:');
  clearCachePrefix(`/receipts/me:${input.customerId}`);
  clearCachePrefix(`/customers/${input.customerId}`);
  return { ok: true, receipt: cleanReceipt };
}

/**
 * Preview waterfall allocation for a plot under admin session.
 */
export async function getAdminBalloonPreview(
  session: AdminSession,
  plotId: string,
  amount: number,
  customerId?: string,
  bookingId?: string,
  signal?: AbortSignal
) {
  const params = new URLSearchParams();
  if (plotId) params.set('plotId', plotId);
  if (bookingId) params.set('bookingId', bookingId);
  if (customerId) params.set('customerId', customerId);
  params.set('amount', String(amount));
  const res = await apiGet<any>(
    `/receipts/balloon-preview?${params.toString()}`,
    session.token || getAdminToken() || undefined,
    signal
  );
  return res;
}

/**
 * Verify and a submitted payment receipt.
 * Calls backend POST /receipts/:id/verify.
 */
export async function verifyReceipt(
  session: AdminSession,
  receiptId: string,
  notes?: string,
  confirmPreviewDrift?: boolean,
  idempotencyKey?: string
): Promise<{ ok: boolean; receipt?: ReceiptSubmission; error?: string; message?: string; newPreview?: any }> {
  const extraHeaders: Record<string, string> = {};
  if (idempotencyKey) {
    extraHeaders['Idempotency-Key'] = idempotencyKey;
  }

  const res = await apiPost<{ receipt: ReceiptSubmission }>(
    `/receipts/${receiptId}/verify`,
    { notes, confirmPreviewDrift },
    session.token || getAdminToken() || undefined,
    extraHeaders
  );

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || 'VERIFY_FAILED',
      message: res.message || 'Failed to verify payment slip.',
      newPreview: res.details?.newPreview,
    };
  }

  const receipt = (res.data as any)?.receipt || res.data;
  const cleanReceipt = cleanReceiptDate(receipt);

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({
        type: 'RECEIPT_VERIFIED',
        receiptId,
        receipt: cleanReceipt,
        customerId: (receipt as any)?.customerId,
      });
      channel.postMessage({
        type: 'PAYMENT_RECORD_UPDATED',
        receiptId,
        customerId: (receipt as any)?.customerId,
        bookingId: (receipt as any)?.bookingId,
        plotId: (receipt as any)?.plotId,
      });
      channel.close();
    } catch {
      // ignore
    }
  }

  return { ok: true, receipt: cleanReceipt };
}

export interface RejectReceiptOptions {
  reason: string;
  assignStrike?: boolean;
  strikeReason?: string;
}

/**
 * Reject a submitted payment receipt with reason.
 * Calls backend POST /receipts/:id/reject.
 */
export async function rejectReceipt(
  session: AdminSession,
  receiptId: string,
  options: RejectReceiptOptions | string
): Promise<{
  ok: boolean;
  receipt?: ReceiptSubmission;
  strikeAssigned?: boolean;
  error?: string;
  message?: string;
}> {
  const reasonStr = typeof options === 'string' ? options : options.reason;
  const shouldAssignStrike = typeof options === 'object' && Boolean(options.assignStrike);
  const strikeReasonStr =
    typeof options === 'object' && options.strikeReason
      ? options.strikeReason
      : reasonStr || 'Unverified / invalid payment deposit receipt';

  const payload = {
    reason: reasonStr.trim(),
    assignStrike: shouldAssignStrike,
    strikeReason: strikeReasonStr.trim(),
  };

  const res = await apiPost<{ receipt: ReceiptSubmission; strikeAssigned?: boolean }>(
    `/receipts/${receiptId}/reject`,
    payload,
    session.token || getAdminToken() || undefined
  );

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || 'REJECT_FAILED',
      message: res.message || 'Failed to reject payment receipt.',
    };
  }

  const receipt = (res.data as any)?.receipt || res.data;
  const cleanReceipt = cleanReceiptDate(receipt);
  const strikeAssigned = Boolean((res.data as any)?.strikeAssigned ?? shouldAssignStrike);

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({
        type: 'RECEIPT_REJECTED',
        receiptId,
        receipt: cleanReceipt,
        customerId: (receipt as any)?.customerId,
      });
      channel.close();
    } catch {
      // ignore
    }
  }

  return { ok: true, receipt: cleanReceipt, strikeAssigned };
}

export interface PublicSlipVerification {
  exists: boolean;
  status: 'verified' | 'pending' | 'rejected' | 'not_found' | 'integrity_mismatch' | 'cancelled' | 'replaced' | 'payment_reversed';
  slipNumber?: string;
  cancelledAt?: string | null;
  replacedBySlipNumber?: string | null;
  currentVerificationUrl?: string | null;
  memberDisplayName?: string;
  customerName?: string | null;
  fatherOrHusbandName?: string | null;
  customerCnic?: string | null;
  cnic?: string | null;
  membershipNo?: string | null;
  plotNumber?: string | null;
  blockName?: string | null;
  plotSize?: string | null;
  plotCategory?: string | null;
  feeType?: string | null;
  paymentType?: string | null;
  installmentNumber?: number | null;
  installmentLabel?: string | null;
  paymentDetails?: string;
  amount?: number;
  paymentDate?: string;
  securityHash?: string | null;
  securityHashDisplay?: string | null;
  hashKeyVersion?: number | null;
  depositoryBank?: string | null;
  bankName?: string | null;
  paymentMode?: 'Cash' | 'Bank' | 'Cheque' | string | null;
  transactionRef?: string | null;
  transactionReference?: string | null;
  depositDate?: string | null;
  verifiedAt?: string | null;
  issuer?: string | null;
  receiptType?: 'manual' | string | null;
}

/**
 * Verifies a receipt publicly using its slip number.
 * Calls backend GET /receipts/verify/:slipNumber (PUBLIC).
 */
export async function verifySlipPublic(
  slipNumber: string
): Promise<PublicSlipVerification> {
  const cleanParam = encodeURIComponent((slipNumber || '').trim());
  const res = await apiGet<PublicSlipVerification>(`/receipts/verify/${cleanParam}`);
  if (!res.ok) {
    if (res.status === 404) {
      return { exists: false, status: 'not_found' };
    }
    throw new Error(res.error || res.message || 'Verification service temporarily unavailable.');
  }
  if (!res.data) {
    throw new Error('Verification data missing from server response.');
  }
  return res.data;
}

/**
 * Upload a receipt file to the private 'receipts' bucket via presigned upload URL.
 * Returns the storage key to be saved on the receipt row (no data: URL).
 */
export async function uploadReceiptFileToStorage(
  file: File
): Promise<{ ok: boolean; storageKey?: string; error?: string }> {
  if (await isExecutableReceiptFile(file)) {
    return {
      ok: false,
      error: DISALLOWED_EXECUTABLE_MESSAGE,
    };
  }

  // Automatically compress and resize image files before storage upload
  const processedFile = await compressImageFile(file, 1200, 0.82);

  const token = getMemberToken() || getAdminToken();
  const presignedRes = await apiPost<any>(
    '/storage/presigned-url',
    {
      bucket: 'receipts',
      fileName: processedFile.name,
      fileType: processedFile.type || 'image/jpeg',
      fileSizeKb: Math.max(1, Math.ceil(processedFile.size / 1024)),
    },
    token || undefined
  );

  if (!presignedRes.ok || !presignedRes.data?.uploadUrl) {
    return {
      ok: false,
      error: presignedRes.error || presignedRes.message || 'Failed to acquire upload authorization.',
    };
  }

  const { uploadUrl, key, method, headers } = presignedRes.data;

  try {
    const uploadRes = await fetch(uploadUrl, {
      method: method || 'PUT',
      headers: {
        'Content-Type': processedFile.type || 'image/jpeg',
        ...(headers || {}),
      },
      body: processedFile,
    });

    if (!uploadRes.ok) {
      return {
        ok: false,
        error: `File upload failed with status ${uploadRes.status}`,
      };
    }

    return {
      ok: true,
      storageKey: key,
    };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'Network error during file upload.',
    };
  }
}

/**
 * Retrieve the viewable/signed file URL for a receipt on demand.
 * Calls backend GET /receipts/:id/file.
 */
export async function getReceiptFileUrl(
  receiptId: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; fileUrl?: string; error?: string }> {
  const token = getAdminToken() || getMemberToken();
  const res = await apiGet<{ ok: boolean; receiptFileUrl: string }>(
    `/receipts/${receiptId}/file`,
    token || undefined,
    signal
  );

  if (!res.ok || !res.data?.receiptFileUrl) {
    return {
      ok: false,
      error: res.error || res.message || 'Failed to load receipt file.',
    };
  }

  return { ok: true, fileUrl: res.data.receiptFileUrl };
}

/**
 * Retrieve a secure, temporary signed viewing URL for a file stored in private storage (e.g. 'receipts').
 * Calls backend GET /storage/signed-view-url?bucket=...&key=...
 */
export async function getSignedStorageUrl(
  bucket: string,
  key: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; viewUrl?: string; error?: string }> {
  const token = getAdminToken() || getMemberToken();
  const cleanKey = key.startsWith(`${bucket}/`) ? key.slice(bucket.length + 1) : key;
  const res = await apiGet<{ ok: boolean; viewUrl: string }>(
    `/storage/signed-view-url?bucket=${encodeURIComponent(bucket)}&key=${encodeURIComponent(cleanKey)}`,
    token || undefined,
    signal
  );

  if (!res.ok || !res.data?.viewUrl) {
    return {
      ok: false,
      error: res.error || res.message || 'Failed to load document from storage.',
    };
  }

  return { ok: true, viewUrl: res.data.viewUrl };
}

export interface CancelReceiptPayload {
  reasonCode: 'administrative_error' | 'duplicate_receipt';
  reason: string;
}

/**
 * Cancel an already verified receipt (super_admin only).
 * Calls backend POST /receipts/:id/cancel with Idempotency-Key.
 */
export async function cancelReceipt(
  session: AdminSession,
  receiptId: string,
  payload: CancelReceiptPayload,
  idempotencyKey?: string
): Promise<{ ok: boolean; receipt?: ReceiptSubmission; error?: string; message?: string }> {
  const extraHeaders: Record<string, string> = {};
  if (idempotencyKey) {
    extraHeaders['Idempotency-Key'] = idempotencyKey;
  }

  const res = await apiPost<{ receipt: ReceiptSubmission }>(
    `/receipts/${receiptId}/cancel`,
    payload,
    session.token || getAdminToken() || undefined,
    extraHeaders
  );

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || 'CANCEL_FAILED',
      message: res.message || 'Failed to cancel receipt.',
    };
  }

  const receipt = (res.data as any)?.receipt || res.data;
  const cleanReceipt = cleanReceiptDate(receipt);

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({
        type: 'RECEIPT_CANCELLED',
        receiptId,
        receipt: cleanReceipt,
        customerId: (cleanReceipt as any)?.customerId,
      });
      channel.close();
    } catch {
      // ignore
    }
  }

  return { ok: true, receipt: cleanReceipt };
}

/**
 * Fetch the number of unread receipt updates for the authenticated member.
 * Calls backend GET /receipts/unread-count?since=...
 * The count is derived directly from saved database records.
 */
export async function getUnreadReceiptsCount(since?: string, signal?: AbortSignal): Promise<number> {
  const token = getMemberToken();
  if (!token) return 0;
  const params = new URLSearchParams();
  if (since) params.set('since', since);
  const endpoint = params.toString() ? `/receipts/unread-count?${params.toString()}` : '/receipts/unread-count';
  const res = await apiGet<{ ok: boolean; unreadCount: number }>(endpoint, token, signal);
  if (!res.ok) {
    // 401 from server: session expired — sign out and redirect
    if (res.status === 401) {
      handleMemberSessionExpired();
    }
    return 0;
  }
  if (res.ok && typeof res.data?.unreadCount === 'number') {
    return res.data.unreadCount;
  }
  return 0;
}

export interface ManualReceiptRecord {
  id: string;
  slipNumber: string;
  slipNumberFormatVersion: number;
  securityHash: string;
  integrityHash: string;
  hashKeyVersion: number;
  verificationToken: string;
  qrTarget: string;
  status: 'issued' | 'cancelled';
  receiptDate: string;
  paymentMode: 'Cash' | 'Bank' | 'Cheque';
  bankName?: string | null;
  transactionReference?: string | null;
  depositDate?: string | null;
  memberName: string;
  fatherOrHusbandName?: string | null;
  cnic?: string | null;
  membershipNumber?: string | null;
  bookingOrFileNumber?: string | null;
  plotNumber?: string | null;
  blockName?: string | null;
  plotSize?: string | null;
  plotType?: string | null;
  paymentCategory: string;
  otherCategoryLabel?: string | null;
  membershipPlan?: string | null;
  onAccountOf: string;
  amount: number;
  amountInWords: string;
  issuedByAdminId: string;
  issuedByName: string;
  issuedAt: string;
  cancelledAt?: string | null;
  cancelReason?: string | null;
  cancelledByAdminId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateManualReceiptInput {
  receiptNumberMode?: 'CUSTOM' | 'AUTO';
  slipNumber?: string;
  receiptDate: string;
  paymentMode: 'Cash' | 'Bank' | 'Cheque';
  bankName?: string;
  transactionReference?: string;
  depositDate?: string;
  memberName: string;
  fatherOrHusbandName?: string;
  cnic?: string;
  membershipNumber?: string;
  bookingOrFileNumber?: string;
  plotNumber?: string;
  blockName?: string;
  plotSize?: string;
  plotType?: string;
  paymentCategory: string;
  otherCategoryLabel?: string;
  membershipPlan?: string;
  onAccountOf: string;
  amount: number;
}

export interface ManualReceiptsListResult {
  receipts: ManualReceiptRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

/**
 * Issues a new manual receipt via POST /receipts/manual with Idempotency-Key.
 */
export async function createManualReceipt(
  session: AdminSession,
  input: CreateManualReceiptInput,
  idempotencyKey: string
): Promise<{ ok: boolean; receipt?: ManualReceiptRecord; error?: string; message?: string }> {
  const token = session.token || getAdminToken() || undefined;
  const res = await apiPost<{ receipt: ManualReceiptRecord }>(
    '/receipts/manual',
    input,
    token,
    { 'Idempotency-Key': idempotencyKey }
  );

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || 'CREATE_MANUAL_RECEIPT_FAILED',
      message: res.message || 'Failed to issue manual receipt.',
    };
  }

  const receipt = (res.data as any)?.receipt || res.data;
  return { ok: true, receipt };
}

/**
 * Fetch manual receipts with pagination, search, and status filter.
 * Calls backend GET /receipts/manual.
 */
export async function getManualReceipts(
  session: AdminSession,
  params?: {
    page?: number;
    pageSize?: number;
    search?: string;
    status?: 'all' | 'issued' | 'cancelled';
  }
): Promise<{ ok: boolean; data?: ManualReceiptsListResult; error?: string; message?: string }> {
  const token = session.token || getAdminToken() || undefined;
  const q = new URLSearchParams();
  if (params?.page) q.set('page', String(params.page));
  if (params?.pageSize) q.set('pageSize', String(params.pageSize));
  if (params?.search) q.set('search', params.search);
  if (params?.status) q.set('status', params.status);

  const endpoint = `/receipts/manual${q.toString() ? `?${q.toString()}` : ''}`;
  const res = await apiGetRaw<any>(endpoint, token);

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || 'GET_MANUAL_RECEIPTS_FAILED',
      message: res.message || 'Failed to fetch manual receipts.',
    };
  }

  const raw = res.data;
  const receipts: ManualReceiptRecord[] = Array.isArray(raw)
    ? raw
    : Array.isArray(raw?.receipts)
      ? raw.receipts
      : Array.isArray(raw?.data)
        ? raw.data
        : [];
  const total = typeof raw?.total === 'number' ? raw.total : receipts.length;
  const page = typeof raw?.page === 'number' ? raw.page : params?.page || 1;
  const pageSize = typeof raw?.pageSize === 'number' ? raw.pageSize : params?.pageSize || 10;
  const totalPages = typeof raw?.totalPages === 'number'
    ? raw.totalPages
    : Math.max(1, Math.ceil(total / Math.max(1, pageSize)));

  return {
    ok: true,
    data: {
      receipts,
      total,
      page,
      pageSize,
      totalPages,
    },
  };
}

/**
 * Fetch a single manual receipt by ID.
 * Calls backend GET /receipts/manual/:id.
 */
export async function getManualReceiptById(
  session: AdminSession,
  id: string
): Promise<{ ok: boolean; receipt?: ManualReceiptRecord; error?: string; message?: string }> {
  const token = session.token || getAdminToken() || undefined;
  const res = await apiGet<{ receipt: ManualReceiptRecord }>(`/receipts/manual/${id}`, token);

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || 'GET_MANUAL_RECEIPT_FAILED',
      message: res.message || 'Failed to fetch manual receipt.',
    };
  }

  const receipt = (res.data as any)?.receipt || res.data;
  return { ok: true, receipt };
}

/**
 * Cancels an issued manual receipt via POST /receipts/manual/:id/cancel with Idempotency-Key.
 */
export async function cancelManualReceipt(
  session: AdminSession,
  id: string,
  reason: string,
  idempotencyKey: string
): Promise<{ ok: boolean; receipt?: ManualReceiptRecord; error?: string; message?: string }> {
  const token = session.token || getAdminToken() || undefined;
  const res = await apiPost<{ receipt: ManualReceiptRecord }>(
    `/receipts/manual/${id}/cancel`,
    { reason },
    token,
    { 'Idempotency-Key': idempotencyKey }
  );

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || 'CANCEL_MANUAL_RECEIPT_FAILED',
      message: res.message || 'Failed to cancel manual receipt.',
    };
  }

  const receipt = (res.data as any)?.receipt || res.data;
  return { ok: true, receipt };
}

