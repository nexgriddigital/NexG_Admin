import { deleteApp, initializeApp } from 'firebase/app';
import type { User as FirebaseUser } from 'firebase/auth';
import {
  EmailAuthProvider,
  createUserWithEmailAndPassword,
  getAuth,
  reauthenticateWithCredential,
  reload,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updatePassword,
  updateProfile,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  OperationType,
  auth,
  db,
  handleFirestoreError,
  withOfflineRetry,
} from '../lib/firebase';
import type {
  AgencySnapshot,
  AppUser,
  AuthStatusResponse,
  BankAccountType,
  BankBalance,
  BillingDocument,
  Customer,
  DocumentLineItem,
  DocumentType,
  DomainRecord,
  Expense,
  ExpenseCategory,
  Payment,
  Project,
  ProjectStatus,
  PublicBillingDocument,
  SmsCategory,
  SmsLog,
} from '../types';
import {
  addOneYearToIsoDate,
  calculateDocumentTotals,
  computeInvoiceStatus,
  computePaymentStatus,
  computeUpdatedBankBalance,
  emailToDocId,
  formatBankDepositLabel,
  generateNextDocumentNumber,
  normalizeSmsMsisdn,
  validateBankBalanceInput,
  validateCustomerInput,
  validateDocumentInput,
  validateDomainInput,
  validateExpenseInput,
  validatePaymentInput,
  validateProjectInput,
} from '../utils/nexgridLogic';
import {
  isValidAppsScriptWebhookUrl,
  isValidEmailAddress,
  MASTER_OTP_EMAIL,
  normalizeActivationEmail,
  validateOtpCode,
} from '../utils/masterOtpLogic';
import {
  isValidSmsRelayUrl,
  SMS_PROVIDER_OPTIONS,
} from '../utils/smsGatewayLogic';

export const MASTER_NAME = 'Amanueal Getahun';
export const PRIMARY_MASTER_EMAIL = 'nexgriddigital@gmail.com';
export const MASTER_EMAILS = [
  'nexgriddigital@gmail.com',
  'amanuealhailu007@gmail.com',
];

const VALID_SMS_CATEGORIES: SmsCategory[] = [
  'expiry_reminder',
  'payment_reminder',
  'payment_confirmation',
  'project_update',
  'update_inform',
  'welcome_greeting',
];

function clip(value: string | undefined | null, maxLen: number): string {
  return typeof value === 'string' ? value.trim().slice(0, maxLen) : '';
}

function normalizeOptionalProjectId(value: unknown): number | null {
  const num = Number(value);
  return Number.isInteger(num) && num > 0 ? num : null;
}

function generateNumericId(): number {
  return Date.now() * 100 + Math.floor(Math.random() * 100);
}

function generatePublicDocumentToken(): string {
  const bytes = new Uint8Array(24);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function tsToIso(value: unknown, fallback: string = ''): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === 'object' &&
    'toDate' in value &&
    typeof (value as { toDate: () => Date }).toDate === 'function'
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === 'string') {
    return value;
  }
  return fallback;
}

function offsetIsoDate(daysOffset: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

function sanitizeDocumentItems(items: DocumentLineItem[]): DocumentLineItem[] {
  return items.slice(0, 50).map((it, idx) => ({
    id: typeof it.id === 'number' && it.id > 0 ? it.id : idx + 1,
    description: clip(it.description, 300),
    quantity: Math.max(0.01, Number(it.quantity) || 1),
    unitPrice: Math.max(0, Number(it.unitPrice) || 0),
  }));
}

function buildPublicDocumentFields(
  docRecord: {
    id: number;
    docType: DocumentType;
    docNumber: string;
    title: string;
    issueDate: string;
    dueOrValidDate: string;
    baseStatus: 'draft' | 'sent' | 'accepted' | 'declined' | 'paid';
    discountAmount: number;
    taxRate: number;
    paidAmount: number;
    notes: string;
    items: DocumentLineItem[];
  },
  customer: Customer
) {
  const totals = calculateDocumentTotals(
    docRecord.items,
    docRecord.discountAmount,
    docRecord.taxRate
  );
  const status =
    docRecord.docType === 'quote'
      ? docRecord.baseStatus === 'paid'
        ? 'accepted'
        : docRecord.baseStatus
      : computeInvoiceStatus(
          docRecord.baseStatus,
          totals.total,
          docRecord.paidAmount,
          docRecord.dueOrValidDate
        );

  return {
    documentId: docRecord.id,
    docType: docRecord.docType,
    docNumber: clip(docRecord.docNumber, 60),
    title: clip(docRecord.title, 200),
    issueDate: clip(docRecord.issueDate, 20),
    dueOrValidDate: clip(docRecord.dueOrValidDate, 20),
    status,
    baseStatus: docRecord.baseStatus,
    discountAmount: Math.max(0, Number(docRecord.discountAmount) || 0),
    taxRate: Math.min(100, Math.max(0, Number(docRecord.taxRate) || 0)),
    paidAmount:
      docRecord.docType === 'quote'
        ? 0
        : Math.max(0, Number(docRecord.paidAmount) || 0),
    subtotal: totals.subtotal,
    taxAmount: totals.taxAmount,
    totalAmount: totals.total,
    notes: clip(docRecord.notes, 2000),
    customerName: clip(customer.name, 160),
    customerCompany: clip(customer.company, 160),
    customerPhone: clip(customer.phone, 40),
    customerEmail: clip(customer.email, 160),
    customerAddress: clip(customer.address, 300),
    items: sanitizeDocumentItems(docRecord.items),
  };
}

function getCurrentActorName(): string {
  return (
    auth.currentUser?.displayName?.trim() ||
    auth.currentUser?.email ||
    MASTER_NAME
  );
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return {
    masterConfigured: true,
    masterName: MASTER_NAME,
    masterEmail: PRIMARY_MASTER_EMAIL,
    signupEnabled: false,
  };
}

export async function loginWithEmailPassword(
  email: string,
  password: string
): Promise<FirebaseUser> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !password) {
    throw new Error('Enter both email and password.');
  }
  const credential = await signInWithEmailAndPassword(auth, cleanEmail, password);
  return credential.user;
}

export interface ActivationOtpConfig {
  configured: boolean;
  relayUrl: string;
  masterEmail: string;
}

async function callOtpRelay(
  relayUrl: string,
  payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (!isValidAppsScriptWebhookUrl(relayUrl)) {
    throw new Error(
      'Master Email OTP delivery is not configured yet. Ask the Master Admin to set up the free Google Apps Script relay in Settings.'
    );
  }
  let response: Response;
  try {
    response = await fetch(relayUrl, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      'Could not reach your Google Apps Script URL (blocked by CORS or access settings). Make sure Code.gs is saved, re-deployed with "Who has access: Anyone" (not Only myself), and test opening the /exec link in an Incognito window.'
    );
  }
  if (!response.ok) {
    throw new Error(
      `Master OTP service returned HTTP ${response.status}. Check the Apps Script deployment in Settings.`
    );
  }
  const data = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!data || data.ok !== true) {
    throw new Error(
      typeof data?.error === 'string' && data.error
        ? data.error
        : 'Master OTP verification failed.'
    );
  }
  return data;
}

export async function fetchActivationOtpConfig(): Promise<ActivationOtpConfig> {
  const envFallback =
    typeof import.meta !== 'undefined' &&
    typeof import.meta.env?.VITE_MASTER_OTP_WEBHOOK_URL === 'string'
      ? import.meta.env.VITE_MASTER_OTP_WEBHOOK_URL.trim()
      : '';

  try {
    const snap = await getDoc(doc(db, 'meta', 'otpConfig'));
    if (snap.exists()) {
      const data = snap.data();
      const relayUrl = clip(String(data.relayUrl || ''), 500);
      const enabled =
        Boolean(data.enabled) && isValidAppsScriptWebhookUrl(relayUrl);
      if (enabled) {
        return {
          configured: true,
          relayUrl,
          masterEmail: MASTER_OTP_EMAIL,
        };
      }
    }
  } catch {
    // Fall back to optional Vite env relay URL if Firestore config hasn't been created yet.
  }

  return {
    configured: isValidAppsScriptWebhookUrl(envFallback),
    relayUrl: isValidAppsScriptWebhookUrl(envFallback) ? envFallback : '',
    masterEmail: MASTER_OTP_EMAIL,
  };
}

