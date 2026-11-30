import { AdminSession, Block, Plot, Booking, Customer, Reservation } from '../mock/types';
import { canAccessBlock } from './adminAuth';
import { apiGet, apiPost, apiPatch, apiDelete, API_BASE_URL, getAdminToken } from '../api';
import { setRegisteredPlotsCache } from './customers';
import { getCache, setCache, clearCachePrefix } from './apiCache';
import { eliteSeedPlots } from '../map/eliteSeedPlots';

export interface BlockSummary extends Block {
  totalCount: number;
  availableCount: number;
  reservedCount: number;
  bookedCount: number;
  allottedCount?: number;
  amenityCount: number;
  disputedCount?: number;
  adjustmentCount?: number;
  suspendedCustomerCount?: number;
  reservationConflictCount?: number;
}

export interface PlotFilterOptions {
  search?: string;
  status?: 'all' | 'available' | 'reserved' | 'booked' | 'disputed' | 'adjustment';
  category?: 'all' | 'residential' | 'commercial' | 'farm_house' | 'amenity';
}

const inFlightBlocks = new Map<string, Promise<{ ok: boolean; blocks: BlockSummary[]; error?: string }>>();

/**
 * Level 1 Master Plan blocks view via real API (GET /blocks).
 * Super Admins see all blocks.
 * Sub Admins strictly see their assigned blocks (Exception 5.4).
 * Cached for 60 seconds with in-flight request deduplication.
 */
export async function getAdminMasterPlanBlocks(session: AdminSession, signal?: AbortSignal, force = false): Promise<{
  ok: boolean;
  blocks: BlockSummary[];
  error?: string;
}> {
  if (signal?.aborted) {
    return { ok: false, blocks: [], error: 'REQUEST_ABORTED' };
  }

  const cacheKey = `/blocks:${session?.adminId || 'anon'}`;
  let promise: ReturnType<typeof inFlightBlocks.get>;
  if (!force) {
    const cached = getCache<BlockSummary[]>(cacheKey);
    if (cached) {
      return { ok: true, blocks: cached };
    }
    promise = inFlightBlocks.get(cacheKey);
  }
  if (!promise) {
    promise = (async () => {
      try {
        // Decouple shared in-flight request from any individual caller's AbortSignal
        const apiRes = await apiGet<any[]>('/blocks', session?.token);
        if (!apiRes.ok || !Array.isArray(apiRes.data)) {
          return { ok: false, blocks: [], error: apiRes.error || 'Failed to fetch blocks' };
        }

        const accessibleBlocks = apiRes.data.filter((b) => canAccessBlock(session, b.id));
        const summaries: BlockSummary[] = accessibleBlocks.map((block: any) => {
          const total = typeof block.totalCount === 'number' ? block.totalCount : block.totalPlots || 0;
          const reserved = typeof block.reservedCount === 'number' ? block.reservedCount : 0;
          const booked = typeof block.bookedCount === 'number' ? block.bookedCount : 0;
          const allotted = typeof block.allottedCount === 'number' ? block.allottedCount : 0;
          const available = typeof block.availableCount === 'number' ? block.availableCount : Math.max(0, total - reserved - booked - allotted);

          return {
            id: block.id,
            name: block.name,
            description: block.description || '',
            totalPlots: total,
            totalCount: total,
            amenities:
              block.amenities && block.amenities.length > 0
                ? block.amenities
                : ['Central Park', 'Community Mosque'],
            availableCount: available,
            reservedCount: reserved,
            bookedCount: booked,
            allottedCount: allotted,
            amenityCount: typeof block.amenityCount === 'number' ? block.amenityCount : 0,
            disputedCount: typeof block.disputedCount === 'number' ? block.disputedCount : 0,
            adjustmentCount: typeof block.adjustmentCount === 'number' ? block.adjustmentCount : 0,
            suspendedCustomerCount: typeof block.suspendedCustomerCount === 'number' ? block.suspendedCustomerCount : 0,
            reservationConflictCount: typeof block.reservationConflictCount === 'number' ? block.reservationConflictCount : 0,
          };
        });

        setCache(cacheKey, summaries);
        return { ok: true, blocks: summaries };
      } finally {
        inFlightBlocks.delete(cacheKey);
      }
    })();

    inFlightBlocks.set(cacheKey, promise);
  }

  if (!signal) {
    return promise;
  }

  return await new Promise<{ ok: boolean; blocks: BlockSummary[]; error?: string }>((resolve) => {
    const onAbort = () => {
      resolve({ ok: false, blocks: [], error: 'REQUEST_ABORTED' });
    };
    if (signal.aborted) {
      resolve({ ok: false, blocks: [], error: 'REQUEST_ABORTED' });
      return;
    }
    signal.addEventListener('abort', onAbort, { once: true });
    promise!.then(
      (res) => {
        signal.removeEventListener('abort', onAbort);
        resolve(res);
      },
      (err) => {
        signal.removeEventListener('abort', onAbort);
        resolve({ ok: false, blocks: [], error: err?.message || 'Failed to fetch blocks' });
      }
    );
  });
}

