import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  KeyRound,
  MailCheck,
  MessageSquare,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import type { AgencySnapshot, AppUser } from '../types';
import {
  changeOwnPassword,
  fetchActivationOtpConfig,
  fetchSmsDeliveryConfig,
  resetAgencyData,
  saveActivationOtpConfig,
  saveSmsDeliveryConfig,
  sendTestSmsViaRelay,
  testActivationOtpRelay,
  testSmsDeliveryRelay,
} from '../api/client';
import {
  GOOGLE_APPS_SCRIPT_OTP_TEMPLATE,
  isValidAppsScriptWebhookUrl,
  MASTER_OTP_EMAIL,
} from '../utils/masterOtpLogic';
import {
  GOOGLE_APPS_SCRIPT_SMS_TEMPLATE,
  isValidSmsRelayUrl,
  SMS_PROVIDER_OPTIONS,
} from '../utils/smsGatewayLogic';
import { Modal } from './Modal';

function formatReadableError(err: unknown, fallback: string): string {
  if (!(err instanceof Error) || !err.message) return fallback;
  try {
    const parsed = JSON.parse(err.message) as {
      error?: string;
      path?: string;
    };
    if (parsed && typeof parsed.error === 'string') {
      return parsed.path
        ? `${parsed.error} (${parsed.path})`
        : parsed.error;
    }
  } catch {
    // Plain error message
  }
  return err.message;
}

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

  const [otpRelayUrl, setOtpRelayUrl] = useState('');
  const [otpEnabled, setOtpEnabled] = useState(false);
  const [otpSaving, setOtpSaving] = useState(false);
  const [otpTesting, setOtpTesting] = useState(false);
  const [otpError, setOtpError] = useState<string | null>(null);
  const [otpSuccess, setOtpSuccess] = useState<string | null>(null);
  const [showScriptGuide, setShowScriptGuide] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);

  const [smsRelayUrl, setSmsRelayUrl] = useState('');
  const [smsProviderLabel, setSmsProviderLabel] = useState<string>(
    SMS_PROVIDER_OPTIONS[0]
  );
  const [smsEnabled, setSmsEnabled] = useState(false);
  const [smsSaving, setSmsSaving] = useState(false);
  const [smsTesting, setSmsTesting] = useState(false);
  const [smsTestPhone, setSmsTestPhone] = useState('');
  const [smsTestSending, setSmsTestSending] = useState(false);
  const [smsError, setSmsError] = useState<string | null>(null);
  const [smsSuccess, setSmsSuccess] = useState<string | null>(null);
  const [showSmsGuide, setShowSmsGuide] = useState(false);
  const [copiedSmsScript, setCopiedSmsScript] = useState(false);

  useEffect(() => {
    if (currentUser.role !== 'master') return;
    let active = true;
    fetchActivationOtpConfig()
      .then((cfg) => {
        if (!active) return;
        setOtpRelayUrl(cfg.relayUrl);
        setOtpEnabled(cfg.configured);
      })
      .catch(() => {});
    fetchSmsDeliveryConfig()
      .then((cfg) => {
        if (!active) return;
        setSmsRelayUrl(cfg.relayUrl);
        setSmsProviderLabel(cfg.providerLabel || SMS_PROVIDER_OPTIONS[0]);
        setSmsEnabled(cfg.configured);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [currentUser.role]);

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
        formatReadableError(err, 'Unable to reset agency data.')
      );
    } finally {
      setResetting(false);
    }
  }

  async function handleSaveOtpConfig(e: React.FormEvent) {
    e.preventDefault();
    setOtpError(null);
    setOtpSuccess(null);
    setOtpSaving(true);
    try {
      const saved = await saveActivationOtpConfig(
        otpRelayUrl,
        Boolean(otpRelayUrl.trim())
      );
      setOtpRelayUrl(saved.relayUrl);
      setOtpEnabled(saved.configured);
      setOtpSuccess(
        saved.configured
          ? `Master Email OTP relay saved. Activation OTPs will be sent to ${MASTER_OTP_EMAIL}.`
          : 'OTP relay URL cleared.'
      );
    } catch (err) {
      setOtpError(
        formatReadableError(err, 'Unable to save Master OTP relay URL.')
      );
    } finally {
      setOtpSaving(false);
    }
  }

  async function handleTestOtpRelay() {
    setOtpError(null);
    setOtpSuccess(null);
    setOtpTesting(true);
    try {
      const res = await testActivationOtpRelay(otpRelayUrl);
      setOtpSuccess(
        `Relay responded cleanly and targets Master Email ${res.masterEmail}. Click Save OTP Relay if not saved yet.`
      );
    } catch (err) {
      setOtpError(
        formatReadableError(err, 'Unable to reach the Apps Script URL.')
      );
    } finally {
      setOtpTesting(false);
    }
  }

  async function handleCopyScript() {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_OTP_TEMPLATE);
      setCopiedScript(true);
      setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      setOtpError('Could not copy automatically — select the script text and copy manually.');
    }
  }

  async function handleSaveSmsConfig(e: React.FormEvent) {
    e.preventDefault();
    setSmsError(null);
    setSmsSuccess(null);
    setSmsSaving(true);
    try {
      const saved = await saveSmsDeliveryConfig(
        smsRelayUrl,
        smsProviderLabel,
        Boolean(smsRelayUrl.trim())
      );
      setSmsRelayUrl(saved.relayUrl);
      setSmsProviderLabel(saved.providerLabel);
      setSmsEnabled(saved.configured);
      setSmsSuccess(
        saved.configured
          ? `Live SMS Relay saved (${saved.providerLabel}). Messages sent from SMS Center will transmit via this gateway.`
          : 'SMS Relay URL cleared.'
      );
    } catch (err) {
      setSmsError(
        formatReadableError(err, 'Unable to save Live SMS Relay configuration.')
      );
    } finally {
      setSmsSaving(false);
    }
  }

  async function handleTestSmsRelay() {
    setSmsError(null);
    setSmsSuccess(null);
    setSmsTesting(true);
    try {
      const res = await testSmsDeliveryRelay(smsRelayUrl);
      setSmsSuccess(
        res.configured
          ? `SMS Relay responded cleanly (${res.provider}) and your provider API key is configured. Click Save SMS Gateway if not saved yet.`
          : `SMS Relay is reachable (${res.provider}), but the API key placeholder in Code.gs still needs to be replaced and deployed as a New version.`
      );
    } catch (err) {
      setSmsError(
        formatReadableError(err, 'Unable to reach your SMS Apps Script URL.')
      );
    } finally {
      setSmsTesting(false);
    }
  }

  async function handleSendTestSms() {
    setSmsError(null);
    setSmsSuccess(null);
    setSmsTestSending(true);
    try {
      const res = await sendTestSmsViaRelay(smsRelayUrl, smsTestPhone);
      setSmsSuccess(
        `Test SMS accepted by ${res.provider} for ${smsTestPhone.trim()}. Check the phone to confirm delivery.`
      );
    } catch (err) {
      setSmsError(
        formatReadableError(err, 'Test SMS dispatch failed.')
      );
    } finally {
      setSmsTestSending(false);
    }
  }

  async function handleCopySmsScript() {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_SMS_TEMPLATE);
      setCopiedSmsScript(true);
      setTimeout(() => setCopiedSmsScript(false), 2500);
    } catch {
      setSmsError('Could not copy automatically — select the script text and copy manually.');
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

      {/* Master Email Activation OTP Delivery */}
      {currentUser.role === 'master' && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2">
              <MailCheck className="h-4 w-4 text-blue-700 shrink-0" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Account Activation OTP Delivery ({MASTER_OTP_EMAIL})
                </h2>
                <p className="text-xs text-slate-500">
                  Requires a 6-digit OTP sent to {MASTER_OTP_EMAIL} before
                  anyone can activate an account on the sign-in page.
                </p>
              </div>
            </div>
            <span
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                otpEnabled
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {otpEnabled ? 'Active' : 'Setup Needed'}
            </span>
          </div>

          <form onSubmit={handleSaveOtpConfig} className="mt-4 space-y-4">
            <div>
              <label
                htmlFor="settings-otp-relay-url"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Google Apps Script Web App URL (100% Free Forever)
              </label>
              <input
                id="settings-otp-relay-url"
                type="url"
                value={otpRelayUrl}
                onChange={(e) => setOtpRelayUrl(e.target.value)}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
              <p className="mt-1 text-xs text-slate-500">
                Runs inside your {MASTER_OTP_EMAIL} Google account so OTP codes
                are generated server-side and emailed only to {MASTER_OTP_EMAIL}.
              </p>
            </div>

            {otpError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 break-words [overflow-wrap:anywhere]"
              >
                {otpError}
              </div>
            )}

            {otpSuccess && (
              <div
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 break-words [overflow-wrap:anywhere]"
              >
                {otpSuccess}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={otpSaving}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors"
              >
                {otpSaving ? 'Saving...' : 'Save OTP Relay'}
              </button>
              <button
                type="button"
                onClick={handleTestOtpRelay}
                disabled={otpTesting || !otpRelayUrl.trim()}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors"
              >
                {otpTesting ? 'Testing...' : 'Test Connection'}
              </button>
              <button
                type="button"
                onClick={() => setShowScriptGuide((v) => !v)}
                className="text-xs font-semibold text-blue-700 hover:text-blue-800"
              >
                {showScriptGuide
                  ? 'Hide Setup Guide'
                  : 'How to create the free Google Apps Script (1 min)'}
              </button>
              {isValidAppsScriptWebhookUrl(otpRelayUrl) && (
                <a
                  href={otpRelayUrl.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  <span>Open /exec URL in new tab</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>
          </form>

          {showScriptGuide && (
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs text-slate-700">
              <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                <li>
                  Signed in as <span className="font-mono font-semibold">{MASTER_OTP_EMAIL}</span>, open{' '}
                  <span className="font-mono font-semibold">script.google.com</span> and click{' '}
                  <span className="font-semibold">New project</span>.
                </li>
                <li>
                  Replace all default code in <span className="font-mono">Code.gs</span> with the script below and click{' '}
                  <span className="font-semibold">Save (Ctrl+S)</span> before deploying.
                </li>
                <li>
                  Click <span className="font-semibold">Deploy → New deployment → Web app</span>, set{' '}
                  <span className="font-semibold">Execute as: Me</span> and{' '}
                  <span className="font-semibold">Who has access: Anyone</span> (not &ldquo;Only myself&rdquo; or &ldquo;Anyone with Google account&rdquo;), and authorize email permission.{' '}
                  <span className="text-slate-500">
                    If you edit the script later, click Deploy → Manage deployments → Edit → Version: New version → Deploy.
                  </span>
                </li>
                <li>
                  Copy the Web App URL ending in <span className="font-mono">/exec</span>, paste it above, click{' '}
                  <span className="font-semibold">Save OTP Relay</span>, and verify with{' '}
                  <span className="font-semibold">Test Connection</span>.
                </li>
              </ol>

              <div className="flex items-center justify-between pt-1">
                <span className="font-semibold text-slate-900">
                  Apps Script Code (Code.gs)
                </span>
                <button
                  type="button"
                  onClick={handleCopyScript}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {copiedScript ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Script</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-800">
                {GOOGLE_APPS_SCRIPT_OTP_TEMPLATE}
              </pre>
            </div>
          )}
        </section>
      )}

      {/* Live SMS Delivery Gateway */}
      {currentUser.role === 'master' && (
        <section className="rounded-xl border border-slate-200 bg-white p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-blue-700 shrink-0" />
              <div>
                <h2 className="text-base font-semibold text-slate-900">
                  Live SMS Delivery Gateway (Customer Texts)
                </h2>
                <p className="text-xs text-slate-500">
                  Connect your own free Android SIM (TextBee), SMSEthiopia, or
                  AfroMessage via a private Google Apps Script relay so SMS Center
                  actually delivers texts.
                </p>
              </div>
            </div>
            <span
              className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
                smsEnabled
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-amber-50 text-amber-800 border border-amber-200'
              }`}
            >
              {smsEnabled ? 'Active' : 'Setup Needed'}
            </span>
          </div>

          <form onSubmit={handleSaveSmsConfig} className="mt-4 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="settings-sms-provider"
                  className="block text-sm font-medium text-slate-700 mb-1"
                >
                  SMS Provider Mode
                </label>
                <select
                  id="settings-sms-provider"
                  value={smsProviderLabel}
                  onChange={(e) => setSmsProviderLabel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                >
                  {SMS_PROVIDER_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {opt}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="settings-sms-relay-url"
                  className="block text-sm font-medium text-slate-700 mb-1"
                >
                  SMS Google Apps Script Web App URL (/exec)
                </label>
                <input
                  id="settings-sms-relay-url"
                  type="url"
                  value={smsRelayUrl}
                  onChange={(e) => setSmsRelayUrl(e.target.value)}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>
            </div>

            <p className="text-xs text-slate-500">
              Your SMS API key stays strictly inside your private Google Apps
              Script (never saved in the browser or public repo). If you prefer
              zero setup, you can still use{' '}
              <strong>Send via Phone SMS App</strong> inside SMS Center.
            </p>

            {smsError && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 break-words [overflow-wrap:anywhere]"
              >
                {smsError}
              </div>
            )}

            {smsSuccess && (
              <div
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 break-words [overflow-wrap:anywhere]"
              >
                {smsSuccess}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="submit"
                disabled={smsSaving}
                className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors"
              >
                {smsSaving ? 'Saving...' : 'Save SMS Gateway'}
              </button>
              <button
                type="button"
                onClick={handleTestSmsRelay}
                disabled={smsTesting || !smsRelayUrl.trim()}
                className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 transition-colors"
              >
                {smsTesting ? 'Testing...' : 'Test Connection'}
              </button>
              <button
                type="button"
                onClick={() => setShowSmsGuide((v) => !v)}
                className="text-xs font-semibold text-blue-700 hover:text-blue-800"
              >
                {showSmsGuide
                  ? 'Hide SMS Setup Guide'
                  : 'How to connect Free Android SIM or Ethiopian SMS API'}
              </button>
              {isValidSmsRelayUrl(smsRelayUrl) && (
                <a
                  href={smsRelayUrl.trim()}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-slate-900"
                >
                  <span>Open /exec URL in new tab</span>
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            {isValidSmsRelayUrl(smsRelayUrl) && (
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[200px] max-w-xs">
                  <label
                    htmlFor="settings-sms-test-phone"
                    className="block text-xs font-medium text-slate-600 mb-1"
                  >
                    Send Live Test SMS To
                  </label>
                  <input
                    id="settings-sms-test-phone"
                    type="tel"
                    value={smsTestPhone}
                    onChange={(e) => setSmsTestPhone(e.target.value)}
                    placeholder="+251911000000"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleSendTestSms}
                  disabled={smsTestSending || !smsTestPhone.trim()}
                  className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-60"
                >
                  {smsTestSending ? 'Sending Test...' : 'Send Test SMS'}
                </button>
              </div>
            )}
          </form>

          {showSmsGuide && (
            <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs text-slate-700">
              <ol className="list-decimal list-inside space-y-1.5 leading-relaxed">
                <li>
                  For <strong>100% free SMS using your own Android SIM</strong>, install{' '}
                  <span className="font-mono font-semibold">textbee.dev</span> on your Android phone and copy your Device ID &amp; API Key (or use your{' '}
                  <span className="font-semibold">SMSEthiopia / AfroMessage</span> key).
                </li>
                <li>
                  Open <span className="font-mono font-semibold">script.google.com</span>, create a{' '}
                  <span className="font-semibold">New project</span>, paste the script below into{' '}
                  <span className="font-mono">Code.gs</span>, fill in your provider credentials at the top, and press{' '}
                  <span className="font-semibold">Save (Ctrl+S)</span>.
                </li>
                <li>
                  Click <span className="font-semibold">Deploy → New deployment → Web app</span> with{' '}
                  <span className="font-semibold">Execute as: Me</span> and{' '}
                  <span className="font-semibold">Who has access: Anyone</span>.
                </li>
                <li>
                  Paste the <span className="font-mono">/exec</span> URL above, click{' '}
                  <span className="font-semibold">Save SMS Gateway</span>, and send yourself a test SMS.
                </li>
              </ol>

              <div className="flex items-center justify-between pt-1">
                <span className="font-semibold text-slate-900">
                  SMS Relay Apps Script (Code.gs)
                </span>
                <button
                  type="button"
                  onClick={handleCopySmsScript}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                >
                  {copiedSmsScript ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-700" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy SMS Script</span>
                    </>
                  )}
                </button>
              </div>
              <pre className="max-h-56 overflow-auto rounded-lg border border-slate-200 bg-white p-3 font-mono text-[11px] leading-relaxed text-slate-800">
                {GOOGLE_APPS_SCRIPT_SMS_TEMPLATE}
              </pre>
            </div>
          )}
        </section>
      )}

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
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 break-words [overflow-wrap:anywhere]"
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
