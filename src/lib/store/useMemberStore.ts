import { create } from 'zustand';
import { Customer } from '../mock/types';
import { EnrichedPlot, getMyPlots } from '../dal/plots';
import { getCustomerProfile } from '../dal/customers';
import { getPaymentSchedule, getPaymentHistory, PlotPaymentSchedule, PaymentTransaction, HeldPlotInfo } from '../dal/payments';
import { getMyDocuments, PlotDocuments } from '../dal/documents';
import { getActiveSession, handleMemberSessionExpired } from '../dal/auth';

import { clearCachePrefix, reconcileItems } from '../dal/apiCache';
import { runLane1, runLane2 } from '../requestLanes';

interface MemberState {
  profile: Customer | null;
  plots: EnrichedPlot[];
  schedules: PlotPaymentSchedule[];
  heldPlots: HeldPlotInfo[];
  transactions: PaymentTransaction[];
  documents: PlotDocuments[];
  isLoading: boolean;
  plotsLoading: boolean;
  paymentsLoading: boolean;
  historyLoading: boolean;
  historyError: string | null;
  profileLoading: boolean;
  profileError: string | null;
  error: string | null;
  /**
   * Set when a non-401 fetch fails and there is no existing data to show.
   * Pages use this to render an error+retry state instead of the empty state.
   * Cleared on the next successful fetch.
   */
  fetchError: string | null;

  fetchDashboardData: (isBackground?: boolean) => Promise<void>;
  fetchProfile: (isBackground?: boolean) => Promise<void>;
  termsModalOpen: boolean;
  openTermsModal: () => void;
  closeTermsModal: () => void;
  fetchPlots: (isBackground?: boolean) => Promise<void>;
  fetchPayments: (filterPlotId?: string, isBackground?: boolean) => Promise<void>;
  fetchPaymentHistory: (filterPlotId?: string, isBackground?: boolean) => Promise<void>;
  fetchDocuments: (isBackground?: boolean) => Promise<void>;
  reset: () => void;
  initSync: () => () => void;
}

let inFlightProfilePromise: Promise<void> | null = null;
let dashboardReqCounter = 0;
let plotsReqCounter = 0;
let paymentsReqCounter = 0;
let historyReqCounter = 0;

function mergeSchedules(
  existing: PlotPaymentSchedule[],
  incoming: PlotPaymentSchedule[],
  filterPlotId?: string
): PlotPaymentSchedule[] {
  if (!filterPlotId || filterPlotId === 'all') {
    return incoming.length > 0 ? reconcileItems(existing, incoming, (s) => s.plotId) : [];
  }
  if (incoming.length === 0) {
    return existing;
  }
  const incomingMap = new Map(incoming.map((s) => [s.plotId, s]));
  const merged = existing.map((s) => incomingMap.get(s.plotId) || s);
  for (const inc of incoming) {
    if (!existing.some((s) => s.plotId === inc.plotId)) {
      merged.push(inc);
    }
  }
  return merged;
}

