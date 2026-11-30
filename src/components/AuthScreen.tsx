import React, { useState } from 'react';
import { Lock, ShieldCheck } from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import type { AppUser, AuthStatusResponse } from '../types';
import {
  loginWithCredentials,
  setAuthToken,
  setupMasterAccount,
} from '../api/client';

interface AuthScreenProps {
  authStatus: AuthStatusResponse;
  onAuthenticated: (user: AppUser) => void;
  notice?: string | null;
}

export function AuthScreen({
  authStatus,
  onAuthenticated,
  notice,
}: AuthScreenProps) {
  const [email, setEmail] = useState(authStatus.masterEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const isSetupMode = !authStatus.masterConfigured;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (isSetupMode) {
      if (password.length < 8) {
        setError('Master password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await setupMasterAccount(password);
        setAuthToken(res.token);
        onAuthenticated(res.user);
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'Unable to activate master account.'
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!email.trim() || !password) {
      setError('Enter both email and password.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await loginWithCredentials(email.trim(), password);
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center px-4 py-12">
      <div className="mx-auto w-full max-w-md">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="mb-8 flex items-start gap-4"
        >
          <div className="h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
            <img
              src="/assets/aistudio/logo_95537d8d.jpg"
              alt="Nexgrid Digital Solutions logo"
              className="h-full w-full object-cover object-center scale-[1.25]"
            />
          </div>
          <div>
            <p className="text-sm font-medium text-blue-700">
              Nexgrid Digital Solutions
            </p>
            <h1 className="mt-0.5 text-2xl font-bold tracking-tight text-slate-900">
              Nexgrid Admin System
            </h1>
            <p className="mt-1.5 text-sm text-slate-600">
              Contract agency operations, customer payments, domain expiry tracking,
              SMS alerts, and expense ledger.
            </p>
          </div>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.32, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
        >
          <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
            {isSetupMode ? (
              <ShieldCheck className="h-5 w-5 text-blue-700 shrink-0" />
            ) : (
              <Lock className="h-5 w-5 text-slate-700 shrink-0" />
            )}
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                {isSetupMode
                  ? 'First-Run Master Account Setup'
                  : 'Authorized Sign In'}
              </h2>
              <p className="text-xs text-slate-500">
                {isSetupMode
                  ? 'Set the initial Master User password to lock and activate this console.'
                  : 'Sign in with credentials issued by the Master User.'}
              </p>
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <AnimatePresence initial={false}>
              {notice && !error && (
                <motion.div
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.18 }}
                  role="status"
                  className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800"
                >
                  {notice}
                </motion.div>
              )}
            </AnimatePresence>

            {isSetupMode && (
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-700 space-y-1">
                <div>
                  <span className="text-slate-500">Master User:</span>{' '}
                  <span className="font-semibold text-slate-900">
                    {authStatus.masterName}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500">Master Email:</span>{' '}
                  <span className="font-mono text-slate-900">
                    {authStatus.masterEmail}
                  </span>
                </div>
              </div>
            )}

            {!isSetupMode && (
              <div>
                <label
                  htmlFor="login-email"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="amanuealhailu007@gmail.com"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>
            )}

            <div>
              <label
                htmlFor="login-password"
                className="block text-sm font-medium text-slate-700 mb-1.5"
              >
                {isSetupMode ? 'Set Master Password' : 'Password'}
              </label>
              <input
                id="login-password"
                type="password"
                required
                autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            {isSetupMode && (
              <div>
                <label
                  htmlFor="confirm-password"
                  className="block text-sm font-medium text-slate-700 mb-1.5"
                >
                  Confirm Master Password
                </label>
                <input
                  id="confirm-password"
                  type="password"
                  required
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter master password"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                />
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-700 focus-visible:ring-offset-2"
            >
              {submitting
                ? isSetupMode
                  ? 'Activating Master Account...'
                  : 'Signing In...'
                : isSetupMode
                  ? 'Activate Master Account & Enter'
                  : 'Sign In'}
            </button>
          </form>

          <div className="mt-5 pt-4 border-t border-slate-100 text-xs text-slate-500 flex items-center justify-between gap-2">
            <span>Public signup disabled</span>
            <span aria-hidden="true">·</span>
            <span>Users created by Master User only</span>
          </div>
        </motion.div>
      </div>
    </div>
    </MotionConfig>
  );
}