/**
 * Level 2 Block detail with plot grid via real API (GET /plots?blockId=...).
 * Out-of-scope block requests are strictly rejected (Exception 5.4).
 */
export async function getAdminAllPlots(session: AdminSession, search?: string, signal?: AbortSignal): Promise<{
  ok: boolean;
  plots?: Plot[];
  error?: string;
}> {
  const trimmedSearch = search?.trim();
  const url = trimmedSearch ? `/plots?search=${encodeURIComponent(trimmedSearch)}` : '/plots';
  const apiRes = await apiGet<any[]>(url, session?.token, signal);
  if (!apiRes.ok || !Array.isArray(apiRes.data)) {
    return { ok: false, error: apiRes.error || 'Failed to fetch all plots' };
  }

  const plots: Plot[] = apiRes.data.map((p: any) => ({
    ...p,
    price: Number(p.price) || 0,
    dimensions: p.dimensions || '',
  }));

  return { ok: true, plots };
}

export async function getAdminBlockPlots(
  session: AdminSession,
  blockId: string,
  filters?: PlotFilterOptions,
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  block?: Block;
  plots?: Plot[];
  error?: string;
}> {
  if (!canAccessBlock(session, blockId)) {
    return { ok: false, error: 'OUT_OF_SCOPE' };
  }

  // Fetch block info from getAdminMasterPlanBlocks (reusing 60s cache and in-flight promise)
  const blocksRes = await getAdminMasterPlanBlocks(session, signal);
  let block: Block | undefined = undefined;
  if (blocksRes.ok && Array.isArray(blocksRes.blocks)) {
    const rawBlock = blocksRes.blocks.find((b: any) => b.id.toLowerCase() === blockId.toLowerCase());
    if (rawBlock) {
      block = {
        id: rawBlock.id,
        name: rawBlock.name,
        description: rawBlock.description || '',
        totalPlots: rawBlock.totalPlots || 0,
        amenities: rawBlock.amenities || ['Central Park', 'Community Mosque'],
      };
    }
  }

  if (!block) {
    const KNOWN_BLOCKS: Record<string, { name: string; description: string; totalPlots: number }> = {
      abbott: {
        name: 'Abbott Block',
        description: 'Premier residential enclave featuring luxury 1 Kanal & 2 Kanal executive plots.',
        totalPlots: 474,
      },
      royal: {
        name: 'Royal Block',
        description: 'High-elevation valley view plots with scenic mountain backdrop.',
        totalPlots: 299,
      },
      overseas: {
        name: 'Overseas Block',
        description: 'Dedicated expatriate standard zone with underground cabling and fiber optics.',
        totalPlots: 297,
      },
      commercial: {
        name: 'Commercial Block',
        description: 'Main boulevard commercial hub for corporate offices, retail and food boulevards.',
        totalPlots: 108,
      },
      'npf-phase-1': {
        name: 'NPF Phase 1',
        description: 'Established co-operative division with rapid construction activity.',
        totalPlots: 254,
      },
      elite: {
        name: 'Elite Block',
        description: 'Exclusive sector designed for serenity and privacy.',
        totalPlots: 256,
      },
    };
    const fallback = KNOWN_BLOCKS[blockId.toLowerCase()];
    if (fallback) {
      block = {
        id: blockId.toLowerCase() as any,
        name: fallback.name,
        description: fallback.description,
        totalPlots: fallback.totalPlots,
        amenities: ['Central Park', 'Community Mosque'],
      };
    }
  }

  const apiRes = await apiGet<any[]>(`/plots?blockId=${blockId}`, session?.token, signal);
  if (!apiRes.ok || !Array.isArray(apiRes.data)) {
    return { ok: false, error: apiRes.error || 'Failed to fetch plots' };
  }

  let plots: Plot[] = apiRes.data.map((p: any) => ({
    ...p,
    price: Number(p.price) || 0,
    isDisputed: Boolean(p.isDisputed || p.displayStatus === 'disputed' || p.status === 'disputed'),
    isCustomerSuspended: Boolean(p.isCustomerSuspended),
    customerSuspensionReason: p.customerSuspensionReason || null,
    disputeDetails: p.disputeDetails || null,
  }));

  // Merge mapped amenities (such as Prime View Club Plot 170) if not present in DB
  if (blockId.toLowerCase() === 'elite') {
    const existingNums = new Set(plots.map((p) => p.plotNumber.toLowerCase()));
    eliteSeedPlots.forEach((sp) => {
      if (sp.category === 'amenity' && !existingNums.has(sp.plotNumber.toLowerCase())) {
        plots.push(sp);
      }
    });
  }

  // Update in-memory cache for synchronous plot checks
  setRegisteredPlotsCache(plots);

  // Search filtering
  if (filters?.search) {
    const s = filters.search.trim().toLowerCase();
    plots = plots.filter(
      (p) =>
        p.plotNumber.toLowerCase().includes(s) ||
        p.size.toLowerCase().includes(s) ||
        (p.amenityName && p.amenityName.toLowerCase().includes(s))
    );
  }

  // Status filtering
  if (filters?.status && filters.status !== 'all') {
    if (filters.status === 'adjustment') {
      plots = plots.filter((p) => Boolean(p.isAdjustment));
    } else if (filters.status === 'disputed') {
      plots = plots.filter((p) => Boolean(p.isDisputed));
    } else {
      plots = plots.filter((p) => p.status === filters.status);
    }
  }

  // Category filtering
  if (filters?.category && filters.category !== 'all') {
    plots = plots.filter((p) => p.category === filters.category);
  }

  return { ok: true, block, plots };
}