export const useMemberStore = create<MemberState>((set, get) => ({
  profile: null,
  plots: [],
  schedules: [],
  heldPlots: [],
  transactions: [],
  documents: [],
  isLoading: false,
  plotsLoading: false,
  paymentsLoading: false,
  historyLoading: false,
  historyError: null,
  profileLoading: false,
  profileError: null,
  error: null,
  fetchError: null,
  termsModalOpen: false,
  openTermsModal: () => set({ termsModalOpen: true }),
  closeTermsModal: () => set({ termsModalOpen: false }),

  fetchDashboardData: async (isBackground = false) => {
    const reqSeq = ++dashboardReqCounter;
    const plotsSeq = ++plotsReqCounter;
    const paymentsSeq = ++paymentsReqCounter;
    if (!isBackground) {
      const hasData = get().plots.length > 0;
      if (!hasData) {
        set({ isLoading: true, error: null, fetchError: null });
      } else {
        set({ error: null, fetchError: null });
      }
      try {
        await runLane1({
          screen: 'member-dashboard',
          key: 'member-dashboard-data',
          fn: async (signal) => {
            const [profileRes, plotsRes, schedulesRes] = await Promise.all([
              getCustomerProfile(signal),
              getMyPlots(signal),
              getPaymentSchedule(undefined, signal),
            ]);

            // Stale or superseded response must not overwrite newer state
            if (reqSeq !== dashboardReqCounter || signal?.aborted) {
              return;
            }
            if (
              profileRes.error === 'REQUEST_ABORTED' ||
              plotsRes.error === 'REQUEST_ABORTED' ||
              schedulesRes.error === 'REQUEST_ABORTED'
            ) {
              return;
            }

            // 401 from any endpoint → purge session and send to login
            if (profileRes.error === 'UNAUTHORIZED' || plotsRes.error === 'UNAUTHORIZED' || schedulesRes.error === 'UNAUTHORIZED') {
              handleMemberSessionExpired();
              set({ isLoading: false, error: 'UNAUTHORIZED' });
              return;
            }

            // Non-401 failure: preserve existing valid plots, show retry message
            if (!plotsRes.ok || (!schedulesRes.ok && schedulesRes.error !== 'REQUEST_ABORTED')) {
              if (!plotsRes.ok && plotsSeq !== plotsReqCounter) return;
              const hasExistingPlots = get().plots.length > 0;
              const hasExistingSchedules = get().schedules.length > 0;
              if (!plotsRes.ok) {
                set({
                  isLoading: false,
                  fetchError: hasExistingPlots
                    ? 'Could not refresh your latest property data. Showing previously loaded information.'
                    : 'Could not load your data. Please retry.',
                });
                return;
              }
              // plotsRes succeeded cleanly, but schedules failed transiently
              set((state) => ({
                profile: profileRes.data
                  ? {
                      ...profileRes.data,
                      termsAccepted: Boolean(state.profile?.termsAccepted || profileRes.data.termsAccepted),
                    }
                  : state.profile,
                plots: plotsSeq === plotsReqCounter
                  ? (plotsRes.data && plotsRes.data.length > 0
                      ? reconcileItems(state.plots, plotsRes.data, (p) => p.id)
                      : [])
                  : state.plots,
                isLoading: false,
                fetchError: hasExistingSchedules
                  ? 'Could not refresh your latest payment schedules. Showing previously loaded information.'
                  : 'Could not load your payment schedules. Please retry.',
              }));
              return;
            }

            set((state) => ({
              profile: profileRes.data
                ? {
                    ...profileRes.data,
                    termsAccepted: Boolean(state.profile?.termsAccepted || profileRes.data.termsAccepted),
                  }
                : state.profile,
              plots: plotsSeq === plotsReqCounter
                ? (plotsRes.data && plotsRes.data.length > 0
                    ? reconcileItems(state.plots, plotsRes.data, (p) => p.id)
                    : [])
                : state.plots,
              plotsLoading: plotsSeq === plotsReqCounter ? false : state.plotsLoading,
              schedules: schedulesRes.ok && paymentsSeq === paymentsReqCounter
                ? ((schedulesRes.data && schedulesRes.data.length > 0)
                    ? reconcileItems(state.schedules, schedulesRes.data, (s) => s.plotId)
                    : [])
                : state.schedules, // Keep existing on failure or newer payments fetch
              heldPlots: schedulesRes.ok && paymentsSeq === paymentsReqCounter
                ? ((schedulesRes as any)?.heldPlots || [])
                : state.heldPlots,
              paymentsLoading: paymentsSeq === paymentsReqCounter ? false : state.paymentsLoading,
              isLoading: false,
              fetchError: null, // Clear on success
            }));
          },
        });
      } catch (err: any) {
        if (err?.message === 'REQUEST_SUPERSEDED' || err?.message === 'REQUEST_ABORTED') return;
        if (reqSeq !== dashboardReqCounter) return;
        const hasData = get().plots.length > 0;
        set((state) => ({
          plotsLoading: plotsSeq === plotsReqCounter ? false : state.plotsLoading,
          paymentsLoading: paymentsSeq === paymentsReqCounter ? false : state.paymentsLoading,
          isLoading: false,
          error: hasData ? null : 'Failed to load dashboard data',
          fetchError: hasData
            ? 'Could not refresh your latest property data. Showing previously loaded information.'
            : 'Could not load your data. Please retry.',
        }));
      } finally {
        if (plotsSeq === plotsReqCounter && get().plotsLoading) {
          set((state) => ({
            plotsLoading: false,
            isLoading: reqSeq === dashboardReqCounter ? false : (state.paymentsLoading || state.historyLoading),
          }));
        }
        if (paymentsSeq === paymentsReqCounter && get().paymentsLoading) {
          set((state) => ({
            paymentsLoading: false,
            isLoading: reqSeq === dashboardReqCounter ? false : (state.plotsLoading || state.historyLoading),
          }));
        }
        if (reqSeq === dashboardReqCounter && get().isLoading) {
          set((state) => ({
            isLoading: state.plotsLoading || state.paymentsLoading || state.historyLoading,
          }));
        }
      }
    } else {
      try {
        await runLane2({
          screen: 'member-dashboard',
          key: 'member-dashboard-data',
          isRefresh: true,
          fn: async (signal) => {
            const [profileRes, plotsRes, schedulesRes] = await Promise.all([
              getCustomerProfile(signal),
              getMyPlots(signal),
              getPaymentSchedule(undefined, signal),
            ]);

            if (reqSeq !== dashboardReqCounter || signal?.aborted) return;
            if (
              profileRes.error === 'REQUEST_ABORTED' ||
              plotsRes.error === 'REQUEST_ABORTED' ||
              schedulesRes.error === 'REQUEST_ABORTED'
            ) {
              return;
            }

            // 401 → sign out even in background
            if (profileRes.error === 'UNAUTHORIZED' || plotsRes.error === 'UNAUTHORIZED' || schedulesRes.error === 'UNAUTHORIZED') {
              handleMemberSessionExpired();
              return;
            }

            // Non-401 failure in background: silently keep existing data
            if (!plotsRes.ok) return;

            set((state) => ({
              profile: profileRes.data
                ? {
                    ...profileRes.data,
                    termsAccepted: Boolean(state.profile?.termsAccepted || profileRes.data.termsAccepted),
                  }
                : state.profile,
              plots: plotsSeq === plotsReqCounter
                ? (plotsRes.data && plotsRes.data.length > 0
                    ? reconcileItems(state.plots, plotsRes.data, (p) => p.id)
                    : [])
                : state.plots,
              plotsLoading: plotsSeq === plotsReqCounter ? false : state.plotsLoading,
              schedules: schedulesRes.ok && paymentsSeq === paymentsReqCounter
                ? ((schedulesRes.data && schedulesRes.data.length > 0)
                    ? reconcileItems(state.schedules, schedulesRes.data, (s) => s.plotId)
                    : [])
                : state.schedules,
              heldPlots: schedulesRes.ok && paymentsSeq === paymentsReqCounter
                ? ((schedulesRes as any)?.heldPlots || [])
                : state.heldPlots,
              paymentsLoading: paymentsSeq === paymentsReqCounter ? false : state.paymentsLoading,
              fetchError: null,
            }));
          },
        });
      } catch {
        // Non-blocking in background
      } finally {
        if (plotsSeq === plotsReqCounter && get().plotsLoading) {
          set((state) => ({ plotsLoading: false, isLoading: state.paymentsLoading || state.historyLoading }));
        }
        if (paymentsSeq === paymentsReqCounter && get().paymentsLoading) {
          set((state) => ({ paymentsLoading: false, isLoading: state.plotsLoading || state.historyLoading }));
        }
      }
    }
  },

  fetchProfile: async (isBackground = false) => {
    if (inFlightProfilePromise) {
      return inFlightProfilePromise;
    }
    inFlightProfilePromise = (async () => {
      try {
        if (!isBackground) {
          if (!get().profile) {
            set({ profileLoading: true, profileError: null });
          } else {
            set({ profileError: null });
          }
          try {
            await runLane1({
              screen: 'member-profile',
              key: 'member-profile-data',
              fn: async (signal) => {
                const res = await getCustomerProfile(signal);
                if (signal?.aborted || res.error === 'REQUEST_ABORTED') {
                  return;
                }
                if (res.error === 'UNAUTHORIZED') {
                  handleMemberSessionExpired();
                  set({ profileLoading: false });
                  return;
                }
                if (res.ok && res.data) {
                  const profileData: Customer = res.data;
                  set((state) => ({
                    profile: {
                      ...profileData,
                      termsAccepted: Boolean(state.profile?.termsAccepted || profileData.termsAccepted),
                    },
                    profileLoading: false,
                    profileError: null,
                    fetchError: null,
                  }));
                } else {
                  set((state) => ({
                    profileLoading: false,
                    profileError: state.profile
                      ? null
                      : res.error || 'Could not load your member profile. Please retry.',
                  }));
                }
              },
            });
          } catch (err: any) {
            if (err?.message !== 'REQUEST_SUPERSEDED' && err?.message !== 'REQUEST_ABORTED') {
              set((state) => ({
                profileLoading: false,
                profileError: state.profile
                  ? null
                  : err?.message || 'Could not load your member profile. Please retry.',
              }));
            }
          }
        } else {
          try {
            await runLane2({
              screen: 'member-profile',
              key: 'member-profile-data',
              isRefresh: true,
              fn: async (signal) => {
                const res = await getCustomerProfile(signal);
                if (res.error === 'UNAUTHORIZED') {
                  handleMemberSessionExpired();
                  return;
                }
                if (res.ok && res.data) {
                  const profileData: Customer = res.data;
                  set((state) => ({
                    profile: {
                      ...profileData,
                      termsAccepted: Boolean(state.profile?.termsAccepted || profileData.termsAccepted),
                    },
                    profileLoading: false,
                    profileError: null,
                  }));
                }
              },
            });
          } catch {
            // non-blocking background refresh
          }
        }
      } finally {
        inFlightProfilePromise = null;
      }
    })();
    return inFlightProfilePromise;
  },

  fetchPlots: async (isBackground = false) => {
    const reqSeq = ++plotsReqCounter;
    if (!isBackground) {
      if (get().plots.length === 0) {
        set({ isLoading: true, plotsLoading: true, fetchError: null });
      } else {
        set({ plotsLoading: true });
      }
      try {
        await runLane1({
          screen: 'member-properties',
          key: 'member-plots-data',
          fn: async (signal) => {
            const res = await getMyPlots(signal);
            if (reqSeq !== plotsReqCounter || signal?.aborted || res.error === 'REQUEST_ABORTED') {
              return;
            }
            if (res.error === 'UNAUTHORIZED') {
              handleMemberSessionExpired();
              set({ isLoading: false, plotsLoading: false });
              return;
            }
            if (res.ok) {
              set((state) => ({
                plots: res.data && res.data.length > 0 ? reconcileItems(state.plots, res.data, (p) => p.id) : [],
                plotsLoading: false,
                isLoading: state.paymentsLoading || state.historyLoading,
                fetchError: null,
              }));
            } else {
              const hasData = get().plots.length > 0;
              set((state) => ({
                plotsLoading: false,
                isLoading: state.paymentsLoading || state.historyLoading,
                fetchError: hasData ? state.fetchError : 'Could not load your properties. Please retry.',
              }));
            }
          },
        });
      } catch (err: any) {
        if (err?.message !== 'REQUEST_SUPERSEDED' && err?.message !== 'REQUEST_ABORTED' && reqSeq === plotsReqCounter) {
          const hasData = get().plots.length > 0;
          set((state) => ({
            plotsLoading: false,
            isLoading: state.paymentsLoading || state.historyLoading,
            fetchError: hasData ? state.fetchError : 'Could not load your properties. Please retry.',
          }));
        }
      } finally {
        if (reqSeq === plotsReqCounter && get().plotsLoading) {
          set((state) => ({
            plotsLoading: false,
            isLoading: state.paymentsLoading || state.historyLoading,
          }));
        }
      }
    } else {
      try {
        await runLane2({
          screen: 'member-properties',
          key: 'member-plots-data',
          isRefresh: true,
          fn: async (signal) => {
            const res = await getMyPlots(signal);
            if (reqSeq !== plotsReqCounter || signal?.aborted || res.error === 'REQUEST_ABORTED') {
              return;
            }
            if (res.error === 'UNAUTHORIZED') {
              handleMemberSessionExpired();
              return;
            }
            if (res.ok && res.data) {
              set((state) => ({
                plots: res.data.length > 0 ? reconcileItems(state.plots, res.data, (p) => p.id) : [],
                plotsLoading: false,
                isLoading: state.paymentsLoading || state.historyLoading,
                fetchError: null,
              }));
            }
          },
        });
      } catch {
        // non-blocking
      } finally {
        if (reqSeq === plotsReqCounter && get().plotsLoading) {
          set((state) => ({
            plotsLoading: false,
            isLoading: state.paymentsLoading || state.historyLoading,
          }));
        }
      }
    }
  },

  fetchPayments: async (filterPlotId?: string, isBackground = false) => {
    const reqSeq = ++paymentsReqCounter;
    const histSeq = ++historyReqCounter;
    if (!isBackground) {
      if (get().schedules.length === 0) {
        set({ isLoading: true, paymentsLoading: true });
      } else {
        set({ paymentsLoading: true });
      }
      try {
        await runLane1({
          screen: 'member-payments',
          key: `member-payments-${filterPlotId || 'all'}`,
          fn: async (signal) => {
            const [schedRes, histRes] = await Promise.all([
              getPaymentSchedule(filterPlotId, signal),
              getPaymentHistory(filterPlotId, signal),
            ]);

            if (
              reqSeq !== paymentsReqCounter ||
              signal?.aborted ||
              schedRes.error === 'REQUEST_ABORTED' ||
              histRes.error === 'REQUEST_ABORTED'
            ) {
              return;
            }

            if (schedRes.error === 'UNAUTHORIZED' || histRes.error === 'UNAUTHORIZED') {
              handleMemberSessionExpired();
              set({ isLoading: false, paymentsLoading: false });
              return;
            }

            if (!schedRes.ok) {
              const hasData = get().schedules.length > 0;
              set((state) => ({
                paymentsLoading: false,
                isLoading: state.plotsLoading || state.historyLoading,
                fetchError: hasData ? null : 'Could not load your payment data. Please retry.',
              }));
              return;
            }

            set((state) => ({
              schedules: mergeSchedules(state.schedules, schedRes.data || [], filterPlotId),
              heldPlots: (!filterPlotId || filterPlotId === 'all') ? ((schedRes as any)?.heldPlots || []) : state.heldPlots,
              transactions: histRes.ok && histSeq === historyReqCounter ? (histRes.data || []) : state.transactions,
              paymentsLoading: false,
              historyLoading: histSeq === historyReqCounter ? false : state.historyLoading,
              isLoading: state.plotsLoading || (histSeq === historyReqCounter ? false : state.historyLoading),
              fetchError: null,
            }));
          },
        });
      } catch (err: any) {
        if (err?.message !== 'REQUEST_SUPERSEDED' && err?.message !== 'REQUEST_ABORTED' && reqSeq === paymentsReqCounter) {
          const hasData = get().schedules.length > 0;
          set((state) => ({
            paymentsLoading: false,
            historyLoading: histSeq === historyReqCounter ? false : state.historyLoading,
            isLoading: state.plotsLoading || (histSeq === historyReqCounter ? false : state.historyLoading),
            error: hasData ? null : 'Failed to load payments',
            fetchError: hasData ? null : 'Could not load your payment data. Please retry.',
          }));
        }
      } finally {
        if (reqSeq === paymentsReqCounter && get().paymentsLoading) {
          set((state) => ({
            paymentsLoading: false,
            isLoading: state.plotsLoading || state.historyLoading,
          }));
        }
        if (histSeq === historyReqCounter && get().historyLoading) {
          set((state) => ({
            historyLoading: false,
            isLoading: state.plotsLoading || state.paymentsLoading,
          }));
        }
      }
    } else {
      try {
        await runLane2({
          screen: 'member-payments',
          key: `member-payments-${filterPlotId || 'all'}`,
          isRefresh: true,
          fn: async (signal) => {
            const [schedRes, histRes] = await Promise.all([
              getPaymentSchedule(filterPlotId, signal),
              getPaymentHistory(filterPlotId, signal),
            ]);

            if (
              reqSeq !== paymentsReqCounter ||
              signal?.aborted ||
              schedRes.error === 'REQUEST_ABORTED' ||
              histRes.error === 'REQUEST_ABORTED'
            ) {
              return;
            }

            if (schedRes.error === 'UNAUTHORIZED' || histRes.error === 'UNAUTHORIZED') {
              handleMemberSessionExpired();
              return;
            }

            // On background failure: keep existing data
            if (!schedRes.ok) return;

            set((state) => ({
              schedules: mergeSchedules(state.schedules, schedRes.data || [], filterPlotId),
              heldPlots: (!filterPlotId || filterPlotId === 'all') ? ((schedRes as any)?.heldPlots || []) : state.heldPlots,
              transactions: histRes.ok && histSeq === historyReqCounter ? (histRes.data || []) : state.transactions,
              paymentsLoading: false,
              historyLoading: histSeq === historyReqCounter ? false : state.historyLoading,
              isLoading: state.plotsLoading || (histSeq === historyReqCounter ? false : state.historyLoading),
              fetchError: null,
            }));
          },
        });
      } catch {
        // non-blocking
      } finally {
        if (reqSeq === paymentsReqCounter && get().paymentsLoading) {
          set((state) => ({
            paymentsLoading: false,
            isLoading: state.plotsLoading || state.historyLoading,
          }));
        }
        if (histSeq === historyReqCounter && get().historyLoading) {
          set((state) => ({
            historyLoading: false,
            isLoading: state.plotsLoading || state.paymentsLoading,
          }));
        }
      }
    }
  },

  fetchPaymentHistory: async (filterPlotId?: string, isBackground = false) => {
    const reqSeq = ++historyReqCounter;
    if (!isBackground) {
      if (get().transactions.length === 0) {
        set({ isLoading: true, historyLoading: true, historyError: null });
      } else {
        set({ historyLoading: true, historyError: null });
      }
      try {
        await runLane1({
          screen: 'member-payment-history',
          key: `member-payment-history-${filterPlotId || 'all'}`,
          fn: async (signal) => {
            const histRes = await getPaymentHistory(filterPlotId, signal);
            if (reqSeq !== historyReqCounter || signal?.aborted || histRes.error === 'REQUEST_ABORTED') {
              return;
            }
            if (histRes.error === 'UNAUTHORIZED') {
              handleMemberSessionExpired();
              set({ isLoading: false, historyLoading: false });
              return;
            }
            if (!histRes.ok) {
              const hasTx = get().transactions.length > 0;
              set((state) => ({
                historyLoading: false,
                isLoading: state.plotsLoading || state.paymentsLoading,
                historyError: hasTx ? null : 'Could not load your payment history. Please retry.',
                fetchError: hasTx ? state.fetchError : 'Could not load your payment history. Please retry.',
              }));
              return;
            }
            set((state) => ({
              transactions: histRes.data || [],
              historyLoading: false,
              isLoading: state.plotsLoading || state.paymentsLoading,
              historyError: null,
              fetchError: null,
            }));
          },
        });
      } catch (err: any) {
        if (err?.message !== 'REQUEST_SUPERSEDED' && err?.message !== 'REQUEST_ABORTED' && reqSeq === historyReqCounter) {
          const hasTx = get().transactions.length > 0;
          set((state) => ({
            historyLoading: false,
            isLoading: state.plotsLoading || state.paymentsLoading,
            error: hasTx ? null : 'Failed to load payment history',
            historyError: hasTx ? null : 'Could not load your payment history. Please retry.',
            fetchError: hasTx ? state.fetchError : 'Could not load your payment history. Please retry.',
          }));
        }
      } finally {
        if (reqSeq === historyReqCounter && get().historyLoading) {
          set((state) => ({
            historyLoading: false,
            isLoading: state.plotsLoading || state.paymentsLoading,
          }));
        }
      }
    } else {
      try {
        await runLane2({
          screen: 'member-payment-history',
          key: `member-payment-history-${filterPlotId || 'all'}`,
          isRefresh: true,
          fn: async (signal) => {
            const histRes = await getPaymentHistory(filterPlotId, signal);
            if (reqSeq !== historyReqCounter || signal?.aborted || histRes.error === 'REQUEST_ABORTED') {
              return;
            }
            if (histRes.error === 'UNAUTHORIZED') {
              handleMemberSessionExpired();
              return;
            }
            if (histRes.ok) {
              set((state) => ({
                transactions: histRes.data || [],
                historyLoading: false,
                isLoading: state.plotsLoading || state.paymentsLoading,
                historyError: null,
              }));
            }
          },
        });
      } catch {
        // non-blocking
      } finally {
        if (reqSeq === historyReqCounter && get().historyLoading) {
          set((state) => ({
            historyLoading: false,
            isLoading: state.plotsLoading || state.paymentsLoading,
          }));
        }
      }
    }
  },

  fetchDocuments: async (isBackground = false) => {
    if (!isBackground) {
      if (get().documents.length === 0) {
        set({ isLoading: true });
      }
      try {
        await runLane1({
          screen: 'member-documents',
          key: 'member-documents',
          fn: async (signal) => {
            const res = await getMyDocuments(signal);
            if (signal?.aborted || res.error === 'REQUEST_ABORTED') {
              return;
            }
            if (res.error === 'UNAUTHORIZED') {
              handleMemberSessionExpired();
              set({ isLoading: false });
              return;
            }
            set((state) => ({
              documents: res.ok
                ? reconcileItems(state.documents, res.data || [], (d) => d.plotId)
                : state.documents,
              isLoading: state.plotsLoading || state.paymentsLoading || state.historyLoading,
              fetchError: res.ok ? null : (state.documents.length > 0 ? state.fetchError : 'Could not load your documents. Please retry.'),
            }));
          },
        });
      } catch (err: any) {
        if (err?.message !== 'REQUEST_SUPERSEDED' && err?.message !== 'REQUEST_ABORTED') {
          set((state) => ({
            isLoading: state.plotsLoading || state.paymentsLoading || state.historyLoading,
            error: 'Failed to load documents',
          }));
        }
      }
    } else {
      try {
        await runLane2({
          screen: 'member-documents',
          key: 'member-documents',
          isRefresh: true,
          fn: async (signal) => {
            const res = await getMyDocuments(signal);
            if (signal?.aborted || res.error === 'REQUEST_ABORTED') {
              return;
            }
            if (res.error === 'UNAUTHORIZED') {
              handleMemberSessionExpired();
              return;
            }
            if (res.ok) {
              set((state) => ({
                documents: reconcileItems(state.documents, res.data || [], (d) => d.plotId),
              }));
            }
          },
        });
      } catch {
        // non-blocking
      }
    }
  },

  reset: () => {
    clearCachePrefix('/me/');
    clearCachePrefix('/customers/');
    clearCachePrefix('/receipts');
    set({
      profile: null,
      plots: [],
      schedules: [],
      heldPlots: [],
      transactions: [],
      documents: [],
      isLoading: false,
      plotsLoading: false,
      paymentsLoading: false,
      historyLoading: false,
      historyError: null,
      profileLoading: false,
      profileError: null,
      error: null,
      fetchError: null,
      termsModalOpen: false,
    });
  },

  // Real-time synchronization across browser tabs (Section 4 & Exception 5.5)
  initSync: () => {
    if (typeof window === 'undefined' || !('BroadcastChannel' in window)) {
      return () => {};
    }

    let channel: BroadcastChannel | null = null;
    let syncTimer: any = null;

    const scheduleCoalescedRefresh = () => {
      if (syncTimer) {
        clearTimeout(syncTimer);
      }
      syncTimer = setTimeout(() => {
        syncTimer = null;
        clearCachePrefix('/me/');
        clearCachePrefix('/customers/');
        clearCachePrefix('/receipts');
        get().fetchDashboardData(true);
        get().fetchPaymentHistory(undefined, true);
        get().fetchDocuments(true);
      }, 300);
    };

    try {
      channel = new BroadcastChannel('prime-view-sync');
      channel.onmessage = (event) => {
        const session = getActiveSession();
        if (!session) return;

        const data = event.data;
        const evtCustomerId = data?.customerId || data?.receipt?.customerId;
        if (!evtCustomerId || !session?.customerId || evtCustomerId !== session.customerId) {
          return;
        }
        // If event affects payments, receipts, or bookings or plots, coalesce and re-fetch via Lane 2
        if (
          data.type === 'PAYMENT_RECORD_UPDATED' ||
          data.type === 'RECEIPT_VERIFIED' ||
          data.type === 'RECEIPT_REJECTED' ||
          data.type === 'RECEIPT_CANCELLED' ||
          data.type === 'RECEIPT_SUBMITTED' ||
          data.type === 'PLOT_STATUS_CHANGED' ||
          data.type === 'BOOKING_CREATED' ||
          data.type === 'PROFILE_UPDATED' ||
          data.type === 'PLOT_BOOKED' ||
          data.type === 'CUSTOMER_CREATED' ||
          data.type === 'BOOKING_REQUEST_CANCELLED' ||
          data.type === 'RESERVATION_CANCELLED' ||
          data.type === 'PLOT_UNLOCKED' ||
          data.type === 'PLOT_AVAILABLE'
        ) {
          scheduleCoalescedRefresh();
        }
      };
    } catch {
      // BroadcastChannel unavailable
    }

    return () => {
      if (syncTimer) {
        clearTimeout(syncTimer);
        syncTimer = null;
      }
      if (channel) {
        channel.close();
      }
    };
  },
}));
