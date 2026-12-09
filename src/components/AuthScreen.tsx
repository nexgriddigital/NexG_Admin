import React, { useEffect, useState } from 'react';
import { KeyRound, Lock, MailCheck, ShieldCheck } from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  activateAccountWithEmailPassword,
  fetchActivationOtpConfig,
  loginWithEmailPassword,
  requestActivationOtp,
  resendVerificationEmail,
  sendPasswordReset,
} from '../api/client';
import { MASTER_OTP_EMAIL, validateOtpCode } from '../utils/masterOtpLogic';

type AuthMode = 'login' | 'activate' | 'forgot';

interface AuthScreenProps {
  notice?: string | null;
  onClearNotice?: () => void;
  unverifiedEmail?: string | null;
  onRefreshVerification?: () => Promise<void>;
  onSignOutUnverified?: () => Promise<void>;
}

function formatEmailAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code?: unknown }).code || '')
      : '';

  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return 'Invalid email or password. If this is your first time using email/password login, click "Activate account" below or use "Forgot password?".';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Sign in with your password or click "Forgot password?" to set a new one.';
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Email/Password sign-in is not enabled yet in Firebase Console. Open Authentication -> Sign-in method and enable Email/Password.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 8 characters.';
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return 'Authentication failed. Please try again.';
}

