import { useCallback, useEffect, useState } from 'react';
import {
  Users,
  LayoutDashboard,
  FileText,
  Search,
  Filter,
  ChevronDown,
  ChevronUp,
  Mail,
  Calendar,
  Shield,
  Ban,
  Unlock,
  RotateCcw,
  LogOut,
  MoreVertical,
  Download,
  AlertTriangle,
  Eye,
  Edit2,
  Trash2,
  Plus,
  Minus,
  Clock,
  CreditCard,
  Activity,
  ArrowLeft,
  ArrowRight,
  UserPlus,
  ShieldCheck,
  Settings,
  ShieldAlert,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import {
  fetchAdminUsers,
  fetchAdminUser,
  fetchAdminUserDetail,
  fetchAdminOverview,
  fetchAuditLog,
  exportAuditLog,
  fetchDataHealth,
  updateAdminUserPlan,
  extendAdminUserPlan,
  resetAdminUserQuota,
  setAdminUserBan,
  revokeAdminUserSessions,
  setAdminUserNote,
  clearAdminUsersCache,
  fetchAdminAdmins,
  upsertAdmin,
  removeAdmin,
  fetchServerConfig,
  fetchPendingPayments,
  type AdminUser,
  type AdminUserDetail,
  type AdminOverview,
  type AuditLogEntry,
  type DataHealthResponse,
  type AdminRow,
  type AdminListResponse,
  type PendingPayment,
  type PendingPaymentsResponse,
} from '../lib/api';

const PLAN_LABELS: Record<string, string> = {
  free: 'Free',
  pro: 'Pro',
  max: 'Max',
};

const PLAN_COLORS: Record<string, string> = {
  free: 'bg-slate-500',
  pro: 'bg-blue-500',
  max: 'bg-purple-500',
};

const PLAN_BADGE_COLORS: Record<string, string> = {
  free: 'badge-slate',
  pro: 'badge-blue',
  max: 'badge-purple',
};

type Tab = 'overview' | 'users' | 'audit' | 'health' | 'admins' | 'config' | 'payments';

export function AdminDashboard({
  accessToken,
  onMeUpdated,
  onSignOut,
}: {
  accessToken: string;
  onMeUpdated: () => void | Promise<void>;
  onSignOut: () => void;
}) {
  // Tabs
  const [activeTab, setActiveTab] = useState<Tab>('overview');

  // Overview
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);

  // Users
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [totalUsers, setTotalUsers] = useState(0);
  const [usersPage, setUsersPage] = useState(1);
  const [usersPageSize] = useState(20);
  const [usersSearch, setUsersSearch] = useState('');
  const [filterPlan, setFilterPlan] = useState<'free' | 'pro' | 'max' | ''>('');
  const [filterBanned, setFilterBanned] = useState<'true' | 'false' | ''>('');

  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [selectedUser, setSelectedUser] = useState<AdminUserDetail | null>(null);
  const [userDetailLoading, setUserDetailLoading] = useState(false);

  // User actions
  const [savingUser, setSavingUser] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Confirmation dialogs
  const [confirmDialog, setConfirmDialog] = useState<{
    open: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
    variant?: 'danger' | 'warning';
  } | null>(null);

  // Audit log
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [auditTotal, setAuditTotal] = useState(0);
  const [auditPage, setAuditPage] = useState(1);
  const [auditPageSize] = useState(20);
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditAdminFilter, setAuditAdminFilter] = useState('');
  const [auditFrom, setAuditFrom] = useState('');
  const [auditTo, setAuditTo] = useState('');
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);

  // Data health
  const [health, setHealth] = useState<DataHealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  // Admins
  const [admins, setAdmins] = useState<AdminRow[]>([]);
  const [adminsTotal, setAdminsTotal] = useState(0);
  const [adminsPage, setAdminsPage] = useState(1);
  const [adminsPageSize] = useState(20);
  const [adminsLoading, setAdminsLoading] = useState(false);
  const [adminsError, setAdminsError] = useState<string | null>(null);

  // Config
  const [config, setConfig] = useState<Record<string, unknown> | null>(null);
  const [configLoading, setConfigLoading] = useState(false);
  const [configError, setConfigError] = useState<string | null>(null);

  // Payments
  const [pendingPayments, setPendingPayments] = useState<PendingPayment[]>([]);
  const [pendingPaymentsTotal, setPendingPaymentsTotal] = useState(0);
  const [pendingPaymentsPage, setPendingPaymentsPage] = useState(1);
  const [pendingPaymentsPageSize] = useState(20);
  const [pendingPaymentsLoading, setPendingPaymentsLoading] = useState(false);
  const [pendingPaymentsError, setPendingPaymentsError] = useState<string | null>(null);

  // Load functions
  const loadOverview = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const data = await fetchAdminOverview(accessToken);
      setOverview(data);
    } catch (err) {
      setOverviewError(err instanceof Error ? err.message : 'Failed to load overview');
    } finally {
      setOverviewLoading(false);
    }
  }, [accessToken]);

  const loadUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError(null);
    try {
      const data = await fetchAdminUsers(accessToken, {
        page: usersPage,
        pageSize: usersPageSize,
        search: usersSearch || undefined,
        plan: filterPlan || undefined,
        banned: filterBanned || undefined,
      });
      setUsers(data.users);
      setTotalUsers(data.total);
    } catch (err) {
      setUsersError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setUsersLoading(false);
    }
  }, [accessToken, usersPage, usersPageSize, usersSearch, filterPlan, filterBanned]);

  const loadUserDetail = useCallback(async (userId: string) => {
    setUserDetailLoading(true);
    try {
      const data = await fetchAdminUserDetail(accessToken, userId);
      setSelectedUser(data);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to load user detail');
    } finally {
      setUserDetailLoading(false);
    }
  }, [accessToken]);

  const loadAuditLogs = useCallback(async () => {
    setAuditLoading(true);
    setAuditError(null);
    try {
      const data = await fetchAuditLog(accessToken, {
        page: auditPage,
        pageSize: auditPageSize,
        action: auditActionFilter || undefined,
        adminId: auditAdminFilter || undefined,
        from: auditFrom || undefined,
        to: auditTo || undefined,
      });
      setAuditLogs(data.items);
      setAuditTotal(data.total);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Failed to load audit log');
    } finally {
      setAuditLoading(false);
    }
  }, [accessToken, auditPage, auditPageSize, auditActionFilter, auditAdminFilter, auditFrom, auditTo]);

  const loadHealth = useCallback(async () => {
    try {
      const data = await fetchDataHealth(accessToken);
      setHealth(data);
      setHealthError(null);
    } catch (err) {
      setHealthError(err instanceof Error ? err.message : 'Failed to load data health');
    }
  }, [accessToken]);

  const loadAdmins = useCallback(async () => {
    setAdminsLoading(true);
    setAdminsError(null);
    try {
      const data = await fetchAdminAdmins(accessToken);
      setAdmins(data);
      setAdminsTotal(data.length);
    } catch (err) {
      setAdminsError(err instanceof Error ? err.message : 'Failed to load admins');
    } finally {
      setAdminsLoading(false);
    }
  }, [accessToken, adminsPage, adminsPageSize]);

  const loadConfig = useCallback(async () => {
    setConfigLoading(true);
    setConfigError(null);
    try {
      const data = await fetchServerConfig(accessToken);
      setConfig(data);
    } catch (err) {
      setConfigError(err instanceof Error ? err.message : 'Failed to load config');
    } finally {
      setConfigLoading(false);
    }
  }, [accessToken]);

  const loadPendingPayments = useCallback(async () => {
    setPendingPaymentsLoading(true);
    setPendingPaymentsError(null);
    try {
      const data = await fetchPendingPayments(accessToken, {
        page: pendingPaymentsPage,
        pageSize: pendingPaymentsPageSize,
      });
      setPendingPayments(data.items);
      setPendingPaymentsTotal(data.total);
    } catch (err) {
      setPendingPaymentsError(err instanceof Error ? err.message : 'Failed to load pending payments');
    } finally {
      setPendingPaymentsLoading(false);
    }
  }, [accessToken, pendingPaymentsPage, pendingPaymentsPageSize]);

  // Load on tab change
  useEffect(() => {
    switch (activeTab) {
      case 'overview':
        void loadOverview();
        break;
      case 'users':
        // Clear client-side cache so we always fetch fresh user data on tab switch
        clearAdminUsersCache();
        void loadUsers();
        break;
      case 'audit':
        void loadAuditLogs();
        break;
      case 'health':
        void loadHealth();
        break;
      case 'admins':
        void loadAdmins();
        break;
      case 'config':
        void loadConfig();
        break;
      case 'payments':
        void loadPendingPayments();
        break;
    }
  }, [activeTab, loadOverview, loadUsers, loadAuditLogs, loadHealth, loadAdmins, loadConfig, loadPendingPayments, clearAdminUsersCache]);

  // Auto-refresh health every 30s when on health tab
  useEffect(() => {
    if (activeTab !== 'health') return;
    const interval = setInterval(() => void loadHealth(), 30_000);
    return () => clearInterval(interval);
  }, [activeTab, loadHealth]);

  // User action handlers
  const handlePlanChange = async (user: AdminUser, plan: 'free' | 'pro' | 'max', planExpiresAt: string | null) => {
    setSavingUser(user.id);
    setActionError(null);
    try {
      const reason = prompt(`Reason for changing plan to ${plan} (min 5 chars):`) ?? '';
      if (reason.trim().length < 5) {
        setActionError('Reason must be at least 5 characters');
        return;
      }
      const updated = await updateAdminUserPlan(accessToken, user.id, { plan, plan_expires_at: planExpiresAt, reason });
      setUsers((curr) =>
        curr.map((u) => (u.id === user.id ? { ...u, plan: updated.plan, plan_expires_at: updated.plan_expires_at } : u)),
      );
      if (selectedUser?.id === user.id) {
        setSelectedUser((prev) => prev ? { ...prev, plan: updated.plan, plan_expires_at: updated.plan_expires_at } : null);
      }
      clearAdminUsersCache();
      void onMeUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update plan');
    } finally {
      setSavingUser(null);
    }
  };

  const handleExtendPlan = async (user: AdminUser, days: number) => {
    setSavingUser(user.id);
    setActionError(null);
    try {
      const reason = prompt(`Reason for extending plan by ${days} days (min 5 chars):`) ?? '';
      if (reason.trim().length < 5) {
        setActionError('Reason must be at least 5 characters');
        return;
      }
      const updated = await extendAdminUserPlan(accessToken, user.id, { days, reason });
      setUsers((curr) =>
        curr.map((u) => (u.id === user.id ? { ...u, plan: updated.plan, plan_expires_at: updated.plan_expires_at } : u)),
      );
      if (selectedUser?.id === user.id) {
        setSelectedUser((prev) => prev ? { ...prev, plan: updated.plan, plan_expires_at: updated.plan_expires_at } : null);
      }
      clearAdminUsersCache();
      void onMeUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to extend plan');
    } finally {
      setSavingUser(null);
    }
  };

  const handleResetQuota = async (user: AdminUser) => {
    setSavingUser(user.id);
    setActionError(null);
    try {
      const reason = prompt('Reason for resetting quota (min 5 chars):') ?? '';
      if (reason.trim().length < 5) {
        setActionError('Reason must be at least 5 characters');
        return;
      }
      await resetAdminUserQuota(accessToken, user.id, { reason });
      clearAdminUsersCache();
      void loadUserDetail(user.id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to reset quota');
    } finally {
      setSavingUser(null);
    }
  };

  const handleBanChange = async (user: AdminUser, isBanned: boolean) => {
    setSavingUser(user.id);
    setActionError(null);
    try {
      let reason = isBanned ? (prompt('Reason for ban (min 5 chars):') ?? '') : null;
      if (isBanned && (!reason || reason.trim().length < 5)) {
        setActionError('Ban reason must be at least 5 characters');
        return;
      }
      const updated = await setAdminUserBan(accessToken, user.id, { is_banned: isBanned, reason: reason?.trim() ?? null });
      setUsers((curr) =>
        curr.map((u) => (u.id === user.id ? { ...u, is_banned: updated.is_banned } : u)),
      );
      if (selectedUser?.id === user.id) {
        setSelectedUser((prev) => prev ? { ...prev, is_banned: updated.is_banned } : null);
      }
      clearAdminUsersCache();
      void onMeUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update ban status');
    } finally {
      setSavingUser(null);
    }
  };

  const handleRevokeSessions = async (user: AdminUser) => {
    setSavingUser(user.id);
    setActionError(null);
    try {
      const reason = prompt('Reason for revoking sessions (min 5 chars):') ?? '';
      if (reason.trim().length < 5) {
        setActionError('Reason must be at least 5 characters');
        return;
      }
      await revokeAdminUserSessions(accessToken, user.id, { reason });
      clearAdminUsersCache();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to revoke sessions');
    } finally {
      setSavingUser(null);
    }
  };

  const handleSetNote = async (user: AdminUser) => {
    setSavingUser(user.id);
    setActionError(null);
    try {
      const currentNote = selectedUser?.admin_note ?? '';
      const note = prompt('Admin note (max 500 chars):', currentNote) ?? '';
      if (note.length > 500) {
        setActionError('Note must be 500 characters or less');
        return;
      }
      const reason = prompt('Reason for updating note (min 5 chars):') ?? '';
      if (reason.trim().length < 5) {
        setActionError('Reason must be at least 5 characters');
        return;
      }
      const updated = await setAdminUserNote(accessToken, user.id, { note: note.trim() });
      if (selectedUser?.id === user.id) {
        setSelectedUser((prev) => prev ? { ...prev, admin_note: updated.admin_note } : null);
      }
      clearAdminUsersCache();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to set note');
    } finally {
      setSavingUser(null);
    }
  };

  const exportAudit = async () => {
    try {
      const csv = await exportAuditLog(accessToken, {
        page: auditPage,
        pageSize: auditPageSize,
        action: auditActionFilter || undefined,
        adminId: auditAdminFilter || undefined,
        from: auditFrom || undefined,
        to: auditTo || undefined,
      });
      const blob = new Blob([csv], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `audit-log-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Failed to export audit log');
    }
  };

  // Render helpers
  const formatDate = (dateStr: string | null) => {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleString();
  };

  const formatDateShort = (dateStr: string | null) => {
    if (!dateStr) return '—';
    return new Date(dateStr).toLocaleDateString();
  };

  const getPlanBadge = (plan: string) => (
    <span className={`badge badge-sm ${PLAN_BADGE_COLORS[plan] || 'badge-slate'}`}>
      {PLAN_LABELS[plan] || plan}
    </span>
  );

  const usagePercent = (user: AdminUser) => {
    if (user.monthly_limit === null) return null;
    return Math.min(100, Math.round((user.monthly_usage / user.monthly_limit) * 100));
  };

  // Main render
  return (
    <section className="admin-dashboard card stack" style={{ maxWidth: '100%' }}>
      {/* Header with tabs */}
      <div className="admin-header flex items-center gap-4 flex-wrap">
        <div className="flex items-center gap-2">
          <Shield className="w-5 h-5 text-accent" />
          <h2 className="text-xl font-semibold text-gradient">Admin Dashboard</h2>
        </div>
        <div className="flex-1" />
        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onSignOut()}>
          <LogOut className="w-4 h-4 mr-1" /> Sign Out
        </button>
      </div>

      {/* Tab bar - horizontally scrollable on mobile */}
      <div className="admin-tab-bar flex gap-1 overflow-x-auto pb-2 scrollbar-hide" role="tablist">
        {[
          { id: 'overview', label: 'Overview', icon: LayoutDashboard },
          { id: 'users', label: 'Users', icon: Users },
          { id: 'audit', label: 'Audit Log', icon: FileText },
          { id: 'health', label: 'Data Health', icon: Activity },
          { id: 'admins', label: 'Admins', icon: ShieldCheck },
          { id: 'config', label: 'Config', icon: Settings },
          { id: 'payments', label: 'Payments', icon: CreditCard },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            className={`btn btn-sm flex items-center gap-1.5 whitespace-nowrap transition-all ${
              activeTab === tab.id
                ? 'btn-primary'
                : 'btn-secondary'
            }`}
            onClick={() => setActiveTab(tab.id as Tab)}
          >
            <tab.icon className="w-4 h-4" />
            {tab.label}
          </button>
        ))}
      </div>

      {actionError && <div className="alert alert-error" role="alert">{actionError}</div>}

      {/* Overview Tab */}
      {activeTab === 'overview' && (
        <div className="admin-tab-content space-y-4" role="tabpanel">
          {overviewLoading && <div className="skeleton h-8 w-1/4" />}
          {overviewError && <div className="alert alert-error">{overviewError}</div>}
          {overview && (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <AdminStatCard
                  title="Total Users"
                  value={overview.usersByPlan.free + overview.usersByPlan.pro + overview.usersByPlan.max}
                  subtitle="Free / Pro / Max"
                  detail={
                    <div className="flex gap-4 text-sm">
                      <span className="badge badge-slate">{overview.usersByPlan.free} Free</span>
                      <span className="badge badge-blue">{overview.usersByPlan.pro} Pro</span>
                      <span className="badge badge-purple">{overview.usersByPlan.max} Max</span>
                    </div>
                  }
                  icon={Users}
                />
                <AdminStatCard
                  title="Signups (24h)"
                  value={overview.signups24h}
                  subtitle={`Last 7 days: ${overview.signups7d}`}
                  icon={UserPlus}
                />
                <AdminStatCard
                  title="Active Trials"
                  value={overview.activeTrials}
                  subtitle={overview.trialsEndingIn7Days > 0 ? `${overview.trialsEndingIn7Days} ending in 7 days` : 'None ending soon'}
                  icon={Calendar}
                />
                <AdminStatCard
                  title="Analyses This Month"
                  value={overview.analysesThisMonth}
                  subtitle="Monthly usage across all plans"
                  icon={Activity}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <AdminStatCard
                  title="Pending Payment Reviews"
                  value={overview.pendingPaymentReviews}
                  subtitle="Requires manual review"
                  icon={AlertTriangle}
                  variant={overview.pendingPaymentReviews > 0 ? 'warning' : 'default'}
                />
                <AdminStatCard
                  title="Last /tick Run"
                  value={overview.lastTickTime ? formatDateShort(overview.lastTickTime) : '—'}
                  subtitle={overview.lastTickTime ? formatDate(overview.lastTickTime) : 'No data'}
                  icon={Clock}
                />
                <AdminStatCard
                  title="Last Payments Cron"
                  value={overview.lastPaymentsCronTime ? formatDateShort(overview.lastPaymentsCronTime) : '—'}
                  subtitle={overview.lastPaymentsCronTime ? formatDate(overview.lastPaymentsCronTime) : 'No data'}
                  icon={CreditCard}
                />
              </div>

              <div className="card bg-base-200/50 p-4">
                <h3 className="font-medium mb-2">Quick Actions</h3>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={() => { setActiveTab('users'); setFilterPlan('free'); }}
                  >
                    <Users className="w-4 h-4 mr-1" /> View Free Users
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => { setActiveTab('users'); setFilterBanned('true'); }}
                  >
                    <Ban className="w-4 h-4 mr-1" /> View Banned Users
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setActiveTab('audit')}
                  >
                    <FileText className="w-4 h-4 mr-1" /> View Audit Log
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setActiveTab('health')}
                  >
                    <Activity className="w-4 h-4 mr-1" /> Data Health
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Users Tab */}
      {activeTab === 'users' && (
        <div className="admin-tab-content space-y-4" role="tabpanel">
          {/* Filters */}
          <div className="card bg-base-200/50 p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-base-content/50" />
                <input
                  type="text"
                  placeholder="Search by email…"
                  value={usersSearch}
                  onChange={(e) => { setUsersSearch(e.target.value); setUsersPage(1); }}
                  className="input input-sm w-full pl-9"
                />
              </div>
              <select
                value={filterPlan}
                onChange={(e) => { setFilterPlan(e.target.value as 'free' | 'pro' | 'max' | ''); setUsersPage(1); }}
                className="input input-sm w-auto min-w-[120px]"
              >
                <option value="">All Plans</option>
                <option value="free">Free</option>
                <option value="pro">Pro</option>
                <option value="max">Max</option>
              </select>
              <select
                value={filterBanned}
                onChange={(e) => { setFilterBanned(e.target.value as 'true' | 'false' | ''); setUsersPage(1); }}
                className="input input-sm w-auto min-w-[120px]"
              >
                <option value="">Ban Status</option>
                <option value="false">Active</option>
                <option value="true">Banned</option>
              </select>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadUsers()}
                disabled={usersLoading}
              >
                <RotateCcw className={`w-4 h-4 mr-1 ${usersLoading ? 'animate-spin' : ''}`} />
                {usersLoading ? 'Loading…' : 'Refresh'}
              </button>
            </div>
          </div>

          {/* Results */}
          {usersLoading && users.length === 0 && (
            <div className="card p-8 text-center">
              <div className="skeleton h-12 w-12 mx-auto mb-4 rounded-full" />
              <div className="skeleton h-4 w-3/4 mx-auto" />
            </div>
          )}

          {usersError && (
            <div className="alert alert-error" role="alert">
              {usersError}
            </div>
          )}
          {!usersLoading && !usersError && (
            <>
              {/* Mobile card list */}
              <div className="lg:hidden space-y-3">
                {users.map((user) => (
                  <AdminUserCard
                    key={user.id}
                    user={user}
                    onClick={() => void loadUserDetail(user.id)}
                    saving={savingUser === user.id}
                    usagePercent={usagePercent(user)}
                    getPlanBadge={getPlanBadge}
                    formatDateShort={formatDateShort}
                  />
                ))}
                {users.length === 0 && (
                  <div className="card p-8 text-center text-base-content/60">
                    No members found matching your filters.
                  </div>
                )}
              </div>

              {/* Desktop table */}
              <div className="hidden lg:block">
                <div className="card overflow-x-auto">
                  <table className="table w-full">
                    <thead>
                      <tr>
                        <th>Email</th>
                        <th>Plan</th>
                        <th>Trial</th>
                        <th>Usage</th>
                        <th>Status</th>
                        <th>Joined</th>
                        <th>Last Seen</th>
                        <th>Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {users.map((user) => (
                        <tr key={user.id} className="hover:bg-base-200/50">
                          <td>
                            <div className="flex items-center gap-2">
                              <Mail className="w-4 h-4 text-base-content/50" />
                              <span className="font-medium">{user.email}</span>
                              {user.is_super_admin && (
                                <span title="Super Admin"><Shield className="w-4 h-4 text-amber-500" /></span>
                              )}
                            </div>
                          </td>
                          <td>
                            <select
                              value={user.plan}
                              onChange={(e) => void handlePlanChange(user, e.target.value as 'free' | 'pro' | 'max', null)}
                              disabled={savingUser === user.id || user.is_banned || user.is_super_admin}
                              className="select select-sm w-auto"
                            >
                              <option value="free">Free</option>
                              <option value="pro">Pro</option>
                              <option value="max">Max</option>
                            </select>
                          </td>
                          <td>
                            {user.trial_ends_at ? (
                              <span className={new Date(user.trial_ends_at) > new Date() ? 'badge badge-success' : 'badge badge-ghost'}>
                                {new Date(user.trial_ends_at) > new Date() ? 'Active' : 'Expired'}
                              </span>
                            ) : (
                              <span className="text-base-content/50">—</span>
                            )}
                          </td>
                          <td>
                            <div className="flex items-center gap-2 min-w-[120px]">
                              {user.monthly_limit === null ? (
                                <span className="badge badge-ghost">∞</span>
                              ) : (
                                <>
                                  <span className="text-sm font-mono">{user.monthly_usage} / {user.monthly_limit}</span>
                                  {usagePercent(user) !== null && (
                                    <div className="usage-bar w-24 h-1.5 rounded-full bg-base-300 overflow-hidden">
                                      <div
                                        className="usage-bar-fill h-full bg-accent transition-all"
                                        style={{ width: `${usagePercent(user)}%` }}
                                      />
                                    </div>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                          <td>
                            {user.is_banned ? (
                              <span className="badge badge-error">Banned</span>
                            ) : (
                              <span className="badge badge-success">Active</span>
                            )}
                          </td>
                          <td className="text-sm">{formatDateShort(user.created_at)}</td>
                          <td className="text-sm">{formatDateShort(user.last_sign_in_at)}</td>
                          <td>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-icon"
                                onClick={() => void loadUserDetail(user.id)}
                                title="View Details"
                              >
                                <Eye className="w-4 h-4" />
                              </button>
                              {!user.is_super_admin && !user.is_banned && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm btn-icon"
                                  onClick={() => void handleBanChange(user, true)}
                                  disabled={savingUser === user.id}
                                  title="Ban User"
                                >
                                  <Ban className="w-4 h-4 text-error" />
                                </button>
                              )}
                              {!user.is_super_admin && user.is_banned && (
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-sm btn-icon"
                                  onClick={() => void handleBanChange(user, false)}
                                  disabled={savingUser === user.id}
                                  title="Unban User"
                                >
                                  <Unlock className="w-4 h-4 text-success" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                      {users.length === 0 && (
                        <tr>
                          <td colSpan={8} className="text-center py-8 text-base-content/60">
                            No members found matching your filters.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* Pagination */}
          <div className="flex items-center justify-between">
            <p className="text-sm text-base-content/70">
              Showing {users.length} of {totalUsers} members
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setUsersPage((p) => Math.max(1, p - 1))}
                disabled={usersPage === 1 || usersLoading}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-sm">Page {usersPage} of {Math.ceil(totalUsers / usersPageSize) || 1}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setUsersPage((p) => Math.min(Math.ceil(totalUsers / usersPageSize), p + 1))}
                disabled={usersPage * usersPageSize >= totalUsers || usersLoading}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* User Detail Modal/Drawer */}
          {selectedUser && (
            <AdminUserDetailDrawer
              user={selectedUser}
              onClose={() => setSelectedUser(null)}
              loading={userDetailLoading}
              onPlanChange={handlePlanChange}
              onExtendPlan={handleExtendPlan}
              onResetQuota={handleResetQuota}
              onBanChange={handleBanChange}
              onRevokeSessions={handleRevokeSessions}
              onSetNote={handleSetNote}
              saving={savingUser}
            />
          )}
        </div>
      )}

      {/* Audit Log Tab */}
      {activeTab === 'audit' && (
        <div className="admin-tab-content space-y-4" role="tabpanel">
          {/* Filters */}
          <div className="card bg-base-200/50 p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <input
                type="text"
                placeholder="Filter by action…"
                value={auditActionFilter}
                onChange={(e) => { setAuditActionFilter(e.target.value); setAuditPage(1); }}
                className="input input-sm min-w-[200px]"
              />
              <input
                type="text"
                placeholder="Filter by admin ID…"
                value={auditAdminFilter}
                onChange={(e) => { setAuditAdminFilter(e.target.value); setAuditPage(1); }}
                className="input input-sm min-w-[200px]"
              />
              <input
                type="date"
                value={auditFrom}
                onChange={(e) => { setAuditFrom(e.target.value); setAuditPage(1); }}
                className="input input-sm"
              />
              <input
                type="date"
                value={auditTo}
                onChange={(e) => { setAuditTo(e.target.value); setAuditPage(1); }}
                className="input input-sm"
              />
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadAuditLogs()}
                disabled={auditLoading}
              >
                <RotateCcw className={`w-4 h-4 mr-1 ${auditLoading ? 'animate-spin' : ''}`} />
                {auditLoading ? 'Loading…' : 'Refresh'}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={exportAudit}
                disabled={auditLoading}
              >
                <Download className="w-4 h-4 mr-1" />
                Export CSV
              </button>
            </div>
          </div>

          {/* Audit Log Table */}
          {auditLoading && auditLogs.length === 0 && (
            <div className="card p-8 text-center">
              <div className="skeleton h-12 w-12 mx-auto mb-4 rounded-full" />
              <div className="skeleton h-4 w-3/4 mx-auto" />
            </div>
          )}

          {!auditLoading && (
            <div className="card overflow-x-auto">
              <table className="table w-full">
                <thead>
                  <tr>
                    <th>Time</th>
                    <th>Admin</th>
                    <th>Action</th>
                    <th>Target</th>
                    <th>Details</th>
                    <th>IP</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLogs.map((entry) => (
                    <tr key={entry.id} className="hover:bg-base-200/50">
                      <td className="text-sm font-mono whitespace-nowrap">{formatDate(entry.created_at)}</td>
                      <td className="text-sm">{entry.admin_email}</td>
                      <td>
                        <span className="badge badge-ghost">{entry.action}</span>
                      </td>
                      <td className="text-sm font-mono">{entry.target_type ? `${entry.target_type}: ${entry.target_id}` : '—'}</td>
                      <td className="max-w-xs overflow-hidden text-ellipsis whitespace-nowrap text-xs font-mono">
                        {JSON.stringify(entry.after ?? entry.before ?? {})}
                      </td>
                      <td className="text-sm font-mono">{entry.ip ?? '—'}</td>
                      <td className="max-w-xs overflow-hidden text-ellipsis whitespace-nowrap text-sm">
                        {entry.reason ?? '—'}
                      </td>
                    </tr>
                  ))}
                  {auditLogs.length === 0 && (
                    <tr>
                      <td colSpan={7} className="text-center py-8 text-base-content/60">
                        No audit log entries found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Pagination */}
          <div className="flex items-center justify-between">
            <p className="text-sm text-base-content/70">
              Showing {auditLogs.length} of {auditTotal} entries
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
                disabled={auditPage === 1 || auditLoading}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-sm">Page {auditPage} of {Math.ceil(auditTotal / auditPageSize) || 1}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setAuditPage((p) => Math.min(Math.ceil(auditTotal / auditPageSize), p + 1))}
                disabled={auditPage * auditPageSize >= auditTotal || auditLoading}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Data Health Tab */}
      {activeTab === 'health' && (
        <div className="admin-tab-content space-y-4" role="tabpanel">
          <div className="flex items-center justify-between">
            <h3 className="font-medium">Data Health</h3>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void loadHealth()}
              disabled={!!healthError}
            >
              <RotateCcw className="w-4 h-4 mr-1" /> Refresh
            </button>
          </div>

          {healthError && <div className="alert alert-error">{healthError}</div>}

          {health && (
            <div className="card overflow-x-auto">
              <table className="table w-full">
                <thead>
                  <tr>
                    <th>Symbol</th>
                    <th>Last Candle</th>
                    <th>Last Tick</th>
                    <th>Fetched</th>
                    <th>Upserted</th>
                    <th>Status</th>
                    <th>Age</th>
                    <th>Error</th>
                  </tr>
                </thead>
                <tbody>
                  {health.symbols.map((s) => (
                    <tr key={s.symbol}>
                      <td><strong>{s.symbol}</strong></td>
                      <td>{s.newestCandleTime ? formatDate(s.newestCandleTime) : '—'}</td>
                      <td>{s.lastTickAt ? formatDate(s.lastTickAt) : '—'}</td>
                      <td>{s.rowsFetched}</td>
                      <td>{s.rowsUpserted}</td>
                      <td>
                        <span className={`badge ${s.upstreamStatus === 'ok' ? 'badge-success' : s.upstreamStatus === 'closed' ? 'badge-ghost' : 'badge-error'}`}>
                          {s.upstreamStatus}
                        </span>
                      </td>
                      <td>{s.newestCandleAgeMinutes !== null ? `${s.newestCandleAgeMinutes.toFixed(0)} min ago` : '—'}</td>
                      <td className="error-text" style={{ maxWidth: '200px', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {s.lastError ?? '—'}
                      </td>
                    </tr>
                  ))}
                  {health.symbols.length === 0 && (
                    <tr>
                      <td colSpan={9} className="text-center py-8 text-base-content/60">No tick data yet.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Admins Tab */}
      {activeTab === 'admins' && (
        <div className="admin-tab-content space-y-4" role="tabpanel">
          <div className="flex items-center justify-between">
            <h3 className="font-medium">Admin Management</h3>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void loadAdmins()}
              disabled={adminsLoading}
            >
              <RotateCcw className={`w-4 h-4 mr-1 ${adminsLoading ? 'animate-spin' : ''}`} />
              {adminsLoading ? 'Loading…' : 'Refresh'}
            </button>
          </div>

          {adminsError && <div className="alert alert-error">{adminsError}</div>}

          {admins.length === 0 && !adminsLoading && (
            <div className="card p-8 text-center text-base-content/60">
              No admins found.
            </div>
          )}

          <div className="card overflow-x-auto">
            <table className="table w-full">
              <thead>
                <tr>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Permissions</th>
                  <th>Created By</th>
                  <th>Created At</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {admins.map((admin) => (
                  <tr key={admin.id} className="hover:bg-base-200/50">
                    <td>
                      <div className="flex items-center gap-2">
                        <Mail className="w-4 h-4 text-base-content/50" />
                        <span className="font-medium">{admin.email}</span>
                        {admin.is_super_admin && (
                          <span title="Super Admin"><Shield className="w-4 h-4 text-amber-500" /></span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className={`badge ${admin.is_super_admin ? 'badge-warning' : 'badge-primary'}`}>
                        {admin.is_super_admin ? 'Super Admin' : 'Admin'}
                      </span>
                    </td>
                    <td className="max-w-xs overflow-hidden text-ellipsis whitespace-nowrap text-xs font-mono">
                      {admin.permissions?.join(', ') || '—'}
                    </td>
                    <td className="text-sm">{admin.created_by ? admin.created_by.slice(0, 8) + '…' : '—'}</td>
                    <td className="text-sm">{formatDateShort(admin.created_at)}</td>
                    <td>
                      <div className="flex items-center gap-1">
                        {!admin.is_super_admin && (
                          <button
                            type="button"
                            className="btn btn-error btn-sm btn-icon"
                            onClick={() => {
                              const reason = prompt('Reason for removing admin (min 5 chars):') ?? '';
                              if (reason.trim().length >= 5) {
                                removeAdmin(accessToken, admin.id).then(() => {
                                  loadAdmins();
                                }).catch((err) => setActionError(err.message));
                              } else if (reason) {
                                setActionError('Reason must be at least 5 characters');
                              }
                            }}
                            title="Remove Admin"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Add Admin Form */}
          <div className="card bg-base-200/50 p-4 space-y-4">
            <h4 className="font-medium">Add New Admin</h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <input
                type="email"
                placeholder="User Email"
                id="new-admin-email"
                className="input input-sm"
              />
              <select id="new-admin-role" className="select select-sm">
                <option value="admin">Admin</option>
                <option value="super_admin">Super Admin</option>
              </select>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={async () => {
                  const email = (document.getElementById('new-admin-email') as HTMLInputElement)?.value.trim();
                  const role = (document.getElementById('new-admin-role') as HTMLSelectElement)?.value as 'admin' | 'super_admin';
                  const reason = prompt('Reason for adding admin (min 5 chars):') ?? '';
                  if (!email) {
                    setActionError('Email is required');
                    return;
                  }
                  if (reason.trim().length < 5) {
                    setActionError('Reason must be at least 5 characters');
                    return;
                  }
                  try {
                    const basePerms: string[] = ['users.read', 'health.read', 'audit.read'];
                    const perms = role === 'super_admin'
                      ? [...basePerms, 'users.plan', 'users.ban', 'users.quota', 'payments.review', 'config.write', 'admins.manage']
                      : basePerms;
                    await upsertAdmin(accessToken, { email, is_super_admin: role === 'super_admin', role, permissions: perms });
                    (document.getElementById('new-admin-email') as HTMLInputElement).value = '';
                    setActionError(null);
                    void loadAdmins();
                  } catch (err) {
                    setActionError(err instanceof Error ? err.message : 'Failed to add admin');
                  }
                }}
              >
                <Plus className="w-4 h-4 mr-1" /> Add
              </button>
            </div>
            <p className="text-xs text-base-content/60">Super admin gets all permissions; admin gets read-only permissions by default.</p>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between">
            <p className="text-sm text-base-content/70">
              Showing {admins.length} of {adminsTotal} admins
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setAdminsPage((p) => Math.max(1, p - 1))}
                disabled={adminsPage === 1 || adminsLoading}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-sm">Page {adminsPage} of {Math.ceil(adminsTotal / adminsPageSize) || 1}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setAdminsPage((p) => Math.min(Math.ceil(adminsTotal / adminsPageSize), p + 1))}
                disabled={adminsPage * adminsPageSize >= adminsTotal || adminsLoading}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Config Tab */}
      {activeTab === 'config' && (
        <div className="admin-tab-content space-y-4" role="tabpanel">
          <div className="flex items-center justify-between">
            <h3 className="font-medium">Server Configuration</h3>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void loadConfig()}
              disabled={configLoading}
            >
              <RotateCcw className={`w-4 h-4 mr-1 ${configLoading ? 'animate-spin' : ''}`} />
              {configLoading ? 'Loading…' : 'Refresh'}
            </button>
          </div>

          {configError && <div className="alert alert-error">{configError}</div>}

          {config && (
            <div className="card overflow-x-auto">
              <table className="table w-full">
                <thead>
                  <tr>
                    <th>Key</th>
                    <th>Value</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(config).map(([key, value]) => (
                    <tr key={key}>
                      <td className="font-mono text-sm">{key}</td>
                      <td className="font-mono text-sm max-w-md overflow-hidden text-ellipsis whitespace-nowrap">
                        {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                      </td>
                    </tr>
                  ))}
                  {Object.keys(config).length === 0 && (
                    <tr>
                      <td colSpan={2} className="text-center py-8 text-base-content/60">No configuration data.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Payments Tab */}
      {activeTab === 'payments' && (
        <div className="admin-tab-content space-y-4" role="tabpanel">
          <div className="flex items-center justify-between">
            <h3 className="font-medium">Pending Payment Reviews</h3>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void loadPendingPayments()}
              disabled={pendingPaymentsLoading}
            >
              <RotateCcw className={`w-4 h-4 mr-1 ${pendingPaymentsLoading ? 'animate-spin' : ''}`} />
              {pendingPaymentsLoading ? 'Loading…' : 'Refresh'}
            </button>
          </div>

          {pendingPaymentsError && <div className="alert alert-error">{pendingPaymentsError}</div>}

          {pendingPayments.length === 0 && !pendingPaymentsLoading && (
            <div className="card p-8 text-center text-base-content/60">
              No pending payments.
            </div>
          )}

          <div className="card overflow-x-auto">
            <table className="table w-full">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Plan</th>
                  <th>Amount</th>
                  <th>Network</th>
                  <th>Wallet</th>
                  <th>Expires</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {pendingPayments.map((payment) => (
                  <tr key={payment.id} className="hover:bg-base-200/50">
                    <td>
                      <div className="flex items-center gap-2">
                        <Mail className="w-4 h-4 text-base-content/50" />
                        <span className="font-medium">{payment.user_email}</span>
                      </div>
                    </td>
                    <td><span className={`badge ${payment.plan === 'max' ? 'badge-purple' : payment.plan === 'pro' ? 'badge-blue' : 'badge-slate'}`}>{payment.plan}</span></td>
                    <td className="font-mono text-sm">{payment.amount_usdt} USDT</td>
                    <td className="capitalize">{payment.network}</td>
                    <td className="font-mono text-xs max-w-[120px] overflow-hidden text-ellipsis">{payment.tx_hash ? payment.tx_hash.slice(0, 16) + '…' : '—'}</td>
                    <td className="text-sm">{payment.created_at ? formatDateShort(payment.created_at) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between">
            <p className="text-sm text-base-content/70">
              Showing {pendingPayments.length} of {pendingPaymentsTotal} payments
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPendingPaymentsPage((p) => Math.max(1, p - 1))}
                disabled={pendingPaymentsPage === 1 || pendingPaymentsLoading}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-sm">Page {pendingPaymentsPage} of {Math.ceil(pendingPaymentsTotal / pendingPaymentsPageSize) || 1}</span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setPendingPaymentsPage((p) => Math.min(Math.ceil(pendingPaymentsTotal / pendingPaymentsPageSize), p + 1))}
                disabled={pendingPaymentsPage * pendingPaymentsPageSize >= pendingPaymentsTotal || pendingPaymentsLoading}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

// Helper Components

function AdminStatCard({
  title,
  value,
  subtitle,
  detail,
  icon: Icon,
  variant = 'default',
}: {
  title: string;
  value: number | string;
  subtitle: string;
  detail?: React.ReactNode;
  icon: React.ComponentType<{ className?: string }>;
  variant?: 'default' | 'warning';
}) {
  return (
    <div className={`card p-4 ${variant === 'warning' ? 'border-error/50 bg-error/5' : ''}`}>
      <div className="flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-base-content/70">{title}</p>
          <p className="text-3xl font-bold text-base-content mt-1">{value}</p>
          <p className="text-sm text-base-content/60 mt-1">{subtitle}</p>
          {detail && <div className="mt-2">{detail}</div>}
        </div>
        <div className="w-12 h-12 rounded-xl bg-accent/10 flex items-center justify-center flex-shrink-0">
          <Icon className="w-6 h-6 text-accent" />
        </div>
      </div>
    </div>
  );
}

function AdminUserCard({
  user,
  onClick,
  saving,
  usagePercent,
  getPlanBadge,
  formatDateShort,
}: {
  user: AdminUser;
  onClick: () => void;
  saving: boolean;
  usagePercent: number | null;
  getPlanBadge: (plan: string) => React.ReactElement;
  formatDateShort: (dateStr: string | null) => string;
}) {
  return (
    <div className="card p-4 cursor-pointer hover:bg-base-200/50 transition-colors" onClick={onClick}>
      <div className="flex items-start justify-between gap-4">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <Mail className="w-4 h-4 text-base-content/50" />
            <span className="font-medium truncate">{user.email}</span>
            {user.is_super_admin && <div title="Super Admin"><Shield className="w-4 h-4 text-amber-500" /></div>}
            {getPlanBadge(user.plan)}
            {user.is_banned && <span className="badge badge-error">Banned</span>}
            {!user.is_banned && <span className="badge badge-success">Active</span>}
            {user.trial_ends_at && new Date(user.trial_ends_at) > new Date() && (
              <span className="badge badge-success">Trial</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-4 mt-2 text-sm text-base-content/70">
            <span>Joined: {formatDateShort(user.created_at)}</span>
            <span>Last seen: {formatDateShort(user.last_sign_in_at)}</span>
            <div className="w-32 h-1.5 bg-base-300 rounded-full overflow-hidden">
              <div
                className="h-full bg-accent transition-all"
                style={{ width: `${usagePercent ?? 0}%` }}
              />
            </div>
            <span className="font-mono">{user.monthly_limit === null ? '∞' : `${user.monthly_usage} / ${user.monthly_limit}`}</span>
          </div>
        </div>
        <ChevronRight className="w-5 h-5 text-base-content/50 flex-shrink-0" />
      </div>
    </div>
  );
}

function AdminUserDetailDrawer({
  user,
  onClose,
  loading,
  onPlanChange,
  onExtendPlan,
  onResetQuota,
  onBanChange,
  onRevokeSessions,
  onSetNote,
  saving,
}: {
  user: AdminUserDetail;
  onClose: () => void;
  loading: boolean;
  onPlanChange: (user: AdminUser, plan: 'free' | 'pro' | 'max', planExpiresAt: string | null) => void;
  onExtendPlan: (user: AdminUser, days: number) => void;
  onResetQuota: (user: AdminUser) => void;
  onBanChange: (user: AdminUser, isBanned: boolean) => void;
  onRevokeSessions: (user: AdminUser) => void;
  onSetNote: (user: AdminUser) => void;
  saving: string | null;
}) {
  const isSaving = saving === user.id;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4 bg-black/50" onClick={onClose}>
      <div
        className="card w-full max-w-2xl max-h-[90vh] overflow-y-auto sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-4 border-b border-base-300 sticky top-0 bg-base-100 z-10">
          <div className="flex items-center gap-3">
            <Mail className="w-5 h-5 text-base-content/50" />
            <div>
              <p className="font-semibold">{user.email}</p>
              <p className="text-sm text-base-content/60">
                {user.is_super_admin ? 'Super Admin' : getPlanLabel(user.plan)}
              </p>
            </div>
          </div>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onClose}
          >
            <RotateCcw className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 space-y-6">
          {/* Status & Quick Info */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <InfoBox label="Status" value={user.is_banned ? 'Banned' : 'Active'} icon={user.is_banned ? Ban : Unlock} color={user.is_banned ? 'error' : 'success'} />
            <InfoBox label="Plan" value={getPlanLabel(user.plan)} icon={CreditCard} />
            <InfoBox label="Trial" value={user.trial_ends_at ? (new Date(user.trial_ends_at) > new Date() ? 'Active' : 'Expired') : 'None'} icon={Calendar} />
            <InfoBox label="Monthly Quota" value={user.monthly_limit === null ? 'Unlimited' : `${user.monthly_usage} / ${user.monthly_limit}`} icon={Activity} />
          </div>

          {/* Dates */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <InfoBox label="Plan Expires" value={user.plan_expires_at ? formatDateShort(user.plan_expires_at) : '—'} icon={Calendar} />
            <InfoBox label="Trial Ends" value={user.trial_ends_at ? formatDateShort(user.trial_ends_at) : '—'} icon={Clock} />
            <InfoBox label="Joined" value={formatDateShort(user.created_at)} icon={Calendar} />
            <InfoBox label="Last Seen" value={formatDateShort(user.last_sign_in_at)} icon={Clock} />
          </div>

          {/* Admin Notes */}
          <div className="card bg-base-200/50 p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h4 className="font-medium">Admin Notes</h4>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => onSetNote({ ...user, is_banned: false })}
                disabled={isSaving}
              >
                <Edit2 className="w-4 h-4 mr-1" /> Edit
              </button>
            </div>
            <p className="text-sm whitespace-pre-wrap text-base-content/70 bg-base-100 p-3 rounded-lg min-h-[60px]">
              {user.admin_note || '(no notes)'}
            </p>
          </div>

          {/* Recent Payments */}
          {user.recentPayments.length > 0 && (
            <div className="card bg-base-200/50 p-4 space-y-2">
              <h4 className="font-medium">Recent Payments (Last 10)</h4>
              <div className="overflow-x-auto">
                <table className="table table-sm w-full">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Plan</th>
                      <th>Amount</th>
                      <th>Network</th>
                      <th>Status</th>
                      <th>Tx Hash</th>
                    </tr>
                  </thead>
                  <tbody>
                    {user.recentPayments.map((p) => (
                      <tr key={p.id}>
                        <td className="text-sm">{formatDate(p.created_at)}</td>
                        <td>{getPlanLabel(p.plan)}</td>
                        <td className="font-mono text-sm">{p.amount_usdt} USDT</td>
                        <td className="text-sm capitalize">{p.network}</td>
                        <td><span className={`badge ${p.status === 'paid' ? 'badge-success' : p.status === 'review' ? 'badge-warning' : 'badge-ghost'}`}>{p.status}</span></td>
                        <td className="font-mono text-xs max-w-[120px] overflow-hidden text-ellipsis">{p.tx_hash ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Actions */}
          <div className="card border border-base-300 p-4 space-y-3">
            <h4 className="font-medium text-error">Dangerous Actions</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {!user.is_super_admin && !user.is_banned && (
                <button
                  type="button"
                  className="btn btn-error btn-sm"
                  onClick={() => onBanChange(user, true)}
                  disabled={isSaving}
                >
                  <Ban className="w-4 h-4 mr-1" /> Ban User
                </button>
              )}
              {!user.is_super_admin && user.is_banned && (
                <button
                  type="button"
                  className="btn btn-success btn-sm"
                  onClick={() => onBanChange(user, false)}
                  disabled={isSaving}
                >
                  <Unlock className="w-4 h-4 mr-1" /> Unban User
                </button>
              )}
              {!user.is_super_admin && (
                <button
                  type="button"
                  className="btn btn-warning btn-sm"
                  onClick={() => onRevokeSessions(user)}
                  disabled={isSaving}
                >
                  <RotateCcw className="w-4 h-4 mr-1" /> Revoke Sessions
                </button>
              )}
              {!user.is_super_admin && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => onResetQuota(user)}
                  disabled={isSaving}
                >
                  <Minus className="w-4 h-4 mr-1" /> Reset Quota
                </button>
              )}
            </div>

            <div className="pt-2 border-t border-base-300">
              <h4 className="font-medium mb-2">Plan Management</h4>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-base-content/70 w-full sm:w-auto">Change to:</span>
                  {['free', 'pro', 'max'].map((plan) => (
                    <button
                      key={plan}
                      type="button"
                      className={`btn btn-sm ${user.plan === plan ? 'btn-primary' : 'btn-secondary'}`}
                      onClick={() => onPlanChange(user, plan as 'free' | 'pro' | 'max', null)}
                      disabled={isSaving || user.is_super_admin || user.plan === plan}
                    >
                      {getPlanLabel(plan)}
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm text-base-content/70 w-full sm:w-auto">Extend by:</span>
                  {[7, 30, 90, 365].map((days) => (
                    <button
                      key={days}
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onExtendPlan(user, days)}
                      disabled={isSaving || user.is_super_admin || user.plan === 'free'}
                    >
                      +{days}d
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoBox({ label, value, icon: Icon, color }: { label: string; value: string; icon: React.ComponentType<{ className?: string }>; color?: string }) {
  const colors: Record<string, string> = {
    error: 'text-error',
    success: 'text-success',
    warning: 'text-warning',
    info: 'text-info',
  };
  return (
    <div className="card bg-base-200/50 p-3 space-y-1">
      <p className="text-xs text-base-content/60">{label}</p>
      <div className="flex items-center gap-2">
        <Icon className={`w-4 h-4 ${colors[color || '']}`} />
        <span className="font-medium text-sm">{value}</span>
      </div>
    </div>
  );
}

function getPlanLabel(plan: string): string {
  const labels: Record<string, string> = { free: 'Free', pro: 'Pro', max: 'Max' };
  return labels[plan] || plan;
}

function formatDateShort(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString();
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString();
}