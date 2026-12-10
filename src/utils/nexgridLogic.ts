import type {
  AgencySnapshot,
  BankAccountType,
  BankBalance,
  BillingDocument,
  DocumentLineItem,
  DocumentStatus,
  DocumentType,
  DomainRecord,
  Expense,
  Payment,
  PaymentStatus,
  Project,
  ProjectStatus,
  SmsCategory,
} from '../types';

export interface SmsTemplateDefinition {
  id: SmsCategory;
  label: string;
  shortDesc: string;
  template: string;
}

export const SMS_TEMPLATE_DEFINITIONS: SmsTemplateDefinition[] = [
  {
    id: 'expiry_reminder',
    label: 'Expiry Reminder',
    shortDesc: 'Domain renewal notice before expiration',
    template:
      'Hello {customer_name}, your domain {domain} expires on {expiry_date}. Please arrange renewal ({renewal_fee}) with Nexgrid Digital Solutions.',
  },
  {
    id: 'payment_reminder',
    label: 'Payment Reminder',
    shortDesc: 'Follow-up for pending or partial balance',
    template:
      'Hello {customer_name}, reminder from Nexgrid Digital Solutions: {amount_due} due for {project_name} by {due_date}. Thank you.',
  },
  {
    id: 'payment_confirmation',
    label: 'Payment Confirmation',
    shortDesc: 'Receipt confirmation after payment received',
    template:
      'Hello {customer_name}, Nexgrid Digital Solutions received {amount_paid} for {project_name}. Balance: {amount_due}. Thank you.',
  },
  {
    id: 'project_update',
    label: 'Project Update',
    shortDesc: 'Milestone, staging, or deployment status',
    template:
      'Hello {customer_name}, Nexgrid update on {project_name}: {custom_note}',
  },
  {
    id: 'update_inform',
    label: 'Update Inform',
    shortDesc: 'General agency notice or schedule update',
    template:
      'Hello {customer_name}, Nexgrid Digital Solutions: {custom_note}',
  },
  {
    id: 'welcome_greeting',
    label: 'New Client Greeting',
    shortDesc: 'Warm welcome SMS when onboarding a new client',
    template:
      'Welcome to Nexgrid Digital Solutions, {customer_name}! Thank you for partnering with us. We look forward to building something great together.',
  },
];

export interface SmsTemplateContext {
  customerName?: string;
  domain?: string;
  expiryDate?: string;
  renewalFee?: number;
  projectName?: string;
  amountDue?: number;
  amountPaid?: number;
  dueDate?: string;
  customNote?: string;
  documentLink?: string;
  documentLinkLabel?: string;
}