export function AuthScreen({
  notice,
  onClearNotice,
  unverifiedEmail,
  onRefreshVerification,
  onSignOutUnverified,
}: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpConfigured, setOtpConfigured] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (mode !== 'activate') return;
    let mounted = true;
    fetchActivationOtpConfig()
      .then((cfg) => {
        if (mounted) setOtpConfigured(cfg.configured);
      })
      .catch(() => {
        if (mounted) setOtpConfigured(false);
      });
    return () => {
      mounted = false;
    };
  }, [mode]);

  function switchMode(nextMode: AuthMode) {
    setMode(nextMode);
    setOtp('');
    setOtpSent(false);
    setPassword('');
    setConfirmPassword('');
    setError(null);
    setStatusMessage(null);
    onClearNotice?.();
  }

  async function handleRequestOtp() {
    setError(null);
    setStatusMessage(null);
    onClearNotice?.();

    if (!email.trim()) {
      setError('Enter the email address you want to activate.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestActivationOtp(email, name);
      setOtpSent(true);
      setOtp('');
      setStatusMessage(
        `6-digit activation OTP sent to ${res.sentTo}. Ask the Master Admin for the code (valid for ${Math.round(
          res.expiresInSeconds / 60
        )} minutes).`
      );
    } catch (err) {
      setError(formatEmailAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setStatusMessage(null);
    onClearNotice?.();

    if (mode === 'forgot') {
      if (!email.trim()) {
        setError('Enter your email address.');
        return;
      }
      setSubmitting(true);
      try {
        await sendPasswordReset(email);
        setStatusMessage(
          `Password reset link sent to ${email.trim().toLowerCase()}. Check your inbox (and spam folder).`
        );
      } catch (err) {
        setError(formatEmailAuthError(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (mode === 'activate') {
      if (!otpSent) {
        await handleRequestOtp();
        return;
      }
      if (!email.trim()) {
        setError('Enter your authorized email address.');
        return;
      }
      if (!validateOtpCode(otp)) {
        setError(`Enter the 6-digit OTP sent to ${MASTER_OTP_EMAIL}.`);
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }

      setSubmitting(true);
      try {
        await activateAccountWithEmailPassword(email, password, otp, name);
        setOtp('');
        setPassword('');
        setConfirmPassword('');
      } catch (err) {
        setError(formatEmailAuthError(err));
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
      await loginWithEmailPassword(email, password);
    } catch (err) {
      setError(formatEmailAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleResendVerification() {
    setError(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      await resendVerificationEmail();
      setStatusMessage(
        `Verification link re-sent to ${unverifiedEmail}. Check your inbox and click the link.`
      );
    } catch (err) {
      setError(formatEmailAuthError(err));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleContinueAfterVerification() {
    if (!onRefreshVerification) return;
    setError(null);
    setStatusMessage(null);
    setSubmitting(true);
    try {
      await onRefreshVerification();
    } catch (err) {
      setError(formatEmailAuthError(err));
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
                src="./src/assets/images/nexgrid_phoenix_logo_1796807467274.jpg"
                alt="Nexgrid Digital Solutions logo"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain object-center p-0.5"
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
                Contract agency operations, customer payments, domain expiry
                tracking, SMS alerts, and expense ledger.
              </p>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.32,
              delay: 0.06,
              ease: [0.22, 1, 0.36, 1],
            }}
            className="rounded-xl border border-slate-200 bg-white p-6 shadow-xs"
          >
            {unverifiedEmail ? (
              <>
                <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
                  <MailCheck className="h-5 w-5 text-blue-700 shrink-0" />
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      Verify Your Email Address
                    </h2>
                    <p className="text-xs text-slate-500">
                      One-time inbox confirmation required before accessing
                      Nexgrid Admin.
                    </p>
                  </div>
                </div>

                <div className="mt-5 space-y-4">
                  <p className="text-sm text-slate-700 leading-relaxed">
                    We sent a verification link to{' '}
                    <span className="font-mono font-semibold text-slate-900 break-all">
                      {unverifiedEmail}
                    </span>
                    . Open your inbox, click the link, then click Continue
                    below.
                  </p>

                  {statusMessage && (
                    <div
                      role="status"
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 break-words [overflow-wrap:anywhere]"
                    >
                      {statusMessage}
                    </div>
                  )}

                  {notice && !error && !statusMessage && (
                    <div
                      role="status"
                      className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 break-words [overflow-wrap:anywhere]"
                    >
                      {notice}
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 break-words [overflow-wrap:anywhere]"
                    >
                      {error}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={handleContinueAfterVerification}
                    disabled={submitting}
                    className="w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors"
                  >
                    {submitting
                      ? 'Checking Verification...'
                      : "I've Verified — Continue"}
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                    <button
                      type="button"
                      onClick={handleResendVerification}
                      disabled={submitting}
                      className="font-medium text-blue-700 hover:text-blue-800 disabled:opacity-60"
                    >
                      Resend verification email
                    </button>
                    <button
                      type="button"
                      onClick={() => onSignOutUnverified?.()}
                      disabled={submitting}
                      className="font-medium text-slate-600 hover:text-slate-900"
                    >
                      Use a different email
                    </button>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="flex items-center gap-2.5 pb-4 border-b border-slate-100">
                  {mode === 'activate' ? (
                    <ShieldCheck className="h-5 w-5 text-blue-700 shrink-0" />
                  ) : mode === 'forgot' ? (
                    <KeyRound className="h-5 w-5 text-slate-700 shrink-0" />
                  ) : (
                    <Lock className="h-5 w-5 text-slate-700 shrink-0" />
                  )}
                  <div>
                    <h2 className="text-base font-semibold text-slate-900">
                      {mode === 'activate'
                        ? 'Activate Authorized Account'
                        : mode === 'forgot'
                          ? 'Reset Your Password'
                          : 'Authorized Sign In'}
                    </h2>
                    <p className="text-xs text-slate-500">
                      {mode === 'activate'
                        ? `Requires a 6-digit OTP sent to ${MASTER_OTP_EMAIL}.`
                        : mode === 'forgot'
                          ? 'Receive a password reset link at your authorized email.'
                          : 'Sign in with your agency email and password.'}
                    </p>
                  </div>
                </div>

                <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                  <AnimatePresence initial={false}>
                    {notice && !error && !statusMessage && (
                      <motion.div
                        initial={{ opacity: 0, y: -4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.18 }}
                        role="status"
                        className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-sm text-amber-800 break-words [overflow-wrap:anywhere]"
                      >
                        {notice}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {mode === 'activate' && otpConfigured === false && !error && (
                    <div
                      role="status"
                      className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 leading-relaxed"
                    >
                      Master Email OTP delivery ({MASTER_OTP_EMAIL}) is not
                      connected yet. Sign in as a Master Admin and connect the
                      free Google Apps Script relay in{' '}
                      <span className="font-semibold">Settings</span> first.
                    </div>
                  )}

                  {statusMessage && (
                    <div
                      role="status"
                      className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800 break-words [overflow-wrap:anywhere]"
                    >
                      {statusMessage}
                    </div>
                  )}

                  {mode === 'activate' && !otpSent && (
                    <div>
                      <label
                        htmlFor="activate-name"
                        className="block text-sm font-medium text-slate-700 mb-1.5"
                      >
                        Full Name
                      </label>
                      <input
                        id="activate-name"
                        type="text"
                        autoComplete="name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Amanueal Getahun"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                      />
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="login-email"
                        className="block text-sm font-medium text-slate-700"
                      >
                        Email Address
                      </label>
                      {mode === 'activate' && otpSent && (
                        <button
                          type="button"
                          onClick={() => {
                            setOtpSent(false);
                            setOtp('');
                            setStatusMessage(null);
                            setError(null);
                          }}
                          className="text-xs font-medium text-blue-700 hover:text-blue-800"
                        >
                          Change email
                        </button>
                      )}
                    </div>
                    <input
                      id="login-email"
                      type="email"
                      required
                      disabled={mode === 'activate' && otpSent}
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="nexgriddigital@gmail.com"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15 disabled:bg-slate-50 disabled:text-slate-600"
                    />
                  </div>

                  {mode === 'activate' && otpSent && (
                    <>
                      <div>
                        <div className="flex items-center justify-between mb-1.5">
                          <label
                            htmlFor="activate-otp"
                            className="block text-sm font-medium text-slate-700"
                          >
                            Master Email OTP (6 digits)
                          </label>
                          <button
                            type="button"
                            onClick={handleRequestOtp}
                            disabled={submitting}
                            className="text-xs font-medium text-blue-700 hover:text-blue-800 disabled:opacity-60"
                          >
                            Resend OTP
                          </button>
                        </div>
                        <input
                          id="activate-otp"
                          type="text"
                          inputMode="numeric"
                          pattern="[0-9]{6}"
                          maxLength={6}
                          required
                          autoComplete="one-time-code"
                          value={otp}
                          onChange={(e) =>
                            setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                          }
                          placeholder="Enter 6-digit OTP from nexgriddigital@gmail.com"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-mono tracking-widest text-slate-900 placeholder:font-sans placeholder:tracking-normal placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="login-password"
                          className="block text-sm font-medium text-slate-700 mb-1.5"
                        >
                          Create Password
                        </label>
                        <input
                          id="login-password"
                          type="password"
                          required
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Minimum 8 characters"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor="confirm-password"
                          className="block text-sm font-medium text-slate-700 mb-1.5"
                        >
                          Confirm Password
                        </label>
                        <input
                          id="confirm-password"
                          type="password"
                          required
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="Re-enter password"
                          className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                        />
                      </div>
                    </>
                  )}

                  {mode === 'login' && (
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <label
                          htmlFor="login-password"
                          className="block text-sm font-medium text-slate-700"
                        >
                          Password
                        </label>
                        <button
                          type="button"
                          onClick={() => switchMode('forgot')}
                          className="text-xs font-medium text-blue-700 hover:text-blue-800"
                        >
                          Forgot password?
                        </button>
                      </div>
                      <input
                        id="login-password"
                        type="password"
                        required
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                      />
                    </div>
                  )}

                  {error && (
                    <div
                      role="alert"
                      className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700 break-words [overflow-wrap:anywhere]"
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
                      ? mode === 'activate'
                        ? otpSent
                          ? 'Verifying OTP & Activating...'
                          : 'Sending OTP...'
                        : mode === 'forgot'
                          ? 'Sending Reset Link...'
                          : 'Signing In...'
                      : mode === 'activate'
                        ? otpSent
                          ? 'Verify OTP & Activate Account'
                          : `Send OTP to ${MASTER_OTP_EMAIL}`
                        : mode === 'forgot'
                          ? 'Send Password Reset Email'
                          : 'Sign In'}
                  </button>
                </form>

                <div className="mt-5 pt-4 border-t border-slate-100 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
                  <span>Public signup disabled</span>
                  {mode === 'login' ? (
                    <button
                      type="button"
                      onClick={() => switchMode('activate')}
                      className="font-medium text-blue-700 hover:text-blue-800"
                    >
                      First time? Activate account
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => switchMode('login')}
                      className="font-medium text-blue-700 hover:text-blue-800"
                    >
                      Back to Sign In
                    </button>
                  )}
                </div>
              </>
            )}
          </motion.div>
        </div>
      </div>
    </MotionConfig>
  );
}