/**
 * Get full administrative plot details via real API (GET /plots/:id).
 */
export async function getAdminPlotDetails(
  session: AdminSession,
  plotId: string,
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  plot?: Plot;
  reservations?: Reservation[];
  owner?: Customer;
  booking?: Booking;
  error?: string;
}> {
  const apiRes = await apiGet<any>(`/plots/${plotId}`, session?.token, signal);
  if (!apiRes.ok || !apiRes.data) {
    if (apiRes.error === 'OUT_OF_SCOPE' || apiRes.status === 403) {
      return { ok: false, error: 'OUT_OF_SCOPE' };
    }
    // Check fallback seed plots for amenities (e.g. plot-el-170 / Prime View Club)
    const seedAmenity = eliteSeedPlots.find(
      (sp) => sp.category === 'amenity' && (sp.id === plotId || sp.plotNumber === plotId || sp.id === `plot-el-${plotId}`)
    );
    if (seedAmenity) {
      return { ok: true, plot: seedAmenity };
    }
    if (apiRes.status === 404) {
      return { ok: false, error: 'PLOT_NOT_FOUND' };
    }
    return { ok: false, error: apiRes.error || 'PLOT_NOT_FOUND' };
  }

  const p = apiRes.data;
  if (!canAccessBlock(session, p.blockId)) {
    return { ok: false, error: 'OUT_OF_SCOPE' };
  }

  const plot: Plot = {
    ...p,
    price: Number(p.price) || 0,
  };

  const reservations: Reservation[] = (p.reservations || []).map((r: any) => ({
    ...r,
    tokenFee: Number(r.tokenFee) || 0,
  }));

  const owner: Customer | undefined = p.currentOwner || undefined;
  const booking: Booking | undefined = getActiveOrLatestBooking(p.bookings, plotId);

  return { ok: true, plot, reservations, owner, booking };
}