export function formatMoney(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const absFormatted = new Intl.NumberFormat('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  return safe < 0 ? `-ETB ${absFormatted}` : `ETB ${absFormatted}`;
}

export function calculateDomainDaysRemaining(
  expiryDateStr: string,
  referenceDate: Date = new Date()
): number {
  const parsed = new Date(`${expiryDateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return 0;
  }
  const refUtc = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );
  const diffMs = parsed.getTime() - refUtc;
  return Math.ceil(diffMs / (1000 * 60 * 60 * 24));
}

export type DomainExpiryStatus = 'expired' | 'critical' | 'expiring_soon' | 'healthy';

export function getDomainExpiryStatus(daysRemaining: number): DomainExpiryStatus {
  if (daysRemaining < 0) return 'expired';
  if (daysRemaining <= 7) return 'critical';
  if (daysRemaining <= 30) return 'expiring_soon';
  return 'healthy';
}

export function getDomainStatusLabel(daysRemaining: number): string {
  if (daysRemaining < 0) {
    return `Expired ${Math.abs(daysRemaining)}d ago`;
  }
  if (daysRemaining === 0) {
    return 'Expires today';
  }
  if (daysRemaining <= 30) {
    return `Expiring in ${daysRemaining}d`;
  }
  return `Active (${daysRemaining}d left)`;
}

export function computePaymentStatus(
  contractAmount: number,
  paidAmount: number,
  dueDateStr?: string,
  referenceDate: Date = new Date()
): PaymentStatus {
  const contract = Math.max(0, Number(contractAmount) || 0);
  const paid = Math.max(0, Number(paidAmount) || 0);

  if (contract > 0 && paid >= contract) {
    return 'paid';
  }

  if (dueDateStr) {
    const due = new Date(`${dueDateStr.slice(0, 10)}T00:00:00Z`);
    const refUtc = Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate()
    );
    if (!Number.isNaN(due.getTime()) && due.getTime() < refUtc && paid < contract) {
      return 'overdue';
    }
  }

  if (paid > 0 && paid < contract) {
    return 'partial';
  }

  return 'pending';
}

export interface PaymentSummary {
  totalContracted: number;
  totalCollected: number;
  totalOutstanding: number;
  paidCount: number;
  partialCount: number;
  overdueCount: number;
}

export function calculatePaymentSummary(payments: Payment[]): PaymentSummary {
  let totalContracted = 0;
  let totalCollected = 0;
  let paidCount = 0;
  let partialCount = 0;
  let overdueCount = 0;

  for (const p of payments) {
    const contract = Math.max(0, Number(p.contractAmount) || 0);
    const paid = Math.max(0, Number(p.paidAmount) || 0);
    totalContracted += contract;
    totalCollected += paid;

    if (p.status === 'paid') paidCount += 1;
    else if (p.status === 'partial') partialCount += 1;
    else if (p.status === 'overdue') overdueCount += 1;
  }

  return {
    totalContracted,
    totalCollected,
    totalOutstanding: Math.max(0, totalContracted - totalCollected),
    paidCount,
    partialCount,
    overdueCount,
  };
}

export interface FinancialSummary {
  grossRevenue: number;
  totalContracted: number;
  totalOutstanding: number;
  totalCogs: number;
  netAgencyProfit: number;
  ownersDrawings: number;
  retainedCashBalance: number;
}

export function calculateFinancialSummary(
  payments: Payment[],
  expenses: Expense[]
): FinancialSummary {
  const paymentSummary = calculatePaymentSummary(payments);
  let totalCogs = 0;
  let ownersDrawings = 0;

  for (const exp of expenses) {
    const amt = Math.max(0, Number(exp.amount) || 0);
    if (exp.category === 'cogs') {
      totalCogs += amt;
    } else if (exp.category === 'drawings') {
      ownersDrawings += amt;
    }
  }

  const netAgencyProfit = paymentSummary.totalCollected - totalCogs;
  const retainedCashBalance = netAgencyProfit - ownersDrawings;

  return {
    grossRevenue: paymentSummary.totalCollected,
    totalContracted: paymentSummary.totalContracted,
    totalOutstanding: paymentSummary.totalOutstanding,
    totalCogs,
    netAgencyProfit,
    ownersDrawings,
    retainedCashBalance,
  };
}

export function countDomainsNeedingAttention(
  domains: DomainRecord[],
  referenceDate: Date = new Date()
): { criticalOrExpired: number; expiringWithin30Days: number } {
  let criticalOrExpired = 0;
  let expiringWithin30Days = 0;

  for (const domain of domains) {
    const days = calculateDomainDaysRemaining(domain.expiryDate, referenceDate);
    if (days <= 7) {
      criticalOrExpired += 1;
    }
    if (days <= 30) {
      expiringWithin30Days += 1;
    }
  }

  return { criticalOrExpired, expiringWithin30Days };
}

export function interpolateSmsTemplate(
  category: SmsCategory,
  context: SmsTemplateContext
): string {
  const def = SMS_TEMPLATE_DEFINITIONS.find((t) => t.id === category);
  if (!def) return '';

  const customerName = context.customerName?.trim() || 'Client';
  const rawDomain = context.domain?.trim();
  const expiryDate = context.expiryDate?.trim() || 'its upcoming renewal date';
  const hasRenewalFee =
    typeof context.renewalFee === 'number' &&
    Number.isFinite(context.renewalFee) &&
    context.renewalFee > 0;
  const renewalFee = formatMoney(context.renewalFee ?? 0);
  const projectName = context.projectName?.trim() || 'your web project';
  const amountDue = formatMoney(context.amountDue ?? 0);
  const amountPaid = formatMoney(context.amountPaid ?? 0);
  const dueDate = context.dueDate?.trim() || 'the scheduled date';
  const customNote =
    context.customNote?.trim() || 'Your latest sprint update is ready for review.';

  let rendered = def.template;
  if (rawDomain) {
    rendered = rendered.replaceAll('{domain}', rawDomain);
  } else {
    rendered = rendered.replaceAll('your domain {domain}', 'your registered domain');
    rendered = rendered.replaceAll('{domain}', 'your registered domain');
  }
  if (!hasRenewalFee) {
    rendered = rendered.replaceAll(' ({renewal_fee})', '');
  }

  const text = rendered
    .replaceAll('{customer_name}', customerName)
    .replaceAll('{expiry_date}', expiryDate)
    .replaceAll('{renewal_fee}', renewalFee)
    .replaceAll('{project_name}', projectName)
    .replaceAll('{amount_due}', amountDue)
    .replaceAll('{amount_paid}', amountPaid)
    .replaceAll('{due_date}', dueDate)
    .replaceAll('{custom_note}', customNote);

  const docLink = context.documentLink?.trim();
  if (docLink) {
    const label = context.documentLinkLabel?.trim() || 'View';
    return `${text} ${label}: ${docLink}`;
  }
  return text;
}

export function buildDocumentShareUrl(
  publicToken: string,
  baseUrl: string
): string {
  const cleanBase = baseUrl.replace(/\/index\.html$/i, '').replace(/\/+$/, '');
  return `${cleanBase}/?doc=${encodeURIComponent(publicToken)}`;
}

export function buildPdfFilename(
  docNumber: string,
  docType: DocumentType
): string {
  const cleaned = docNumber.trim().replace(/[^a-zA-Z0-9_-]+/g, '_');
  const base = cleaned || `nexgrid-${docType}`;
  return `${base}.pdf`;
}

const GSM_7_BASIC_AND_EXT_CHARS =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\x1BÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€";

export const SMS_MAX_CHARS = 400;

export interface SmsSegmentInfo {
  chars: number;
  segments: number;
  maxSingleChars: number;
  maxChars: number;
  encoding: 'GSM-7' | 'Unicode';
}

export function getSmsSegmentInfo(text: string): SmsSegmentInfo {
  if (!text) {
    return {
      chars: 0,
      segments: 1,
      maxSingleChars: 160,
      maxChars: SMS_MAX_CHARS,
      encoding: 'GSM-7',
    };
  }
  let isGsm7 = true;
  let septets = 0;
  for (const ch of text) {
    if (!GSM_7_BASIC_AND_EXT_CHARS.includes(ch)) {
      isGsm7 = false;
      break;
    }
    septets += '^{}\\[~]|€'.includes(ch) ? 2 : 1;
  }

  if (isGsm7) {
    const segments = septets <= 160 ? 1 : Math.ceil(septets / 153);
    return {
      chars: septets,
      segments,
      maxSingleChars: 160,
      maxChars: SMS_MAX_CHARS,
      encoding: 'GSM-7',
    };
  }

  const chars = text.length;
  const segments = chars <= 70 ? 1 : Math.ceil(chars / 67);
  return {
    chars,
    segments,
    maxSingleChars: 70,
    maxChars: SMS_MAX_CHARS,
    encoding: 'Unicode',
  };
}

export function addOneYearToIsoDate(dateStr: string): string {
  const base = new Date(`${dateStr.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(base.getTime())) {
    const now = new Date();
    now.setUTCFullYear(now.getUTCFullYear() + 1);
    return now.toISOString().slice(0, 10);
  }
  base.setUTCFullYear(base.getUTCFullYear() + 1);
  return base.toISOString().slice(0, 10);
}

export function validateCustomerInput(input: {
  name: string;
  phone: string;
  address: string;
}): string | null {
  if (!input.name.trim()) return 'Customer name is required.';
  if (!input.phone.trim()) return 'Customer phone number is required for SMS and contact.';
  if (!input.address.trim()) return 'Customer address is required.';
  return null;
}

export function validatePaymentInput(input: {
  customerId: number;
  projectTitle: string;
  contractAmount: number;
  paidAmount: number;
}): string | null {
  if (!input.customerId || input.customerId <= 0) return 'Please select a customer.';
  if (!input.projectTitle.trim()) return 'Project or invoice title is required.';
  if (!Number.isFinite(input.contractAmount) || input.contractAmount <= 0) {
    return 'Contract amount must be greater than zero.';
  }
  if (!Number.isFinite(input.paidAmount) || input.paidAmount < 0) {
    return 'Paid amount cannot be negative.';
  }
  return null;
}

export function validateDomainInput(input: {
  customerId: number;
  domainName: string;
  expiryDate: string;
}): string | null {
  if (!input.customerId || input.customerId <= 0) return 'Please select a customer.';
  if (!input.domainName.trim() || !input.domainName.includes('.')) {
    return 'Enter a valid domain name (e.g. clientbrand.com).';
  }
  if (!input.expiryDate.trim()) return 'Domain expiry date is required.';
  return null;
}

export function validateExpenseInput(input: {
  title: string;
  amount: number;
  expenseDate: string;
}): string | null {
  if (!input.title.trim()) return 'Expense description is required.';
  if (!Number.isFinite(input.amount) || input.amount <= 0) {
    return 'Expense amount must be greater than zero.';
  }
  if (!input.expenseDate.trim()) return 'Expense date is required.';
  return null;
}

export function normalizeSmsMsisdn(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('251')) {
    return digits;
  }
  if (digits.startsWith('0') && digits.length === 10) {
    return `251${digits.slice(1)}`;
  }
  if ((digits.startsWith('9') || digits.startsWith('7')) && digits.length === 9) {
    return `251${digits}`;
  }
  return digits;
}

export interface DocumentTotals {
  subtotal: number;
  discount: number;
  taxableAmount: number;
  taxAmount: number;
  total: number;
}

export function calculateDocumentTotals(
  items: DocumentLineItem[],
  discountAmount: number = 0,
  taxRate: number = 0
): DocumentTotals {
  let subtotal = 0;
  for (const item of items) {
    const qty = Math.max(0, Number(item.quantity) || 0);
    const price = Math.max(0, Number(item.unitPrice) || 0);
    subtotal += qty * price;
  }
  const safeDiscount = Math.min(
    subtotal,
    Math.max(0, Number(discountAmount) || 0)
  );
  const taxableAmount = Math.max(0, subtotal - safeDiscount);
  const safeTaxRate = Math.min(100, Math.max(0, Number(taxRate) || 0));
  const taxAmount = Number(((taxableAmount * safeTaxRate) / 100).toFixed(2));
  const total = Number((taxableAmount + taxAmount).toFixed(2));

  return {
    subtotal: Number(subtotal.toFixed(2)),
    discount: Number(safeDiscount.toFixed(2)),
    taxableAmount: Number(taxableAmount.toFixed(2)),
    taxAmount,
    total,
  };
}

export function computeInvoiceStatus(
  baseStatus: 'draft' | 'sent' | 'accepted' | 'declined' | 'paid',
  totalAmount: number,
  paidAmount: number,
  dueDateStr?: string,
  referenceDate: Date = new Date()
): DocumentStatus {
  const total = Math.max(0, Number(totalAmount) || 0);
  const paid = Math.max(0, Number(paidAmount) || 0);

  if (baseStatus === 'paid' || (total > 0 && paid >= total)) {
    return 'paid';
  }
  if (baseStatus === 'draft' && paid === 0) {
    return 'draft';
  }

  if (dueDateStr) {
    const due = new Date(`${dueDateStr.slice(0, 10)}T00:00:00Z`);
    const refUtc = Date.UTC(
      referenceDate.getUTCFullYear(),
      referenceDate.getUTCMonth(),
      referenceDate.getUTCDate()
    );
    if (!Number.isNaN(due.getTime()) && due.getTime() < refUtc && paid < total) {
      return 'overdue';
    }
  }

  if (paid > 0 && paid < total) {
    return 'partial';
  }

  return 'sent';
}

export function generateNextDocumentNumber(
  docType: DocumentType,
  existingDocs: Pick<BillingDocument, 'docType' | 'docNumber'>[],
  year: number = new Date().getUTCFullYear()
): string {
  const prefix = docType === 'quote' ? `QT-${year}-` : `INV-${year}-`;
  let maxSeq = 0;
  for (const doc of existingDocs) {
    if (doc.docType === docType && doc.docNumber.startsWith(prefix)) {
      const tail = Number.parseInt(doc.docNumber.slice(prefix.length), 10);
      if (Number.isFinite(tail) && tail > maxSeq) {
        maxSeq = tail;
      }
    }
  }
  return `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
}

export function validateDocumentInput(input: {
  customerId: number;
  title: string;
  docNumber: string;
  issueDate: string;
  items: DocumentLineItem[];
  discountAmount: number;
  taxRate: number;
  paidAmount: number;
}): string | null {
  if (!input.customerId || input.customerId <= 0) {
    return 'Please select a customer.';
  }
  if (!input.docNumber.trim()) {
    return 'Document number is required.';
  }
  if (!input.title.trim()) {
    return 'Project or document title is required.';
  }
  if (!input.issueDate.trim()) {
    return 'Issue date is required.';
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return 'Add at least one line item.';
  }
  for (const item of input.items) {
    if (!item.description.trim()) {
      return 'Every line item must have a description.';
    }
    if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
      return 'Line item quantity must be greater than zero.';
    }
    if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
      return 'Line item unit price cannot be negative.';
    }
  }
  if (!Number.isFinite(input.discountAmount) || input.discountAmount < 0) {
    return 'Discount amount cannot be negative.';
  }
  if (!Number.isFinite(input.taxRate) || input.taxRate < 0 || input.taxRate > 100) {
    return 'Tax rate must be between 0 and 100.';
  }
  if (!Number.isFinite(input.paidAmount) || input.paidAmount < 0) {
    return 'Paid amount cannot be negative.';
  }
  return null;
}

export const PAYMENT_METHOD_CHOICES = [
  'Cash',
  'Bank Transfer',
  'Cheque',
  'Telebirr',
] as const;

export type PaymentMethodChoice = (typeof PAYMENT_METHOD_CHOICES)[number];

export function formatPaymentMethod(
  method: string,
  bankName?: string,
  bankAccount?: string
): string {
  if (method !== 'Bank Transfer') {
    return method.trim() || 'Cash';
  }
  const name = (bankName || '').trim();
  const acct = (bankAccount || '').trim();
  if (name && acct) {
    return `Bank Transfer — ${name} (${acct})`;
  }
  if (name) {
    return `Bank Transfer — ${name}`;
  }
  if (acct) {
    return `Bank Transfer (${acct})`;
  }
  return 'Bank Transfer';
}

export function parsePaymentMethod(rawMethod: string): {
  method: PaymentMethodChoice;
  bankName: string;
  bankAccount: string;
} {
  const trimmed = (rawMethod || '').trim();
  if (trimmed === 'Cash' || trimmed === 'Cheque' || trimmed === 'Telebirr') {
    return { method: trimmed, bankName: '', bankAccount: '' };
  }
  if (trimmed === 'Mobile Banking') {
    return { method: 'Telebirr', bankName: '', bankAccount: '' };
  }
  if (trimmed.startsWith('Bank Transfer')) {
    const fullMatch = /^Bank Transfer\s*[—-]\s*(.+?)\s*\(([^)]+)\)$/.exec(trimmed);
    if (fullMatch) {
      return {
        method: 'Bank Transfer',
        bankName: fullMatch[1].trim(),
        bankAccount: fullMatch[2].trim(),
      };
    }
    const nameOnlyMatch = /^Bank Transfer\s*[—-]\s*(.+)$/.exec(trimmed);
    if (nameOnlyMatch) {
      return {
        method: 'Bank Transfer',
        bankName: nameOnlyMatch[1].trim(),
        bankAccount: '',
      };
    }
    const acctOnlyMatch = /^Bank Transfer\s*\(([^)]+)\)$/.exec(trimmed);
    if (acctOnlyMatch) {
      return {
        method: 'Bank Transfer',
        bankName: '',
        bankAccount: acctOnlyMatch[1].trim(),
      };
    }
    return { method: 'Bank Transfer', bankName: '', bankAccount: '' };
  }
  return { method: 'Cash', bankName: '', bankAccount: '' };
}

export function emailToDocId(email: string): string {
  return email
    .trim()
    .toLowerCase()
    .replaceAll('_', '_u_')
    .replaceAll('@', '_at_')
    .replaceAll('.', '_dot_')
    .replaceAll('+', '_plus_')
    .replaceAll('-', '_dash_');
}

export const PROJECT_STATUS_OPTIONS: Array<{
  value: ProjectStatus;
  label: string;
}> = [
  { value: 'planning', label: 'Planning' },
  { value: 'active', label: 'Active' },
  { value: 'on_hold', label: 'On Hold' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
];

export function getProjectStatusLabel(status: ProjectStatus | 'legacy'): string {
  switch (status) {
    case 'planning':
      return 'Planning';
    case 'active':
      return 'Active';
    case 'on_hold':
      return 'On Hold';
    case 'completed':
      return 'Completed';
    case 'cancelled':
      return 'Cancelled';
    case 'legacy':
      return 'Recorded';
  }
}

export function validateProjectInput(input: {
  customerId: number;
  name: string;
  budget: number;
}): string | null {
  if (!input.customerId || input.customerId <= 0) {
    return 'Please select a customer for this project.';
  }
  if (!input.name.trim()) {
    return 'Project name is required.';
  }
  if (!Number.isFinite(input.budget) || input.budget < 0) {
    return 'Project budget cannot be negative.';
  }
  return null;
}

export interface CustomerProjectPortfolioItem {
  key: string;
  project: Project | null;
  projectId: number | null;
  customerId: number;
  name: string;
  status: ProjectStatus | 'legacy';
  budget: number;
  contractedAmount: number;
  paidAmount: number;
  outstandingAmount: number;
  paymentCount: number;
  domainCount: number;
  quoteCount: number;
  invoiceCount: number;
  expenseTotal: number;
  isLegacyDerived: boolean;
}

export function buildCustomerProjectPortfolio(
  customerId: number,
  snapshot: Pick<
    AgencySnapshot,
    'projects' | 'payments' | 'domains' | 'documents' | 'expenses'
  >
): CustomerProjectPortfolioItem[] {
  const custProjects = snapshot.projects.filter(
    (p) => p.customerId === customerId
  );
  const custPayments = snapshot.payments.filter(
    (p) => p.customerId === customerId
  );
  const custDomains = snapshot.domains.filter(
    (d) => d.customerId === customerId
  );
  const custDocs = snapshot.documents.filter(
    (d) => d.customerId === customerId
  );

  const usedPaymentIds = new Set<number>();
  const usedDocIds = new Set<number>();
  const explicitNameMap = new Map<string, Project>();
  for (const pr of custProjects) {
    explicitNameMap.set(pr.name.trim().toLowerCase(), pr);
  }

  const items: CustomerProjectPortfolioItem[] = custProjects.map((pr) => {
    const normalizedName = pr.name.trim().toLowerCase();

    const linkedPayments = custPayments.filter((p) => {
      if (p.projectId === pr.id) return true;
      if (
        (p.projectId === undefined || p.projectId === null) &&
        p.projectTitle.trim().toLowerCase() === normalizedName
      ) {
        return true;
      }
      return false;
    });
    for (const p of linkedPayments) usedPaymentIds.add(p.id);

    const linkedDocs = custDocs.filter((d) => {
      if (d.projectId === pr.id) return true;
      if (
        (d.projectId === undefined || d.projectId === null) &&
        d.title.trim().toLowerCase() === normalizedName
      ) {
        return true;
      }
      return false;
    });
    for (const d of linkedDocs) usedDocIds.add(d.id);

    const linkedDomains = custDomains.filter((d) => d.projectId === pr.id);
    const linkedExpenses = snapshot.expenses.filter(
      (e) =>
        e.category === 'cogs' &&
        (e.projectId === pr.id ||
          ((e.projectId === undefined || e.projectId === null) &&
            e.projectRef.trim().toLowerCase() === normalizedName))
    );

    const contractedAmount = linkedPayments.reduce(
      (sum, p) => sum + Math.max(0, Number(p.contractAmount) || 0),
      0
    );
    const paidAmount = linkedPayments.reduce(
      (sum, p) => sum + Math.max(0, Number(p.paidAmount) || 0),
      0
    );
    const expenseTotal = linkedExpenses.reduce(
      (sum, e) => sum + Math.max(0, Number(e.amount) || 0),
      0
    );

    return {
      key: `project-${pr.id}`,
      project: pr,
      projectId: pr.id,
      customerId,
      name: pr.name,
      status: pr.status,
      budget: Math.max(0, Number(pr.budget) || 0),
      contractedAmount,
      paidAmount,
      outstandingAmount: Math.max(0, contractedAmount - paidAmount),
      paymentCount: linkedPayments.length,
      domainCount: linkedDomains.length,
      quoteCount: linkedDocs.filter((d) => d.docType === 'quote').length,
      invoiceCount: linkedDocs.filter((d) => d.docType === 'invoice').length,
      expenseTotal,
      isLegacyDerived: false,
    };
  });

  // Group any unlinked legacy payments/documents by normalized title
  const legacyMap = new Map<
    string,
    {
      displayName: string;
      payments: Payment[];
      docs: BillingDocument[];
    }
  >();

  for (const p of custPayments) {
    if (usedPaymentIds.has(p.id)) continue;
    const raw = p.projectTitle.trim();
    if (!raw) continue;
    const norm = raw.toLowerCase();
    if (explicitNameMap.has(norm)) continue;
    const entry = legacyMap.get(norm) ?? {
      displayName: raw,
      payments: [],
      docs: [],
    };
    entry.payments.push(p);
    legacyMap.set(norm, entry);
  }

  for (const d of custDocs) {
    if (usedDocIds.has(d.id)) continue;
    const raw = d.title.trim();
    if (!raw) continue;
    const norm = raw.toLowerCase();
    if (explicitNameMap.has(norm)) continue;
    const entry = legacyMap.get(norm) ?? {
      displayName: raw,
      payments: [],
      docs: [],
    };
    entry.docs.push(d);
    legacyMap.set(norm, entry);
  }

  for (const [norm, entry] of legacyMap.entries()) {
    const contractedAmount = entry.payments.reduce(
      (sum, p) => sum + Math.max(0, Number(p.contractAmount) || 0),
      0
    );
    const paidAmount = entry.payments.reduce(
      (sum, p) => sum + Math.max(0, Number(p.paidAmount) || 0),
      0
    );
    const expenseTotal = snapshot.expenses
      .filter(
        (e) =>
          e.category === 'cogs' &&
          (e.projectId === undefined || e.projectId === null) &&
          e.projectRef.trim().toLowerCase() === norm
      )
      .reduce((sum, e) => sum + Math.max(0, Number(e.amount) || 0), 0);

    items.push({
      key: `legacy-${customerId}-${norm}`,
      project: null,
      projectId: null,
      customerId,
      name: entry.displayName,
      status: 'legacy',
      budget: contractedAmount,
      contractedAmount,
      paidAmount,
      outstandingAmount: Math.max(0, contractedAmount - paidAmount),
      paymentCount: entry.payments.length,
      domainCount: 0,
      quoteCount: entry.docs.filter((d) => d.docType === 'quote').length,
      invoiceCount: entry.docs.filter((d) => d.docType === 'invoice').length,
      expenseTotal,
      isLegacyDerived: true,
    });
  }

  return items;
}

export function getCustomerProjects(
  customerId: number,
  projects: Project[]
): Project[] {
  return projects.filter((p) => p.customerId === customerId);
}

export function getDocumentWatermarkLabel(
  status: DocumentStatus
): 'ACCEPTED' | 'PAID' | null {
  if (status === 'accepted') return 'ACCEPTED';
  if (status === 'paid') return 'PAID';
  return null;
}

export function getBankAccountTypeLabel(type: BankAccountType): string {
  switch (type) {
    case 'bank':
      return 'Bank Account';
    case 'mobile_money':
      return 'Mobile Money';
    case 'cash':
      return 'Cash on Hand';
  }
}

export interface BankInstitutionPreset {
  label: string;
  bankName: string;
  swiftOrShortcode: string;
  defaultBranch: string;
  accountType: BankAccountType;
}

export const ETHIOPIAN_BANK_PRESETS: BankInstitutionPreset[] = [
  {
    label: 'CBE',
    bankName: 'Commercial Bank of Ethiopia',
    swiftOrShortcode: 'CBETETAA',
    defaultBranch: 'Main / Bole Branch',
    accountType: 'bank',
  },
  {
    label: 'Awash Bank',
    bankName: 'Awash Bank',
    swiftOrShortcode: 'AWINETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Abyssinia',
    bankName: 'Bank of Abyssinia',
    swiftOrShortcode: 'ABYSETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Dashen Bank',
    bankName: 'Dashen Bank',
    swiftOrShortcode: 'DASHETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Coop Bank',
    bankName: 'Cooperative Bank of Oromia',
    swiftOrShortcode: 'CBORETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Hibret Bank',
    bankName: 'Hibret Bank',
    swiftOrShortcode: 'UNTDETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Wegagen Bank',
    bankName: 'Wegagen Bank',
    swiftOrShortcode: 'WEGAETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Nib Bank',
    bankName: 'Nib International Bank',
    swiftOrShortcode: 'NIBIETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Zemen Bank',
    bankName: 'Zemen Bank',
    swiftOrShortcode: 'ZEMEETAA',
    defaultBranch: 'Head Office / Bole',
    accountType: 'bank',
  },
  {
    label: 'Oromia Bank',
    bankName: 'Oromia Bank',
    swiftOrShortcode: 'ORIRETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Lion / Anbesa',
    bankName: 'Lion International Bank',
    swiftOrShortcode: 'LIBSETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Bunna Bank',
    bankName: 'Bunna Bank',
    swiftOrShortcode: 'BUNAETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Berhan Bank',
    bankName: 'Berhan Bank',
    swiftOrShortcode: 'BERHETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Abay Bank',
    bankName: 'Abay Bank',
    swiftOrShortcode: 'ABAYETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Addis Bank',
    bankName: 'Addis International Bank',
    swiftOrShortcode: 'ABSCETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Global Bank',
    bankName: 'Global Bank Ethiopia',
    swiftOrShortcode: 'DEGAETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'Enat Bank',
    bankName: 'Enat Bank',
    swiftOrShortcode: 'ENATETAA',
    defaultBranch: 'Addis Ababa Branch',
    accountType: 'bank',
  },
  {
    label: 'ZamZam Bank',
    bankName: 'ZamZam Bank',
    swiftOrShortcode: 'ZAMZETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Hijra Bank',
    bankName: 'Hijra Bank',
    swiftOrShortcode: 'HIJRETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Goh Betoch',
    bankName: 'Goh Betoch Bank',
    swiftOrShortcode: 'GOBTETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Amhara Bank',
    bankName: 'Amhara Bank',
    swiftOrShortcode: 'AMHRETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Tsedey Bank',
    bankName: 'Tsedey Bank',
    swiftOrShortcode: 'TSDYETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Siinqee Bank',
    bankName: 'Siinqee Bank',
    swiftOrShortcode: 'SINQETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Ahadu Bank',
    bankName: 'Ahadu Bank',
    swiftOrShortcode: 'AHUUETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Tsehay Bank',
    bankName: 'Tsehay Bank',
    swiftOrShortcode: 'TSCPETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Gadaa Bank',
    bankName: 'Gadaa Bank',
    swiftOrShortcode: 'GDAAETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Shabelle Bank',
    bankName: 'Shabelle Bank',
    swiftOrShortcode: 'SBEEETAA',
    defaultBranch: 'Head Office / Jigjiga',
    accountType: 'bank',
  },
  {
    label: 'Rammis Bank',
    bankName: 'Rammis Bank',
    swiftOrShortcode: 'RMSIETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Siket Bank',
    bankName: 'Siket Bank',
    swiftOrShortcode: 'SSHCETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
  {
    label: 'Sidama Bank',
    bankName: 'Sidama Bank',
    swiftOrShortcode: 'SDMAETAA',
    defaultBranch: 'Head Office / Hawassa',
    accountType: 'bank',
  },
  {
    label: 'Omo Bank',
    bankName: 'Omo Bank',
    swiftOrShortcode: 'OSCOETAA',
    defaultBranch: 'Head Office / Hawassa',
    accountType: 'bank',
  },
  {
    label: 'Development Bank',
    bankName: 'Development Bank of Ethiopia',
    swiftOrShortcode: 'DEETETAA',
    defaultBranch: 'Head Office / Addis Ababa',
    accountType: 'bank',
  },
];

export const DIGITAL_WALLET_PRESETS: BankInstitutionPreset[] = [
  {
    label: 'Telebirr',
    bankName: 'Ethio Telecom (Telebirr)',
    swiftOrShortcode: '*127#',
    defaultBranch: 'Telebirr Merchant / SuperApp',
    accountType: 'mobile_money',
  },
  {
    label: 'CBE Birr',
    bankName: 'Commercial Bank of Ethiopia (CBE Birr)',
    swiftOrShortcode: '*847#',
    defaultBranch: 'CBE Birr Wallet',
    accountType: 'mobile_money',
  },
  {
    label: 'M-Pesa',
    bankName: 'Safaricom M-Pesa Ethiopia',
    swiftOrShortcode: '*733#',
    defaultBranch: 'M-Pesa Business / Wallet',
    accountType: 'mobile_money',
  },
  {
    label: 'Amole',
    bankName: 'Dashen Bank (Amole)',
    swiftOrShortcode: 'Amole App',
    defaultBranch: 'Amole Digital Wallet',
    accountType: 'mobile_money',
  },
  {
    label: 'Chapa',
    bankName: 'Chapa Financial Technologies',
    swiftOrShortcode: 'Merchant Portal',
    defaultBranch: 'Online Gateway Wallet',
    accountType: 'mobile_money',
  },
  {
    label: 'Kacha',
    bankName: 'Kacha Digital Financial Service',
    swiftOrShortcode: 'Kacha App',
    defaultBranch: 'Mobile Money Wallet',
    accountType: 'mobile_money',
  },
];

export function validateBankBalanceInput(input: {
  accountName: string;
  bankName: string;
  balance: number;
  asOfDate: string;
}): string | null {
  if (!input.accountName.trim()) return 'Account name is required.';
  if (!input.bankName.trim()) return 'Bank or institution name is required.';
  if (!Number.isFinite(input.balance) || input.balance < 0) {
    return 'Balance cannot be negative.';
  }
  if (!input.asOfDate.trim()) return 'As-of date is required.';
  return null;
}

export function getPreferredBankAccountTypeForMethod(
  method: string
): BankAccountType {
  if (method === 'Telebirr') return 'mobile_money';
  if (method === 'Cash') return 'cash';
  return 'bank';
}

export function getMatchingBankAccountsForPaymentMethod(
  method: string,
  bankBalances: BankBalance[]
): {
  preferredType: BankAccountType;
  matching: BankBalance[];
  others: BankBalance[];
  activeAll: BankBalance[];
} {
  const activeAll = (bankBalances || []).filter((b) => b.status !== 'inactive');
  const preferredType = getPreferredBankAccountTypeForMethod(method);
  const matching: BankBalance[] = [];
  const others: BankBalance[] = [];

  for (const acc of activeAll) {
    if (acc.accountType === preferredType) {
      matching.push(acc);
    } else {
      others.push(acc);
    }
  }

  return { preferredType, matching, others, activeAll };
}

export function computeUpdatedBankBalance(
  currentBalance: number,
  deltaAmount: number
): number {
  const base = Number.isFinite(currentBalance) ? currentBalance : 0;
  const delta = Number.isFinite(deltaAmount) ? deltaAmount : 0;
  return Number(Math.max(0, base + delta).toFixed(2));
}

export function formatBankDepositLabel(account: BankBalance): string {
  const details = account.accountNumber
    ? `${account.bankName} (${account.accountNumber})`
    : account.bankName;
  return `${account.accountName} — ${details}`;
}

export const CREDITED_ACCOUNT_CASH_ON_HAND_VALUE = 'special:cash_on_hand';
export const CREDITED_ACCOUNT_CASH_ON_HAND_LABEL = 'Cash on Hand (Undeposited)';
export const CREDITED_ACCOUNT_EXTERNAL_VALUE = 'special:other_external';
export const CREDITED_ACCOUNT_EXTERNAL_LABEL = 'Other / External Account';

export function formatSavedCreditedAccountValue(bankBalanceId: number): string {
  return `account:${bankBalanceId}`;
}

export function parseSavedCreditedAccountId(selectionValue: string): number | null {
  const trimmed = (selectionValue || '').trim();
  if (!trimmed.startsWith('account:')) return null;
  const parsed = Number.parseInt(trimmed.slice('account:'.length), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export function resolveCreditedAccountSelection(input: {
  selectionValue: string;
  bankBalances: BankBalance[];
  method?: string;
  bankName?: string;
  bankAccount?: string;
}): {
  creditedAccountId: number | null;
  creditedAccountLabel: string;
  bankBalance: BankBalance | null;
} {
  const value = (input.selectionValue || '').trim();
  const savedId = parseSavedCreditedAccountId(value);
  if (savedId !== null) {
    const found =
      (input.bankBalances || []).find((b) => Number(b.id) === savedId) || null;
    if (found) {
      return {
        creditedAccountId: found.id,
        creditedAccountLabel: formatBankDepositLabel(found).slice(0, 200),
        bankBalance: found,
      };
    }
    return {
      creditedAccountId: savedId,
      creditedAccountLabel: `Account #${savedId}`,
      bankBalance: null,
    };
  }

  if (value === CREDITED_ACCOUNT_CASH_ON_HAND_VALUE) {
    return {
      creditedAccountId: null,
      creditedAccountLabel: CREDITED_ACCOUNT_CASH_ON_HAND_LABEL,
      bankBalance: null,
    };
  }

  if (value === CREDITED_ACCOUNT_EXTERNAL_VALUE) {
    const bName = (input.bankName || '').trim();
    const bAcct = (input.bankAccount || '').trim();
    if (input.method === 'Bank Transfer' && (bName || bAcct)) {
      const desc =
        bName && bAcct
          ? `${bName} (${bAcct})`
          : bName || bAcct;
      return {
        creditedAccountId: null,
        creditedAccountLabel: `External Bank — ${desc}`.slice(0, 200),
        bankBalance: null,
      };
    }
    return {
      creditedAccountId: null,
      creditedAccountLabel: CREDITED_ACCOUNT_EXTERNAL_LABEL,
      bankBalance: null,
    };
  }

  return {
    creditedAccountId: null,
    creditedAccountLabel: '',
    bankBalance: null,
  };
}

