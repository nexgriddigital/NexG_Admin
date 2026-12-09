import type {
  BillingDocument,
  DocumentLineItem,
  DocumentStatus,
  DocumentType,
  DomainRecord,
  Expense,
  Payment,
  PaymentStatus,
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

