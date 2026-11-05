import { AdminSession, ContentBlock, ContentSection } from '../mock/types';
import { apiGet, apiPost, apiDelete } from '../api';
import { clearCachePrefix } from './apiCache';

/**
 * Retrieve content blocks for CMS management, filtered optionally by section ('plans' | 'events').
 * Calls backend GET /content.
 */
export async function getContentBlocks(
  session: AdminSession,
  section?: ContentSection,
  filters?: { page?: number; pageSize?: number },
  signal?: AbortSignal
): Promise<{ ok: boolean; blocks: ContentBlock[]; total?: number; page?: number; pageSize?: number; error?: string }> {
  const queryParams = new URLSearchParams();
  if (section) queryParams.set('section', section);
  if (filters?.page) queryParams.set('page', String(filters.page));
  if (filters?.pageSize) queryParams.set('pageSize', String(filters.pageSize));

  const queryStr = queryParams.toString() ? `?${queryParams.toString()}` : '';
  const res = await apiGet<any>(`/content${queryStr}`, session.token, signal);

  if (!res.ok) {
    return { ok: false, blocks: [], error: res.error || 'FETCH_CONTENT_FAILED' };
  }

  const blocks: ContentBlock[] = Array.isArray(res.data)
    ? res.data
    : (res.data as any)?.blocks || [];

  return { 
    ok: true, 
    blocks,
    total: res.data?.total,
    page: res.data?.page,
    pageSize: res.data?.pageSize
  };
}

/**
 * Acquire a 30-minute soft edit lock on a CMS content block.
 * Calls backend POST /content/:id/lock.
 */
export async function acquireContentLock(
  session: AdminSession,
  blockId: string
): Promise<{
  ok: boolean;
  block?: ContentBlock;
  error?: string;
  lockedByName?: string;
  lockedAt?: number;
}> {
  const res = await apiPost<any>(`/content/${blockId}/lock`, {}, session.token);

  if (!res.ok) {
    return {
      ok: false,
      error: res.error || 'LOCK_ACQUIRE_FAILED',
      lockedByName: (res.data as any)?.lockedByName,
      lockedAt: (res.data as any)?.lockedAt ? new Date((res.data as any).lockedAt).getTime() : undefined,
    };
  }

  const block = (res.data as any)?.block || res.data;
  return { ok: true, block };
}

/**
 * Release an active CMS content edit lock.
 * Calls backend POST /content/:id/release-lock.
 */
export async function releaseContentLock(
  session: AdminSession,
  blockId: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await apiPost<any>(`/content/${blockId}/release-lock`, {}, session.token);

  if (!res.ok) {
    return { ok: false, error: res.error || 'RELEASE_LOCK_FAILED' };
  }

  return { ok: true };
}

/**
 * Save updates to a content block atomically and release edit lock.
 * Calls backend POST /content/:id/save.
 */
export async function saveContentBlock(
  session: AdminSession,
  blockId: string,
  updates: {
    version: number;
    title?: string;
    subtitle?: string;
    category?: string;
    content?: string;
    metadata?: Record<string, unknown>;
  }
): Promise<{ ok: boolean; block?: ContentBlock; error?: string; currentVersion?: number; submittedVersion?: number }> {
  const res = await apiPost<any>(`/content/${blockId}/save`, updates, session.token);

  if (!res.ok) {
    return {
      ok: false,
      error: (res.data as any)?.error || res.error || 'SAVE_CONTENT_FAILED',
      currentVersion: (res.data as any)?.currentVersion,
      submittedVersion: (res.data as any)?.submittedVersion,
    };
  }

  clearCachePrefix('/content');
  clearCachePrefix('public:');

  try {
    const channel = new BroadcastChannel('cms_updates');
    channel.postMessage({ type: 'CONTENT_UPDATED', blockId });
    channel.close();
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cms-content-updated', { detail: { blockId } }));
  }

  const block = (res.data as any)?.block || res.data;
  return { ok: true, block };
}

/**
 * Create a new content block (plan or event) in the CMS.
 * Calls backend POST /content.
 */
export async function createContentBlock(
  session: AdminSession,
  data: {
    section: ContentSection;
    title: string;
    subtitle?: string;
    category?: string;
    content: string;
    metadata?: Record<string, unknown>;
  }
): Promise<{ ok: boolean; block?: ContentBlock; error?: string }> {
  const res = await apiPost<any>('/content', data, session.token);

  if (!res.ok) {
    return { ok: false, error: res.error || 'CREATE_CONTENT_FAILED' };
  }

  clearCachePrefix('/content');
  clearCachePrefix('public:');

  try {
    const channel = new BroadcastChannel('cms_updates');
    channel.postMessage({ type: 'CONTENT_UPDATED' });
    channel.close();
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cms-content-updated'));
  }

  const block = (res.data as any)?.block || res.data;
  return { ok: true, block };
}

/**
 * Delete a content block from the CMS.
 * Calls backend DELETE /content/:id.
 */
export async function deleteContentBlock(
  session: AdminSession,
  blockId: string
): Promise<{ ok: boolean; error?: string }> {
  const res = await apiDelete(`/content/${blockId}`, session.token);

  if (!res.ok) {
    return { ok: false, error: res.error || 'DELETE_CONTENT_FAILED' };
  }

  clearCachePrefix('/content');
  clearCachePrefix('public:');

  try {
    const channel = new BroadcastChannel('cms_updates');
    channel.postMessage({ type: 'CONTENT_UPDATED', blockId });
    channel.close();
  } catch {}
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('cms-content-updated', { detail: { blockId } }));
  }

  return { ok: true };
}