export function getDefaultCreditedAccountValueForMethod(
  method: string,
  bankBalances: BankBalance[]
): string {
  const matchInfo = getMatchingBankAccountsForPaymentMethod(
    method,
    bankBalances
  );
  if (matchInfo.matching.length > 0) {
    return formatSavedCreditedAccountValue(matchInfo.matching[0].id);
  }
  if (method === 'Cash') {
    return CREDITED_ACCOUNT_CASH_ON_HAND_VALUE;
  }
  return '';
}

export function inferCreditedAccountValueFromPayment(
  payment: Pick<
    Payment,
    'creditedAccountId' | 'creditedAccountLabel' | 'method' | 'paidAmount'
  >,
  bankBalances: BankBalance[]
): string {
  if (
    payment.creditedAccountId !== undefined &&
    payment.creditedAccountId !== null &&
    Number(payment.creditedAccountId) > 0
  ) {
    return formatSavedCreditedAccountValue(Number(payment.creditedAccountId));
  }

  const label = (payment.creditedAccountLabel || '').trim();
  if (label === CREDITED_ACCOUNT_CASH_ON_HAND_LABEL) {
    return CREDITED_ACCOUNT_CASH_ON_HAND_VALUE;
  }
  if (label) {
    const matchedByLabel = (bankBalances || []).find(
      (b) => formatBankDepositLabel(b) === label
    );
    if (matchedByLabel) {
      return formatSavedCreditedAccountValue(matchedByLabel.id);
    }
    return CREDITED_ACCOUNT_EXTERNAL_VALUE;
  }

  const parsed = parsePaymentMethod(payment.method);
  if (parsed.method === 'Bank Transfer' && (parsed.bankName || parsed.bankAccount)) {
    const matchByBank = (bankBalances || []).find(
      (b) =>
        b.accountType === 'bank' &&
        ((parsed.bankAccount &&
          b.accountNumber.trim().toLowerCase() ===
            parsed.bankAccount.trim().toLowerCase()) ||
          (parsed.bankName &&
            b.bankName.trim().toLowerCase() ===
              parsed.bankName.trim().toLowerCase()))
    );
    if (matchByBank) {
      return formatSavedCreditedAccountValue(matchByBank.id);
    }
  }

  return '';
}