/**
 * Choose the booking whose status is active, falling back to the latest booking for the plot.
 */
export function getActiveOrLatestBooking(bookings?: any[], plotId?: string): Booking | undefined {
  if (!Array.isArray(bookings) || bookings.length === 0) return undefined;

  const matching = plotId
    ? bookings.filter((b: any) => !b.plotId || b.plotId === plotId)
    : bookings;

  const targetList = matching.length > 0 ? matching : bookings;

  const activeBooking = targetList.find((b: any) => b.status === 'active');
  if (activeBooking) return activeBooking;

  return [...targetList].sort((a: any, b: any) => {
    const timeA = new Date(a.bookingDate || a.createdAt || 0).getTime();
    const timeB = new Date(b.bookingDate || b.createdAt || 0).getTime();
    return timeB - timeA;
  })[0];
}

/**
 * Acquire a 10-minute soft lock on a plot for booking (Layer 1 Soft Lock).
 */
export async function acquireLock(
  session: AdminSession,
  plotId: string,
  reason: 'book' | 'reserve' | 'adjust' = 'book'
): Promise<{
  ok: boolean;
  plot?: Plot;
  lockToken?: string;
  error?: string;
  reason?: string;
  lockedBy?: string;
  lockedByName?: string;
  lockReason?: string;
  message?: string;
}> {
  const res = await apiPost<any>(`/plots/${plotId}/lock`, { reason }, session?.token);
  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      reason: res.error,
      lockedBy: res.data?.lockedBy || res.details?.lockedBy,
      lockedByName: res.data?.lockedByName || res.details?.lockedByName,
      lockReason: res.data?.lockReason || res.details?.lockReason,
      message: res.error || 'Failed to acquire plot lock.',
    };
  }

  const lockedByName = res.data.plot?.lockedByName || res.data.lockedByName || session.fullName || session.username;
  const lockedBy = res.data.plot?.lockedBy || res.data.lockedBy || session.adminId;
  const lockedAt = res.data.plot?.lockedAt || res.data.lockedAt || new Date().toISOString();
  const lockReason = res.data.plot?.lockReason || res.data.lockReason || reason;

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({
        type: 'PLOT_LOCKED',
        plotId,
        lockedBy,
        lockedByName,
        lockedAt,
        lockReason,
      });
      channel.close();
    } catch {
      // ignore
    }
  }

  return {
    ok: true,
    plot: {
      ...res.data.plot,
      price: Number(res.data.plot?.price) || 0,
      lockedByName,
      lockedBy,
      lockedAt: typeof lockedAt === 'number' ? lockedAt : new Date(lockedAt).getTime(),
      lockReason,
    },
    lockToken: res.data.lockToken,
    lockedBy,
    lockedByName,
    lockReason,
  };
}

/**
 * Release an active soft lock on a plot.
 */
export async function releaseLock(
  session: AdminSession,
  plotId: string
): Promise<{
  ok: boolean;
  plot?: Plot;
  error?: string;
  message?: string;
}> {
  const res = await apiDelete<any>(`/plots/${plotId}/lock`, session?.token);
  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      message: res.error || 'Failed to release lock.',
    };
  }

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({
        type: 'PLOT_UNLOCKED',
        plotId,
      });
      channel.close();
    } catch {
      // ignore
    }
  }

  return {
    ok: true,
    plot: res.data?.plot
      ? { ...res.data.plot, price: Number(res.data.plot.price) || 0 }
      : undefined,
  };
}

