import React, { useState } from 'react';
import { AlertTriangle, KeyRound, RotateCcw, Trash2 } from 'lucide-react';
import type { AgencySnapshot, AppUser } from '../types';
import { changeOwnPassword, resetAgencyData } from '../api/client';
import { Modal } from './Modal';

interface SettingsViewProps {
  currentUser: AppUser;
  snapshot: AgencySnapshot;
  onSnapshotChange: (next: AgencySnapshot) => void;
}

export function SettingsView({
  currentUser,
  snapshot,
  onSnapshotChange,
}: SettingsViewProps) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  const [resetMode, setResetMode] = useState<'clear_all' | 'restore_demo' | null>(
    null
  );
  const [confirmText, setConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetSuccess, setResetSuccess] = useState<string | null>(null);

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwError(null);
    setPwSuccess(null);

    if (!currentPassword) {
      setPwError('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPwError('New password must be at least 8 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwError('New passwords do not match.');
      return;
    }

    setPwSaving(true);
    try {
      await changeOwnPassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwSuccess('Your password has been updated.');
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        setPwError('Current password is incorrect.');
      } else {
        setPwError(
          err instanceof Error ? err.message : 'Unable to update password.'
        );
      }
    } finally {
      setPwSaving(false);
    }
  }

  function openResetModal(mode: 'clear_all' | 'restore_demo') {
    setResetMode(mode);
    setConfirmText('');
    setResetError(null);
    setResetSuccess(null);
  }

  async function handleConfirmReset(e: React.FormEvent) {
    e.preventDefault();
    if (!resetMode) return;
    setResetError(null);

    if (confirmText.trim() !== 'RESET') {
      setResetError('Type RESET in uppercase to confirm.');
      return;
    }

    setResetting(true);
    try {
      const nextSnapshot = await resetAgencyData(resetMode, confirmText.trim());
      onSnapshotChange(nextSnapshot);
      setResetSuccess(
        resetMode === 'clear_all'
          ? 'All agency records have been cleared. You now have a clean workspace.'
          : 'Sample agency records have been restored.'
      );
      setResetMode(null);
      setConfirmText('');
    } catch (err) {
      setResetError(
        err instanceof Error ? err.message : 'Unable to reset agency data.'
      );
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="space-y-6 max-w-4xl">
      {/* Agency & Account Overview */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="border-b border-slate-200 pb-4">
          <h2 className="text-base font-semibold text-slate-900">
            Agency & Account Profile
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Signed-in workspace details and current database record counts
          </p>
        </div>

        <dl className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
          <div>
            <dt className="text-xs text-slate-500">Agency Name</dt>
            <dd className="mt-0.5 font-semibold text-slate-900">
              Nexgrid Digital Solutions
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Operation Model</dt>
            <dd className="mt-0.5 text-slate-700">
              Unregistered Web Development Agency · Contract Worker
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Signed-In User</dt>
            <dd className="mt-0.5 font-semibold text-slate-900">
              {currentUser.name}{' '}
              <span className="font-normal text-slate-500">
                ({currentUser.role === 'master' ? 'Master User' : 'Team Staff'})
              </span>
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Email</dt>
            <dd className="mt-0.5 font-mono text-xs text-slate-800">
              {currentUser.email}
            </dd>
          </div>
        </dl>

        <div className="mt-5 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-6 gap-3 text-xs">
          <div>
            <span className="text-slate-500">Customers</span>
            <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              {snapshot.customers.length}
            </p>
          </div>
          <div>
            <span className="text-slate-500">Payments</span>
            <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              {snapshot.payments.length}
            </p>
          </div>
          <div>
            <span className="text-slate-500">Quotes & Invoices</span>
            <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              {snapshot.documents.length}
            </p>
          </div>
          <div>
            <span className="text-slate-500">Domains</span>
            <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              {snapshot.domains.length}
            </p>
          </div>
          <div>
            <span className="text-slate-500">Expenses</span>
            <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              {snapshot.expenses.length}
            </p>
          </div>
          <div>
            <span className="text-slate-500">SMS Logs</span>
            <p className="mt-0.5 font-mono font-semibold text-slate-900 tabular-nums">
              {snapshot.smsLogs.length}
            </p>
          </div>
        </div>
      </section>

      {/* Update Password */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 border-b border-slate-200 pb-4">
          <KeyRound className="h-4 w-4 text-slate-600" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Change Account Password
            </h2>
            <p className="text-xs text-slate-500">
              Update your sign-in password (minimum 8 characters)
            </p>
          </div>
        </div>

        <form onSubmit={handleChangePassword} className="mt-4 space-y-4 max-w-md">
          <div>
            <label
              htmlFor="settings-cur-pw"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Current Password
            </label>
            <input
              id="settings-cur-pw"
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="settings-new-pw"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                New Password
              </label>
              <input
                id="settings-new-pw"
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
            <div>
              <label
                htmlFor="settings-confirm-pw"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Confirm New Password
              </label>
              <input
                id="settings-confirm-pw"
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          {pwError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {pwError}
            </div>
          )}

          {pwSuccess && (
            <div
              role="status"
              className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
            >
              {pwSuccess}
            </div>
          )}

          <button
            type="submit"
            disabled={pwSaving}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors"
          >
            {pwSaving ? 'Updating...' : 'Update Password'}
          </button>
        </form>
      </section>

      {/* Data Reset Section */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex items-center gap-2 border-b border-slate-200 pb-4">
          <AlertTriangle className="h-4 w-4 text-red-700" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              System Reset & Workspace Data
            </h2>
            <p className="text-xs text-slate-500">
              Clear all sample/test records to start fresh or restore demo data.
              User accounts remain intact.
            </p>
          </div>
        </div>

        {resetSuccess && (
          <div
            role="status"
            className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800"
          >
            {resetSuccess}
          </div>
        )}

        {currentUser.role !== 'master' ? (
          <p className="mt-4 text-sm text-slate-600">
            Only the Master User can reset workspace data.
          </p>
        ) : (
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="rounded-lg border border-red-200 bg-red-50/40 p-4 flex flex-col justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Clear All Agency Data
                </h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Deletes all customers, payments, tracked domains, expenses,
                  and SMS logs so you can enter your real Nexgrid Digital
                  Solutions records from scratch.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openResetModal('clear_all')}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-red-700 px-4 py-2 text-xs font-semibold text-white hover:bg-red-800 transition-colors whitespace-nowrap"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Reset & Clear All Data</span>
              </button>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-4 flex flex-col justify-between gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Restore Sample Dataset
                </h3>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Replaces current agency records with the initial 5 sample
                  clients, domains, payments, expenses, and SMS logs for testing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => openResetModal('restore_demo')}
                className="inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-100 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Restore Sample Data</span>
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Reset Confirmation Modal */}
      <Modal
        open={Boolean(resetMode)}
        onClose={() => setResetMode(null)}
        title={
          resetMode === 'clear_all'
            ? 'Confirm Clear All Agency Data'
            : 'Confirm Restore Sample Data'
        }
        subtitle="This action immediately updates the database."
      >
        <form onSubmit={handleConfirmReset} className="space-y-4">
          <p className="text-sm text-slate-700 leading-relaxed">
            {resetMode === 'clear_all'
              ? 'All customers, payments, domain records, expenses, and SMS dispatch logs will be permanently deleted. Your Master User and staff login accounts will be preserved.'
              : 'All current customers, payments, domains, expenses, and SMS logs will be replaced with the starter sample dataset.'}
          </p>

          <div>
            <label
              htmlFor="reset-confirm-input"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Type <span className="font-mono font-bold">RESET</span> to confirm
            </label>
            <input
              id="reset-confirm-input"
              type="text"
              required
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="RESET"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-red-700 focus:outline-none focus:ring-2 focus:ring-red-700/15"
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
              onClick={() => setResetMode(null)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={resetting}
              className={`rounded-lg px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 ${
                resetMode === 'clear_all'
                  ? 'bg-red-700 hover:bg-red-800'
                  : 'bg-blue-700 hover:bg-blue-800'
              }`}
            >
              {resetting
                ? 'Resetting...'
                : resetMode === 'clear_all'
                  ? 'Clear All Data'
                  : 'Restore Sample Data'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
