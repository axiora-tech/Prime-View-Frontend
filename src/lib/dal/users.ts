import { AdminSession, AdminUser, BlockId } from '../mock/types';
import { apiGet, apiPost, apiPatch, apiDelete } from '../api';

export interface CreateSubAdminInput {
  fullName: string;
  designation: string;
  email: string;
  username: string;
  password: string;
  assignedBlocks: (BlockId | string)[];
  permissions: {
    can_reserve?: boolean;
    can_book?: boolean;
    can_create_customer?: boolean;
    can_view_customers?: boolean;
    can_view_sales_reports?: boolean;
    can_view_sales_history?: boolean;
    can_edit_content?: boolean;
    can_verify_receipts?: boolean;
    can_issue_manual_receipts?: boolean;
    can_view_inventory?: boolean;
    can_view_master_plan?: boolean;
    can_view_my_booking_requests?: boolean;
  };
}

export interface UpdateSubAdminInput {
  username?: string;
  fullName?: string;
  designation?: string;
  password?: string;
  status?: 'active' | 'suspended';
  assignedBlocks?: (BlockId | string)[];
  permissions?: {
    can_reserve?: boolean;
    can_book?: boolean;
    can_create_customer?: boolean;
    can_view_customers?: boolean;
    can_view_sales_reports?: boolean;
    can_view_sales_history?: boolean;
    can_edit_content?: boolean;
    can_verify_receipts?: boolean;
    can_issue_manual_receipts?: boolean;
    can_view_inventory?: boolean;
    can_view_master_plan?: boolean;
    can_view_my_booking_requests?: boolean;
  };
}

/**
 * Retrieve all Sub Administrators (Super Admin exclusive).
 */
export async function getSubAdmins(
  session: AdminSession,
  filters?: { search?: string; status?: string; page?: number; pageSize?: number },
  signal?: AbortSignal
): Promise<{
  ok: boolean;
  subAdmins: AdminUser[];
  total: number;
  page: number;
  pageSize: number;
  error?: string;
  message?: string;
}> {
  if (session.role !== 'super_admin') {
    return {
      ok: false,
      subAdmins: [],
      total: 0,
      page: 1,
      pageSize: 10,
      error: 'FORBIDDEN_SUPER_ADMIN_ONLY',
      message: 'Sub Admin management is strictly restricted to Super Administrators.',
    };
  }

  const query = new URLSearchParams();
  if (filters?.search) query.set('search', filters.search);
  if (filters?.status && filters.status !== 'all') query.set('status', filters.status);
  if (filters?.page) query.set('page', String(filters.page));
  if (filters?.pageSize) query.set('pageSize', String(filters.pageSize));

  const res = await apiGet<any>(`/admin/sub-admins?${query.toString()}`, session?.token, signal);
  if (!res.ok || !res.data) {
    return {
      ok: false,
      subAdmins: [],
      total: 0,
      page: 1,
      pageSize: 10,
      error: res.error,
      message: res.error || 'Failed to fetch sub-admins.',
    };
  }

  return {
    ok: true,
    subAdmins: res.data.subAdmins || [],
    total: res.data.total || 0,
    page: res.data.page || 1,
    pageSize: res.data.pageSize || 10,
  };
}

/**
 * Create a new Sub Administrator with specific permissions and block scoping.
 */
export async function createSubAdmin(
  session: AdminSession,
  input: CreateSubAdminInput
): Promise<{
  ok: boolean;
  subAdmin?: AdminUser;
  error?: string;
  message?: string;
}> {
  if (session.role !== 'super_admin') {
    return {
      ok: false,
      error: 'FORBIDDEN_SUPER_ADMIN_ONLY',
      message: 'Sub Admin creation is strictly restricted to Super Administrators.',
    };
  }

  const res = await apiPost<{ ok: boolean; subAdmin: AdminUser }>(
    '/admin/sub-admins',
    input,
    session?.token
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      message: res.error || 'Failed to create sub-admin.',
    };
  }

  return {
    ok: true,
    subAdmin: res.data.subAdmin,
  };
}

/**
 * Update an existing Sub Administrator's permissions, assigned blocks, or status.
 */
export async function updateSubAdmin(
  session: AdminSession,
  adminId: string,
  updates: UpdateSubAdminInput
): Promise<{
  ok: boolean;
  subAdmin?: AdminUser;
  error?: string;
  message?: string;
}> {
  if (session.role !== 'super_admin') {
    return {
      ok: false,
      error: 'FORBIDDEN_SUPER_ADMIN_ONLY',
      message: 'Sub Admin updates are strictly restricted to Super Administrators.',
    };
  }

  const res = await apiPatch<{ ok: boolean; subAdmin: AdminUser }>(
    `/admin/sub-admins/${adminId}`,
    updates,
    session?.token
  );

  if (!res.ok || !res.data) {
    return {
      ok: false,
      error: res.error,
      message: res.error || 'Failed to update sub-admin.',
    };
  }

  return {
    ok: true,
    subAdmin: res.data.subAdmin,
  };
}

/**
 * Reset password for a sub-administrator (Super Admin exclusive).
 * Generates a random secure password using the same member password rules if omitted.
 */
export async function resetSubAdminPassword(
  session: AdminSession,
  adminId: string,
  newPassword?: string
): Promise<{ ok: boolean; username?: string; newPassword?: string; error?: string; message?: string }> {
  if (session.role !== 'super_admin') {
    return {
      ok: false,
      error: 'FORBIDDEN_SUPER_ADMIN_ONLY',
      message: 'Sub Admin password reset is strictly restricted to Super Administrators.',
    };
  }

  const res = await apiPost<{ ok: boolean; message: string; username?: string; newPassword?: string }>(
    `/admin/sub-admins/${adminId}/reset-password`,
    newPassword ? { newPassword } : {},
    session?.token
  );

  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      message: res.message || res.error || 'Failed to reset sub-admin password.',
    };
  }

  return {
    ok: true,
    username: (res.data as any)?.username,
    newPassword: (res.data as any)?.newPassword,
    message: res.data?.message || 'Password reset successfully.',
  };
}

export const resetAdminPassword = resetSubAdminPassword;

/**
 * Permanently delete a sub-administrator (Super Admin exclusive).
 */
export async function deleteSubAdmin(
  session: AdminSession,
  adminId: string
): Promise<{ ok: boolean; error?: string; message?: string }> {
  if (session.role !== 'super_admin') {
    return {
      ok: false,
      error: 'FORBIDDEN_SUPER_ADMIN_ONLY',
      message: 'Sub Admin deletion is strictly restricted to Super Administrators.',
    };
  }

  const res = await apiDelete<{ ok: boolean; message: string }>(
    `/admin/sub-admins/${adminId}`,
    session?.token
  );

  if (!res.ok) {
    return {
      ok: false,
      error: res.error,
      message: res.message || res.error || 'Failed to delete sub-admin.',
    };
  }

  return {
    ok: true,
    message: res.data?.message || 'Sub-administrator deleted successfully.',
  };
}

/**
 * Retrieve list of all blocks that exist in the Block table (Super Admin exclusive).
 */
export async function getAvailableBlocks(
  session: AdminSession,
  signal?: AbortSignal
): Promise<{ ok: boolean; blocks: { id: BlockId | string; name: string }[] }> {
  if (session.role !== 'super_admin') {
    return { ok: false, blocks: [] };
  }

  const res = await apiGet<any>('/admin/blocks', session?.token, signal);
  if (res.ok && res.data?.blocks) {
    return { ok: true, blocks: res.data.blocks };
  }
  return { ok: false, blocks: [] };
}