export function validateCreditedAccountSelection(
  paidAmount: number,
  selectionValue: string
): string | null {
  if (Number.isFinite(paidAmount) && paidAmount > 0 && !selectionValue.trim()) {
    return 'Please choose which account was credited from the list.';
  }
  return null;
}

export function computeBankBalanceDeltaForPayment(input: {
  isEditing: boolean;
  applyBalanceUpdate: boolean;
  previousPaidAmount: number;
  nextPaidAmount: number;
  previousAccountId: number | null;
  nextAccountId: number | null;
}): number {
  if (!input.applyBalanceUpdate || !input.nextAccountId) {
    return 0;
  }
  const nextPaid = Math.max(0, Number(input.nextPaidAmount) || 0);
  const prevPaid = Math.max(0, Number(input.previousPaidAmount) || 0);
  if (!input.isEditing) {
    return Number(nextPaid.toFixed(2));
  }
  if (input.previousAccountId === input.nextAccountId) {
    return Number((nextPaid - prevPaid).toFixed(2));
  }
  return Number(nextPaid.toFixed(2));
}

export function formatFirestoreErrorMessage(
  error: unknown,
  fallback: string = 'Unable to connect to the database. Please try again.'
): string {
  const raw =
    error instanceof Error ? error.message.trim() : String(error ?? '').trim();
  if (!raw) return fallback;

  let extracted = raw;
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) {
        extracted = parsed.error.trim();
      }
    } catch {
      // Keep original string if not valid JSON
    }
  }

  const lower = extracted.toLowerCase();
  if (
    lower.includes('the client is offline') ||
    lower.includes('client is offline') ||
    lower.includes('could not reach cloud firestore') ||
    lower.includes('unavailable')
  ) {
    return 'Could not reach Cloud Firestore right now. Check your internet connection or VPN/proxy and click Retry.';
  }
  if (
    lower.includes('missing or insufficient permissions') ||
    lower.includes('permission-denied')
  ) {
    return 'You do not have permission to access this workspace data. Ask the Master User to check your Team Users role.';
  }
  return extracted || fallback;
}
