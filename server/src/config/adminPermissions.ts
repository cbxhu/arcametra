/**
 * Admin Permission Definitions
 * 
 * Fixed permission list as per Admin Phase 1 spec:
 * - users.read: View user list and details
 * - users.plan: Change user plans
 * - users.ban: Ban/unban users
 * - users.quota: Reset user quotas
 * - payments.review: Review pending payments
 * - config.write: Modify server configuration
 * - health.read: View data health dashboard
 * - audit.read: View audit log
 * - admins.manage: Manage admin roles (super admin only)
 */

export type AdminPermission =
  | 'users.read'
  | 'users.plan'
  | 'users.ban'
  | 'users.quota'
  | 'payments.review'
  | 'config.write'
  | 'health.read'
  | 'audit.read'
  | 'admins.manage';

export const ALL_ADMIN_PERMISSIONS: AdminPermission[] = [
  'users.read',
  'users.plan',
  'users.ban',
  'users.quota',
  'payments.review',
  'config.write',
  'health.read',
  'audit.read',
  'admins.manage',
];

/**
 * Default permissions for a regular admin (not super admin)
 */
export const DEFAULT_ADMIN_PERMISSIONS: AdminPermission[] = [
  'users.read',
  'health.read',
];

/**
 * Super admin permissions (all permissions)
 */
export const SUPER_ADMIN_PERMISSIONS: AdminPermission[] = ALL_ADMIN_PERMISSIONS;

/**
 * Permission groups for UI display
 */
export const PERMISSION_GROUPS = {
  users: ['users.read', 'users.plan', 'users.ban', 'users.quota'] as AdminPermission[],
  payments: ['payments.review'] as AdminPermission[],
  config: ['config.write'] as AdminPermission[],
  health: ['health.read'] as AdminPermission[],
  audit: ['audit.read'] as AdminPermission[],
  admins: ['admins.manage'] as AdminPermission[],
} as const;

/**
 * Human-readable permission labels
 */
export const PERMISSION_LABELS: Record<AdminPermission, string> = {
  'users.read': 'View Users',
  'users.plan': 'Change Plans',
  'users.ban': 'Ban/Unban Users',
  'users.quota': 'Reset Quotas',
  'payments.review': 'Review Payments',
  'config.write': 'Modify Config',
  'health.read': 'View Health',
  'audit.read': 'View Audit Log',
  'admins.manage': 'Manage Admins',
};

/**
 * Permission descriptions for UI tooltips
 */
export const PERMISSION_DESCRIPTIONS: Record<AdminPermission, string> = {
  'users.read': 'View user list, search, filter, and see user details',
  'users.plan': 'Change user plan (free/pro/max) and set expiry dates',
  'users.ban': 'Ban or unban users with reason',
  'users.quota': 'Reset monthly analysis quota for users',
  'payments.review': 'Review and approve/reject pending payment reviews',
  'config.write': 'Modify server configuration (dangerous)',
  'health.read': 'View data health dashboard with tick metrics',
  'audit.read': 'View audit log with filters and CSV export',
  'admins.manage': 'Add, edit, remove admin roles and permissions (super admin only)',
};

/**
 * Dangerous actions that require confirmation in UI
 */
export const DANGEROUS_ACTIONS: AdminPermission[] = [
  'users.ban',
  'users.plan',
  'users.quota',
  'admins.manage',
];

/**
 * Maximum plan grant duration in days (unless super admin)
 */
export const MAX_PLAN_GRANT_DAYS = 365;

/**
 * Rate limit for admin writes (requests per minute per admin)
 */
export const ADMIN_WRITE_RATE_LIMIT = 30;

/**
 * Check if an action requires confirmation
 */
export function requiresConfirmation(permission: AdminPermission): boolean {
  return DANGEROUS_ACTIONS.includes(permission);
}

/**
 * Check if a permission is super-admin-only
 */
export function isSuperAdminOnly(permission: AdminPermission): boolean {
  return permission === 'admins.manage';
}