export interface BlockPlotLockSync {
  id: string;
  status: string;
  displayStatus?: string;
  displayStatusReason?: string | null;
  isDisputed?: boolean;
  isCustomerSuspended?: boolean;
  customerSuspensionReason?: string | null;
  isAdjustment: boolean;
  lockedBy: string | null;
  lockedByName: string | null;
  lockedAt: string | null;
  lockReason: string | null;
}

/**
 * Super Admin marks a plot as genuinely disputed.
 */
export async function applyPlotDispute(
  session: AdminSession,
  plotId: string,
  reason: string,
): Promise<{ ok: boolean; plot?: any; error?: string }> {
  try {
    const res = await apiPost<any>(`/plots/${plotId}/dispute`, { reason }, session.token);
    if (!res.ok) {
      return { ok: false, error: res.error || 'Failed to apply dispute' };
    }
    clearCachePrefix('/blocks');
    return { ok: true, plot: res.data };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Network error applying dispute' };
  }
}

/**
 * Super Admin resolves a genuine plot dispute and restores previous status.
 */
export async function resolvePlotDispute(
  session: AdminSession,
  plotId: string,
  note: string,
): Promise<{ ok: boolean; plot?: any; error?: string }> {
  try {
    const res = await apiPost<any>(`/plots/${plotId}/resolve-dispute`, { note }, session.token);
    if (!res.ok) {
      return { ok: false, error: res.error || 'Failed to resolve dispute' };
    }
    clearCachePrefix('/blocks');
    return { ok: true, plot: res.data };
  } catch (err: any) {
    return { ok: false, error: err.message || 'Network error resolving dispute' };
  }
}

/**
 * Lightweight sync for locks and status in the open block (5s fallback)
 */
export async function getBlockLocks(
  session: AdminSession,
  blockId: string,
  signal?: AbortSignal
): Promise<{ ok: boolean; locks: BlockPlotLockSync[]; error?: string }> {
  const res = await apiGet<BlockPlotLockSync[]>(
    `/plots/sync/locks?blockId=${blockId}`,
    session?.token,
    signal
  );
  if (!res.ok || !res.data) {
    return { ok: false, locks: [], error: res.error };
  }
  return { ok: true, locks: res.data };
}

/**
 * Synchronous / fire-and-forget lock release on page navigation or modal dismiss.
 */
export function releaseLockSync(plotId: string, _adminId: string): void {
  if (typeof window !== 'undefined') {
    try {
      const token = getAdminToken();
      fetch(`${API_BASE_URL}/plots/${plotId}/lock`, {
        method: 'DELETE',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
        keepalive: true,
      }).catch(() => {});
    } catch {
      // Ignore background unload failure
    }
  }
}

/**
 * Helper: Start reserving a plot by acquiring lock first with 'reserve' reason.
 */
export async function startReservingPlot(
  session: AdminSession,
  plotId: string
): Promise<{
  ok: boolean;
  plot?: Plot;
  lockToken?: string;
  error?: string;
  reason?: string;
  lockedBy?: string;
  lockedByName?: string;
  lockReason?: string;
  message?: string;
}> {
  return acquireLock(session, plotId, 'reserve');
}

/**
 * Helper: Cancel reserving a plot by releasing lock.
 */
export async function cancelReservingPlot(
  session: AdminSession,
  plotId: string
): Promise<{
  ok: boolean;
  plot?: Plot;
  error?: string;
  message?: string;
}> {
  return releaseLock(session, plotId);
}

/**
 * Reserve a Plot (POST /plots/:id/reserve).
 * Accepts either (session, plotId, data) or (session, { plotId, ...data }).
 */
