import type {
  AgencySnapshot,
  AppUser,
  AuthStatusResponse,
  DocumentLineItem,
  DocumentType,
  ExpenseCategory,
  PublicBillingDocument,
  SmsCategory,
} from '../types';

let memoryAuthToken: string | null = null;
let unauthorizedHandler: ((message: string) => void) | null = null;

export function setAuthToken(token: string | null): void {
  memoryAuthToken = token;
}

export function getAuthToken(): string | null {
  return memoryAuthToken;
}

export function setUnauthorizedHandler(
  handler: ((message: string) => void) | null
): void {
  unauthorizedHandler = handler;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const hadAuthToken = Boolean(memoryAuthToken);
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (memoryAuthToken) {
    headers.set('Authorization', `Bearer ${memoryAuthToken}`);
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg =
      typeof payload?.error === 'string'
        ? payload.error
        : `Request failed (${res.status})`;
    if (
      res.status === 401 &&
      hadAuthToken &&
      !path.startsWith('/api/auth/login') &&
      !path.startsWith('/api/auth/setup-master') &&
      !path.startsWith('/api/auth/change-password')
    ) {
      memoryAuthToken = null;
      unauthorizedHandler?.(
        'Your session has expired or the server restarted. Please sign in again.'
      );
    }
    throw new Error(msg);
  }

  return payload as T;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  return apiRequest<AuthStatusResponse>('/api/auth/status');
}

export async function setupMasterAccount(password: string): Promise<{
  token: string;
  user: AppUser;
}> {
  return apiRequest<{ token: string; user: AppUser }>('/api/auth/setup-master', {
    method: 'POST',
    body: JSON.stringify({ password }),
  });
}

export async function loginWithCredentials(
  email: string,
  password: string
): Promise<{ token: string; user: AppUser }> {
  return apiRequest<{ token: string; user: AppUser }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function logoutSession(): Promise<void> {
  if (!memoryAuthToken) return;
  await apiRequest('/api/auth/logout', { method: 'POST' }).catch(() => {});
  memoryAuthToken = null;
}

export async function fetchSnapshot(): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>('/api/snapshot');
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
  return apiRequest<AgencySnapshot>('/api/customers', {
    method: 'POST',
    body: JSON.stringify(data),
  });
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
  return apiRequest<AgencySnapshot>(`/api/customers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteCustomer(id: number): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/customers/${id}`, {
    method: 'DELETE',
  });
}

export async function createPayment(data: {
  customerId: number;
  projectTitle: string;
  contractAmount: number;
  paidAmount: number;
  dueDate: string;
  paidDate: string;
  method: string;
  reference: string;
  notes: string;
}): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>('/api/payments', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updatePayment(
  id: number,
  data: {
    customerId: number;
    projectTitle: string;
    contractAmount: number;
    paidAmount: number;
    dueDate: string;
    paidDate: string;
    method: string;
    reference: string;
    notes: string;
  }
): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/payments/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deletePayment(id: number): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/payments/${id}`, {
    method: 'DELETE',
  });
}

export async function createDomain(data: {
  customerId: number;
  domainName: string;
  registrar: string;
  registrationDate: string;
  expiryDate: string;
  renewalFee: number;
  autoRenew: boolean;
  notes: string;
}): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>('/api/domains', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateDomain(
  id: number,
  data: {
    customerId: number;
    domainName: string;
    registrar: string;
    registrationDate: string;
    expiryDate: string;
    renewalFee: number;
    autoRenew: boolean;
    notes: string;
  }
): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/domains/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function renewDomain(
  id: number,
  recordAsCogs: boolean
): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/domains/${id}/renew`, {
    method: 'POST',
    body: JSON.stringify({ recordAsCogs }),
  });
}

export async function deleteDomain(id: number): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/domains/${id}`, {
    method: 'DELETE',
  });
}

export async function createExpense(data: {
  category: ExpenseCategory;
  title: string;
  amount: number;
  expenseDate: string;
  vendorOrRecipient: string;
  projectRef: string;
  notes: string;
}): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>('/api/expenses', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateExpense(
  id: number,
  data: {
    category: ExpenseCategory;
    title: string;
    amount: number;
    expenseDate: string;
    vendorOrRecipient: string;
    projectRef: string;
    notes: string;
  }
): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/expenses/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function deleteExpense(id: number): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/expenses/${id}`, {
    method: 'DELETE',
  });
}

export async function sendSms(data: {
  customerId: number | null;
  recipientName: string;
  phone: string;
  category: SmsCategory;
  message: string;
  idempotencyKey?: string;
}): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>('/api/sms/send', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function fetchUsers(): Promise<{ users: AppUser[] }> {
  return apiRequest<{ users: AppUser[] }>('/api/users');
}

export async function createUser(data: {
  name: string;
  email: string;
  password: string;
  title: string;
}): Promise<{ user: AppUser }> {
  return apiRequest<{ user: AppUser }>('/api/users', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateUser(
  id: number,
  data: { isActive?: boolean; title?: string; password?: string }
): Promise<{ user: AppUser }> {
  return apiRequest<{ user: AppUser }>(`/api/users/${id}`, {
    method: 'PATCH',
    body: JSON.stringify(data),
  });
}

export async function deleteUser(id: number): Promise<void> {
  await apiRequest(`/api/users/${id}`, { method: 'DELETE' });
}

export async function changeOwnPassword(
  currentPassword: string,
  newPassword: string
): Promise<{ ok: boolean }> {
  return apiRequest<{ ok: boolean }>('/api/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function resetAgencyData(
  mode: 'clear_all' | 'restore_demo',
  confirmationText: string
): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>('/api/settings/reset', {
    method: 'POST',
    body: JSON.stringify({ mode, confirmationText }),
  });
}

export interface DocumentPayload {
  docType: DocumentType;
  docNumber: string;
  customerId: number;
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
  return apiRequest<AgencySnapshot>('/api/documents', {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function updateDocument(
  id: number,
  data: DocumentPayload
): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/documents/${id}`, {
    method: 'PUT',
    body: JSON.stringify(data),
  });
}

export async function convertQuoteToInvoice(
  id: number,
  dueDate?: string
): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/documents/${id}/convert`, {
    method: 'POST',
    body: JSON.stringify({ dueDate }),
  });
}

export async function recordInvoicePayment(
  id: number,
  data: {
    paymentAmount: number;
    paidDate: string;
    method: string;
    reference: string;
    syncToLedger: boolean;
  }
): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/documents/${id}/payment`, {
    method: 'POST',
    body: JSON.stringify(data),
  });
}

export async function deleteDocument(id: number): Promise<AgencySnapshot> {
  return apiRequest<AgencySnapshot>(`/api/documents/${id}`, {
    method: 'DELETE',
  });
}

export async function fetchPublicDocument(
  token: string
): Promise<PublicBillingDocument> {
  return apiRequest<PublicBillingDocument>(
    `/api/public/documents/${encodeURIComponent(token)}`
  );
}

export async function respondToPublicQuote(
  token: string,
  decision: 'accepted' | 'rejected'
): Promise<PublicBillingDocument> {
  return apiRequest<PublicBillingDocument>(
    `/api/public/documents/${encodeURIComponent(token)}/respond`,
    {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }
  );
}