export async function saveActivationOtpConfig(
  relayUrl: string,
  enabled: boolean
): Promise<ActivationOtpConfig> {
  const cleanUrl = clip(relayUrl, 500);
  if (cleanUrl && !isValidAppsScriptWebhookUrl(cleanUrl)) {
    throw new Error(
      'Enter a valid Google Apps Script Web App URL ending in /exec (https://script.google.com/macros/s/.../exec).'
    );
  }
  const effectiveEnabled = Boolean(enabled && cleanUrl);

  const otpRef = doc(db, 'meta', 'otpConfig');
  const path = 'meta/otpConfig';
  try {
    const existing = await getDoc(otpRef);
    if (existing.exists()) {
      await updateDoc(otpRef, {
        enabled: effectiveEnabled,
        relayUrl: cleanUrl,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(otpRef, {
        enabled: effectiveEnabled,
        relayUrl: cleanUrl,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return {
    configured: effectiveEnabled,
    relayUrl: cleanUrl,
    masterEmail: MASTER_OTP_EMAIL,
  };
}

export async function testActivationOtpRelay(
  relayUrl: string
): Promise<{ masterEmail: string }> {
  const cleanUrl = clip(relayUrl, 500);
  if (!isValidAppsScriptWebhookUrl(cleanUrl)) {
    throw new Error(
      'Enter a valid Google Apps Script Web App URL ending in /exec.'
    );
  }
  try {
    const getRes = await fetch(`${cleanUrl}?action=ping`, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
    });
    if (getRes.ok) {
      const getData = (await getRes.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (getData && getData.ok === true) {
        return {
          masterEmail:
            typeof getData.masterEmail === 'string' && getData.masterEmail
              ? getData.masterEmail
              : MASTER_OTP_EMAIL,
        };
      }
    }
  } catch {
    // Fall through to POST ping for deployments without doGet.
  }

  const res = await callOtpRelay(cleanUrl, { action: 'ping' });
  return {
    masterEmail:
      typeof res.masterEmail === 'string' && res.masterEmail
        ? res.masterEmail
        : MASTER_OTP_EMAIL,
  };
}

export async function requestActivationOtp(
  email: string,
  name?: string
): Promise<{ sentTo: string; expiresInSeconds: number }> {
  const cleanEmail = normalizeActivationEmail(email);
  if (!isValidEmailAddress(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }

  const config = await fetchActivationOtpConfig();
  if (!config.configured || !config.relayUrl) {
    throw new Error(
      `Master Email OTP (${MASTER_OTP_EMAIL}) is not configured yet. Ask the Master Admin to connect the Google Apps Script OTP relay in Settings.`
    );
  }

  const res = await callOtpRelay(config.relayUrl, {
    action: 'request_otp',
    email: cleanEmail,
    name: clip(name, 120),
  });

  return {
    sentTo:
      typeof res.sentTo === 'string' && res.sentTo
        ? res.sentTo
        : MASTER_OTP_EMAIL,
    expiresInSeconds:
      typeof res.expiresInSeconds === 'number' ? res.expiresInSeconds : 600,
  };
}

export async function verifyActivationOtp(
  email: string,
  otp: string
): Promise<void> {
  const cleanEmail = normalizeActivationEmail(email);
  const cleanOtp = otp.trim();
  if (!isValidEmailAddress(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  if (!validateOtpCode(cleanOtp)) {
    throw new Error(
      `Enter the 6-digit OTP sent to ${MASTER_OTP_EMAIL}.`
    );
  }

  const config = await fetchActivationOtpConfig();
  if (!config.configured || !config.relayUrl) {
    throw new Error(
      `Master Email OTP (${MASTER_OTP_EMAIL}) is not configured yet. Ask the Master Admin to connect the Google Apps Script OTP relay in Settings.`
    );
  }

  const res = await callOtpRelay(config.relayUrl, {
    action: 'verify_otp',
    email: cleanEmail,
    otp: cleanOtp,
  });

  if (res.verified !== true) {
    throw new Error('Invalid or expired OTP.');
  }
}

export async function activateAccountWithEmailPassword(
  email: string,
  password: string,
  otp: string,
  name?: string
): Promise<FirebaseUser> {
  const cleanEmail = normalizeActivationEmail(email);
  if (!isValidEmailAddress(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  if (!validateOtpCode(otp)) {
    throw new Error(`Enter the 6-digit OTP sent to ${MASTER_OTP_EMAIL}.`);
  }
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters.');
  }

  await verifyActivationOtp(cleanEmail, otp);

  const credential = await createUserWithEmailAndPassword(
    auth,
    cleanEmail,
    password
  );
  const cleanName = clip(name, 120);
  if (cleanName) {
    await updateProfile(credential.user, { displayName: cleanName }).catch(
      () => {}
    );
  }
  await sendEmailVerification(credential.user);
  return credential.user;
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) {
    throw new Error('No signed-in account found. Please sign in again.');
  }
  await sendEmailVerification(auth.currentUser);
}

export async function refreshAuthVerification(): Promise<FirebaseUser | null> {
  if (!auth.currentUser) return null;
  await reload(auth.currentUser);
  await auth.currentUser.getIdToken(true);
  return auth.currentUser;
}

export async function sendPasswordReset(email: string): Promise<void> {
  const cleanEmail = email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    throw new Error('Enter a valid email address.');
  }
  await sendPasswordResetEmail(auth, cleanEmail);
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.email) {
    throw new Error('Sign in again before changing your password.');
  }
  if (!currentPassword) {
    throw new Error('Enter your current password.');
  }
  if (newPassword.length < 8) {
    throw new Error('New password must be at least 8 characters.');
  }

  const cred = EmailAuthProvider.credential(user.email, currentPassword);
  await reauthenticateWithCredential(user, cred);
  await updatePassword(user, newPassword);
}

export async function logoutSession(): Promise<void> {
  cachedSmsConfig = null;
  await signOut(auth).catch(() => {});
}

export async function resolveAuthorizedUser(
  firebaseUser: FirebaseUser | null
): Promise<{
  user: AppUser | null;
  denialReason?: string;
  needsEmailVerification?: boolean;
  unverifiedEmail?: string;
}> {
  if (!firebaseUser) {
    return { user: null };
  }

  const email = (firebaseUser.email || '').trim().toLowerCase();
  if (!email) {
    return {
      user: null,
      denialReason: 'An email address is required to access Nexgrid Admin.',
    };
  }

  if (!firebaseUser.emailVerified) {
    return {
      user: null,
      needsEmailVerification: true,
      unverifiedEmail: email,
    };
  }

  if (MASTER_EMAILS.includes(email)) {
    return {
      user: {
        id: 1,
        name: firebaseUser.displayName?.trim() || MASTER_NAME,
        email,
        role: 'master',
        title: 'Master Admin',
        isActive: true,
        createdAt:
          firebaseUser.metadata.creationTime || new Date().toISOString(),
      },
    };
  }

  const key = emailToDocId(email);
  const userPath = `teamUsers/${key}`;
  try {
    const snap = await withOfflineRetry(() =>
      getDoc(doc(db, 'teamUsers', key))
    );
    if (!snap.exists()) {
      return {
        user: null,
        denialReason: `Access denied for ${email}. Ask the Master User to authorize your email in Team Users.`,
      };
    }
    const data = snap.data();
    if (data.isActive !== true) {
      return {
        user: null,
        denialReason: `Your account (${email}) has been deactivated by the Master User.`,
      };
    }
    return {
      user: {
        id: Number(data.id) || 2,
        name:
          String(data.name || '') ||
          firebaseUser.displayName?.trim() ||
          email,
        email: String(data.email || email),
        role: data.role === 'master' ? 'master' : 'staff',
        title: String(data.title || 'Contract Developer'),
        isActive: Boolean(data.isActive),
        createdAt: tsToIso(data.createdAt, new Date().toISOString()),
      },
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }
}

async function seedDemoRecordsBatch(metaExists: boolean = false): Promise<void> {
  const year = new Date().getUTCFullYear();
  const batch = writeBatch(db);

  const customersData = [
    {
      id: 1,
      name: 'Dawit Bekele',
      phone: '+251911245890',
      email: 'dawit@bekelearch.com',
      address: 'Bole Sub-City, Woreda 03, Addis Ababa',
      company: 'Bekele Architecture Studio',
      notes: 'Portfolio website + annual domain/hosting retainer',
      status: 'active' as const,
    },
    {
      id: 2,
      name: 'Sara Tadesse',
      phone: '+251922674312',
      email: 'sara@selamclinic.com',
      address: 'Kazanchis Business District, Suite 4B',
      company: 'Selam Medical Clinic',
      notes: 'Patient booking portal and SMS appointment link',
      status: 'active' as const,
    },
    {
      id: 3,
      name: 'Yonas Kebede',
      phone: '+251933819044',
      email: 'yonas@abyssiniaroast.com',
      address: 'Piassa Churchill Ave, Building 12',
      company: 'Abyssinia Coffee Exports',
      notes: 'B2B wholesale catalog and inquiry platform',
      status: 'active' as const,
    },
    {
      id: 4,
      name: 'Hanna Girma',
      phone: '+251913554210',
      email: 'hanna@girmalogistics.et',
      address: 'Kality Industrial Zone, Gate 2',
      company: 'Girma Freight & Logistics',
      notes: 'Shipment tracking landing site',
      status: 'active' as const,
    },
    {
      id: 5,
      name: 'Michael Tesfaye',
      phone: '+251944102938',
      email: 'michael@novaretail.co',
      address: 'CMC Michael Road, Plaza 8',
      company: 'Nova Retail Group',
      notes: 'E-commerce storefront build (Phase 2 pending)',
      status: 'active' as const,
    },
  ];

  const customerMap = new Map<number, Customer>();
  const nowIso = new Date().toISOString();

  for (const c of customersData) {
    customerMap.set(c.id, { ...c, createdAt: nowIso });
    batch.set(doc(db, 'customers', String(c.id)), {
      ...c,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const projectsData = [
    {
      id: 1,
      customerId: 1,
      name: 'Architecture Portfolio Redesign',
      status: 'completed' as const,
      budget: 1800,
      startDate: offsetIsoDate(-45),
      deadlineDate: offsetIsoDate(-15),
      description: 'Custom responsive portfolio UI, CMS setup, and launch optimization.',
    },
    {
      id: 2,
      customerId: 2,
      name: 'Clinic Appointment Web App',
      status: 'active' as const,
      budget: 2400,
      startDate: offsetIsoDate(-20),
      deadlineDate: offsetIsoDate(10),
      description: 'Patient booking portal with automated SMS appointment links.',
    },
    {
      id: 3,
      customerId: 3,
      name: 'Wholesale Export Catalog',
      status: 'on_hold' as const,
      budget: 1500,
      startDate: offsetIsoDate(-35),
      deadlineDate: offsetIsoDate(-4),
      description: 'B2B wholesale catalog and export inquiry platform.',
    },
    {
      id: 4,
      customerId: 4,
      name: 'Freight Tracking Portal',
      status: 'completed' as const,
      budget: 2100,
      startDate: offsetIsoDate(-50),
      deadlineDate: offsetIsoDate(-25),
      description: 'Shipment tracking landing site and client lookup portal.',
    },
    {
      id: 5,
      customerId: 5,
      name: 'Nova E-Commerce Storefront',
      status: 'planning' as const,
      budget: 3200,
      startDate: offsetIsoDate(-5),
      deadlineDate: offsetIsoDate(25),
      description: 'Multi-category storefront build with local mobile checkout.',
    },
    {
      id: 6,
      customerId: 1,
      name: 'Bekele 3D Client Portal',
      status: 'active' as const,
      budget: 1650,
      startDate: offsetIsoDate(-7),
      deadlineDate: offsetIsoDate(20),
      description: 'Second project for Dawit Bekele: private architectural blueprint & 3D render review portal.',
    },
  ];

  for (const pr of projectsData) {
    batch.set(doc(db, 'projects', String(pr.id)), {
      ...pr,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const paymentsData = [
    {
      id: 1,
      customerId: 1,
      projectId: 1,
      projectTitle: 'Architecture Portfolio Redesign',
      contractAmount: 1800,
      paidAmount: 1800,
      dueDate: offsetIsoDate(-15),
      paidDate: offsetIsoDate(-16),
      method: 'Bank Transfer — Commercial Bank of Ethiopia (CBE-90412)',
      creditedAccountId: 1,
      creditedAccountLabel: 'CBE Agency Operating — Commercial Bank of Ethiopia (100048291042)',
      reference: 'CBE-90412',
      notes: 'Final milestone settled in full',
    },
    {
      id: 2,
      customerId: 2,
      projectId: 2,
      projectTitle: 'Clinic Appointment Web App',
      contractAmount: 2400,
      paidAmount: 1400,
      dueDate: offsetIsoDate(10),
      paidDate: offsetIsoDate(-5),
      method: 'Telebirr',
      creditedAccountId: 3,
      creditedAccountLabel: 'Telebirr Merchant Wallet — Ethio Telecom (Telebirr) (+251911245890)',
      reference: 'TELE-7712',
      notes: '60% deposit paid, 40% due upon staging sign-off',
    },
    {
      id: 3,
      customerId: 3,
      projectId: 3,
      projectTitle: 'Wholesale Export Catalog',
      contractAmount: 1500,
      paidAmount: 500,
      dueDate: offsetIsoDate(-4),
      paidDate: offsetIsoDate(-20),
      method: 'Bank Transfer — Awash Bank (AWASH-331)',
      creditedAccountId: 2,
      creditedAccountLabel: 'Awash Bank Operations — Awash Bank (0132098412500)',
      reference: 'AWASH-331',
      notes: 'Balance overdue after deployment',
    },
    {
      id: 4,
      customerId: 4,
      projectId: 4,
      projectTitle: 'Freight Tracking Portal',
      contractAmount: 2100,
      paidAmount: 2100,
      dueDate: offsetIsoDate(-25),
      paidDate: offsetIsoDate(-26),
      method: 'Bank Transfer — Commercial Bank of Ethiopia (CBE-88104)',
      creditedAccountId: 1,
      creditedAccountLabel: 'CBE Agency Operating — Commercial Bank of Ethiopia (100048291042)',
      reference: 'CBE-88104',
      notes: 'Paid in full',
    },
    {
      id: 5,
      customerId: 5,
      projectId: 5,
      projectTitle: 'Nova E-Commerce Storefront',
      contractAmount: 3200,
      paidAmount: 0,
      dueDate: offsetIsoDate(14),
      paidDate: '',
      method: 'Cash',
      creditedAccountId: null,
      creditedAccountLabel: '',
      reference: '',
      notes: 'Awaiting initial 50% kickoff invoice',
    },
  ];

  for (const p of paymentsData) {
    batch.set(doc(db, 'payments', String(p.id)), {
      ...p,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const domainsData = [
    {
      id: 1,
      customerId: 1,
      projectId: 1,
      domainName: 'bekelearch.com',
      registrar: 'Namecheap',
      registrationDate: offsetIsoDate(-360),
      expiryDate: offsetIsoDate(5),
      renewalFee: 24,
      autoRenew: false,
      notes: 'Critical renewal: notify client this week',
    },
    {
      id: 2,
      customerId: 2,
      projectId: 2,
      domainName: 'selamclinic.com',
      registrar: 'Cloudflare',
      registrationDate: offsetIsoDate(-346),
      expiryDate: offsetIsoDate(19),
      renewalFee: 18,
      autoRenew: true,
      notes: 'Auto-renew enabled on agency card',
    },
    {
      id: 3,
      customerId: 3,
      projectId: 3,
      domainName: 'abyssiniaroast.com',
      registrar: 'Porkbun',
      registrationDate: offsetIsoDate(-368),
      expiryDate: offsetIsoDate(-3),
      renewalFee: 22,
      autoRenew: false,
      notes: 'Grace period active — confirm renewal payment',
    },
    {
      id: 4,
      customerId: 4,
      projectId: 4,
      domainName: 'girmalogistics.et',
      registrar: 'Ethio Telecom',
      registrationDate: offsetIsoDate(-240),
      expiryDate: offsetIsoDate(125),
      renewalFee: 35,
      autoRenew: false,
      notes: 'Annual .et renewal managed manually',
    },
    {
      id: 5,
      customerId: 5,
      projectId: 5,
      domainName: 'novaretail.co',
      registrar: 'Namecheap',
      registrationDate: offsetIsoDate(-120),
      expiryDate: offsetIsoDate(245),
      renewalFee: 32,
      autoRenew: true,
      notes: 'Primary storefront domain',
    },
  ];

  for (const d of domainsData) {
    batch.set(doc(db, 'domains', String(d.id)), {
      ...d,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const expensesData = [
    {
      id: 1,
      category: 'cogs' as const,
      title: 'DigitalOcean VPS & Managed DB Cluster',
      amount: 185,
      expenseDate: offsetIsoDate(-12),
      vendorOrRecipient: 'DigitalOcean',
      projectId: null,
      projectRef: 'Shared Agency Hosting',
      notes: 'Monthly production droplets for client sites',
    },
    {
      id: 2,
      category: 'cogs' as const,
      title: 'Domain Registration & SSL Renewals',
      amount: 142,
      expenseDate: offsetIsoDate(-8),
      vendorOrRecipient: 'Namecheap / Cloudflare',
      projectId: null,
      projectRef: 'Client Retainers',
      notes: 'Bulk client domain & DNS services',
    },
    {
      id: 3,
      category: 'cogs' as const,
      title: 'UI Component & Font Licensing',
      amount: 95,
      expenseDate: offsetIsoDate(-18),
      vendorOrRecipient: 'Studio Foundry',
      projectId: 2,
      projectRef: 'Clinic Appointment Web App',
      notes: 'Direct project asset cost',
    },
    {
      id: 4,
      category: 'drawings' as const,
      title: 'Owner Personal Draw — Monthly Living Stipend',
      amount: 1200,
      expenseDate: offsetIsoDate(-10),
      vendorOrRecipient: MASTER_NAME,
      projectId: null,
      projectRef: '',
      notes: 'Contract worker personal withdrawal',
    },
    {
      id: 5,
      category: 'drawings' as const,
      title: 'Owner Personal Draw — Home Internet & Studio Rent',
      amount: 350,
      expenseDate: offsetIsoDate(-3),
      vendorOrRecipient: MASTER_NAME,
      projectId: null,
      projectRef: '',
      notes: 'Personal owner drawing',
    },
  ];

  for (const e of expensesData) {
    batch.set(doc(db, 'expenses', String(e.id)), {
      ...e,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const smsData = [
    {
      id: 1,
      customerId: 1,
      recipientName: 'Dawit Bekele',
      phone: '+251911245890',
      category: 'payment_confirmation' as const,
      message:
        'Hello Dawit Bekele, Nexgrid Digital Solutions received ETB 1,800.00 for Architecture Portfolio Redesign. Balance: ETB 0.00. Thank you.',
      status: 'logged' as const,
      providerInfo: 'Cloud Firestore SMS Log',
      sentByName: MASTER_NAME,
      idempotencyKey: 'seed-sms-1',
    },
    {
      id: 2,
      customerId: 3,
      recipientName: 'Yonas Kebede',
      phone: '+251933819044',
      category: 'payment_reminder' as const,
      message:
        'Hello Yonas Kebede, reminder from Nexgrid Digital Solutions: ETB 1,000.00 due for Wholesale Export Catalog. Thank you.',
      status: 'logged' as const,
      providerInfo: 'Cloud Firestore SMS Log',
      sentByName: MASTER_NAME,
      idempotencyKey: 'seed-sms-2',
    },
    {
      id: 3,
      customerId: 1,
      recipientName: 'Dawit Bekele',
      phone: '+251911245890',
      category: 'expiry_reminder' as const,
      message:
        'Hello Dawit Bekele, your domain bekelearch.com expires in 5 days. Please arrange renewal (ETB 24.00) with Nexgrid Digital Solutions.',
      status: 'logged' as const,
      providerInfo: 'Cloud Firestore SMS Log',
      sentByName: MASTER_NAME,
      idempotencyKey: 'seed-sms-3',
    },
    {
      id: 4,
      customerId: 2,
      recipientName: 'Sara Tadesse',
      phone: '+251922674312',
      category: 'project_update' as const,
      message:
        'Hello Sara Tadesse, Nexgrid update on Clinic Appointment Web App: Booking calendar staging link is live for your review.',
      status: 'logged' as const,
      providerInfo: 'Cloud Firestore SMS Log',
      sentByName: MASTER_NAME,
      idempotencyKey: 'seed-sms-4',
    },
  ];

  for (const s of smsData) {
    batch.set(doc(db, 'smsLogs', String(s.id)), {
      ...s,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const docsData = [
    {
      id: 1,
      docType: 'invoice' as const,
      docNumber: `INV-${year}-001`,
      customerId: 1,
      projectId: 1,
      title: 'Architecture Portfolio Redesign',
      issueDate: offsetIsoDate(-25),
      dueOrValidDate: offsetIsoDate(-15),
      baseStatus: 'paid' as const,
      discountAmount: 0,
      taxRate: 0,
      paidAmount: 1800,
      notes: 'Settled in full via CBE Bank Transfer (CBE-90412).',
      items: [
        { id: 1, description: 'Custom responsive portfolio UI & CMS setup', quantity: 1, unitPrice: 1450 },
        { id: 2, description: 'Domain configuration & launch optimization', quantity: 1, unitPrice: 350 },
      ],
      publicToken: generatePublicDocumentToken(),
      respondedAt: '',
    },
    {
      id: 2,
      docType: 'invoice' as const,
      docNumber: `INV-${year}-002`,
      customerId: 2,
      projectId: 2,
      title: 'Clinic Appointment Web App',
      issueDate: offsetIsoDate(-10),
      dueOrValidDate: offsetIsoDate(10),
      baseStatus: 'sent' as const,
      discountAmount: 0,
      taxRate: 0,
      paidAmount: 1400,
      notes: '60% kickoff deposit received. Remaining 40% due on staging sign-off.',
      items: [
        { id: 1, description: 'Patient booking portal & calendar workflow', quantity: 1, unitPrice: 1900 },
        { id: 2, description: 'SMS appointment reminder integration', quantity: 1, unitPrice: 500 },
      ],
      publicToken: generatePublicDocumentToken(),
      respondedAt: '',
    },
    {
      id: 3,
      docType: 'invoice' as const,
      docNumber: `INV-${year}-003`,
      customerId: 3,
      projectId: 3,
      title: 'Wholesale Export Catalog',
      issueDate: offsetIsoDate(-22),
      dueOrValidDate: offsetIsoDate(-4),
      baseStatus: 'sent' as const,
      discountAmount: 0,
      taxRate: 0,
      paidAmount: 500,
      notes: 'Balance overdue after deployment. Follow up via phone or SMS.',
      items: [
        { id: 1, description: 'B2B export catalog storefront & product filter', quantity: 1, unitPrice: 1500 },
      ],
      publicToken: generatePublicDocumentToken(),
      respondedAt: '',
    },
    {
      id: 4,
      docType: 'quote' as const,
      docNumber: `QT-${year}-001`,
      customerId: 5,
      projectId: 5,
      title: 'Nova E-Commerce Storefront (Phase 2)',
      issueDate: offsetIsoDate(-2),
      dueOrValidDate: offsetIsoDate(14),
      baseStatus: 'sent' as const,
      discountAmount: 200,
      taxRate: 0,
      paidAmount: 0,
      notes: 'Includes local mobile checkout integration and 30 days post-launch support.',
      items: [
        { id: 1, description: 'Storefront UI & product catalog architecture', quantity: 1, unitPrice: 2200 },
        { id: 2, description: 'Cart, checkout & order notification workflow', quantity: 1, unitPrice: 1200 },
      ],
      publicToken: generatePublicDocumentToken(),
      respondedAt: '',
    },
    {
      id: 5,
      docType: 'quote' as const,
      docNumber: `QT-${year}-002`,
      customerId: 1,
      projectId: 6,
      title: 'Bekele 3D Client Portal',
      issueDate: offsetIsoDate(-1),
      dueOrValidDate: offsetIsoDate(21),
      baseStatus: 'sent' as const,
      discountAmount: 0,
      taxRate: 0,
      paidAmount: 0,
      notes: 'Proposal for Dawit Bekele second agency project (private blueprint & render review).',
      items: [
        { id: 1, description: 'Client blueprint gallery & annotation viewer', quantity: 1, unitPrice: 1150 },
        { id: 2, description: 'Milestone approval & automated SMS alert setup', quantity: 1, unitPrice: 500 },
      ],
      publicToken: generatePublicDocumentToken(),
      respondedAt: '',
    },
  ];

  for (const d of docsData) {
    batch.set(doc(db, 'documents', String(d.id)), {
      ...d,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    const cust = customerMap.get(d.customerId)!;
    batch.set(doc(db, 'publicDocuments', d.publicToken), {
      ...buildPublicDocumentFields(d, cust),
      respondedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const bankBalancesData = [
    {
      id: 1,
      accountName: 'CBE Agency Operating',
      bankName: 'Commercial Bank of Ethiopia',
      accountNumber: '100048291042',
      accountHolder: 'Nexgrid Digital Solutions',
      branchName: 'Bole Medhanialem Branch',
      swiftOrShortcode: 'CBETETAA',
      accountType: 'bank' as const,
      balance: 2128,
      asOfDate: offsetIsoDate(0),
      status: 'active' as const,
      notes: 'Primary bank settlement account for client wire transfers',
    },
    {
      id: 2,
      accountName: 'Awash Bank Operations',
      bankName: 'Awash Bank',
      accountNumber: '0132098412500',
      accountHolder: 'Nexgrid Digital Solutions',
      branchName: 'Kazanchis Branch',
      swiftOrShortcode: 'AWINETAA',
      accountType: 'bank' as const,
      balance: 600,
      asOfDate: offsetIsoDate(0),
      status: 'active' as const,
      notes: 'Secondary bank account for hosting & contractor settlements',
    },
    {
      id: 3,
      accountName: 'Telebirr Merchant Wallet',
      bankName: 'Ethio Telecom (Telebirr)',
      accountNumber: '+251911245890',
      accountHolder: 'Nexgrid Digital Solutions',
      branchName: 'Telebirr Merchant / SuperApp',
      swiftOrShortcode: '*127#',
      accountType: 'mobile_money' as const,
      balance: 800,
      asOfDate: offsetIsoDate(0),
      status: 'active' as const,
      notes: 'Mobile money deposits & instant client retainers',
    },
    {
      id: 4,
      accountName: 'CBE Birr Wallet',
      bankName: 'Commercial Bank of Ethiopia (CBE Birr)',
      accountNumber: '+251911245890',
      accountHolder: 'Amanueal Getahun',
      branchName: 'CBE Birr Digital Wallet',
      swiftOrShortcode: '*847#',
      accountType: 'mobile_money' as const,
      balance: 300,
      asOfDate: offsetIsoDate(0),
      status: 'active' as const,
      notes: 'Quick mobile wallet collections & domain renewals',
    },
  ];

  for (const bb of bankBalancesData) {
    batch.set(doc(db, 'bankBalances', String(bb.id)), {
      ...bb,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  const metaRef = doc(db, 'meta', 'config');
  if (metaExists) {
    batch.update(metaRef, {
      demoSeeded: true,
      updatedAt: serverTimestamp(),
    });
  } else {
    batch.set(metaRef, {
      demoSeeded: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'meta/config');
  }
}

export async function ensureInitialAgencyDataSeeded(
  role: 'master' | 'staff'
): Promise<void> {
  if (role !== 'master') return;
  const metaRef = doc(db, 'meta', 'config');
  let metaSnap;
  try {
    metaSnap = await withOfflineRetry(() => getDoc(metaRef));
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, 'meta/config');
  }

  if (metaSnap.exists()) {
    return;
  }

  try {
    const custSnap = await withOfflineRetry(() =>
      getDocs(collection(db, 'customers'))
    );
    if (custSnap.empty) {
      await seedDemoRecordsBatch(false);
    } else {
      await withOfflineRetry(() =>
        setDoc(metaRef, {
          demoSeeded: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
      );
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'meta/config');
  }
}

export async function fetchSnapshot(): Promise<AgencySnapshot> {
  try {
    const [
      customersSnap,
      projectsSnap,
      paymentsSnap,
      domainsSnap,
      expensesSnap,
      smsSnap,
      docsSnap,
      publicDocsSnap,
      bankBalancesSnap,
    ] = await withOfflineRetry(() =>
      Promise.all([
        getDocs(query(collection(db, 'customers'), orderBy('id', 'desc'))),
        getDocs(query(collection(db, 'projects'), orderBy('id', 'desc'))),
        getDocs(query(collection(db, 'payments'), orderBy('id', 'desc'))),
        getDocs(query(collection(db, 'domains'), orderBy('expiryDate', 'asc'))),
        getDocs(query(collection(db, 'expenses'), orderBy('expenseDate', 'desc'))),
        getDocs(query(collection(db, 'smsLogs'), orderBy('id', 'desc'))),
        getDocs(query(collection(db, 'documents'), orderBy('id', 'desc'))),
        getDocs(collection(db, 'publicDocuments')),
        getDocs(query(collection(db, 'bankBalances'), orderBy('id', 'desc'))),
      ])
    );

    const customers: Customer[] = customersSnap.docs.map((s) => {
      const d = s.data();
      return {
        id: Number(d.id),
        name: String(d.name || ''),
        phone: String(d.phone || ''),
        email: String(d.email || ''),
        address: String(d.address || ''),
        company: String(d.company || ''),
        notes: String(d.notes || ''),
        status: d.status === 'inactive' ? 'inactive' : 'active',
        createdAt: tsToIso(d.createdAt, new Date().toISOString()),
      };
    });

    const customerMap = new Map<number, Customer>();
    for (const c of customers) {
      customerMap.set(c.id, c);
    }

    const validStatuses: ProjectStatus[] = [
      'planning',
      'active',
      'on_hold',
      'completed',
      'cancelled',
    ];
    const projects: Project[] = projectsSnap.docs.map((s) => {
      const d = s.data();
      const cust = customerMap.get(Number(d.customerId));
      const rawStatus = String(d.status || 'active') as ProjectStatus;
      return {
        id: Number(d.id),
        customerId: Number(d.customerId),
        customerName: cust?.name || 'Customer',
        customerPhone: cust?.phone || '',
        name: String(d.name || ''),
        status: validStatuses.includes(rawStatus) ? rawStatus : 'active',
        budget: Number(d.budget) || 0,
        startDate: String(d.startDate || ''),
        deadlineDate: String(d.deadlineDate || ''),
        description: String(d.description || ''),
        createdAt: tsToIso(d.createdAt, new Date().toISOString()),
      };
    });

    const payments: Payment[] = paymentsSnap.docs.map((s) => {
      const d = s.data();
      const cust = customerMap.get(Number(d.customerId));
      const contractAmount = Number(d.contractAmount) || 0;
      const paidAmount = Number(d.paidAmount) || 0;
      const dueDate = String(d.dueDate || '');
      return {
        id: Number(d.id),
        customerId: Number(d.customerId),
        customerName: cust?.name || 'Customer',
        customerPhone: cust?.phone || '',
        projectId: normalizeOptionalProjectId(d.projectId),
        projectTitle: String(d.projectTitle || ''),
        contractAmount,
        paidAmount,
        dueDate,
        paidDate: String(d.paidDate || ''),
        method: String(d.method || ''),
        creditedAccountId: normalizeOptionalProjectId(d.creditedAccountId),
        creditedAccountLabel: String(d.creditedAccountLabel || ''),
        reference: String(d.reference || ''),
        notes: String(d.notes || ''),
        status: computePaymentStatus(contractAmount, paidAmount, dueDate),
        createdAt: tsToIso(d.createdAt, new Date().toISOString()),
      };
    });

    const domains: DomainRecord[] = domainsSnap.docs.map((s) => {
      const d = s.data();
      const cust = customerMap.get(Number(d.customerId));
      return {
        id: Number(d.id),
        customerId: Number(d.customerId),
        customerName: cust?.name || 'Customer',
        customerPhone: cust?.phone || '',
        projectId: normalizeOptionalProjectId(d.projectId),
        domainName: String(d.domainName || ''),
        registrar: String(d.registrar || ''),
        registrationDate: String(d.registrationDate || ''),
        expiryDate: String(d.expiryDate || ''),
        renewalFee: Number(d.renewalFee) || 0,
        autoRenew: Boolean(d.autoRenew),
        notes: String(d.notes || ''),
        createdAt: tsToIso(d.createdAt, new Date().toISOString()),
      };
    });

    const expenses: Expense[] = expensesSnap.docs
      .map((s) => {
        const d = s.data();
        return {
          id: Number(d.id),
          category: (d.category === 'drawings' ? 'drawings' : 'cogs') as ExpenseCategory,
          title: String(d.title || ''),
          amount: Number(d.amount) || 0,
          expenseDate: String(d.expenseDate || ''),
          vendorOrRecipient: String(d.vendorOrRecipient || ''),
          projectId: normalizeOptionalProjectId(d.projectId),
          projectRef: String(d.projectRef || ''),
          notes: String(d.notes || ''),
          createdAt: tsToIso(d.createdAt, new Date().toISOString()),
        };
      })
      .sort((a, b) => b.expenseDate.localeCompare(a.expenseDate) || b.id - a.id);

    const smsLogs: SmsLog[] = smsSnap.docs.map((s) => {
      const d = s.data();
      return {
        id: Number(d.id),
        customerId: d.customerId === null ? null : Number(d.customerId),
        recipientName: String(d.recipientName || ''),
        phone: String(d.phone || ''),
        category: d.category as SmsCategory,
        message: String(d.message || ''),
        status: (d.status === 'sent' || d.status === 'failed'
          ? d.status
          : 'logged') as 'sent' | 'logged' | 'failed',
        providerInfo: String(d.providerInfo || ''),
        sentByName: String(d.sentByName || ''),
        createdAt: tsToIso(d.createdAt, new Date().toISOString()),
      };
    });

    const publicDocStatusByToken = new Map<
      string,
      { baseStatus: 'accepted' | 'declined'; respondedAt: string }
    >();
    for (const pSnap of publicDocsSnap.docs) {
      const pd = pSnap.data();
      if (
        pd.docType === 'quote' &&
        (pd.baseStatus === 'accepted' || pd.baseStatus === 'declined')
      ) {
        publicDocStatusByToken.set(pSnap.id, {
          baseStatus: pd.baseStatus,
          respondedAt: tsToIso(pd.respondedAt, new Date().toISOString()),
        });
      }
    }

    const syncUpdates: Array<Promise<void>> = [];

    const documents: BillingDocument[] = docsSnap.docs.map((s) => {
      const d = s.data();
      const id = Number(d.id);
      const docType: DocumentType = d.docType === 'quote' ? 'quote' : 'invoice';
      const publicToken = String(d.publicToken || '');
      let baseStatus = (
        ['draft', 'sent', 'accepted', 'declined', 'paid'].includes(
          String(d.baseStatus)
        )
          ? d.baseStatus
          : 'sent'
      ) as BillingDocument['baseStatus'];
      let respondedAt = String(d.respondedAt || '');

      const publicUpdate = publicDocStatusByToken.get(publicToken);
      if (
        docType === 'quote' &&
        publicUpdate &&
        (baseStatus === 'draft' || baseStatus === 'sent')
      ) {
        baseStatus = publicUpdate.baseStatus;
        respondedAt = publicUpdate.respondedAt;
        syncUpdates.push(
          updateDoc(doc(db, 'documents', String(id)), {
            baseStatus,
            respondedAt: clip(respondedAt, 40),
            updatedAt: serverTimestamp(),
          }).catch(() => {})
        );
      }

      const items: DocumentLineItem[] = Array.isArray(d.items)
        ? d.items.map((it: Record<string, unknown>, idx: number) => ({
            id: typeof it.id === 'number' ? it.id : idx + 1,
            description: String(it.description || ''),
            quantity: Number(it.quantity) || 1,
            unitPrice: Number(it.unitPrice) || 0,
          }))
        : [];

      const discountAmount = Number(d.discountAmount) || 0;
      const taxRate = Number(d.taxRate) || 0;
      const paidAmount = docType === 'quote' ? 0 : Number(d.paidAmount) || 0;
      const dueOrValidDate = String(d.dueOrValidDate || '');
      const totals = calculateDocumentTotals(items, discountAmount, taxRate);
      const status =
        docType === 'quote'
          ? baseStatus === 'paid'
            ? 'accepted'
            : baseStatus
          : computeInvoiceStatus(
              baseStatus,
              totals.total,
              paidAmount,
              dueOrValidDate
            );

      const cust = customerMap.get(Number(d.customerId));

      return {
        id,
        docType,
        docNumber: String(d.docNumber || ''),
        customerId: Number(d.customerId),
        customerName: cust?.name || 'Customer',
        customerPhone: cust?.phone || '',
        customerEmail: cust?.email || '',
        customerAddress: cust?.address || '',
        customerCompany: cust?.company || '',
        projectId: normalizeOptionalProjectId(d.projectId),
        title: String(d.title || ''),
        issueDate: String(d.issueDate || ''),
        dueOrValidDate,
        status,
        baseStatus,
        discountAmount,
        taxRate,
        paidAmount,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.total,
        notes: String(d.notes || ''),
        items,
        publicToken,
        respondedAt,
        createdAt: tsToIso(d.createdAt, new Date().toISOString()),
      };
    });

    if (syncUpdates.length > 0) {
      await Promise.all(syncUpdates);
    }

    const validBankTypes: BankAccountType[] = ['bank', 'mobile_money', 'cash'];
    const bankBalances: BankBalance[] = bankBalancesSnap.docs
      .map((s) => {
        const d = s.data();
        const rawType = String(d.accountType || 'bank') as BankAccountType;
        return {
          id: Number(d.id),
          accountName: String(d.accountName || ''),
          bankName: String(d.bankName || ''),
          accountNumber: String(d.accountNumber || ''),
          accountHolder: String(d.accountHolder || ''),
          branchName: String(d.branchName || ''),
          swiftOrShortcode: String(d.swiftOrShortcode || ''),
          accountType: validBankTypes.includes(rawType) ? rawType : 'bank',
          balance: Math.max(0, Number(d.balance) || 0),
          asOfDate: String(d.asOfDate || ''),
          status: d.status === 'inactive' ? ('inactive' as const) : ('active' as const),
          notes: String(d.notes || ''),
          createdAt: tsToIso(d.createdAt, new Date().toISOString()),
          updatedAt: tsToIso(d.updatedAt, ''),
        };
      })
      .sort((a, b) => b.balance - a.balance || a.accountName.localeCompare(b.accountName));

    return {
      customers,
      projects,
      payments,
      domains,
      expenses,
      smsLogs,
      documents,
      bankBalances,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'snapshot');
  }
}

export async function createCustomer(data: {
  name: string;
  phone: string;
  email: string;
  address: string;
  company: string;
  notes: string;
  status: 'active' | 'inactive';
}): Promise<AgencySnapshot> {
  const err = validateCustomerInput(data);
  if (err) throw new Error(err);

  const id = generateNumericId();
  const path = `customers/${id}`;
  try {
    await setDoc(doc(db, 'customers', String(id)), {
      id,
      name: clip(data.name, 160),
      phone: clip(data.phone, 40),
      email: clip(data.email, 160),
      address: clip(data.address, 300),
      company: clip(data.company, 160),
      notes: clip(data.notes, 2000),
      status: data.status === 'inactive' ? 'inactive' : 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
  return fetchSnapshot();
}

export async function updateCustomer(
  id: number,
  data: {
    name: string;
    phone: string;
    email: string;
    address: string;
    company: string;
    notes: string;
    status: 'active' | 'inactive';
  }
): Promise<AgencySnapshot> {
  const err = validateCustomerInput(data);
  if (err) throw new Error(err);

  const path = `customers/${id}`;
  const cleanCustomer = {
    name: clip(data.name, 160),
    phone: clip(data.phone, 40),
    email: clip(data.email, 160),
    address: clip(data.address, 300),
    company: clip(data.company, 160),
    notes: clip(data.notes, 2000),
    status: (data.status === 'inactive' ? 'inactive' : 'active') as
      | 'active'
      | 'inactive',
  };

  try {
    await updateDoc(doc(db, 'customers', String(id)), {
      ...cleanCustomer,
      updatedAt: serverTimestamp(),
    });

    const docsSnap = await getDocs(collection(db, 'documents'));
    const batch = writeBatch(db);
    let hasPublicUpdates = false;
    for (const dSnap of docsSnap.docs) {
      const d = dSnap.data();
      if (Number(d.customerId) === id && typeof d.publicToken === 'string' && d.publicToken) {
        batch.update(doc(db, 'publicDocuments', d.publicToken), {
          customerName: cleanCustomer.name,
          customerCompany: cleanCustomer.company,
          customerPhone: cleanCustomer.phone,
          customerEmail: cleanCustomer.email,
          customerAddress: cleanCustomer.address,
          updatedAt: serverTimestamp(),
        });
        hasPublicUpdates = true;
      }
    }
    if (hasPublicUpdates) {
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return fetchSnapshot();
}

export async function deleteCustomer(id: number): Promise<AgencySnapshot> {
  const path = `customers/${id}`;
  try {
    const [projSnap, paySnap, domSnap, docSnap] = await Promise.all([
      getDocs(collection(db, 'projects')),
      getDocs(collection(db, 'payments')),
      getDocs(collection(db, 'domains')),
      getDocs(collection(db, 'documents')),
    ]);

    const batch = writeBatch(db);
    for (const pr of projSnap.docs) {
      if (Number(pr.data().customerId) === id) {
        batch.delete(pr.ref);
      }
    }
    for (const p of paySnap.docs) {
      if (Number(p.data().customerId) === id) {
        batch.delete(p.ref);
      }
    }
    for (const dm of domSnap.docs) {
      if (Number(dm.data().customerId) === id) {
        batch.delete(dm.ref);
      }
    }
    for (const dc of docSnap.docs) {
      const d = dc.data();
      if (Number(d.customerId) === id) {
        batch.delete(dc.ref);
        if (typeof d.publicToken === 'string' && d.publicToken) {
          batch.delete(doc(db, 'publicDocuments', d.publicToken));
        }
      }
    }
    batch.delete(doc(db, 'customers', String(id)));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  return fetchSnapshot();
}

export async function createProject(data: {
  customerId: number;
  name: string;
  status: ProjectStatus;
  budget: number;
  startDate: string;
  deadlineDate: string;
  description: string;
}): Promise<AgencySnapshot> {
  const err = validateProjectInput(data);
  if (err) throw new Error(err);

  const id = generateNumericId();
  const path = `projects/${id}`;
  const validStatuses: ProjectStatus[] = [
    'planning',
    'active',
    'on_hold',
    'completed',
    'cancelled',
  ];
  const safeStatus: ProjectStatus = validStatuses.includes(data.status)
    ? data.status
    : 'active';

  try {
    const custSnap = await getDoc(doc(db, 'customers', String(data.customerId)));
    if (!custSnap.exists()) {
      throw new Error('Selected customer does not exist.');
    }

    await setDoc(doc(db, 'projects', String(id)), {
      id,
      customerId: Number(data.customerId),
      name: clip(data.name, 200),
      status: safeStatus,
      budget: Math.max(0, Number(data.budget) || 0),
      startDate: clip(data.startDate, 20),
      deadlineDate: clip(data.deadlineDate, 20),
      description: clip(data.description, 2000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Selected customer does not exist.') {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
  return fetchSnapshot();
}

export async function updateProject(
  id: number,
  data: {
    customerId: number;
    name: string;
    status: ProjectStatus;
    budget: number;
    startDate: string;
    deadlineDate: string;
    description: string;
  }
): Promise<AgencySnapshot> {
  const err = validateProjectInput(data);
  if (err) throw new Error(err);

  const path = `projects/${id}`;
  const validStatuses: ProjectStatus[] = [
    'planning',
    'active',
    'on_hold',
    'completed',
    'cancelled',
  ];
  const safeStatus: ProjectStatus = validStatuses.includes(data.status)
    ? data.status
    : 'active';

  try {
    const custSnap = await getDoc(doc(db, 'customers', String(data.customerId)));
    if (!custSnap.exists()) {
      throw new Error('Selected customer does not exist.');
    }

    await updateDoc(doc(db, 'projects', String(id)), {
      customerId: Number(data.customerId),
      name: clip(data.name, 200),
      status: safeStatus,
      budget: Math.max(0, Number(data.budget) || 0),
      startDate: clip(data.startDate, 20),
      deadlineDate: clip(data.deadlineDate, 20),
      description: clip(data.description, 2000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Selected customer does not exist.') {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return fetchSnapshot();
}

export async function deleteProject(id: number): Promise<AgencySnapshot> {
  const path = `projects/${id}`;
  try {
    const [paySnap, domSnap, expSnap, docSnap] = await Promise.all([
      getDocs(collection(db, 'payments')),
      getDocs(collection(db, 'domains')),
      getDocs(collection(db, 'expenses')),
      getDocs(collection(db, 'documents')),
    ]);

    const batch = writeBatch(db);
    for (const s of [...paySnap.docs, ...domSnap.docs, ...expSnap.docs, ...docSnap.docs]) {
      if (Number(s.data().projectId) === id) {
        batch.update(s.ref, {
          projectId: null,
          updatedAt: serverTimestamp(),
        });
      }
    }
    batch.delete(doc(db, 'projects', String(id)));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  return fetchSnapshot();
}

export async function createPayment(data: {
  customerId: number;
  projectId?: number | null;
  projectTitle: string;
  contractAmount: number;
  paidAmount: number;
  dueDate: string;
  paidDate: string;
  method: string;
  creditedAccountId?: number | null;
  creditedAccountLabel?: string;
  reference: string;
  notes: string;
  creditBankBalanceId?: number | null;
}): Promise<AgencySnapshot> {
  const err = validatePaymentInput(data);
  if (err) throw new Error(err);

  const id = generateNumericId();
  const path = `payments/${id}`;
  const paidAmt = Math.max(0, Number(data.paidAmount) || 0);
  const bankId =
    data.creditBankBalanceId &&
    Number.isFinite(Number(data.creditBankBalanceId)) &&
    Number(data.creditBankBalanceId) > 0 &&
    paidAmt > 0
      ? Number(data.creditBankBalanceId)
      : null;

  try {
    const [custSnap, bankSnap] = await Promise.all([
      getDoc(doc(db, 'customers', String(data.customerId))),
      bankId ? getDoc(doc(db, 'bankBalances', String(bankId))) : Promise.resolve(null),
    ]);
    if (!custSnap.exists()) {
      throw new Error('Selected customer does not exist.');
    }
    if (bankId && (!bankSnap || !bankSnap.exists())) {
      throw new Error('Selected banking account was not found.');
    }

    const effectiveDate = clip(
      data.paidDate && data.paidDate.trim().length >= 4
        ? data.paidDate
        : new Date().toISOString().slice(0, 10),
      20
    );

    const recordedAccountId =
      normalizeOptionalProjectId(data.creditedAccountId) ?? bankId;
    let recordedAccountLabel = clip(data.creditedAccountLabel, 200);
    if (!recordedAccountLabel && bankSnap && bankSnap.exists()) {
      const bd = bankSnap.data();
      recordedAccountLabel = clip(
        formatBankDepositLabel({
          id: Number(bd.id),
          accountName: String(bd.accountName || ''),
          bankName: String(bd.bankName || ''),
          accountNumber: String(bd.accountNumber || ''),
          accountType: (bd.accountType || 'bank') as BankAccountType,
          balance: Number(bd.balance) || 0,
          asOfDate: String(bd.asOfDate || ''),
          notes: String(bd.notes || ''),
          createdAt: '',
        }),
        200
      );
    }

    const batch = writeBatch(db);
    batch.set(doc(db, 'payments', String(id)), {
      id,
      customerId: Number(data.customerId),
      projectId: normalizeOptionalProjectId(data.projectId),
      projectTitle: clip(data.projectTitle, 200),
      contractAmount: Number(data.contractAmount),
      paidAmount: paidAmt,
      dueDate: clip(data.dueDate, 20),
      paidDate: clip(data.paidDate, 20),
      method: clip(data.method || 'Cash', 180),
      creditedAccountId: recordedAccountId,
      creditedAccountLabel: recordedAccountLabel,
      reference: clip(data.reference, 120),
      notes: clip(data.notes, 2000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (bankId && bankSnap && bankSnap.exists()) {
      const currentBalance = Number(bankSnap.data().balance) || 0;
      batch.update(doc(db, 'bankBalances', String(bankId)), {
        balance: computeUpdatedBankBalance(currentBalance, paidAmt),
        asOfDate: effectiveDate,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'Selected customer does not exist.' ||
        error.message === 'Selected banking account was not found.')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
  return fetchSnapshot();
}

export async function updatePayment(
  id: number,
  data: {
    customerId: number;
    projectId?: number | null;
    projectTitle: string;
    contractAmount: number;
    paidAmount: number;
    dueDate: string;
    paidDate: string;
    method: string;
    creditedAccountId?: number | null;
    creditedAccountLabel?: string;
    reference: string;
    notes: string;
    creditBankBalanceId?: number | null;
    bankBalanceDelta?: number;
  }
): Promise<AgencySnapshot> {
  const err = validatePaymentInput(data);
  if (err) throw new Error(err);

  const path = `payments/${id}`;
  const bankId =
    data.creditBankBalanceId &&
    Number.isFinite(Number(data.creditBankBalanceId)) &&
    Number(data.creditBankBalanceId) > 0
      ? Number(data.creditBankBalanceId)
      : null;
  const delta = Number(data.bankBalanceDelta) || 0;
  const shouldAdjustBalance = Boolean(bankId && Number.isFinite(delta) && Math.abs(delta) >= 0.01);

  try {
    const bankSnap = shouldAdjustBalance && bankId
      ? await getDoc(doc(db, 'bankBalances', String(bankId)))
      : null;

    if (shouldAdjustBalance && (!bankSnap || !bankSnap.exists())) {
      throw new Error('Selected banking account was not found.');
    }

    const effectiveDate = clip(
      data.paidDate && data.paidDate.trim().length >= 4
        ? data.paidDate
        : new Date().toISOString().slice(0, 10),
      20
    );

    const batch = writeBatch(db);
    batch.update(doc(db, 'payments', String(id)), {
      customerId: Number(data.customerId),
      projectId: normalizeOptionalProjectId(data.projectId),
      projectTitle: clip(data.projectTitle, 200),
      contractAmount: Number(data.contractAmount),
      paidAmount: Math.max(0, Number(data.paidAmount) || 0),
      dueDate: clip(data.dueDate, 20),
      paidDate: clip(data.paidDate, 20),
      method: clip(data.method || 'Cash', 180),
      creditedAccountId: normalizeOptionalProjectId(data.creditedAccountId),
      creditedAccountLabel: clip(data.creditedAccountLabel, 200),
      reference: clip(data.reference, 120),
      notes: clip(data.notes, 2000),
      updatedAt: serverTimestamp(),
    });

    if (shouldAdjustBalance && bankId && bankSnap && bankSnap.exists()) {
      const currentBalance = Number(bankSnap.data().balance) || 0;
      batch.update(doc(db, 'bankBalances', String(bankId)), {
        balance: computeUpdatedBankBalance(currentBalance, delta),
        asOfDate: effectiveDate,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'Selected banking account was not found.'
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return fetchSnapshot();
}

export async function deletePayment(id: number): Promise<AgencySnapshot> {
  const path = `payments/${id}`;
  try {
    await deleteDoc(doc(db, 'payments', String(id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  return fetchSnapshot();
}

export async function createDomain(data: {
  customerId: number;
  projectId?: number | null;
  domainName: string;
  registrar: string;
  registrationDate: string;
  expiryDate: string;
  renewalFee: number;
  autoRenew: boolean;
  notes: string;
}): Promise<AgencySnapshot> {
  const err = validateDomainInput(data);
  if (err) throw new Error(err);

  const id = generateNumericId();
  const path = `domains/${id}`;
  try {
    const custSnap = await getDoc(doc(db, 'customers', String(data.customerId)));
    if (!custSnap.exists()) {
      throw new Error('Selected customer does not exist.');
    }

    await setDoc(doc(db, 'domains', String(id)), {
      id,
      customerId: Number(data.customerId),
      projectId: normalizeOptionalProjectId(data.projectId),
      domainName: clip(data.domainName.toLowerCase(), 255),
      registrar: clip(data.registrar || 'Namecheap', 120),
      registrationDate: clip(data.registrationDate, 20),
      expiryDate: clip(data.expiryDate, 20),
      renewalFee: Math.max(0, Number(data.renewalFee) || 0),
      autoRenew: Boolean(data.autoRenew),
      notes: clip(data.notes, 2000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (error instanceof Error && error.message === 'Selected customer does not exist.') {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
  return fetchSnapshot();
}

export async function updateDomain(
  id: number,
  data: {
    customerId: number;
    projectId?: number | null;
    domainName: string;
    registrar: string;
    registrationDate: string;
    expiryDate: string;
    renewalFee: number;
    autoRenew: boolean;
    notes: string;
  }
): Promise<AgencySnapshot> {
  const err = validateDomainInput(data);
  if (err) throw new Error(err);

  const path = `domains/${id}`;
  try {
    await updateDoc(doc(db, 'domains', String(id)), {
      customerId: Number(data.customerId),
      projectId: normalizeOptionalProjectId(data.projectId),
      domainName: clip(data.domainName.toLowerCase(), 255),
      registrar: clip(data.registrar || 'Namecheap', 120),
      registrationDate: clip(data.registrationDate, 20),
      expiryDate: clip(data.expiryDate, 20),
      renewalFee: Math.max(0, Number(data.renewalFee) || 0),
      autoRenew: Boolean(data.autoRenew),
      notes: clip(data.notes, 2000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return fetchSnapshot();
}

export async function renewDomain(
  id: number,
  recordAsCogs: boolean
): Promise<AgencySnapshot> {
  const path = `domains/${id}`;
  try {
    const domSnap = await getDoc(doc(db, 'domains', String(id)));
    if (!domSnap.exists()) {
      throw new Error('Domain record not found.');
    }
    const row = domSnap.data();
    const nextExpiry = addOneYearToIsoDate(String(row.expiryDate || ''));
    const renewalFee = Math.max(0, Number(row.renewalFee) || 0);

    const batch = writeBatch(db);
    batch.update(doc(db, 'domains', String(id)), {
      expiryDate: clip(nextExpiry, 20),
      updatedAt: serverTimestamp(),
    });

    if (recordAsCogs && renewalFee > 0) {
      const expId = generateNumericId() + 1;
      batch.set(doc(db, 'expenses', String(expId)), {
        id: expId,
        category: 'cogs',
        title: clip(`Domain Renewal: ${row.domainName}`, 200),
        amount: renewalFee,
        expenseDate: new Date().toISOString().slice(0, 10),
        vendorOrRecipient: clip(String(row.registrar || ''), 160),
        projectId: normalizeOptionalProjectId(row.projectId),
        projectRef: clip(String(row.domainName || ''), 200),
        notes: clip(`Renewed through ${nextExpiry}`, 2000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    if (error instanceof Error && error.message === 'Domain record not found.') {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return fetchSnapshot();
}

export async function deleteDomain(id: number): Promise<AgencySnapshot> {
  const path = `domains/${id}`;
  try {
    await deleteDoc(doc(db, 'domains', String(id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  return fetchSnapshot();
}

export async function createExpense(data: {
  category: ExpenseCategory;
  title: string;
  amount: number;
  expenseDate: string;
  vendorOrRecipient: string;
  projectId?: number | null;
  projectRef: string;
  notes: string;
}): Promise<AgencySnapshot> {
  const err = validateExpenseInput(data);
  if (err) throw new Error(err);

  const id = generateNumericId();
  const path = `expenses/${id}`;
  try {
    await setDoc(doc(db, 'expenses', String(id)), {
      id,
      category: data.category === 'drawings' ? 'drawings' : 'cogs',
      title: clip(data.title, 200),
      amount: Number(data.amount),
      expenseDate: clip(data.expenseDate, 20),
      vendorOrRecipient: clip(data.vendorOrRecipient, 160),
      projectId: normalizeOptionalProjectId(data.projectId),
      projectRef: clip(data.projectRef, 200),
      notes: clip(data.notes, 2000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
  return fetchSnapshot();
}

export async function updateExpense(
  id: number,
  data: {
    category: ExpenseCategory;
    title: string;
    amount: number;
    expenseDate: string;
    vendorOrRecipient: string;
    projectId?: number | null;
    projectRef: string;
    notes: string;
  }
): Promise<AgencySnapshot> {
  const err = validateExpenseInput(data);
  if (err) throw new Error(err);

  const path = `expenses/${id}`;
  try {
    await updateDoc(doc(db, 'expenses', String(id)), {
      category: data.category === 'drawings' ? 'drawings' : 'cogs',
      title: clip(data.title, 200),
      amount: Number(data.amount),
      expenseDate: clip(data.expenseDate, 20),
      vendorOrRecipient: clip(data.vendorOrRecipient, 160),
      projectId: normalizeOptionalProjectId(data.projectId),
      projectRef: clip(data.projectRef, 200),
      notes: clip(data.notes, 2000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return fetchSnapshot();
}

export async function deleteExpense(id: number): Promise<AgencySnapshot> {
  const path = `expenses/${id}`;
  try {
    await deleteDoc(doc(db, 'expenses', String(id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  return fetchSnapshot();
}

export async function createBankBalance(data: {
  accountName: string;
  bankName: string;
  accountNumber: string;
  accountHolder?: string;
  branchName?: string;
  swiftOrShortcode?: string;
  accountType: BankAccountType;
  balance: number;
  asOfDate: string;
  status?: 'active' | 'inactive';
  notes: string;
}): Promise<AgencySnapshot> {
  const err = validateBankBalanceInput(data);
  if (err) throw new Error(err);

  const id = generateNumericId();
  const path = `bankBalances/${id}`;
  const validTypes: BankAccountType[] = ['bank', 'mobile_money', 'cash'];
  const safeType: BankAccountType = validTypes.includes(data.accountType)
    ? data.accountType
    : 'bank';
  const safeStatus = data.status === 'inactive' ? 'inactive' : 'active';

  try {
    await setDoc(doc(db, 'bankBalances', String(id)), {
      id,
      accountName: clip(data.accountName, 160),
      bankName: clip(data.bankName, 160),
      accountNumber: clip(data.accountNumber, 80),
      accountHolder: clip(data.accountHolder || '', 160),
      branchName: clip(data.branchName || '', 160),
      swiftOrShortcode: clip(data.swiftOrShortcode || '', 60),
      accountType: safeType,
      balance: Math.max(0, Number(data.balance) || 0),
      asOfDate: clip(data.asOfDate, 20),
      status: safeStatus,
      notes: clip(data.notes, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
  return fetchSnapshot();
}

export async function updateBankBalance(
  id: number,
  data: {
    accountName: string;
    bankName: string;
    accountNumber: string;
    accountHolder?: string;
    branchName?: string;
    swiftOrShortcode?: string;
    accountType: BankAccountType;
    balance: number;
    asOfDate: string;
    status?: 'active' | 'inactive';
    notes: string;
  }
): Promise<AgencySnapshot> {
  const err = validateBankBalanceInput(data);
  if (err) throw new Error(err);

  const path = `bankBalances/${id}`;
  const validTypes: BankAccountType[] = ['bank', 'mobile_money', 'cash'];
  const safeType: BankAccountType = validTypes.includes(data.accountType)
    ? data.accountType
    : 'bank';
  const safeStatus = data.status === 'inactive' ? 'inactive' : 'active';

  try {
    await updateDoc(doc(db, 'bankBalances', String(id)), {
      accountName: clip(data.accountName, 160),
      bankName: clip(data.bankName, 160),
      accountNumber: clip(data.accountNumber, 80),
      accountHolder: clip(data.accountHolder || '', 160),
      branchName: clip(data.branchName || '', 160),
      swiftOrShortcode: clip(data.swiftOrShortcode || '', 60),
      accountType: safeType,
      balance: Math.max(0, Number(data.balance) || 0),
      asOfDate: clip(data.asOfDate, 20),
      status: safeStatus,
      notes: clip(data.notes, 500),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return fetchSnapshot();
}

export async function deleteBankBalance(id: number): Promise<AgencySnapshot> {
  const path = `bankBalances/${id}`;
  try {
    await deleteDoc(doc(db, 'bankBalances', String(id)));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  return fetchSnapshot();
}

export interface SmsDeliveryConfig {
  configured: boolean;
  relayUrl: string;
  providerLabel: string;
}

async function callSmsRelay(
  relayUrl: string,
  payload: Record<string, unknown>
): Promise<Record<string, unknown>> {
  if (!isValidSmsRelayUrl(relayUrl)) {
    throw new Error(
      'SMS delivery relay URL must be a valid Google Apps Script Web App URL ending in /exec.'
    );
  }
  let response: Response;
  try {
    response = await fetch(relayUrl, {
      method: 'POST',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error(
      'Could not reach your SMS Google Apps Script URL (CORS or access setting). Ensure Code.gs is saved and deployed with "Who has access: Anyone".'
    );
  }
  if (!response.ok) {
    throw new Error(
      `SMS relay returned HTTP ${response.status}. Check your Apps Script deployment in Settings.`
    );
  }
  const data = (await response.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!data || data.ok !== true) {
    throw new Error(
      typeof data?.error === 'string' && data.error
        ? data.error
        : 'SMS relay rejected the request.'
    );
  }
  return data;
}

let cachedSmsConfig: SmsDeliveryConfig | null = null;

export function prewarmSmsRelay(relayUrl: string): void {
  const cleanUrl = clip(relayUrl, 500);
  if (!isValidSmsRelayUrl(cleanUrl)) return;
  void fetch(`${cleanUrl}?action=ping`, {
    method: 'GET',
    mode: 'cors',
    credentials: 'omit',
    redirect: 'follow',
  }).catch(() => {});
}

export async function fetchSmsDeliveryConfig(): Promise<SmsDeliveryConfig> {
  const defaultProvider = SMS_PROVIDER_OPTIONS[0];
  try {
    const snap = await getDoc(doc(db, 'meta', 'smsConfig'));
    if (snap.exists()) {
      const data = snap.data();
      const relayUrl = clip(String(data.relayUrl || ''), 500);
      const providerLabel =
        clip(String(data.providerLabel || ''), 80) || defaultProvider;
      const enabled = Boolean(data.enabled) && isValidSmsRelayUrl(relayUrl);
      const cfg = {
        configured: enabled,
        relayUrl,
        providerLabel,
      };
      cachedSmsConfig = cfg;
      return cfg;
    }
  } catch {
    // Config doc not created yet or offline
  }
  const fallback = {
    configured: false,
    relayUrl: '',
    providerLabel: defaultProvider,
  };
  cachedSmsConfig = fallback;
  return fallback;
}

export async function saveSmsDeliveryConfig(
  relayUrl: string,
  providerLabel: string,
  enabled: boolean
): Promise<SmsDeliveryConfig> {
  const cleanUrl = clip(relayUrl, 500);
  const cleanLabel =
    clip(providerLabel, 80) || SMS_PROVIDER_OPTIONS[0];
  if (cleanUrl && !isValidSmsRelayUrl(cleanUrl)) {
    throw new Error(
      'Enter a valid Google Apps Script Web App URL ending in /exec (https://script.google.com/macros/s/.../exec).'
    );
  }
  const effectiveEnabled = Boolean(enabled && cleanUrl);

  const smsRef = doc(db, 'meta', 'smsConfig');
  const path = 'meta/smsConfig';
  try {
    const existing = await getDoc(smsRef);
    if (existing.exists()) {
      await updateDoc(smsRef, {
        enabled: effectiveEnabled,
        relayUrl: cleanUrl,
        providerLabel: cleanLabel,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(smsRef, {
        enabled: effectiveEnabled,
        relayUrl: cleanUrl,
        providerLabel: cleanLabel,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  const saved = {
    configured: effectiveEnabled,
    relayUrl: cleanUrl,
    providerLabel: cleanLabel,
  };
  cachedSmsConfig = saved;
  return saved;
}

export async function testSmsDeliveryRelay(
  relayUrl: string
): Promise<{ provider: string; configured: boolean }> {
  const cleanUrl = clip(relayUrl, 500);
  if (!isValidSmsRelayUrl(cleanUrl)) {
    throw new Error(
      'Enter a valid Google Apps Script Web App URL ending in /exec.'
    );
  }
  try {
    const getRes = await fetch(`${cleanUrl}?action=ping`, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      redirect: 'follow',
    });
    if (getRes.ok) {
      const getData = (await getRes.json().catch(() => null)) as Record<
        string,
        unknown
      > | null;
      if (getData && getData.ok === true) {
        return {
          provider: String(getData.provider || 'SMS Relay'),
          configured: Boolean(getData.configured),
        };
      }
    }
  } catch {
    // Fall back to POST ping
  }

  const res = await callSmsRelay(cleanUrl, { action: 'ping' });
  return {
    provider: String(res.provider || 'SMS Relay'),
    configured: Boolean(res.configured),
  };
}

export async function sendTestSmsViaRelay(
  relayUrl: string,
  phone: string
): Promise<{ provider: string }> {
  const cleanUrl = clip(relayUrl, 500);
  const cleanPhone = clip(phone, 40);
  if (!cleanPhone) {
    throw new Error('Enter a phone number (e.g. +2519...) to send a test SMS.');
  }
  const msisdn = normalizeSmsMsisdn(cleanPhone) || cleanPhone;
  const res = await callSmsRelay(cleanUrl, {
    action: 'send_sms',
    phone: cleanPhone,
    msisdn,
    recipientName: 'Admin Test',
    category: 'update_inform',
    message: 'Nexgrid Admin System test SMS: your live SMS relay is working.',
  });
  return {
    provider: String(res.provider || 'SMS Relay'),
  };
}

export async function sendSms(data: {
  customerId: number | null;
  recipientName: string;
  phone: string;
  category: SmsCategory;
  message: string;
  idempotencyKey?: string;
  deliveryMode?: 'auto' | 'device_handoff' | 'log_only';
  currentSnapshot?: AgencySnapshot;
}): Promise<AgencySnapshot> {
  const phone = clip(data.phone, 40);
  const message = clip(data.message, 1600);
  const recipientName = clip(data.recipientName || 'Client', 160) || 'Client';
  const idempotencyKey = clip(data.idempotencyKey || '', 128);
  const deliveryMode = data.deliveryMode || 'auto';

  if (!phone) throw new Error('Recipient phone number is required.');
  if (!VALID_SMS_CATEGORIES.includes(data.category)) {
    throw new Error('Invalid SMS template category.');
  }
  if (!message) throw new Error('SMS message text cannot be empty.');

  const msisdn = normalizeSmsMsisdn(phone) || phone;
  const id = generateNumericId();
  const path = `smsLogs/${id}`;
  const actorName = clip(getCurrentActorName(), 160);
  let status: 'sent' | 'logged' | 'failed' = 'logged';
  let providerInfo = 'Manual Audit Log Only (Not Sent)';

  try {
    const [existingLogs, smsConfig] = await Promise.all([
      getDocs(query(collection(db, 'smsLogs'), orderBy('id', 'desc'), limit(5))),
      deliveryMode === 'auto'
        ? cachedSmsConfig
          ? Promise.resolve(cachedSmsConfig)
          : fetchSmsDeliveryConfig()
        : Promise.resolve(null),
    ]);

    const nowMs = Date.now();
    for (const s of existingLogs.docs) {
      const row = s.data();
      if (idempotencyKey && row.idempotencyKey === idempotencyKey) {
        return data.currentSnapshot ?? fetchSnapshot();
      }
      const createdIso = tsToIso(row.createdAt, '');
      const ageMs = createdIso ? nowMs - new Date(createdIso).getTime() : Infinity;
      const rowMsisdn = normalizeSmsMsisdn(String(row.phone || '')) || String(row.phone || '');
      if (
        ageMs >= 0 &&
        ageMs <= 30000 &&
        row.message === message &&
        rowMsisdn === msisdn &&
        (row.status === 'sent' || row.status === 'logged')
      ) {
        throw new Error(
          'Duplicate SMS prevented: this exact message was already recorded for this number within the last 30 seconds.'
        );
      }
    }

    if (deliveryMode === 'device_handoff') {
      status = 'logged';
      providerInfo = 'Device SMS App Handoff (Manual)';
    } else if (deliveryMode === 'auto') {
      if (smsConfig?.configured && smsConfig.relayUrl) {
        try {
          const relayRes = await callSmsRelay(smsConfig.relayUrl, {
            action: 'send_sms',
            phone,
            msisdn,
            recipientName,
            category: data.category,
            message,
            idempotencyKey,
          });
          status = 'sent';
          providerInfo = clip(
            String(relayRes.provider || smsConfig.providerLabel || 'Live SMS Relay'),
            200
          );
        } catch (relayErr) {
          status = 'failed';
          providerInfo = clip(
            relayErr instanceof Error ? relayErr.message : 'SMS gateway error',
            200
          );
        }
      } else {
        status = 'logged';
        providerInfo = 'Manual Audit Log Only (No Gateway Connected)';
      }
    }

    await setDoc(doc(db, 'smsLogs', String(id)), {
      id,
      customerId:
        data.customerId && Number(data.customerId) > 0
          ? Number(data.customerId)
          : null,
      recipientName,
      phone,
      category: data.category,
      message,
      status,
      providerInfo,
      sentByName: actorName,
      idempotencyKey,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.startsWith('Duplicate SMS prevented')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  if (data.currentSnapshot) {
    const newLog: SmsLog = {
      id,
      customerId:
        data.customerId && Number(data.customerId) > 0
          ? Number(data.customerId)
          : null,
      recipientName,
      phone,
      category: data.category,
      message,
      status,
      providerInfo,
      sentByName: actorName,
      createdAt: new Date().toISOString(),
    };
    return {
      ...data.currentSnapshot,
      smsLogs: [newLog, ...data.currentSnapshot.smsLogs],
    };
  }
  return fetchSnapshot();
}

export async function fetchUsers(): Promise<{ users: AppUser[] }> {
  const masterRows: AppUser[] = [
    {
      id: 1,
      name: MASTER_NAME,
      email: PRIMARY_MASTER_EMAIL,
      role: 'master',
      title: 'Master Admin',
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    },
  ];

  const currentEmail = auth.currentUser?.email?.trim().toLowerCase() || '';
  if (
    currentEmail &&
    MASTER_EMAILS.includes(currentEmail) &&
    currentEmail !== PRIMARY_MASTER_EMAIL
  ) {
    masterRows.push({
      id: 2,
      name: auth.currentUser?.displayName?.trim() || MASTER_NAME,
      email: currentEmail,
      role: 'master',
      title: 'Master Admin',
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
  }

  try {
    const snap = await getDocs(query(collection(db, 'teamUsers'), orderBy('id', 'asc')));
    const staffRows: AppUser[] = snap.docs.map((s) => {
      const d = s.data();
      return {
        id: Number(d.id),
        name: String(d.name || ''),
        email: String(d.email || ''),
        role: d.role === 'master' ? 'master' : 'staff',
        title: String(d.title || 'Contract Developer'),
        isActive: Boolean(d.isActive),
        createdAt: tsToIso(d.createdAt, new Date().toISOString()),
      };
    });
    return { users: [...masterRows, ...staffRows] };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'teamUsers');
  }
}

export async function createUser(data: {
  name: string;
  email: string;
  title: string;
  password: string;
}): Promise<{ user: AppUser; note?: string }> {
  const name = clip(data.name, 120);
  const email = clip(data.email.toLowerCase(), 160);
  const title = clip(data.title || 'Contract Developer', 120) || 'Contract Developer';

  if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error('Valid name and email address are required.');
  }
  if (!data.password || data.password.length < 8) {
    throw new Error('Assigned password must be at least 8 characters.');
  }
  if (MASTER_EMAILS.includes(email)) {
    throw new Error('That email is already configured as a Master User.');
  }

  const key = emailToDocId(email);
  const path = `teamUsers/${key}`;
  const id = generateNumericId();

  try {
    const existing = await getDoc(doc(db, 'teamUsers', key));
    if (existing.exists()) {
      throw new Error('A team user with that email address already exists.');
    }

    await setDoc(doc(db, 'teamUsers', key), {
      id,
      name,
      email,
      role: 'staff',
      title,
      isActive: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    if (
      error instanceof Error &&
      error.message === 'A team user with that email address already exists.'
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  let note: string | undefined =
    `Verification email sent to ${email}. They must click the verification link before signing in.`;
  const secondaryApp = initializeApp(
    firebaseConfig,
    `nexgrid-provision-${Date.now()}`
  );
  try {
    const secondaryAuth = getAuth(secondaryApp);
    const cred = await createUserWithEmailAndPassword(
      secondaryAuth,
      email,
      data.password
    );
    await updateProfile(cred.user, { displayName: name }).catch(() => {});
    await sendEmailVerification(cred.user).catch(() => {});
    await signOut(secondaryAuth).catch(() => {});
  } catch (authErr) {
    const code =
      typeof authErr === 'object' && authErr !== null && 'code' in authErr
        ? String((authErr as { code?: unknown }).code || '')
        : '';
    if (code === 'auth/email-already-in-use') {
      note = `${email} is now authorized in Team Users and already has a login account (use Reset Password Email if they forgot it).`;
    } else if (code === 'auth/operation-not-allowed') {
      note = `${email} was added to Team Users, but Email/Password sign-in is not yet enabled in Firebase Console -> Authentication -> Sign-in method.`;
    } else {
      note = `${email} was added to Team Users. They can activate their password from the sign-in screen.`;
    }
  } finally {
    await deleteApp(secondaryApp).catch(() => {});
  }

  return {
    user: {
      id,
      name,
      email,
      role: 'staff',
      title,
      isActive: true,
      createdAt: new Date().toISOString(),
    },
    note,
  };
}

export async function sendStaffPasswordReset(email: string): Promise<void> {
  await sendPasswordReset(email);
}

export async function updateUser(
  user: AppUser,
  data: { isActive?: boolean; title?: string }
): Promise<void> {
  if (user.role === 'master') {
    throw new Error('Master User permissions cannot be downgraded.');
  }

  const key = emailToDocId(user.email);
  const path = `teamUsers/${key}`;
  const patch: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (typeof data.isActive === 'boolean') {
    patch.isActive = data.isActive;
  }
  if (typeof data.title === 'string' && data.title.trim()) {
    patch.title = clip(data.title, 120);
  }

  try {
    await updateDoc(doc(db, 'teamUsers', key), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteUser(user: AppUser): Promise<void> {
  if (user.role === 'master') {
    throw new Error('Master User cannot be deleted.');
  }
  const key = emailToDocId(user.email);
  const path = `teamUsers/${key}`;
  try {
    await deleteDoc(doc(db, 'teamUsers', key));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function resetAgencyData(
  mode: 'clear_all' | 'restore_demo',
  confirmationText: string
): Promise<AgencySnapshot> {
  if (confirmationText.trim() !== 'RESET') {
    throw new Error('Type RESET to confirm this action.');
  }

  try {
    const collectionsToClear = [
      'documents',
      'publicDocuments',
      'smsLogs',
      'bankBalances',
      'expenses',
      'domains',
      'payments',
      'projects',
      'customers',
    ];
    const [snaps, metaSnap] = await Promise.all([
      Promise.all(
        collectionsToClear.map((colName) => getDocs(collection(db, colName)))
      ),
      getDoc(doc(db, 'meta', 'config')),
    ]);

    const allRefs = snaps.flatMap((s) => s.docs.map((d) => d.ref));
    for (let i = 0; i < allRefs.length; i += 400) {
      const batch = writeBatch(db);
      for (const ref of allRefs.slice(i, i + 400)) {
        batch.delete(ref);
      }
      await batch.commit();
    }

    const metaExists = metaSnap.exists();
    if (mode === 'restore_demo') {
      await seedDemoRecordsBatch(metaExists);
    } else if (metaExists) {
      await updateDoc(doc(db, 'meta', 'config'), {
        demoSeeded: true,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(doc(db, 'meta', 'config'), {
        demoSeeded: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'meta/config');
  }

  return fetchSnapshot();
}

export interface DocumentPayload {
  docType: DocumentType;
  docNumber: string;
  customerId: number;
  projectId?: number | null;
  title: string;
  issueDate: string;
  dueOrValidDate: string;
  baseStatus: 'draft' | 'sent' | 'accepted' | 'declined' | 'paid';
  discountAmount: number;
  taxRate: number;
  paidAmount: number;
  notes: string;
  items: DocumentLineItem[];
}

export async function createDocument(
  data: DocumentPayload
): Promise<AgencySnapshot> {
  const err = validateDocumentInput(data);
  if (err) throw new Error(err);

  const id = generateNumericId();
  const publicToken = generatePublicDocumentToken();
  const path = `documents/${id}`;

  try {
    const [custSnap, allDocsSnap] = await Promise.all([
      getDoc(doc(db, 'customers', String(data.customerId))),
      getDocs(collection(db, 'documents')),
    ]);

    if (!custSnap.exists()) {
      throw new Error('Selected customer does not exist.');
    }

    const dup = allDocsSnap.docs.some(
      (d) =>
        String(d.data().docNumber || '').toLowerCase() ===
        data.docNumber.trim().toLowerCase()
    );
    if (dup) {
      throw new Error(`Document number ${data.docNumber} already exists.`);
    }

    const custData = custSnap.data();
    const customer: Customer = {
      id: Number(custData.id),
      name: String(custData.name || ''),
      phone: String(custData.phone || ''),
      email: String(custData.email || ''),
      address: String(custData.address || ''),
      company: String(custData.company || ''),
      notes: String(custData.notes || ''),
      status: custData.status === 'inactive' ? 'inactive' : 'active',
      createdAt: tsToIso(custData.createdAt),
    };

    const items = sanitizeDocumentItems(data.items);
    const docData = {
      id,
      docType: data.docType,
      docNumber: clip(data.docNumber, 60),
      customerId: Number(data.customerId),
      projectId: normalizeOptionalProjectId(data.projectId),
      title: clip(data.title, 200),
      issueDate: clip(data.issueDate, 20),
      dueOrValidDate: clip(data.dueOrValidDate, 20),
      baseStatus: data.baseStatus,
      discountAmount: Math.max(0, Number(data.discountAmount) || 0),
      taxRate: Math.min(100, Math.max(0, Number(data.taxRate) || 0)),
      paidAmount:
        data.docType === 'quote' ? 0 : Math.max(0, Number(data.paidAmount) || 0),
      notes: clip(data.notes, 2000),
      items,
      publicToken,
      respondedAt: '',
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'documents', String(id)), {
      ...docData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'publicDocuments', publicToken), {
      ...buildPublicDocumentFields(docData, customer),
      respondedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'Selected customer does not exist.' ||
        error.message.includes('already exists.'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }

  return fetchSnapshot();
}

export async function updateDocument(
  id: number,
  data: DocumentPayload
): Promise<AgencySnapshot> {
  const err = validateDocumentInput(data);
  if (err) throw new Error(err);

  const path = `documents/${id}`;
  try {
    const [existingSnap, custSnap, allDocsSnap] = await Promise.all([
      getDoc(doc(db, 'documents', String(id))),
      getDoc(doc(db, 'customers', String(data.customerId))),
      getDocs(collection(db, 'documents')),
    ]);

    if (!existingSnap.exists()) {
      throw new Error('Invoice or quote not found.');
    }
    if (!custSnap.exists()) {
      throw new Error('Selected customer does not exist.');
    }

    const dup = allDocsSnap.docs.some(
      (d) =>
        Number(d.data().id) !== id &&
        String(d.data().docNumber || '').toLowerCase() ===
          data.docNumber.trim().toLowerCase()
    );
    if (dup) {
      throw new Error(`Document number ${data.docNumber} already exists.`);
    }

    const existingDoc = existingSnap.data();
    const docType: DocumentType =
      existingDoc.docType === 'quote' ? 'quote' : 'invoice';
    const publicToken = String(existingDoc.publicToken || '');

    const custData = custSnap.data();
    const customer: Customer = {
      id: Number(custData.id),
      name: String(custData.name || ''),
      phone: String(custData.phone || ''),
      email: String(custData.email || ''),
      address: String(custData.address || ''),
      company: String(custData.company || ''),
      notes: String(custData.notes || ''),
      status: custData.status === 'inactive' ? 'inactive' : 'active',
      createdAt: tsToIso(custData.createdAt),
    };

    const items = sanitizeDocumentItems(data.items);
    const updatedFields = {
      docNumber: clip(data.docNumber, 60),
      customerId: Number(data.customerId),
      projectId: normalizeOptionalProjectId(data.projectId),
      title: clip(data.title, 200),
      issueDate: clip(data.issueDate, 20),
      dueOrValidDate: clip(data.dueOrValidDate, 20),
      baseStatus: data.baseStatus,
      discountAmount: Math.max(0, Number(data.discountAmount) || 0),
      taxRate: Math.min(100, Math.max(0, Number(data.taxRate) || 0)),
      paidAmount:
        docType === 'quote' ? 0 : Math.max(0, Number(data.paidAmount) || 0),
      notes: clip(data.notes, 2000),
      items,
    };

    const batch = writeBatch(db);
    batch.update(doc(db, 'documents', String(id)), {
      ...updatedFields,
      updatedAt: serverTimestamp(),
    });

    if (publicToken) {
      const publicFields = buildPublicDocumentFields(
        { id, docType, ...updatedFields },
        customer
      );
      const { documentId: _docId, docType: _dt, ...publicMutable } = publicFields;
      batch.update(doc(db, 'publicDocuments', publicToken), {
        ...publicMutable,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'Invoice or quote not found.' ||
        error.message === 'Selected customer does not exist.' ||
        error.message.includes('already exists.'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return fetchSnapshot();
}

export async function convertQuoteToInvoice(
  id: number,
  dueDate?: string
): Promise<AgencySnapshot> {
  const path = `documents/${id}`;
  try {
    const [quoteSnap, allDocsSnap] = await Promise.all([
      getDoc(doc(db, 'documents', String(id))),
      getDocs(collection(db, 'documents')),
    ]);

    if (!quoteSnap.exists()) {
      throw new Error('Quote not found.');
    }
    const quote = quoteSnap.data();
    if (quote.docType !== 'quote') {
      throw new Error('Only quotes can be converted to invoices.');
    }

    const custSnap = await getDoc(doc(db, 'customers', String(quote.customerId)));
    if (!custSnap.exists()) {
      throw new Error('Customer for this quote no longer exists.');
    }
    const custData = custSnap.data();
    const customer: Customer = {
      id: Number(custData.id),
      name: String(custData.name || ''),
      phone: String(custData.phone || ''),
      email: String(custData.email || ''),
      address: String(custData.address || ''),
      company: String(custData.company || ''),
      notes: String(custData.notes || ''),
      status: custData.status === 'inactive' ? 'inactive' : 'active',
      createdAt: tsToIso(custData.createdAt),
    };

    const existingList = allDocsSnap.docs.map((d) => ({
      docType: (d.data().docType === 'quote' ? 'quote' : 'invoice') as DocumentType,
      docNumber: String(d.data().docNumber || ''),
    }));
    const nextNumber = generateNextDocumentNumber('invoice', existingList);
    const newId = generateNumericId();
    const newToken = generatePublicDocumentToken();
    const today = new Date().toISOString().slice(0, 10);
    const invoiceDue =
      dueDate && dueDate.trim() ? clip(dueDate, 20) : offsetIsoDate(14);
    const items = sanitizeDocumentItems((quote.items || []) as DocumentLineItem[]);
    const notes = clip(
      quote.notes
        ? `${quote.notes}\nConverted from Quote ${quote.docNumber}.`
        : `Converted from Quote ${quote.docNumber}.`,
      2000
    );

    const newInvoiceData = {
      id: newId,
      docType: 'invoice' as const,
      docNumber: nextNumber,
      customerId: Number(quote.customerId),
      projectId: normalizeOptionalProjectId(quote.projectId),
      title: clip(String(quote.title || ''), 200),
      issueDate: today,
      dueOrValidDate: invoiceDue,
      baseStatus: 'sent' as const,
      discountAmount: Number(quote.discountAmount) || 0,
      taxRate: Number(quote.taxRate) || 0,
      paidAmount: 0,
      notes,
      items,
      publicToken: newToken,
      respondedAt: '',
    };

    const batch = writeBatch(db);
    batch.update(doc(db, 'documents', String(id)), {
      baseStatus: 'accepted',
      updatedAt: serverTimestamp(),
    });
    if (typeof quote.publicToken === 'string' && quote.publicToken) {
      batch.update(doc(db, 'publicDocuments', quote.publicToken), {
        baseStatus: 'accepted',
        status: 'accepted',
        updatedAt: serverTimestamp(),
      });
    }
    batch.set(doc(db, 'documents', String(newId)), {
      ...newInvoiceData,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'publicDocuments', newToken), {
      ...buildPublicDocumentFields(newInvoiceData, customer),
      respondedAt: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'Quote not found.' ||
        error.message === 'Only quotes can be converted to invoices.')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, path);
  }

  return fetchSnapshot();
}

export async function recordInvoicePayment(
  id: number,
  data: {
    paymentAmount: number;
    paidDate: string;
    method: string;
    creditedAccountId?: number | null;
    creditedAccountLabel?: string;
    reference: string;
    syncToLedger: boolean;
    creditBankBalanceId?: number | null;
  }
): Promise<AgencySnapshot> {
  const paymentAmount = Number(data.paymentAmount);
  if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
    throw new Error('Payment amount must be greater than zero.');
  }

  const bankId =
    data.creditBankBalanceId &&
    Number.isFinite(Number(data.creditBankBalanceId)) &&
    Number(data.creditBankBalanceId) > 0
      ? Number(data.creditBankBalanceId)
      : null;

  const path = `documents/${id}`;
  try {
    const [docSnap, bankSnap] = await Promise.all([
      getDoc(doc(db, 'documents', String(id))),
      bankId ? getDoc(doc(db, 'bankBalances', String(bankId))) : Promise.resolve(null),
    ]);
    if (!docSnap.exists()) {
      throw new Error('Invoice not found.');
    }
    const d = docSnap.data();
    if (d.docType !== 'invoice') {
      throw new Error('Payments can only be recorded on invoices.');
    }
    if (bankId && (!bankSnap || !bankSnap.exists())) {
      throw new Error('Selected banking account was not found.');
    }

    const items = sanitizeDocumentItems((d.items || []) as DocumentLineItem[]);
    const totals = calculateDocumentTotals(
      items,
      Number(d.discountAmount) || 0,
      Number(d.taxRate) || 0
    );
    const nextPaid = Number(((Number(d.paidAmount) || 0) + paymentAmount).toFixed(2));
    const nextBaseStatus = nextPaid >= totals.total ? 'paid' : 'sent';
    const nextStatus = computeInvoiceStatus(
      nextBaseStatus,
      totals.total,
      nextPaid,
      String(d.dueOrValidDate || '')
    );
    const effectivePaidDate = clip(
      data.paidDate && data.paidDate.trim().length >= 4
        ? data.paidDate
        : new Date().toISOString().slice(0, 10),
      20
    );

    const recordedAccountId =
      normalizeOptionalProjectId(data.creditedAccountId) ?? bankId;
    let recordedAccountLabel = clip(data.creditedAccountLabel, 200);
    if (!recordedAccountLabel && bankSnap && bankSnap.exists()) {
      const bd = bankSnap.data();
      recordedAccountLabel = clip(
        formatBankDepositLabel({
          id: Number(bd.id),
          accountName: String(bd.accountName || ''),
          bankName: String(bd.bankName || ''),
          accountNumber: String(bd.accountNumber || ''),
          accountType: (bd.accountType || 'bank') as BankAccountType,
          balance: Number(bd.balance) || 0,
          asOfDate: String(bd.asOfDate || ''),
          notes: String(bd.notes || ''),
          createdAt: '',
        }),
        200
      );
    }

    const batch = writeBatch(db);
    batch.update(doc(db, 'documents', String(id)), {
      paidAmount: nextPaid,
      baseStatus: nextBaseStatus,
      updatedAt: serverTimestamp(),
    });

    if (typeof d.publicToken === 'string' && d.publicToken) {
      batch.update(doc(db, 'publicDocuments', d.publicToken), {
        paidAmount: nextPaid,
        baseStatus: nextBaseStatus,
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
    }

    if (data.syncToLedger) {
      const payId = generateNumericId() + 1;
      batch.set(doc(db, 'payments', String(payId)), {
        id: payId,
        customerId: Number(d.customerId),
        projectId: normalizeOptionalProjectId(d.projectId),
        projectTitle: clip(`${d.title} (${d.docNumber})`, 200),
        contractAmount: totals.total,
        paidAmount: nextPaid,
        dueDate: clip(String(d.dueOrValidDate || ''), 20),
        paidDate: effectivePaidDate,
        method: clip(data.method || 'Cash', 180),
        creditedAccountId: recordedAccountId,
        creditedAccountLabel: recordedAccountLabel,
        reference: clip(data.reference, 120),
        notes: clip(`Recorded from Invoice ${d.docNumber}`, 2000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (bankId && bankSnap && bankSnap.exists()) {
      const currentBalance = Number(bankSnap.data().balance) || 0;
      batch.update(doc(db, 'bankBalances', String(bankId)), {
        balance: computeUpdatedBankBalance(currentBalance, paymentAmount),
        asOfDate: effectivePaidDate,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message === 'Invoice not found.' ||
        error.message === 'Payments can only be recorded on invoices.' ||
        error.message === 'Selected banking account was not found.')
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  return fetchSnapshot();
}

export async function deleteDocument(id: number): Promise<AgencySnapshot> {
  const path = `documents/${id}`;
  try {
    const snap = await getDoc(doc(db, 'documents', String(id)));
    if (!snap.exists()) {
      throw new Error('Invoice or quote not found.');
    }
    const token = String(snap.data().publicToken || '');
    const batch = writeBatch(db);
    batch.delete(doc(db, 'documents', String(id)));
    if (token) {
      batch.delete(doc(db, 'publicDocuments', token));
    }
    await batch.commit();
  } catch (error) {
    if (error instanceof Error && error.message === 'Invoice or quote not found.') {
      throw error;
    }
    handleFirestoreError(error, OperationType.DELETE, path);
  }
  return fetchSnapshot();
}

function mapPublicDocumentSnap(
  data: Record<string, unknown>
): PublicBillingDocument {
  return {
    docType: data.docType === 'quote' ? 'quote' : 'invoice',
    docNumber: String(data.docNumber || ''),
    title: String(data.title || ''),
    issueDate: String(data.issueDate || ''),
    dueOrValidDate: String(data.dueOrValidDate || ''),
    status: data.status as PublicBillingDocument['status'],
    baseStatus: data.baseStatus as PublicBillingDocument['baseStatus'],
    discountAmount: Number(data.discountAmount) || 0,
    taxRate: Number(data.taxRate) || 0,
    paidAmount: Number(data.paidAmount) || 0,
    subtotal: Number(data.subtotal) || 0,
    taxAmount: Number(data.taxAmount) || 0,
    totalAmount: Number(data.totalAmount) || 0,
    notes: String(data.notes || ''),
    respondedAt: data.respondedAt ? tsToIso(data.respondedAt, '') : '',
    customerName: String(data.customerName || ''),
    customerCompany: String(data.customerCompany || ''),
    customerPhone: String(data.customerPhone || ''),
    customerEmail: String(data.customerEmail || ''),
    customerAddress: String(data.customerAddress || ''),
    items: Array.isArray(data.items)
      ? data.items.map((it: Record<string, unknown>) => ({
          description: String(it.description || ''),
          quantity: Number(it.quantity) || 1,
          unitPrice: Number(it.unitPrice) || 0,
        }))
      : [],
  };
}

export async function fetchPublicDocument(
  token: string
): Promise<PublicBillingDocument> {
  const cleanToken = token.trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(cleanToken)) {
    throw new Error('This quote or invoice link is invalid or no longer available.');
  }

  const path = `publicDocuments/${cleanToken}`;
  try {
    const snap = await getDoc(doc(db, 'publicDocuments', cleanToken));
    if (!snap.exists()) {
      throw new Error(
        'This quote or invoice link is invalid or no longer available.'
      );
    }
    return mapPublicDocumentSnap(snap.data());
  } catch (error) {
    if (
      error instanceof Error &&
      error.message ===
        'This quote or invoice link is invalid or no longer available.'
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function respondToPublicQuote(
  token: string,
  decision: 'accepted' | 'rejected'
): Promise<PublicBillingDocument> {
  const cleanToken = token.trim();
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(cleanToken)) {
    throw new Error('This quote link is invalid or no longer available.');
  }

  const targetBaseStatus = decision === 'accepted' ? 'accepted' : 'declined';
  const path = `publicDocuments/${cleanToken}`;

  try {
    const snap = await getDoc(doc(db, 'publicDocuments', cleanToken));
    if (!snap.exists()) {
      throw new Error('This quote link is invalid or no longer available.');
    }

    const existing = snap.data();
    if (existing.docType !== 'quote') {
      throw new Error('Only quotes can be accepted or rejected.');
    }

    if (existing.baseStatus === 'accepted' || existing.baseStatus === 'declined') {
      if (existing.baseStatus === targetBaseStatus) {
        return mapPublicDocumentSnap(existing);
      }
      const existingLabel =
        existing.baseStatus === 'accepted' ? 'ACCEPTED' : 'REJECTED';
      throw new Error(
        `This quote has already been marked as ${existingLabel}. Contact Nexgrid Digital Solutions to request a revision.`
      );
    }

    await updateDoc(doc(db, 'publicDocuments', cleanToken), {
      baseStatus: targetBaseStatus,
      status: targetBaseStatus,
      respondedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const updatedSnap = await getDoc(doc(db, 'publicDocuments', cleanToken));
    return mapPublicDocumentSnap(updatedSnap.data() || existing);
  } catch (error) {
    if (
      error instanceof Error &&
      (error.message.includes('invalid or no longer available') ||
        error.message.includes('Only quotes') ||
        error.message.includes('already been marked'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