export async function reservePlot(
  session: AdminSession,
  plotIdOrInput:
    | string
    | {
        plotId: string;
        customerName: string;
        customerPhone: string;
        customerCity?: string;
        customerEmail?: string;
        tokenFee?: number;
        validDays?: number;
        note?: string;
        customerId?: string;
      },
  data?: {
    customerName: string;
    customerPhone: string;
    customerCity?: string;
    customerEmail?: string;
    tokenFee?: number;
    validDays?: number;
    note?: string;
    customerId?: string;
  }
): Promise<{
  ok: boolean;
  reservation?: Reservation;
  plot?: Plot;
  error?: string;
  reason?: string;
  message?: string;
}> {
  const plotId = typeof plotIdOrInput === 'string' ? plotIdOrInput : plotIdOrInput.plotId;
  const payload = typeof plotIdOrInput === 'string' ? data : plotIdOrInput;

  const res = await apiPost<any>(`/plots/${plotId}/reserve`, payload, session?.token);
  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      reason: res.error,
      message: res.error || 'Failed to reserve plot.',
    };
  }

  clearCachePrefix('/reservations');
  clearCachePrefix('/master-plan');

  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      const channel = new BroadcastChannel('prime-view-sync');
      channel.postMessage({ type: 'PLOT_RESERVED', plotId, reservation: res.data.reservation });
      channel.close();
    } catch {
      // ignore
    }
  }

  return {
    ok: true,
    reservation: {
      ...res.data.reservation,
      tokenFee: Number(res.data.reservation?.tokenFee) || 0,
    },
    plot: {
      ...res.data.plot,
      price: Number(res.data.plot?.price) || 0,
    },
  };
}

/**
 * Book a Plot (POST /plots/:id/book).
 * Accepts either (session, plotId, data) or (session, { plotId, ...data }).
 */
export async function bookPlot(
  session: AdminSession,
  plotIdOrInput: string | ({ plotId: string } & Record<string, any>),
  data?: any
): Promise<{
  ok: boolean;
  booking?: Booking;
  plot?: Plot;
  customer?: Customer;
  error?: string;
  reason?: string;
  message?: string;
}> {
  const plotId = typeof plotIdOrInput === 'string' ? plotIdOrInput : plotIdOrInput.plotId;
  const payload = typeof plotIdOrInput === 'string' ? data : plotIdOrInput;

  const res = await apiPost<any>(`/plots/${plotId}/book`, payload, session?.token);
  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      reason: res.error,
      message: res.error || 'Failed to book plot.',
    };
  }

  return {
    ok: true,
    booking: res.data.booking,
    plot: {
      ...res.data.plot,
      price: Number(res.data.plot?.price) || 0,
    },
    customer: res.data.customer,
  };
}

/**
 * Toggle Master Plan Adjustment (POST /plots/:id/adjustment).
 */
export async function togglePlotAdjustment(
  session: AdminSession,
  plotId: string,
  isAdjustment: boolean,
  reason?: string
): Promise<{
  ok: boolean;
  plot?: Plot;
  error?: string;
  message?: string;
}> {
  const res = await apiPost<any>(
    `/plots/${plotId}/adjustment`,
    { isAdjustment, reason },
    session?.token
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      message: res.error || 'Failed to update plot adjustment status.',
    };
  }

  return {
    ok: true,
    plot: {
      ...res.data.plot,
      price: Number(res.data.plot?.price) || 0,
    },
    message: res.data.message,
  };
}

/**
 * Super Admin plot price update.
 * PATCH /plots/:id/price
 */
export async function updatePlotPrice(
  session: AdminSession,
  plotId: string,
  newPrice: number,
  reason?: string
): Promise<{
  ok: boolean;
  plot?: Plot;
  error?: string;
  message?: string;
}> {
  try {
    const payload: { price: number; reason?: string } = { price: newPrice };
    if (reason && reason.trim()) {
      payload.reason = reason.trim();
    }
    const res = await apiPatch<any>(
      `/plots/${plotId}/price`,
      payload,
      session.token
    );

    if (!res.ok) {
      return { ok: false, error: res.error, message: res.message || res.error };
    }

    return { ok: true, plot: res.data?.plot || res.data };
  } catch (err: any) {
    return { ok: false, error: 'PLOT_PRICE_UPDATE_FAILED', message: err.message };
  }
}
