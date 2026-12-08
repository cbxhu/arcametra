import { useCallback, useEffect, useState } from 'react';
import {
  fetchAdminUsers,
  setAdminUserBan,
  clearAdminUsersCache,
  updateAdminUserPlan,
  type AdminUser,
} from '../lib/api';

const PLAN_LABELS: Record<string, string> = {
  free: 'Free',
  pro: 'Pro',
  max: 'Max',
};

export function AdminDashboard({
  accessToken,
  onMeUpdated,
  onSignOut,
}: {
  accessToken: string;
  onMeUpdated: () => void | Promise<void>;
  onSignOut: () => void;
}) {
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [search, setSearch] = useState('');
  const [filterPlan, setFilterPlan] = useState<'free' | 'pro' | 'max' | ''>('');
  const [filterBanned, setFilterBanned] = useState<'true' | 'false' | ''>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [refreshKey, setRefreshKey] = useState(0);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAdminUsers(accessToken, {
        page,
        pageSize,
        search: search || undefined,
        plan: filterPlan || undefined,
        banned: filterBanned || undefined,
      });
      setUsers(data.users);
      setTotal(data.total);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load users');
    } finally {
      setLoading(false);
    }
  }, [accessToken, page, pageSize, search, filterPlan, filterBanned]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers, refreshKey]);

  const handleBanChange = async (user: AdminUser, isBanned: boolean) => {
    setSaving((prev) => ({ ...prev, [user.id]: true }));
    try {
      const updated = await setAdminUserBan(accessToken, user.id, {
        is_banned: isBanned,
        reason: isBanned ? 'Banned by admin' : null,
      });
      setUsers((curr) =>
        curr.map((u) => (u.id === user.id ? { ...u, is_banned: updated.is_banned } : u)),
      );
      clearAdminUsersCache();
      void onMeUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update ban status');
    } finally {
      setSaving((prev) => { const { [user.id]: _removed, ...rest } = prev; return rest; });
    }
  };

  const handlePlanChange = async (user: AdminUser, plan: string) => {
    if (!['free', 'pro', 'max'].includes(plan)) return;
    setSaving((prev) => ({ ...prev, [user.id]: true }));
    try {
      const updated = await updateAdminUserPlan(accessToken, user.id, {
        plan: plan as 'free' | 'pro' | 'max',
        plan_expires_at: null,
      });
      setUsers((curr) =>
        curr.map((u) => (u.id === user.id ? { ...u, plan: updated.plan, plan_expires_at: updated.plan_expires_at } : u)),
      );
      clearAdminUsersCache();
      void onMeUpdated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update plan');
    } finally {
      setSaving((prev) => { const { [user.id]: _removed, ...rest } = prev; return rest; });
    }
  };

  const usagePercent = (user: AdminUser) => {
    if (user.monthly_limit === null) return null;
    return Math.min(100, Math.round((user.monthly_usage / user.monthly_limit) * 100));
  };

  return (
    <section className="admin-card card stack">
      <div className="admin-header">
        <h2>Members</h2>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void onSignOut()}
        >
          Sign out
        </button>
      </div>

      {error && <p className="error-text">{error}</p>}

      <div className="admin-filters">
        <input
          type="text"
          placeholder="Search by email…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          value={filterPlan}
          onChange={(e) => {
            setFilterPlan(e.target.value as 'free' | 'pro' | 'max' | '');
            setPage(1);
          }}
        >
          <option value="">All plans</option>
          <option value="free">Free</option>
          <option value="pro">Pro</option>
          <option value="max">Max</option>
        </select>
        <select
          value={filterBanned}
          onChange={(e) => {
            setFilterBanned(e.target.value as 'true' | 'false' | '');
            setPage(1);
          }}
        >
          <option value="">Ban status</option>
          <option value="false">Active</option>
          <option value="true">Banned</option>
        </select>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void loadUsers()}
          disabled={loading}
        >
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </div>

      <div className="admin-table-wrap">
        <table className="admin-table">
          <thead>
            <tr>
              <th>Email</th>
              <th>Plan</th>
              <th>Usage</th>
              <th>Status</th>
              <th>Joined</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {users.map((user) => {
              const pct = usagePercent(user);
              const isBanned = user.is_banned;
              return (
                <tr key={user.id}>
                  <td>
                    <div className="user-cell">
                      <span className="user-email">{user.email}</span>
                      {user.is_super_admin && <span className="tag tag-admin">SUPER ADMIN</span>}
                    </div>
                  </td>
                  <td>
                    <select
                      value={user.plan}
                      onChange={(e) => void handlePlanChange(user, e.target.value)}
                      disabled={saving[user.id] || isBanned}
                    >
                      <option value="free">Free</option>
                      <option value="pro">Pro</option>
                      <option value="max">Max</option>
                    </select>
                  </td>
                  <td>
                    <div className="usage-cell">
                      {user.monthly_limit === null ? (
                        <span>∞</span>
                      ) : (
                        <>
                          {user.monthly_usage} / {user.monthly_limit}
                          {pct !== null && (
                            <div className="usage-bar">
                              <div
                                className="usage-bar-fill"
                                style={{ width: `${pct}%` }}
                              />
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </td>
                  <td>
                    {isBanned ? (
                      <span className="badge banned">Banned</span>
                    ) : (
                      <span className="badge active">Active</span>
                    )}
                  </td>
                  <td>{new Date(user.created_at).toLocaleDateString()}</td>
                  <td className="actions-cell">
                    {!user.is_super_admin && (
                      <button
                        type="button"
                        className={`btn btn-sm ${isBanned ? 'btn-unban' : 'btn-ban'}`}
                        onClick={() => void handleBanChange(user, !isBanned)}
                        disabled={saving[user.id]}
                      >
                        {saving[user.id] ? '…' : isBanned ? 'Unban' : 'Ban'}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
            {users.length === 0 && (
              <tr>
                <td colSpan={6} className="empty">
                  No members found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <div className="admin-pagination">
        <p>
          Showing {users.length} of {total} members
        </p>
        <div className="pagination-controls">
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1 || loading}
          >
            Prev
          </button>
          <span className="page-info">Page {page}</span>
          <button
            type="button"
            className="btn btn-sm btn-secondary"
            onClick={() => setPage((p) => Math.min(Math.ceil(total / pageSize), p + 1))}
            disabled={page * pageSize >= total || loading}
          >
            Next
          </button>
        </div>
      </div>
    </section>
  );
}
