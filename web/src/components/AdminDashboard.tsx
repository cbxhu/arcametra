import { useCallback, useEffect, useState } from 'react';
import {
  LayoutDashboard,
  Users,
  FileText,
  Search,
  RotateCcw,
  LogOut,
  CreditCard,
  ShieldCheck,
  Settings,
  Activity,
  Mail,
  Calendar,
  Ban,
  Unlock,
  Eye,
  Edit2,
  Trash2,
  Plus,
  Minus,
  Clock,
  ChevronLeft,
  ChevronRight,
  UserPlus,
  Shield,
  AlertTriangle,
  Download,
  ArrowLeft,
} from 'lucide-react';
import {
  fetchAdminUsers,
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
  type PendingPayment,
} from '../lib/api';
import { AdminTab, Badge, Button, Card, Input, Select, Chip } from '../components/ui';

const PLAN_LABELS: Record<string, string> = {
  free: 'Free',
  pro: 'Pro',
  max: 'Max',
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
  }, [accessToken]);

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

  const getPlanBadge = (plan: string) => {
    const variants: Record<string, 'plan' | 'plan-popular' | 'plan-active' | 'plan-admin' | 'plan-max'> = {
      free: 'plan',
      pro: 'plan-popular',
      max: 'plan-max',
    };
    return <Badge variant={variants[plan] || 'plan'}>{PLAN_LABELS[plan] || plan}</Badge>;
  };

  const usagePercent = (user: AdminUser) => {
    if (user.monthly_limit === null) return null;
    return Math.min(100, Math.round((user.monthly_usage / user.monthly_limit) * 100));
  };

  // Main render
  return (
    <div className="min-h-screen flex flex-col neon-mesh-bg">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-dark-surface/95 backdrop-blur-md border-b border-dark-outline-variant">
        <div className="max-w-7xl mx-auto px-gutter-md md:px-page-margin h-16 flex items-center justify-between">
          <button className="flex items-center gap-gutter-sm" onClick={() => void onMeUpdated()}>
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">candlestick_chart</span>
              </span>
            </span>
            <span className="font-headline text-title-md text-dark-on-surface">Arcametra</span>
          </button>

          <nav className="flex items-center gap-gutter-lg font-label text-label-lg text-dark-on-surface-variant hidden lg:flex">
            <button className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Workspace</button>
            <button className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Plans</button>
            <button className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Profile</button>
            <button className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Admin</button>
            <button className="hover:text-dark-primary transition-colors duration-state-change ease-state-change">Contact</button>
          </nav>

          <div className="flex items-center gap-gutter-md">
            <Button variant="secondary" size="sm" onClick={() => void onSignOut()}>
              <span className="material-symbols-outlined text-title-md" aria-hidden="true">logout</span>
              Sign Out
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-gutter-md md:px-page-margin py-gutter-lg flex flex-col gap-gutter-lg">
        {/* Page Header */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-gutter-md">
          <div className="flex items-center gap-gutter-sm">
            <span className="neon-border-wrap rounded-DEFAULT">
              <span className="inline-flex items-center justify-center w-10 h-10 rounded-DEFAULT bg-dark-surface-container-low text-dark-primary">
                <span className="material-symbols-outlined text-title-md" aria-hidden="true">shield</span>
              </span>
            </span>
            <div>
              <h1 className="font-headline text-headline-lg text-dark-on-surface">Admin Dashboard</h1>
              <p className="font-body text-body-sm text-dark-on-surface-variant">Manage users, audit logs, and system health</p>
            </div>
          </div>
        </div>

        {actionError && (
          <div className="p-4 rounded-lg bg-dark-surface-container-low border border-dark-error/40 flex items-center gap-gutter-sm">
            <span className="material-symbols-outlined text-title-md text-dark-error" aria-hidden="true">error</span>
            <span className="font-body text-body-md text-dark-on-surface-variant">{actionError}</span>
          </div>
        )}

        {/* Tab Bar */}
        <div className="flex gap-gutter-xs overflow-x-auto no-scrollbar pb-gutter-xs" role="tablist">
          {[
            { id: 'overview', label: 'Overview', icon: LayoutDashboard },
            { id: 'users', label: 'Users', icon: Users },
            { id: 'audit', label: 'Audit Log', icon: FileText },
            { id: 'health', label: 'Data Health', icon: Activity },
            { id: 'admins', label: 'Admins', icon: ShieldCheck },
            { id: 'config', label: 'Config', icon: Settings },
            { id: 'payments', label: 'Payments', icon: CreditCard },
          ].map((tab) => (
            <AdminTab
              key={tab.id}
              variant={activeTab === tab.id ? 'active' : 'default'}
              onClick={() => setActiveTab(tab.id as Tab)}
              role="tab"
              aria-selected={activeTab === tab.id}
              icon={<tab.icon className="w-4 h-4" aria-hidden="true" />}
            >
              {tab.label}
            </AdminTab>
          ))}
        </div>

        {/* Tab Panels */}
        <div className="flex-1">
          {/* Overview Tab */}
          {activeTab === 'overview' && (
            <div className="flex flex-col gap-gutter-lg" role="tabpanel">
              {overviewLoading && (
                <div className="flex items-center justify-center py-gutter-xl">
                  <div className="animate-spin rounded-full border-4 border-dark-primary border-t-transparent w-8 h-8" />
                </div>
              )}
              {overviewError && (
                <div className="p-4 rounded-lg bg-dark-surface-container-low border border-dark-error/40">
                  <span className="font-body text-body-md text-dark-error">{overviewError}</span>
                </div>
              )}
              {overview && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
                    <AdminStatCard
                      title="Total Users"
                      value={overview.usersByPlan.free + overview.usersByPlan.pro + overview.usersByPlan.max}
                      subtitle="Free / Pro / Max"
                      detail={
                        <div className="flex gap-gutter-md text-label-sm">
                          <Badge variant="plan">Free: {overview.usersByPlan.free}</Badge>
                          <Badge variant="plan-popular">Pro: {overview.usersByPlan.pro}</Badge>
                          <Badge variant="plan-max">Max: {overview.usersByPlan.max}</Badge>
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

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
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

                  <Card variant="elevated" className="neon-card-glow-sm">
                    <div className="p-6">
                      <h3 className="font-headline text-title-md text-dark-on-surface mb-gutter-md">Quick Actions</h3>
                      <div className="flex flex-wrap gap-gutter-sm">
                        <Button variant="secondary" size="sm" onClick={() => { setActiveTab('users'); setFilterPlan('free'); }}>
                          <Users className="w-4 h-4" aria-hidden="true" />
                          View Free Users
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => { setActiveTab('users'); setFilterBanned('true'); }}>
                          <Ban className="w-4 h-4" aria-hidden="true" />
                          View Banned Users
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => setActiveTab('audit')}>
                          <FileText className="w-4 h-4" aria-hidden="true" />
                          View Audit Log
                        </Button>
                        <Button variant="secondary" size="sm" onClick={() => setActiveTab('health')}>
                          <Activity className="w-4 h-4" aria-hidden="true" />
                          Data Health
                        </Button>
                      </div>
                    </div>
                  </Card>
                </>
              )}
            </div>
          )}

          {/* Users Tab */}
          {activeTab === 'users' && (
            <div className="flex flex-col gap-gutter-lg" role="tabpanel">
              {/* Filters */}
              <Card variant="elevated" className="neon-card-glow-sm">
                <div className="p-6 space-y-gutter-md">
                  <div className="flex flex-wrap gap-gutter-sm">
                    <Input
                      placeholder="Search by email…"
                      value={usersSearch}
                      onChange={(e) => { setUsersSearch(e.target.value); setUsersPage(1); }}
                      className="flex-1 min-w-[200px]"
                    />
                    <Select
                      value={filterPlan}
                      onChange={(e) => { setFilterPlan(e.target.value as 'free' | 'pro' | 'max' | ''); setUsersPage(1); }}
                      options={[
                        { value: '', label: 'All Plans' },
                        { value: 'free', label: 'Free' },
                        { value: 'pro', label: 'Pro' },
                        { value: 'max', label: 'Max' },
                      ]}
                      className="w-auto min-w-[120px]"
                    />
                    <Select
                      value={filterBanned}
                      onChange={(e) => { setFilterBanned(e.target.value as 'true' | 'false' | ''); setUsersPage(1); }}
                      options={[
                        { value: '', label: 'Ban Status' },
                        { value: 'false', label: 'Active' },
                        { value: 'true', label: 'Banned' },
                      ]}
                      className="w-auto min-w-[120px]"
                    />
                    <Button variant="secondary" size="sm" onClick={() => void loadUsers()} disabled={usersLoading}>
                      <RotateCcw className={`w-4 h-4 ${usersLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                      {usersLoading ? 'Loading…' : 'Refresh'}
                    </Button>
                  </div>
                </div>
              </Card>

              {/* Results */}
              {usersLoading && users.length === 0 && (
                <div className="flex items-center justify-center py-gutter-xl">
                  <div className="animate-spin rounded-full border-4 border-dark-primary border-t-transparent w-8 h-8" />
                </div>
              )}

              {usersError && (
                <div className="p-4 rounded-lg bg-dark-surface-container-low border border-dark-error/40">
                  <span className="font-body text-body-md text-dark-error">{usersError}</span>
                </div>
              )}

              {!usersLoading && !usersError && (
                <>
                  {/* Mobile card list */}
                  <div className="lg:hidden space-y-gutter-md">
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
                      <Card variant="elevated" className="neon-card-glow-sm">
                        <div className="p-8 text-center text-dark-on-surface-variant">
                          No members found matching your filters.
                        </div>
                      </Card>
                    )}
                  </div>

                  {/* Desktop table */}
                  <div className="hidden lg:block">
                    <Card variant="elevated" className="neon-card-glow-sm overflow-hidden">
                      <div className="overflow-x-auto">
                        <table className="w-full">
                          <thead>
                            <tr className="border-b border-dark-outline-variant">
                              <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Email</th>
                              <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Plan</th>
                              <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Trial</th>
                              <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Usage</th>
                              <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Status</th>
                              <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Joined</th>
                              <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Last Seen</th>
                              <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Actions</th>
                            </tr>
                          </thead>
                          <tbody>
                            {users.map((user) => (
                              <tr key={user.id} className="border-b border-dark-outline-variant/50 hover:bg-dark-surface-container-high/50 transition-colors duration-state-change">
                                <td className="p-4">
                                  <div className="flex items-center gap-gutter-sm">
                                    <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant" aria-hidden="true">mail</span>
                                    <span className="font-body text-body-md text-dark-on-surface">{user.email}</span>
                                    {user.is_super_admin && (
                                      <span title="Super Admin"><span className="material-symbols-outlined text-title-md text-dark-tertiary" aria-hidden="true">shield</span></span>
                                    )}
                                  </div>
                                </td>
                                <td className="p-4">
                                  <select
                                    value={user.plan}
                                    onChange={(e) => void handlePlanChange(user, e.target.value as 'free' | 'pro' | 'max', null)}
                                    disabled={savingUser === user.id || user.is_banned || user.is_super_admin}
                                    className="bg-dark-surface-container-low border border-dark-outline-variant text-dark-on-surface font-body text-body-sm px-3 py-1.5 rounded-DEFAULT focus:border-dark-primary focus:outline-none"
                                  >
                                    <option value="free">Free</option>
                                    <option value="pro">Pro</option>
                                    <option value="max">Max</option>
                                  </select>
                                </td>
                                <td className="p-4">
                                  {user.trial_ends_at ? (
                                    <Badge variant={new Date(user.trial_ends_at) > new Date() ? 'success' : 'usage'}>
                                      {new Date(user.trial_ends_at) > new Date() ? 'Active' : 'Expired'}
                                    </Badge>
                                  ) : (
                                    <span className="font-body text-body-sm text-dark-on-surface-variant">—</span>
                                  )}
                                </td>
                                <td className="p-4">
                                  <div className="flex items-center gap-gutter-sm min-w-[120px]">
                                    {user.monthly_limit === null ? (
                                      <Badge variant="unlimited">∞</Badge>
                                    ) : (
                                      <>
                                        <span className="font-mono text-mono-md tabular-nums text-dark-on-surface">
                                          {user.monthly_usage} / {user.monthly_limit}
                                        </span>
                                        {usagePercent(user) !== null && (
                                          <div className="w-24 h-1.5 rounded-full bg-dark-surface-container-high overflow-hidden">
                                            <div
                                              className="h-full bg-dark-primary transition-all duration-state-change"
                                              style={{ width: `${usagePercent(user)}%` }}
                                            />
                                          </div>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </td>
                                <td className="p-4">
                                  {user.is_banned ? (
                                    <Badge variant="usage" className="bg-dark-error/15 text-dark-error border-dark-error/40">Banned</Badge>
                                  ) : (
                                    <Badge variant="success">Active</Badge>
                                  )}
                                </td>
                                <td className="p-4 font-mono text-mono-md text-dark-on-surface-variant">{formatDateShort(user.created_at)}</td>
                                <td className="p-4">
                                  <div className="flex items-center gap-gutter-xs">
                                    <Button variant="icon" size="sm" onClick={() => void loadUserDetail(user.id)} title="View Details">
                                      <span className="material-symbols-outlined text-title-md" aria-hidden="true">visibility</span>
                                    </Button>
                                    {!user.is_super_admin && !user.is_banned && (
                                      <Button variant="icon-accent" size="sm" onClick={() => void handleBanChange(user, true)} disabled={savingUser === user.id} title="Ban User">
                                        <span className="material-symbols-outlined text-title-md" aria-hidden="true">block</span>
                                      </Button>
                                    )}
                                    {!user.is_super_admin && user.is_banned && (
                                      <Button variant="icon-accent" size="sm" onClick={() => void handleBanChange(user, false)} disabled={savingUser === user.id} title="Unban User">
                                        <span className="material-symbols-outlined text-title-md" aria-hidden="true">lock_open</span>
                                      </Button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                            {users.length === 0 && (
                              <tr>
                                <td colSpan={8} className="p-8 text-center text-dark-on-surface-variant">
                                  No members found matching your filters.
                                </td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </Card>
                  </div>
                </>
              )}

              {/* Pagination */}
              <div className="flex items-center justify-between">
                <p className="font-body text-body-sm text-dark-on-surface-variant">
                  Showing {users.length} of {totalUsers} members
                </p>
                <div className="flex items-center gap-gutter-sm">
                  <Button variant="secondary" size="sm" onClick={() => setUsersPage((p) => Math.max(1, p - 1))} disabled={usersPage === 1 || usersLoading}>
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </Button>
                  <span className="font-mono text-mono-md text-dark-on-surface-variant px-gutter-sm">
                    Page {usersPage} of {Math.ceil(totalUsers / usersPageSize) || 1}
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => setUsersPage((p) => Math.min(Math.ceil(totalUsers / usersPageSize), p + 1))} disabled={usersPage * usersPageSize >= totalUsers || usersLoading}>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>

              {/* User Detail Drawer */}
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
            <div className="flex flex-col gap-gutter-lg" role="tabpanel">
              {/* Filters */}
              <Card variant="elevated" className="neon-card-glow-sm">
                <div className="p-6 space-y-gutter-md">
                  <div className="flex flex-wrap gap-gutter-sm">
                    <Input
                      placeholder="Filter by action…"
                      value={auditActionFilter}
                      onChange={(e) => { setAuditActionFilter(e.target.value); setAuditPage(1); }}
                      className="min-w-[200px]"
                    />
                    <Input
                      placeholder="Filter by admin ID…"
                      value={auditAdminFilter}
                      onChange={(e) => { setAuditAdminFilter(e.target.value); setAuditPage(1); }}
                      className="min-w-[200px]"
                    />
                    <Input
                      type="date"
                      value={auditFrom}
                      onChange={(e) => { setAuditFrom(e.target.value); setAuditPage(1); }}
                      className="w-auto"
                    />
                    <Input
                      type="date"
                      value={auditTo}
                      onChange={(e) => { setAuditTo(e.target.value); setAuditPage(1); }}
                      className="w-auto"
                    />
                    <Button variant="secondary" size="sm" onClick={() => void loadAuditLogs()} disabled={auditLoading}>
                      <RotateCcw className={`w-4 h-4 ${auditLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                      {auditLoading ? 'Loading…' : 'Refresh'}
                    </Button>
                    <Button variant="primary" size="sm" onClick={exportAudit} disabled={auditLoading}>
                      <Download className="w-4 h-4" aria-hidden="true" />
                      Export CSV
                    </Button>
                  </div>
                </div>
              </Card>

              {/* Audit Log Table */}
              {auditLoading && auditLogs.length === 0 && (
                <div className="flex items-center justify-center py-gutter-xl">
                  <div className="animate-spin rounded-full border-4 border-dark-primary border-t-transparent w-8 h-8" />
                </div>
              )}

              {!auditLoading && (
                <Card variant="elevated" className="neon-card-glow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-dark-outline-variant">
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Time</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Admin</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Action</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Target</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Details</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">IP</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Reason</th>
                        </tr>
                      </thead>
                      <tbody>
                        {auditLogs.map((entry) => (
                          <tr key={entry.id} className="border-b border-dark-outline-variant/50 hover:bg-dark-surface-container-high/50 transition-colors duration-state-change">
                            <td className="p-4 font-mono text-mono-md text-dark-on-surface-variant whitespace-nowrap">{formatDate(entry.created_at)}</td>
                            <td className="p-4 font-body text-body-md text-dark-on-surface">{entry.admin_email}</td>
                            <td className="p-4">
                              <Badge variant="usage">{entry.action}</Badge>
                            </td>
                            <td className="p-4 font-mono text-mono-md text-dark-on-surface-variant">
                              {entry.target_type ? `${entry.target_type}: ${entry.target_id}` : '—'}
                            </td>
                            <td className="p-4 max-w-xs overflow-hidden text-ellipsis whitespace-nowrap font-mono text-mono-md text-dark-on-surface-variant">
                              {JSON.stringify(entry.after ?? entry.before ?? {})}
                            </td>
                            <td className="p-4 font-mono text-mono-md text-dark-on-surface-variant">{entry.ip ?? '—'}</td>
                            <td className="p-4 max-w-xs overflow-hidden text-ellipsis whitespace-nowrap font-body text-body-sm text-dark-on-surface-variant">
                              {entry.reason ?? '—'}
                            </td>
                          </tr>
                        ))}
                        {auditLogs.length === 0 && (
                          <tr>
                            <td colSpan={7} className="p-8 text-center text-dark-on-surface-variant">
                              No audit log entries found.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}

              {/* Pagination */}
              <div className="flex items-center justify-between">
                <p className="font-body text-body-sm text-dark-on-surface-variant">
                  Showing {auditLogs.length} of {auditTotal} entries
                </p>
                <div className="flex items-center gap-gutter-sm">
                  <Button variant="secondary" size="sm" onClick={() => setAuditPage((p) => Math.max(1, p - 1))} disabled={auditPage === 1 || auditLoading}>
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </Button>
                  <span className="font-mono text-mono-md text-dark-on-surface-variant px-gutter-sm">
                    Page {auditPage} of {Math.ceil(auditTotal / auditPageSize) || 1}
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => setAuditPage((p) => Math.min(Math.ceil(auditTotal / auditPageSize), p + 1))} disabled={auditPage * auditPageSize >= auditTotal || auditLoading}>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Data Health Tab */}
          {activeTab === 'health' && (
            <div className="flex flex-col gap-gutter-lg" role="tabpanel">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-title-md text-dark-on-surface">Data Health</h3>
                <Button variant="secondary" size="sm" onClick={() => void loadHealth()} disabled={!!healthError}>
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  Refresh
                </Button>
              </div>

              {healthError && (
                <div className="p-4 rounded-lg bg-dark-surface-container-low border border-dark-error/40">
                  <span className="font-body text-body-md text-dark-error">{healthError}</span>
                </div>
              )}

              {health && (
                <Card variant="elevated" className="neon-card-glow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-dark-outline-variant">
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Symbol</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Last Candle</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Last Tick</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Fetched</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Upserted</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Status</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Age</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Error</th>
                        </tr>
                      </thead>
                      <tbody>
                        {health.symbols.map((s) => (
                          <tr key={s.symbol} className="border-b border-dark-outline-variant/50 hover:bg-dark-surface-container-high/50 transition-colors duration-state-change">
                            <td className="p-4 font-headline text-title-md text-dark-on-surface">{s.symbol}</td>
                            <td className="p-4 font-body text-body-md text-dark-on-surface-variant">{s.newestCandleTime ? formatDate(s.newestCandleTime) : '—'}</td>
                            <td className="p-4 font-body text-body-md text-dark-on-surface-variant">{s.lastTickAt ? formatDate(s.lastTickAt) : '—'}</td>
                            <td className="p-4 font-mono text-mono-md tabular-nums text-dark-on-surface">{s.rowsFetched}</td>
                            <td className="p-4 font-mono text-mono-md tabular-nums text-dark-on-surface">{s.rowsUpserted}</td>
                            <td className="p-4">
                              <Badge variant={s.upstreamStatus === 'ok' ? 'success' : s.upstreamStatus === 'closed' ? 'usage' : 'usage'}>
                                {s.upstreamStatus}
                              </Badge>
                            </td>
                            <td className="p-4 font-body text-body-md text-dark-on-surface-variant">
                              {s.newestCandleAgeMinutes !== null ? `${s.newestCandleAgeMinutes.toFixed(0)} min ago` : '—'}
                            </td>
                            <td className="p-4 max-w-xs overflow-hidden text-ellipsis whitespace-nowrap font-body text-body-sm text-dark-on-surface-variant">
                              {s.lastError ?? '—'}
                            </td>
                          </tr>
                        ))}
                        {health.symbols.length === 0 && (
                          <tr>
                            <td colSpan={9} className="p-8 text-center text-dark-on-surface-variant">No tick data yet.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}
            </div>
          )}

          {/* Admins Tab */}
          {activeTab === 'admins' && (
            <div className="flex flex-col gap-gutter-lg" role="tabpanel">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-title-md text-dark-on-surface">Admin Management</h3>
                <Button variant="secondary" size="sm" onClick={() => void loadAdmins()} disabled={adminsLoading}>
                  <RotateCcw className={`w-4 h-4 ${adminsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {adminsLoading ? 'Loading…' : 'Refresh'}
                </Button>
              </div>

              {adminsError && (
                <div className="p-4 rounded-lg bg-dark-surface-container-low border border-dark-error/40">
                  <span className="font-body text-body-md text-dark-error">{adminsError}</span>
                </div>
              )}

              {admins.length === 0 && !adminsLoading && (
                <Card variant="elevated" className="neon-card-glow-sm">
                  <div className="p-8 text-center text-dark-on-surface-variant">
                    No admins found.
                  </div>
                </Card>
              )}

              <Card variant="elevated" className="neon-card-glow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-dark-outline-variant">
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Email</th>
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Role</th>
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Permissions</th>
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Created By</th>
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Created At</th>
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {admins.map((admin) => (
                        <tr key={admin.id} className="border-b border-dark-outline-variant/50 hover:bg-dark-surface-container-high/50 transition-colors duration-state-change">
                          <td className="p-4">
                            <div className="flex items-center gap-gutter-sm">
                              <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant" aria-hidden="true">mail</span>
                              <span className="font-body text-body-md text-dark-on-surface">{admin.email}</span>
                              {admin.is_super_admin && (
                                <span title="Super Admin"><span className="material-symbols-outlined text-title-md text-dark-tertiary" aria-hidden="true">shield</span></span>
                              )}
                            </div>
                          </td>
                          <td className="p-4">
                            <Badge variant={admin.is_super_admin ? 'plan-admin' : 'plan'}>
                              {admin.is_super_admin ? 'Super Admin' : 'Admin'}
                            </Badge>
                          </td>
                          <td className="p-4 max-w-xs overflow-hidden text-ellipsis whitespace-nowrap font-mono text-mono-md text-dark-on-surface-variant">
                            {admin.permissions?.join(', ') || '—'}
                          </td>
                          <td className="p-4 font-body text-body-sm text-dark-on-surface-variant">
                            {admin.created_by ? admin.created_by.slice(0, 8) + '…' : '—'}
                          </td>
                          <td className="p-4 font-body text-body-sm text-dark-on-surface-variant">
                            {formatDateShort(admin.created_at)}
                          </td>
                          <td className="p-4">
                            <div className="flex items-center gap-gutter-xs">
                              {!admin.is_super_admin && (
                                <Button variant="icon-error" size="sm" onClick={() => {
                                  const reason = prompt('Reason for removing admin (min 5 chars):') ?? '';
                                  if (reason.trim().length >= 5) {
                                    removeAdmin(accessToken, admin.id, reason).then(() => {
                                      loadAdmins();
                                    }).catch((err) => setActionError(err.message));
                                  } else if (reason) {
                                    setActionError('Reason must be at least 5 characters');
                                  }
                                }} title="Remove Admin">
                                  <span className="material-symbols-outlined text-title-md" aria-hidden="true">delete</span>
                                </Button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Add Admin Form */}
              <Card variant="elevated" className="neon-card-glow-sm">
                <div className="p-6 space-y-gutter-lg">
                  <h4 className="font-headline text-title-md text-dark-on-surface">Add New Admin</h4>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-gutter-md">
                    <Input
                      type="email"
                      placeholder="User Email"
                      id="new-admin-email"
                    />
                    <Select
                      id="new-admin-role"
                      value="admin"
                      onChange={(e) => {}}
                      options={[
                        { value: 'admin', label: 'Admin' },
                        { value: 'super_admin', label: 'Super Admin' },
                      ]}
                    />
                    <Button variant="primary" size="sm" onClick={async () => {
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
                        await upsertAdmin(accessToken, { email, role, permissions: perms, reason: reason.trim() });
                        (document.getElementById('new-admin-email') as HTMLInputElement).value = '';
                        setActionError(null);
                        void loadAdmins();
                      } catch (err) {
                        setActionError(err instanceof Error ? err.message : 'Failed to add admin');
                      }
                    }}>
                      <Plus className="w-4 h-4" aria-hidden="true" />
                      Add
                    </Button>
                  </div>
                  <p className="font-body text-body-sm text-dark-on-surface-variant">Super admin gets all permissions; admin gets read-only permissions by default.</p>
                </div>
              </Card>

              {/* Pagination */}
              <div className="flex items-center justify-between">
                <p className="font-body text-body-sm text-dark-on-surface-variant">
                  Showing {admins.length} of {adminsTotal} admins
                </p>
                <div className="flex items-center gap-gutter-sm">
                  <Button variant="secondary" size="sm" onClick={() => setAdminsPage((p) => Math.max(1, p - 1))} disabled={adminsPage === 1 || adminsLoading}>
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </Button>
                  <span className="font-mono text-mono-md text-dark-on-surface-variant px-gutter-sm">
                    Page {adminsPage} of {Math.ceil(adminsTotal / adminsPageSize) || 1}
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => setAdminsPage((p) => Math.min(Math.ceil(adminsTotal / adminsPageSize), p + 1))} disabled={adminsPage * adminsPageSize >= adminsTotal || adminsLoading}>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </div>
          )}

          {/* Config Tab */}
          {activeTab === 'config' && (
            <div className="flex flex-col gap-gutter-lg" role="tabpanel">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-title-md text-dark-on-surface">Server Configuration</h3>
                <Button variant="secondary" size="sm" onClick={() => void loadConfig()} disabled={configLoading}>
                  <RotateCcw className={`w-4 h-4 ${configLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {configLoading ? 'Loading…' : 'Refresh'}
                </Button>
              </div>

              {configError && (
                <div className="p-4 rounded-lg bg-dark-surface-container-low border border-dark-error/40">
                  <span className="font-body text-body-md text-dark-error">{configError}</span>
                </div>
              )}

              {config && (
                <Card variant="elevated" className="neon-card-glow-sm overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-dark-outline-variant">
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Key</th>
                          <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Value</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.entries(config).map(([key, value]) => (
                          <tr key={key} className="border-b border-dark-outline-variant/50 hover:bg-dark-surface-container-high/50 transition-colors duration-state-change">
                            <td className="p-4 font-mono text-mono-md text-dark-on-surface">{key}</td>
                            <td className="p-4 font-mono text-mono-md max-w-md overflow-hidden text-ellipsis whitespace-nowrap text-dark-on-surface-variant">
                              {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                            </td>
                          </tr>
                        ))}
                        {Object.keys(config).length === 0 && (
                          <tr>
                            <td colSpan={2} className="p-8 text-center text-dark-on-surface-variant">No configuration data.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </Card>
              )}
            </div>
          )}

          {/* Payments Tab */}
          {activeTab === 'payments' && (
            <div className="flex flex-col gap-gutter-lg" role="tabpanel">
              <div className="flex items-center justify-between">
                <h3 className="font-headline text-title-md text-dark-on-surface">Pending Payment Reviews</h3>
                <Button variant="secondary" size="sm" onClick={() => void loadPendingPayments()} disabled={pendingPaymentsLoading}>
                  <RotateCcw className={`w-4 h-4 ${pendingPaymentsLoading ? 'animate-spin' : ''}`} aria-hidden="true" />
                  {pendingPaymentsLoading ? 'Loading…' : 'Refresh'}
                </Button>
              </div>

              {pendingPaymentsError && (
                <div className="p-4 rounded-lg bg-dark-surface-container-low border border-dark-error/40">
                  <span className="font-body text-body-md text-dark-error">{pendingPaymentsError}</span>
                </div>
              )}

              {pendingPayments.length === 0 && !pendingPaymentsLoading && (
                <Card variant="elevated" className="neon-card-glow-sm">
                  <div className="p-8 text-center text-dark-on-surface-variant">
                    No pending payments.
                  </div>
                </Card>
              )}

              <Card variant="elevated" className="neon-card-glow-sm overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-dark-outline-variant">
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">User</th>
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Plan</th>
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Amount</th>
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Network</th>
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Wallet</th>
                        <th className="p-4 text-left font-label text-label-sm text-dark-on-surface-variant">Created</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pendingPayments.map((payment) => (
                        <tr key={payment.id} className="border-b border-dark-outline-variant/50 hover:bg-dark-surface-container-high/50 transition-colors duration-state-change">
                          <td className="p-4">
                            <div className="flex items-center gap-gutter-sm">
                              <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant" aria-hidden="true">mail</span>
                              <span className="font-body text-body-md text-dark-on-surface">{payment.user_email}</span>
                            </div>
                          </td>
                          <td className="p-4">
                            <Badge variant={payment.plan === 'max' ? 'plan-max' : payment.plan === 'pro' ? 'plan-popular' : 'plan'}>
                              {PLAN_LABELS[payment.plan] || payment.plan}
                            </Badge>
                          </td>
                          <td className="p-4 font-mono text-mono-md tabular-nums text-dark-on-surface">{payment.amount_usdt} USDT</td>
                          <td className="p-4 font-body text-body-md capitalize text-dark-on-surface-variant">{payment.network}</td>
                          <td className="p-4 font-mono text-label-sm max-w-[120px] overflow-hidden text-ellipsis text-dark-on-surface-variant">{payment.tx_hash ? payment.tx_hash.slice(0, 16) + '…' : '—'}</td>
                          <td className="p-4 font-body text-body-sm text-dark-on-surface-variant">{payment.created_at ? formatDateShort(payment.created_at) : '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>

              {/* Pagination */}
              <div className="flex items-center justify-between">
                <p className="font-body text-body-sm text-dark-on-surface-variant">
                  Showing {pendingPayments.length} of {pendingPaymentsTotal} payments
                </p>
                <div className="flex items-center gap-gutter-sm">
                  <Button variant="secondary" size="sm" onClick={() => setPendingPaymentsPage((p) => Math.max(1, p - 1))} disabled={pendingPaymentsPage === 1 || pendingPaymentsLoading}>
                    <ChevronLeft className="w-4 h-4" aria-hidden="true" />
                  </Button>
                  <span className="font-mono text-mono-md text-dark-on-surface-variant px-gutter-sm">
                    Page {pendingPaymentsPage} of {Math.ceil(pendingPaymentsTotal / pendingPaymentsPageSize) || 1}
                  </span>
                  <Button variant="secondary" size="sm" onClick={() => setPendingPaymentsPage((p) => Math.min(Math.ceil(pendingPaymentsTotal / pendingPaymentsPageSize), p + 1))} disabled={pendingPaymentsPage * pendingPaymentsPageSize >= pendingPaymentsTotal || pendingPaymentsLoading}>
                    <ChevronRight className="w-4 h-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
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
    <Card variant={variant === 'warning' ? 'elevated-tertiary' : 'elevated'} className="neon-card-glow-sm">
      <div className="p-6 flex items-start justify-between gap-gutter-md">
        <div>
          <p className="font-label text-label-sm text-dark-on-surface-variant">{title}</p>
          <p className="font-display text-headline-lg text-dark-on-surface mt-gutter-xs">{value}</p>
          <p className="font-body text-body-sm text-dark-on-surface-variant mt-gutter-xs">{subtitle}</p>
          {detail && <div className="mt-gutter-md">{detail}</div>}
        </div>
        <div className="w-12 h-12 rounded-lg bg-dark-primary/15 flex items-center justify-center flex-shrink-0">
          <Icon className="w-6 h-6 text-dark-primary" aria-hidden="true" />
        </div>
      </div>
    </Card>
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
    <Card variant="elevated" className="neon-card-glow-sm cursor-pointer hover:border-dark-primary/60 transition-colors duration-state-change" onClick={onClick}>
      <div className="p-5 flex items-start justify-between gap-gutter-md">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-gutter-sm flex-wrap">
            <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant" aria-hidden="true">mail</span>
            <span className="font-body text-body-md text-dark-on-surface truncate">{user.email}</span>
            {user.is_super_admin && <span title="Super Admin"><span className="material-symbols-outlined text-title-md text-dark-tertiary" aria-hidden="true">shield</span></span>}
            {getPlanBadge(user.plan)}
            {user.is_banned && <Badge variant="usage" className="bg-dark-error/15 text-dark-error border-dark-error/40">Banned</Badge>}
            {!user.is_banned && <Badge variant="success">Active</Badge>}
            {user.trial_ends_at && new Date(user.trial_ends_at) > new Date() && (
              <Badge variant="success">Trial</Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-gutter-md mt-gutter-md text-label-sm text-dark-on-surface-variant">
            <span>Joined: {formatDateShort(user.created_at)}</span>
            <div className="w-32 h-1.5 rounded-full bg-dark-surface-container-high overflow-hidden">
              <div
                className="h-full bg-dark-primary transition-all duration-state-change"
                style={{ width: `${usagePercent ?? 0}%` }}
              />
            </div>
            <span className="font-mono text-mono-md tabular-nums">{user.monthly_limit === null ? '∞' : `${user.monthly_usage} / ${user.monthly_limit}`}</span>
          </div>
        </div>
        <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant flex-shrink-0" aria-hidden="true">chevron_right</span>
      </div>
    </Card>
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
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-gutter-md bg-black/50" onClick={onClose}>
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-lg bg-dark-surface-container border border-dark-outline-variant"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-dark-outline-variant sticky top-0 bg-dark-surface-container z-10">
          <div className="flex items-center gap-gutter-sm">
            <span className="material-symbols-outlined text-title-md text-dark-on-surface-variant" aria-hidden="true">mail</span>
            <div>
              <p className="font-headline text-title-md text-dark-on-surface">{user.email}</p>
              <p className="font-body text-body-sm text-dark-on-surface-variant">
                {user.is_super_admin ? 'Super Admin' : PLAN_LABELS[user.plan] || user.plan}
              </p>
            </div>
          </div>
          <Button variant="icon" size="sm" onClick={onClose}>
            <span className="material-symbols-outlined text-title-md" aria-hidden="true">close</span>
          </Button>
        </div>

        {/* Content */}
        <div className="p-5 space-y-gutter-lg">
          {/* Status & Quick Info */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-md">
            <AdminInfoBox label="Status" value={user.is_banned ? 'Banned' : 'Active'} icon={user.is_banned ? Ban : Unlock} color={user.is_banned ? 'error' : 'success'} />
            <AdminInfoBox label="Plan" value={PLAN_LABELS[user.plan] || user.plan} icon={CreditCard} />
            <AdminInfoBox label="Trial" value={user.trial_ends_at ? (new Date(user.trial_ends_at) > new Date() ? 'Active' : 'Expired') : 'None'} icon={Calendar} />
            <AdminInfoBox label="Monthly Quota" value={user.monthly_limit === null ? 'Unlimited' : `${user.monthly_usage} / ${user.monthly_limit}`} icon={Activity} />
          </div>

          {/* Dates */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter-md">
            <AdminInfoBox label="Plan Expires" value={user.plan_expires_at ? formatDateShort(user.plan_expires_at) : '—'} icon={Calendar} />
            <AdminInfoBox label="Trial Ends" value={user.trial_ends_at ? formatDateShort(user.trial_ends_at) : '—'} icon={Clock} />
            <AdminInfoBox label="Joined" value={formatDateShort(user.created_at)} icon={Calendar} />
          </div>

          {/* Admin Notes */}
          <Card variant="elevated" className="neon-card-glow-sm">
            <div className="p-5 space-y-gutter-md">
              <div className="flex items-center justify-between">
                <h4 className="font-headline text-title-md text-dark-on-surface">Admin Notes</h4>
                <Button variant="secondary" size="sm" onClick={() => onSetNote({ ...user, is_banned: false })} disabled={isSaving}>
                  <Edit2 className="w-4 h-4" aria-hidden="true" />
                  Edit
                </Button>
              </div>
              <p className="font-body text-body-md text-dark-on-surface-variant whitespace-pre-wrap bg-dark-surface-container-low p-3 rounded-lg min-h-[60px]">
                {user.admin_note || '(no notes)'}
              </p>
            </div>
          </Card>

          {/* Recent Payments */}
          {user.recentPayments.length > 0 && (
            <Card variant="elevated" className="neon-card-glow-sm">
              <div className="p-5 space-y-gutter-md">
                <h4 className="font-headline text-title-md text-dark-on-surface">Recent Payments (Last 10)</h4>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-dark-outline-variant">
                        <th className="p-3 text-left font-label text-label-sm text-dark-on-surface-variant">Date</th>
                        <th className="p-3 text-left font-label text-label-sm text-dark-on-surface-variant">Plan</th>
                        <th className="p-3 text-left font-label text-label-sm text-dark-on-surface-variant">Amount</th>
                        <th className="p-3 text-left font-label text-label-sm text-dark-on-surface-variant">Network</th>
                        <th className="p-3 text-left font-label text-label-sm text-dark-on-surface-variant">Status</th>
                        <th className="p-3 text-left font-label text-label-sm text-dark-on-surface-variant">Tx Hash</th>
                      </tr>
                    </thead>
                    <tbody>
                      {user.recentPayments.map((p) => (
                        <tr key={p.id} className="border-b border-dark-outline-variant/50 hover:bg-dark-surface-container-high/50 transition-colors duration-state-change">
                          <td className="p-3 font-body text-body-sm text-dark-on-surface-variant">{formatDate(p.created_at)}</td>
                          <td className="p-3">{PLAN_LABELS[p.plan] || p.plan}</td>
                          <td className="p-3 font-mono text-mono-md tabular-nums text-dark-on-surface">{p.amount_usdt} USDT</td>
                          <td className="p-3 font-body text-body-sm capitalize text-dark-on-surface-variant">{p.network}</td>
                          <td className="p-3">
                            <Badge variant={p.status === 'paid' ? 'success' : p.status === 'review' ? 'usage-accent' : 'usage'}>
                              {p.status}
                            </Badge>
                          </td>
                          <td className="p-3 font-mono text-label-sm max-w-[120px] overflow-hidden text-ellipsis text-dark-on-surface-variant">{p.tx_hash ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </Card>
          )}

          {/* Actions */}
          <Card variant="elevated-tertiary" className="neon-card-glow-sm">
            <div className="p-5 space-y-gutter-md">
              <h4 className="font-headline text-title-md text-dark-error">Dangerous Actions</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
                {!user.is_super_admin && !user.is_banned && (
                  <Button variant="icon-error" size="sm" onClick={() => onBanChange(user, true)} disabled={isSaving}>
                    <Ban className="w-4 h-4" aria-hidden="true" />
                    Ban User
                  </Button>
                )}
                {!user.is_super_admin && user.is_banned && (
                  <Button variant="icon-accent" size="sm" onClick={() => onBanChange(user, false)} disabled={isSaving}>
                    <Unlock className="w-4 h-4" aria-hidden="true" />
                    Unban User
                  </Button>
                )}
                {!user.is_super_admin && (
                  <Button variant="icon-accent" size="sm" onClick={() => onRevokeSessions(user)} disabled={isSaving}>
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    Revoke Sessions
                  </Button>
                )}
                {!user.is_super_admin && (
                  <Button variant="secondary" size="sm" onClick={() => onResetQuota(user)} disabled={isSaving}>
                    <Minus className="w-4 h-4" aria-hidden="true" />
                    Reset Quota
                  </Button>
                )}
              </div>

              <div className="pt-gutter-md border-t border-dark-outline-variant">
                <h4 className="font-headline text-title-md text-dark-on-surface mb-gutter-md">Plan Management</h4>
                <div className="space-y-gutter-md">
                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    <span className="font-body text-body-sm text-dark-on-surface-variant w-full sm:w-auto">Change to:</span>
                    {['free', 'pro', 'max'].map((plan) => (
                      <Button
                        key={plan}
                        variant={user.plan === plan ? 'primary' : 'secondary'}
                        size="sm"
                        onClick={() => onPlanChange(user, plan as 'free' | 'pro' | 'max', null)}
                        disabled={isSaving || user.is_super_admin || user.plan === plan}
                      >
                        {PLAN_LABELS[plan]}
                      </Button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-gutter-sm">
                    <span className="font-body text-body-sm text-dark-on-surface-variant w-full sm:w-auto">Extend by:</span>
                    {[7, 30, 90, 365].map((days) => (
                      <Button
                        key={days}
                        variant="secondary"
                        size="sm"
                        onClick={() => onExtendPlan(user, days)}
                        disabled={isSaving || user.is_super_admin || user.plan === 'free'}
                      >
                        +{days}d
                      </Button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function AdminInfoBox({ label, value, icon: Icon, color }: { label: string; value: string; icon: React.ComponentType<{ className?: string }>; color?: string }) {
  const colorMap: Record<string, string> = {
    error: 'text-dark-error',
    success: 'text-dark-secondary',
    warning: 'text-dark-tertiary',
    info: 'text-dark-primary',
  };
  return (
    <Card variant="elevated" className="neon-card-glow-sm">
      <div className="p-4 space-y-gutter-xs">
        <p className="font-label text-label-sm text-dark-on-surface-variant">{label}</p>
        <div className="flex items-center gap-gutter-sm">
          <Icon className={`w-4 h-4 ${colorMap[color || '']}`} aria-hidden="true" />
          <span className="font-headline text-title-md text-dark-on-surface">{value}</span>
        </div>
      </div>
    </Card>
  );
}

function getPlanLabel(plan: string): string {
  const labels: Record<string, string> = { free: 'Free', pro: 'Pro', max: 'Max' };
  return labels[plan] || plan;
}

function formatDate(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleString();
}

function formatDateShort(dateStr: string | null): string {
  if (!dateStr) return '—';
  return new Date(dateStr).toLocaleDateString();
}