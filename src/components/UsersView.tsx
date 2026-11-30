import React, { useEffect, useState } from 'react';
import { KeyRound, Plus, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react';
import type { AppUser } from '../types';
import {
  createUser,
  deleteUser,
  fetchUsers,
  updateUser,
} from '../api/client';
import { Modal } from './Modal';

interface UsersViewProps {
  currentUser: AppUser;
}

export function UsersView({ currentUser }: UsersViewProps) {
  const [users, setUsers] = useState<AppUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createOpen, setCreateOpen] = useState(false);
  const [newForm, setNewForm] = useState({
    name: '',
    email: '',
    title: 'Contract Developer',
    password: '',
  });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const [resetTarget, setResetTarget] = useState<AppUser | null>(null);
  const [resetPassword, setResetPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);

  async function loadUsers() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchUsers();
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load team users.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadUsers();
  }, []);

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setCreateError(null);

    if (!newForm.name.trim() || !newForm.email.trim()) {
      setCreateError('Name and email are required.');
      return;
    }
    if (newForm.password.length < 8) {
      setCreateError('Password must be at least 8 characters.');
      return;
    }

    setCreating(true);
    try {
      await createUser(newForm);
      setCreateOpen(false);
      setNewForm({
        name: '',
        email: '',
        title: 'Contract Developer',
        password: '',
      });
      await loadUsers();
    } catch (err) {
      setCreateError(
        err instanceof Error ? err.message : 'Unable to create user.'
      );
    } finally {
      setCreating(false);
    }
  }

  async function handleToggleActive(user: AppUser) {
    try {
      await updateUser(user.id, { isActive: !user.isActive });
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update user.');
    }
  }

  async function handleResetPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (resetPassword.length < 8) {
      setResetError('New password must be at least 8 characters.');
      return;
    }
    try {
      await updateUser(resetTarget.id, { password: resetPassword });
      setResetTarget(null);
      setResetPassword('');
      await loadUsers();
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : 'Unable to reset password.'
      );
    }
  }

  async function handleDeleteUser(user: AppUser) {
    try {
      await deleteUser(user.id);
      await loadUsers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete user.');
    }
  }

  if (currentUser.role !== 'master') {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm font-semibold text-slate-900">
          Master User Access Required
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Only the Master User can view and provision agency accounts.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-5">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Team Access Control
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Public signup is disabled. Only the Master User ({currentUser.name})
            can create or manage agency user accounts.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setCreateError(null);
            setCreateOpen(true);
          }}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Create User</span>
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">
            Loading team accounts...
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">User Name</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Role & Title</th>
                  <th className="px-4 py-3">Access Status</th>
                  <th className="px-4 py-3">Created</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr
                    key={u.id}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="px-5 py-3.5 font-semibold text-slate-900">
                      {u.name}
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-700">
                      {u.email}
                    </td>
                    <td className="px-4 py-3.5 text-xs">
                      {u.role === 'master' ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-blue-700">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          <span>Master User · {u.title}</span>
                        </span>
                      ) : (
                        <span className="text-slate-700">
                          Staff · {u.title}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <span
                        className={
                          u.isActive
                            ? 'text-emerald-700 font-medium'
                            : 'text-red-700 font-medium'
                        }
                      >
                        {u.isActive ? 'Active' : 'Disabled'}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {u.createdAt.slice(0, 10)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      {u.role === 'master' ? (
                        <span className="text-xs text-slate-400">
                          Protected Master
                        </span>
                      ) : (
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            aria-label={`${
                              u.isActive ? 'Disable' : 'Enable'
                            } ${u.name}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            {u.isActive ? (
                              <>
                                <UserX className="h-3.5 w-3.5" />
                                <span>Disable</span>
                              </>
                            ) : (
                              <>
                                <UserCheck className="h-3.5 w-3.5" />
                                <span>Enable</span>
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setResetTarget(u);
                              setResetPassword('');
                              setResetError(null);
                            }}
                            aria-label={`Reset password for ${u.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <KeyRound className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteUser(u)}
                            aria-label={`Delete user ${u.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create User Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Agency User"
        subtitle="Provision login credentials for a team member or contractor."
      >
        <form onSubmit={handleCreateUser} className="space-y-4">
          <div>
            <label
              htmlFor="new-user-name"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Full Name *
            </label>
            <input
              id="new-user-name"
              type="text"
              required
              value={newForm.name}
              onChange={(e) => setNewForm({ ...newForm, name: e.target.value })}
              placeholder="e.g. Samuel Tsegaye"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div>
            <label
              htmlFor="new-user-email"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Email Address *
            </label>
            <input
              id="new-user-email"
              type="email"
              required
              value={newForm.email}
              onChange={(e) =>
                setNewForm({ ...newForm, email: e.target.value })
              }
              placeholder="developer@nexgriddigital.com"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div>
            <label
              htmlFor="new-user-title"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Role / Title
            </label>
            <input
              id="new-user-title"
              type="text"
              value={newForm.title}
              onChange={(e) =>
                setNewForm({ ...newForm, title: e.target.value })
              }
              placeholder="Contract Developer / Operations"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div>
            <label
              htmlFor="new-user-password"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Assigned Password *
            </label>
            <input
              id="new-user-password"
              type="password"
              required
              value={newForm.password}
              onChange={(e) =>
                setNewForm({ ...newForm, password: e.target.value })
              }
              placeholder="Minimum 8 characters"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          {createError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {createError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={creating}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {creating ? 'Creating...' : 'Create User'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={Boolean(resetTarget)}
        onClose={() => setResetTarget(null)}
        title="Reset User Password"
        subtitle={resetTarget ? `${resetTarget.name} (${resetTarget.email})` : ''}
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div>
            <label
              htmlFor="reset-user-pw"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              New Password *
            </label>
            <input
              id="reset-user-pw"
              type="password"
              required
              value={resetPassword}
              onChange={(e) => setResetPassword(e.target.value)}
              placeholder="Minimum 8 characters"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          {resetError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {resetError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
            >
              Update Password
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
