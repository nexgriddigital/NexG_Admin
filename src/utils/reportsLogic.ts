import type {
  AgencySnapshot,
  BankAccountType,
  BankBalance,
  BillingDocument,
  Customer,
  DomainRecord,
  Expense,
  Payment,
  Project,
  SmsCategory,
  SmsLog,
} from '../types';
import {
  calculateDomainDaysRemaining,
  formatMoney,
  getBankAccountTypeLabel,
  getDomainExpiryStatus,
  parsePaymentMethod,
  SMS_TEMPLATE_DEFINITIONS,
  type DomainExpiryStatus,
} from './nexgridLogic';

export type ReportTabId =
  | 'financial'
  | 'general_ledger'
  | 'trial_balance'
  | 'bank_balances'
  | 'receivables'
  | 'clients'
  | 'domains'
  | 'operations';

export type ReportPeriodPreset =
  | 'all'
  | 'this_month'
  | 'last_30_days'
  | 'this_quarter'
  | 'ytd'
  | 'custom';

export interface DateRangeBounds {
  preset: ReportPeriodPreset;
  startDate: string | null;
  endDate: string | null;
  label: string;
}

export interface MonthlyCashflowRow {
  month: string;
  label: string;
  revenue: number;
  cogs: number;
  netProfit: number;
  drawings: number;
  retained: number;
}

export interface PaymentMethodRow {
  method: string;
  count: number;
  collectedAmount: number;
  sharePct: number;
}

export interface FinancialReportData {
  contractedValue: number;
  collectedRevenue: number;
  outstandingReceivables: number;
  totalCogs: number;
  netAgencyProfit: number;
  ownersDrawings: number;
  retainedCashBalance: number;
  profitMarginPct: number;
  collectionRatePct: number;
  cogsRatioPct: number;
  paymentCount: number;
  cogsCount: number;
  drawingsCount: number;
  monthlyRows: MonthlyCashflowRow[];
  paymentMethods: PaymentMethodRow[];
  topExpenses: Expense[];
}

export type AgingBucketId = 'current' | '1_30' | '31_60' | '60_plus';

export interface AgingBucketSummary {
  id: AgingBucketId;
  label: string;
  count: number;
  amount: number;
}

export interface ReceivableRow {
  payment: Payment;
  customerName: string;
  projectTitle: string;
  dueDate: string;
  contractAmount: number;
  paidAmount: number;
  balanceDue: number;
  daysOverdue: number;
  bucket: AgingBucketId;
}

export interface UnpaidInvoiceRow {
  doc: BillingDocument;
  customerName: string;
  balanceDue: number;
  daysOverdue: number;
}

export interface ReceivablesAgingReportData {
  totalOutstanding: number;
  overdueAmount: number;
  currentAmount: number;
  openContractsCount: number;
  overdueContractsCount: number;
  buckets: AgingBucketSummary[];
  rows: ReceivableRow[];
  unpaidInvoicesTotal: number;
  unpaidInvoices: UnpaidInvoiceRow[];
}

export interface ClientRevenueRow {
  customer: Customer;
  projectCount: number;
  domainCount: number;
  quoteCount: number;
  invoiceCount: number;
  contractedTotal: number;
  collectedTotal: number;
  outstandingTotal: number;
  collectionRatePct: number;
  revenueSharePct: number;
}

export interface ClientRevenueReportData {
  totalClients: number;
  activeClients: number;
  clientsWithRevenue: number;
  totalCollected: number;
  totalOutstanding: number;
  rows: ClientRevenueRow[];
}

export interface RegistrarSummaryRow {
  registrar: string;
  count: number;
  annualFee: number;
}

export interface DomainReportRow {
  domain: DomainRecord;
  daysRemaining: number;
  status: DomainExpiryStatus;
}

export interface DomainPortfolioReportData {
  totalDomains: number;
  expiredCount: number;
  criticalCount: number;
  expiringSoonCount: number;
  healthyCount: number;
  autoRenewCount: number;
  manualRenewCount: number;
  dueWithin30DaysFee: number;
  dueWithin90DaysFee: number;
  annualPortfolioFee: number;
  registrars: RegistrarSummaryRow[];
  rows: DomainReportRow[];
}

export interface SmsCategoryBreakdownRow {
  category: SmsCategory;
  label: string;
  total: number;
  sentCount: number;
  loggedCount: number;
  failedCount: number;
}

export interface OperationsReportData {
  totalQuotes: number;
  acceptedQuotes: number;
  declinedQuotes: number;
  pendingQuotes: number;
  quotedValue: number;
  acceptedValue: number;
  quoteWinRatePct: number;
  totalInvoices: number;
  paidInvoices: number;
  partialInvoices: number;
  overdueInvoices: number;
  invoicedValue: number;
  invoicedCollected: number;
  invoicedOutstanding: number;
  taxCollectedOrBilled: number;
  totalSms: number;
  sentToGatewaySms: number;
  loggedManualSms: number;
  failedSms: number;
  smsByCategory: SmsCategoryBreakdownRow[];
}

export type AccountCode = '1010' | '1200' | '3100' | '4000' | '5000';
export type AccountCategory = 'asset' | 'equity' | 'revenue' | 'expense';
export type AccountNormalSide = 'debit' | 'credit';

export interface ChartAccountDefinition {
  code: AccountCode;
  name: string;
  category: AccountCategory;
  normalSide: AccountNormalSide;
}

export const CHART_OF_ACCOUNTS: ChartAccountDefinition[] = [
  { code: '1010', name: 'Cash & Bank', category: 'asset', normalSide: 'debit' },
  {
    code: '1200',
    name: 'Accounts Receivable',
    category: 'asset',
    normalSide: 'debit',
  },
  {
    code: '3100',
    name: "Owner's Drawings",
    category: 'equity',
    normalSide: 'debit',
  },
  {
    code: '4000',
    name: 'Service Revenue',
    category: 'revenue',
    normalSide: 'credit',
  },
  {
    code: '5000',
    name: 'Direct Costs (CoGS)',
    category: 'expense',
    normalSide: 'debit',
  },
];

export interface GeneralLedgerRow {
  entryId: string;
  date: string;
  sourceType: 'payment_contract' | 'payment_collection' | 'expense_cogs' | 'expense_drawings';
  sourceLabel: string;
  accountCode: AccountCode;
  accountName: string;
  description: string;
  counterparty: string;
  reference: string;
  debit: number;
  credit: number;
  runningBalance: number | null;
}

export interface GeneralLedgerReportData {
  accountFilter: 'all' | AccountCode;
  selectedAccount: ChartAccountDefinition | null;
  openingBalance: number;
  closingBalance: number;
  totalDebits: number;
  totalCredits: number;
  isBalanced: boolean;
  entryCount: number;
  rows: GeneralLedgerRow[];
}

export interface TrialBalanceRow {
  code: AccountCode;
  name: string;
  category: AccountCategory;
  normalSide: AccountNormalSide;
  openingDebit: number;
  openingCredit: number;
  periodDebits: number;
  periodCredits: number;
  endingDebit: number;
  endingCredit: number;
  netSignedEnding: number;
}

export interface TrialBalanceReportData {
  rows: TrialBalanceRow[];
  totalOpeningDebits: number;
  totalOpeningCredits: number;
  totalPeriodDebits: number;
  totalPeriodCredits: number;
  totalEndingDebits: number;
  totalEndingCredits: number;
  isPeriodBalanced: boolean;
  isEndingBalanced: boolean;
  bookCashBalance: number;
  recordedBankTotal: number;
  reconciliationVariance: number;
}

export interface BankBalancesSummary {
  accountCount: number;
  totalRecordedBalance: number;
  bankSubtotal: number;
  mobileMoneySubtotal: number;
  cashSubtotal: number;
  bookCashBalance: number;
  reconciliationVariance: number;
  latestAsOfDate: string;
  accounts: BankBalance[];
}

const MONTH_SHORT_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function toIsoDateUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function resolveReportDateRange(
  preset: ReportPeriodPreset,
  customStart: string = '',
  customEnd: string = '',
  referenceDate: Date = new Date()
): DateRangeBounds {
  const year = referenceDate.getUTCFullYear();
  const month = referenceDate.getUTCMonth();

  if (preset === 'all') {
    return {
      preset,
      startDate: null,
      endDate: null,
      label: 'All Time',
    };
  }

  if (preset === 'this_month') {
    const start = new Date(Date.UTC(year, month, 1));
    const end = new Date(Date.UTC(year, month + 1, 0));
    return {
      preset,
      startDate: toIsoDateUtc(start),
      endDate: toIsoDateUtc(end),
      label: `${MONTH_SHORT_NAMES[month]} ${year}`,
    };
  }

  if (preset === 'last_30_days') {
    const end = new Date(
      Date.UTC(year, month, referenceDate.getUTCDate())
    );
    const start = new Date(end.getTime());
    start.setUTCDate(start.getUTCDate() - 29);
    return {
      preset,
      startDate: toIsoDateUtc(start),
      endDate: toIsoDateUtc(end),
      label: 'Last 30 Days',
    };
  }

  if (preset === 'this_quarter') {
    const qIndex = Math.floor(month / 3);
    const startMonth = qIndex * 3;
    const start = new Date(Date.UTC(year, startMonth, 1));
    const end = new Date(Date.UTC(year, startMonth + 3, 0));
    return {
      preset,
      startDate: toIsoDateUtc(start),
      endDate: toIsoDateUtc(end),
      label: `Q${qIndex + 1} ${year}`,
    };
  }

  if (preset === 'ytd') {
    const start = new Date(Date.UTC(year, 0, 1));
    const end = new Date(Date.UTC(year, 11, 31));
    return {
      preset,
      startDate: toIsoDateUtc(start),
      endDate: toIsoDateUtc(end),
      label: `Year ${year}`,
    };
  }

  const startDate = customStart.trim() || null;
  const endDate = customEnd.trim() || null;
  let normalizedStart = startDate;
  let normalizedEnd = endDate;
  if (normalizedStart && normalizedEnd && normalizedStart > normalizedEnd) {
    normalizedStart = endDate;
    normalizedEnd = startDate;
  }

  return {
    preset: 'custom',
    startDate: normalizedStart,
    endDate: normalizedEnd,
    label:
      normalizedStart && normalizedEnd
        ? `${normalizedStart} to ${normalizedEnd}`
        : normalizedStart
          ? `From ${normalizedStart}`
          : normalizedEnd
            ? `Up to ${normalizedEnd}`
            : 'Custom Range',
  };
}

export function isIsoDateWithinBounds(
  rawDate: string | undefined | null,
  bounds: Pick<DateRangeBounds, 'startDate' | 'endDate'>
): boolean {
  if (!bounds.startDate && !bounds.endDate) {
    return true;
  }
  const iso = (rawDate || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return false;
  }
  if (bounds.startDate && iso < bounds.startDate) {
    return false;
  }
  if (bounds.endDate && iso > bounds.endDate) {
    return false;
  }
  return true;
}

export function resolvePaymentEffectiveDate(p: Payment): string {
  return (
    p.paidDate?.trim().slice(0, 10) ||
    p.dueDate?.trim().slice(0, 10) ||
    p.createdAt?.trim().slice(0, 10) ||
    ''
  );
}

function formatMonthLabel(ym: string): string {
  const parts = ym.split('-');
  if (parts.length !== 2) return ym;
  const year = parts[0];
  const monthIdx = Number.parseInt(parts[1], 10) - 1;
  const name = MONTH_SHORT_NAMES[monthIdx];
  return name ? `${name} ${year}` : ym;
}

function roundMoney(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

function roundPct(part: number, whole: number): number {
  if (!Number.isFinite(whole) || whole <= 0 || !Number.isFinite(part)) {
    return 0;
  }
  return Number(((part / whole) * 100).toFixed(1));
}

export function filterSnapshotByPeriod(
  snapshot: AgencySnapshot,
  bounds: Pick<DateRangeBounds, 'startDate' | 'endDate'>
): {
  payments: Payment[];
  expenses: Expense[];
  documents: BillingDocument[];
  smsLogs: SmsLog[];
} {
  return {
    payments: snapshot.payments.filter((p) =>
      isIsoDateWithinBounds(resolvePaymentEffectiveDate(p), bounds)
    ),
    expenses: snapshot.expenses.filter((e) =>
      isIsoDateWithinBounds(e.expenseDate || e.createdAt, bounds)
    ),
    documents: snapshot.documents.filter((d) =>
      isIsoDateWithinBounds(d.issueDate || d.createdAt, bounds)
    ),
    smsLogs: snapshot.smsLogs.filter((s) =>
      isIsoDateWithinBounds(s.createdAt, bounds)
    ),
  };
}

export function buildFinancialReport(
  payments: Payment[],
  expenses: Expense[]
): FinancialReportData {
  let contractedValue = 0;
  let collectedRevenue = 0;
  let totalCogs = 0;
  let ownersDrawings = 0;
  let cogsCount = 0;
  let drawingsCount = 0;

  const monthlyMap = new Map<
    string,
    { revenue: number; cogs: number; drawings: number }
  >();
  const methodMap = new Map<string, { count: number; amount: number }>();

  for (const p of payments) {
    const contract = Math.max(0, Number(p.contractAmount) || 0);
    const paid = Math.max(0, Number(p.paidAmount) || 0);
    contractedValue += contract;
    collectedRevenue += paid;

    if (paid > 0) {
      const dateStr = resolvePaymentEffectiveDate(p);
      if (/^\d{4}-\d{2}/.test(dateStr)) {
        const ym = dateStr.slice(0, 7);
        const entry = monthlyMap.get(ym) ?? { revenue: 0, cogs: 0, drawings: 0 };
        entry.revenue += paid;
        monthlyMap.set(ym, entry);
      }

      const parsed = parsePaymentMethod(p.method);
      const methodKey = parsed.method || 'Cash';
      const mEntry = methodMap.get(methodKey) ?? { count: 0, amount: 0 };
      mEntry.count += 1;
      mEntry.amount += paid;
      methodMap.set(methodKey, mEntry);
    }
  }

  for (const exp of expenses) {
    const amt = Math.max(0, Number(exp.amount) || 0);
    const dateStr = (exp.expenseDate || exp.createdAt || '').slice(0, 7);
    const hasMonth = /^\d{4}-\d{2}$/.test(dateStr);
    const entry = hasMonth
      ? (monthlyMap.get(dateStr) ?? { revenue: 0, cogs: 0, drawings: 0 })
      : null;

    if (exp.category === 'cogs') {
      totalCogs += amt;
      cogsCount += 1;
      if (entry) entry.cogs += amt;
    } else {
      ownersDrawings += amt;
      drawingsCount += 1;
      if (entry) entry.drawings += amt;
    }

    if (hasMonth && entry) {
      monthlyMap.set(dateStr, entry);
    }
  }

  const outstandingReceivables = Math.max(0, contractedValue - collectedRevenue);
  const netAgencyProfit = collectedRevenue - totalCogs;
  const retainedCashBalance = netAgencyProfit - ownersDrawings;

  const monthlyRows: MonthlyCashflowRow[] = Array.from(monthlyMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([month, vals]) => {
      const revenue = roundMoney(vals.revenue);
      const cogs = roundMoney(vals.cogs);
      const drawings = roundMoney(vals.drawings);
      const netProfit = roundMoney(revenue - cogs);
      const retained = roundMoney(netProfit - drawings);
      return {
        month,
        label: formatMonthLabel(month),
        revenue,
        cogs,
        netProfit,
        drawings,
        retained,
      };
    });

  const paymentMethods: PaymentMethodRow[] = Array.from(methodMap.entries())
    .map(([method, stats]) => ({
      method,
      count: stats.count,
      collectedAmount: roundMoney(stats.amount),
      sharePct: roundPct(stats.amount, collectedRevenue),
    }))
    .sort((a, b) => b.collectedAmount - a.collectedAmount);

  const topExpenses = [...expenses]
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8);

  return {
    contractedValue: roundMoney(contractedValue),
    collectedRevenue: roundMoney(collectedRevenue),
    outstandingReceivables: roundMoney(outstandingReceivables),
    totalCogs: roundMoney(totalCogs),
    netAgencyProfit: roundMoney(netAgencyProfit),
    ownersDrawings: roundMoney(ownersDrawings),
    retainedCashBalance: roundMoney(retainedCashBalance),
    profitMarginPct: roundPct(netAgencyProfit, collectedRevenue),
    collectionRatePct: roundPct(collectedRevenue, contractedValue),
    cogsRatioPct: roundPct(totalCogs, collectedRevenue),
    paymentCount: payments.length,
    cogsCount,
    drawingsCount,
    monthlyRows,
    paymentMethods,
    topExpenses,
  };
}

function calculateDaysOverdue(
  dueDateStr: string | undefined | null,
  referenceDate: Date
): number {
  const clean = (dueDateStr || '').trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean)) return 0;
  const due = new Date(`${clean}T00:00:00Z`);
  if (Number.isNaN(due.getTime())) return 0;
  const refUtc = Date.UTC(
    referenceDate.getUTCFullYear(),
    referenceDate.getUTCMonth(),
    referenceDate.getUTCDate()
  );
  const diffDays = Math.floor((refUtc - due.getTime()) / (1000 * 60 * 60 * 24));
  return Math.max(0, diffDays);
}

function classifyAgingBucket(daysOverdue: number): AgingBucketId {
  if (daysOverdue <= 0) return 'current';
  if (daysOverdue <= 30) return '1_30';
  if (daysOverdue <= 60) return '31_60';
  return '60_plus';
}

export function buildReceivablesAgingReport(
  payments: Payment[],
  documents: BillingDocument[],
  referenceDate: Date = new Date()
): ReceivablesAgingReportData {
  const bucketsMap = new Map<AgingBucketId, { count: number; amount: number }>([
    ['current', { count: 0, amount: 0 }],
    ['1_30', { count: 0, amount: 0 }],
    ['31_60', { count: 0, amount: 0 }],
    ['60_plus', { count: 0, amount: 0 }],
  ]);

  const rows: ReceivableRow[] = [];
  let totalOutstanding = 0;
  let overdueAmount = 0;
  let currentAmount = 0;
  let overdueContractsCount = 0;

  for (const payment of payments) {
    const contractAmount = Math.max(0, Number(payment.contractAmount) || 0);
    const paidAmount = Math.max(0, Number(payment.paidAmount) || 0);
    const balanceDue = roundMoney(Math.max(0, contractAmount - paidAmount));
    if (balanceDue <= 0) continue;

    const daysOverdue = calculateDaysOverdue(payment.dueDate, referenceDate);
    const bucket = classifyAgingBucket(daysOverdue);
    const bStats = bucketsMap.get(bucket)!;
    bStats.count += 1;
    bStats.amount += balanceDue;

    totalOutstanding += balanceDue;
    if (daysOverdue > 0) {
      overdueAmount += balanceDue;
      overdueContractsCount += 1;
    } else {
      currentAmount += balanceDue;
    }

    rows.push({
      payment,
      customerName: payment.customerName || 'Customer',
      projectTitle: payment.projectTitle,
      dueDate: payment.dueDate || '—',
      contractAmount: roundMoney(contractAmount),
      paidAmount: roundMoney(paidAmount),
      balanceDue,
      daysOverdue,
      bucket,
    });
  }

  rows.sort(
    (a, b) => b.daysOverdue - a.daysOverdue || b.balanceDue - a.balanceDue
  );

  const unpaidInvoices: UnpaidInvoiceRow[] = [];
  let unpaidInvoicesTotal = 0;
  for (const doc of documents) {
    if (doc.docType !== 'invoice') continue;
    const total = Math.max(0, Number(doc.totalAmount) || 0);
    const paid = Math.max(0, Number(doc.paidAmount) || 0);
    const balanceDue = roundMoney(Math.max(0, total - paid));
    if (balanceDue <= 0) continue;
    const daysOverdue = calculateDaysOverdue(doc.dueOrValidDate, referenceDate);
    unpaidInvoicesTotal += balanceDue;
    unpaidInvoices.push({
      doc,
      customerName: doc.customerName || 'Customer',
      balanceDue,
      daysOverdue,
    });
  }
  unpaidInvoices.sort(
    (a, b) => b.daysOverdue - a.daysOverdue || b.balanceDue - a.balanceDue
  );

  const bucketLabels: Record<AgingBucketId, string> = {
    current: 'Current / Not Due',
    '1_30': '1–30 Days Overdue',
    '31_60': '31–60 Days Overdue',
    '60_plus': '60+ Days Overdue',
  };

  const buckets: AgingBucketSummary[] = (
    ['current', '1_30', '31_60', '60_plus'] as const
  ).map((id) => {
    const entry = bucketsMap.get(id)!;
    return {
      id,
      label: bucketLabels[id],
      count: entry.count,
      amount: roundMoney(entry.amount),
    };
  });

  return {
    totalOutstanding: roundMoney(totalOutstanding),
    overdueAmount: roundMoney(overdueAmount),
    currentAmount: roundMoney(currentAmount),
    openContractsCount: rows.length,
    overdueContractsCount,
    buckets,
    rows,
    unpaidInvoicesTotal: roundMoney(unpaidInvoicesTotal),
    unpaidInvoices,
  };
}

export function buildClientRevenueReport(
  customers: Customer[],
  payments: Payment[],
  domains: DomainRecord[],
  documents: BillingDocument[],
  projects: Project[] = []
): ClientRevenueReportData {
  let totalCollected = 0;
  let totalOutstanding = 0;

  const baseRows = customers.map((customer) => {
    const custProjects = projects.filter((p) => p.customerId === customer.id);
    const custPayments = payments.filter((p) => p.customerId === customer.id);
    const custDomains = domains.filter((d) => d.customerId === customer.id);
    const custDocs = documents.filter((d) => d.customerId === customer.id);

    const explicitProjectIds = new Set(custProjects.map((p) => p.id));
    const explicitNames = new Set(
      custProjects.map((p) => p.name.trim().toLowerCase())
    );
    const unlinkedLegacyTitles = new Set<string>();
    for (const p of custPayments) {
      if (p.projectId && explicitProjectIds.has(p.projectId)) continue;
      const norm = p.projectTitle.trim().toLowerCase();
      if (norm && !explicitNames.has(norm)) {
        unlinkedLegacyTitles.add(norm);
      }
    }
    const projectCount = custProjects.length + unlinkedLegacyTitles.size;

    let contractedTotal = 0;
    let collectedTotal = 0;
    for (const p of custPayments) {
      contractedTotal += Math.max(0, Number(p.contractAmount) || 0);
      collectedTotal += Math.max(0, Number(p.paidAmount) || 0);
    }
    const outstandingTotal = Math.max(0, contractedTotal - collectedTotal);
    totalCollected += collectedTotal;
    totalOutstanding += outstandingTotal;

    return {
      customer,
      projectCount,
      domainCount: custDomains.length,
      quoteCount: custDocs.filter((d) => d.docType === 'quote').length,
      invoiceCount: custDocs.filter((d) => d.docType === 'invoice').length,
      contractedTotal: roundMoney(contractedTotal),
      collectedTotal: roundMoney(collectedTotal),
      outstandingTotal: roundMoney(outstandingTotal),
      collectionRatePct: roundPct(collectedTotal, contractedTotal),
      revenueSharePct: 0,
    };
  });

  const rows: ClientRevenueRow[] = baseRows
    .map((row) => ({
      ...row,
      revenueSharePct: roundPct(row.collectedTotal, totalCollected),
    }))
    .sort(
      (a, b) =>
        b.collectedTotal - a.collectedTotal ||
        b.contractedTotal - a.contractedTotal ||
        a.customer.name.localeCompare(b.customer.name)
    );

  return {
    totalClients: customers.length,
    activeClients: customers.filter((c) => c.status === 'active').length,
    clientsWithRevenue: rows.filter((r) => r.collectedTotal > 0).length,
    totalCollected: roundMoney(totalCollected),
    totalOutstanding: roundMoney(totalOutstanding),
    rows,
  };
}

export function buildDomainPortfolioReport(
  domains: DomainRecord[],
  referenceDate: Date = new Date()
): DomainPortfolioReportData {
  let expiredCount = 0;
  let criticalCount = 0;
  let expiringSoonCount = 0;
  let healthyCount = 0;
  let autoRenewCount = 0;
  let manualRenewCount = 0;
  let dueWithin30DaysFee = 0;
  let dueWithin90DaysFee = 0;
  let annualPortfolioFee = 0;

  const registrarMap = new Map<string, { count: number; fee: number }>();

  const rows: DomainReportRow[] = domains.map((domain) => {
    const daysRemaining = calculateDomainDaysRemaining(
      domain.expiryDate,
      referenceDate
    );
    const status = getDomainExpiryStatus(daysRemaining);
    const fee = Math.max(0, Number(domain.renewalFee) || 0);

    if (status === 'expired') expiredCount += 1;
    else if (status === 'critical') criticalCount += 1;
    else if (status === 'expiring_soon') expiringSoonCount += 1;
    else healthyCount += 1;

    if (domain.autoRenew) autoRenewCount += 1;
    else manualRenewCount += 1;

    annualPortfolioFee += fee;
    if (daysRemaining <= 30) dueWithin30DaysFee += fee;
    if (daysRemaining <= 90) dueWithin90DaysFee += fee;

    const regName = domain.registrar.trim() || 'Other';
    const regEntry = registrarMap.get(regName) ?? { count: 0, fee: 0 };
    regEntry.count += 1;
    regEntry.fee += fee;
    registrarMap.set(regName, regEntry);

    return { domain, daysRemaining, status };
  });

  rows.sort((a, b) => a.daysRemaining - b.daysRemaining);

  const registrars: RegistrarSummaryRow[] = Array.from(registrarMap.entries())
    .map(([registrar, stats]) => ({
      registrar,
      count: stats.count,
      annualFee: roundMoney(stats.fee),
    }))
    .sort((a, b) => b.count - a.count || b.annualFee - a.annualFee);

  return {
    totalDomains: domains.length,
    expiredCount,
    criticalCount,
    expiringSoonCount,
    healthyCount,
    autoRenewCount,
    manualRenewCount,
    dueWithin30DaysFee: roundMoney(dueWithin30DaysFee),
    dueWithin90DaysFee: roundMoney(dueWithin90DaysFee),
    annualPortfolioFee: roundMoney(annualPortfolioFee),
    registrars,
    rows,
  };
}

export function buildOperationsReport(
  documents: BillingDocument[],
  smsLogs: SmsLog[]
): OperationsReportData {
  let totalQuotes = 0;
  let acceptedQuotes = 0;
  let declinedQuotes = 0;
  let pendingQuotes = 0;
  let quotedValue = 0;
  let acceptedValue = 0;

  let totalInvoices = 0;
  let paidInvoices = 0;
  let partialInvoices = 0;
  let overdueInvoices = 0;
  let invoicedValue = 0;
  let invoicedCollected = 0;
  let taxCollectedOrBilled = 0;

  for (const doc of documents) {
    const total = Math.max(0, Number(doc.totalAmount) || 0);
    const paid = Math.max(0, Number(doc.paidAmount) || 0);
    const tax = Math.max(0, Number(doc.taxAmount) || 0);

    if (doc.docType === 'quote') {
      totalQuotes += 1;
      quotedValue += total;
      if (doc.status === 'accepted') {
        acceptedQuotes += 1;
        acceptedValue += total;
      } else if (doc.status === 'declined') {
        declinedQuotes += 1;
      } else {
        pendingQuotes += 1;
      }
    } else {
      totalInvoices += 1;
      invoicedValue += total;
      invoicedCollected += Math.min(total, paid);
      taxCollectedOrBilled += tax;
      if (doc.status === 'paid') paidInvoices += 1;
      else if (doc.status === 'partial') partialInvoices += 1;
      else if (doc.status === 'overdue') overdueInvoices += 1;
    }
  }

  let sentToGatewaySms = 0;
  let loggedManualSms = 0;
  let failedSms = 0;

  const smsCatMap = new Map<
    SmsCategory,
    { total: number; sent: number; logged: number; failed: number }
  >();
  for (const def of SMS_TEMPLATE_DEFINITIONS) {
    smsCatMap.set(def.id, { total: 0, sent: 0, logged: 0, failed: 0 });
  }

  for (const log of smsLogs) {
    const stats = smsCatMap.get(log.category) ?? {
      total: 0,
      sent: 0,
      logged: 0,
      failed: 0,
    };
    stats.total += 1;
    if (log.status === 'sent') {
      sentToGatewaySms += 1;
      stats.sent += 1;
    } else if (log.status === 'failed') {
      failedSms += 1;
      stats.failed += 1;
    } else {
      loggedManualSms += 1;
      stats.logged += 1;
    }
    smsCatMap.set(log.category, stats);
  }

  const smsByCategory: SmsCategoryBreakdownRow[] = SMS_TEMPLATE_DEFINITIONS.map(
    (def) => {
      const entry = smsCatMap.get(def.id)!;
      return {
        category: def.id,
        label: def.label,
        total: entry.total,
        sentCount: entry.sent,
        loggedCount: entry.logged,
        failedCount: entry.failed,
      };
    }
  );

  return {
    totalQuotes,
    acceptedQuotes,
    declinedQuotes,
    pendingQuotes,
    quotedValue: roundMoney(quotedValue),
    acceptedValue: roundMoney(acceptedValue),
    quoteWinRatePct: roundPct(acceptedQuotes, totalQuotes),
    totalInvoices,
    paidInvoices,
    partialInvoices,
    overdueInvoices,
    invoicedValue: roundMoney(invoicedValue),
    invoicedCollected: roundMoney(invoicedCollected),
    invoicedOutstanding: roundMoney(Math.max(0, invoicedValue - invoicedCollected)),
    taxCollectedOrBilled: roundMoney(taxCollectedOrBilled),
    totalSms: smsLogs.length,
    sentToGatewaySms,
    loggedManualSms,
    failedSms,
    smsByCategory,
  };
}

interface RawJournalLine {
  entryId: string;
  date: string;
  sortBucket: number;
  sortId: number;
  lineOrder: number;
  sourceType: GeneralLedgerRow['sourceType'];
  sourceLabel: string;
  accountCode: AccountCode;
  accountName: string;
  description: string;
  counterparty: string;
  reference: string;
  debit: number;
  credit: number;
}

const ACCOUNT_MAP = new Map<AccountCode, ChartAccountDefinition>(
  CHART_OF_ACCOUNTS.map((acc) => [acc.code, acc])
);

function getAccountName(code: AccountCode): string {
  return ACCOUNT_MAP.get(code)?.name || code;
}

function resolveContractRecognitionDate(p: Payment): string {
  const createdIso = (p.createdAt || '').trim().slice(0, 10);
  const paidIso = (p.paidDate || '').trim().slice(0, 10);
  const dueIso = (p.dueDate || '').trim().slice(0, 10);
  const validCreated = /^\d{4}-\d{2}-\d{2}$/.test(createdIso) ? createdIso : '';
  const validPaid = /^\d{4}-\d{2}-\d{2}$/.test(paidIso) ? paidIso : '';
  const validDue = /^\d{4}-\d{2}-\d{2}$/.test(dueIso) ? dueIso : '';

  if (validCreated && validPaid) {
    return validCreated <= validPaid ? validCreated : validPaid;
  }
  return validCreated || validPaid || validDue || '';
}

function buildAllJournalLines(
  payments: Payment[],
  expenses: Expense[]
): RawJournalLine[] {
  const lines: RawJournalLine[] = [];

  for (const p of payments) {
    const contract = roundMoney(Math.max(0, Number(p.contractAmount) || 0));
    const paid = roundMoney(Math.max(0, Number(p.paidAmount) || 0));
    const customerLabel = p.customerName?.trim() || `Customer #${p.customerId}`;
    const projectLabel = p.projectTitle?.trim() || 'Client Contract';

    if (contract > 0) {
      const recDate = resolveContractRecognitionDate(p);
      const entryId = `PAY-BILL-${p.id}`;
      lines.push(
        {
          entryId,
          date: recDate,
          sortBucket: 1,
          sortId: p.id,
          lineOrder: 1,
          sourceType: 'payment_contract',
          sourceLabel: 'Contract Billed',
          accountCode: '1200',
          accountName: getAccountName('1200'),
          description: `Contract recognized — ${projectLabel}`,
          counterparty: customerLabel,
          reference: p.reference?.trim() || `PAY-${p.id}`,
          debit: contract,
          credit: 0,
        },
        {
          entryId,
          date: recDate,
          sortBucket: 1,
          sortId: p.id,
          lineOrder: 2,
          sourceType: 'payment_contract',
          sourceLabel: 'Contract Billed',
          accountCode: '4000',
          accountName: getAccountName('4000'),
          description: `Service revenue — ${projectLabel}`,
          counterparty: customerLabel,
          reference: p.reference?.trim() || `PAY-${p.id}`,
          debit: 0,
          credit: contract,
        }
      );
    }

    if (paid > 0) {
      const colDate = resolvePaymentEffectiveDate(p);
      const parsed = parsePaymentMethod(p.method);
      const channelDesc = parsed.bankName
        ? `${parsed.method} (${parsed.bankName})`
        : parsed.method || 'Cash';
      const creditedDesc = p.creditedAccountLabel?.trim()
        ? ` -> ${p.creditedAccountLabel.trim()}`
        : '';
      const entryId = `PAY-COL-${p.id}`;
      lines.push(
        {
          entryId,
          date: colDate,
          sortBucket: 2,
          sortId: p.id,
          lineOrder: 1,
          sourceType: 'payment_collection',
          sourceLabel: 'Client Receipt',
          accountCode: '1010',
          accountName: getAccountName('1010'),
          description: `Payment received via ${channelDesc}${creditedDesc} — ${projectLabel}`,
          counterparty: customerLabel,
          reference: p.reference?.trim() || parsed.method || `PAY-${p.id}`,
          debit: paid,
          credit: 0,
        },
        {
          entryId,
          date: colDate,
          sortBucket: 2,
          sortId: p.id,
          lineOrder: 2,
          sourceType: 'payment_collection',
          sourceLabel: 'Client Receipt',
          accountCode: '1200',
          accountName: getAccountName('1200'),
          description: `Receivable settled — ${projectLabel}`,
          counterparty: customerLabel,
          reference: p.reference?.trim() || parsed.method || `PAY-${p.id}`,
          debit: 0,
          credit: paid,
        }
      );
    }
  }

  for (const exp of expenses) {
    const amt = roundMoney(Math.max(0, Number(exp.amount) || 0));
    if (amt <= 0) continue;
    const expDate = (exp.expenseDate || exp.createdAt || '').trim().slice(0, 10);
    const isCogs = exp.category === 'cogs';
    const debitAccount: AccountCode = isCogs ? '5000' : '3100';
    const sourceType: GeneralLedgerRow['sourceType'] = isCogs
      ? 'expense_cogs'
      : 'expense_drawings';
    const sourceLabel = isCogs ? 'Direct Cost' : "Owner's Draw";
    const counterparty =
      exp.vendorOrRecipient?.trim() || (isCogs ? 'Vendor' : 'Owner');
    const entryId = `EXP-${exp.id}`;
    const refText = exp.projectRef?.trim() || `EXP-${exp.id}`;

    lines.push(
      {
        entryId,
        date: expDate,
        sortBucket: 3,
        sortId: exp.id,
        lineOrder: 1,
        sourceType,
        sourceLabel,
        accountCode: debitAccount,
        accountName: getAccountName(debitAccount),
        description: exp.title || sourceLabel,
        counterparty,
        reference: refText,
        debit: amt,
        credit: 0,
      },
      {
        entryId,
        date: expDate,
        sortBucket: 3,
        sortId: exp.id,
        lineOrder: 2,
        sourceType,
        sourceLabel,
        accountCode: '1010',
        accountName: getAccountName('1010'),
        description: `Cash paid for ${exp.title || sourceLabel}`,
        counterparty,
        reference: refText,
        debit: 0,
        credit: amt,
      }
    );
  }

  lines.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      a.sortBucket - b.sortBucket ||
      a.sortId - b.sortId ||
      a.lineOrder - b.lineOrder
  );

  return lines;
}

export function buildGeneralLedgerReport(
  snapshot: Pick<AgencySnapshot, 'payments' | 'expenses'>,
  bounds: Pick<DateRangeBounds, 'startDate' | 'endDate'>,
  accountFilter: 'all' | AccountCode = 'all'
): GeneralLedgerReportData {
  const allLines = buildAllJournalLines(snapshot.payments, snapshot.expenses);
  const selectedAccount =
    accountFilter === 'all' ? null : ACCOUNT_MAP.get(accountFilter) ?? null;

  let openingSigned = 0;
  if (selectedAccount && bounds.startDate) {
    for (const line of allLines) {
      if (line.accountCode !== selectedAccount.code) continue;
      if (/^\d{4}-\d{2}-\d{2}$/.test(line.date) && line.date < bounds.startDate) {
        openingSigned += line.debit - line.credit;
      }
    }
  }

  const openingBalance = selectedAccount
    ? roundMoney(
        selectedAccount.normalSide === 'debit' ? openingSigned : -openingSigned
      )
    : 0;

  let running = openingBalance;
  let totalDebits = 0;
  let totalCredits = 0;
  const rows: GeneralLedgerRow[] = [];

  for (const line of allLines) {
    if (selectedAccount && line.accountCode !== selectedAccount.code) continue;
    if (!isIsoDateWithinBounds(line.date, bounds)) continue;

    totalDebits += line.debit;
    totalCredits += line.credit;

    let rowRunning: number | null = null;
    if (selectedAccount) {
      const delta =
        selectedAccount.normalSide === 'debit'
          ? line.debit - line.credit
          : line.credit - line.debit;
      running = roundMoney(running + delta);
      rowRunning = running;
    }

    rows.push({
      entryId: line.entryId,
      date: line.date || '—',
      sourceType: line.sourceType,
      sourceLabel: line.sourceLabel,
      accountCode: line.accountCode,
      accountName: line.accountName,
      description: line.description,
      counterparty: line.counterparty,
      reference: line.reference,
      debit: line.debit,
      credit: line.credit,
      runningBalance: rowRunning,
    });
  }

  const roundedDebits = roundMoney(totalDebits);
  const roundedCredits = roundMoney(totalCredits);

  return {
    accountFilter,
    selectedAccount,
    openingBalance,
    closingBalance: selectedAccount ? roundMoney(running) : 0,
    totalDebits: roundedDebits,
    totalCredits: roundedCredits,
    isBalanced: Math.abs(roundedDebits - roundedCredits) < 0.005,
    entryCount: rows.length,
    rows,
  };
}

export function buildTrialBalanceReport(
  snapshot: Pick<AgencySnapshot, 'payments' | 'expenses' | 'bankBalances'>,
  bounds: Pick<DateRangeBounds, 'startDate' | 'endDate'>
): TrialBalanceReportData {
  const allLines = buildAllJournalLines(snapshot.payments, snapshot.expenses);
  const accumulators = new Map<
    AccountCode,
    { openingSigned: number; periodDebits: number; periodCredits: number }
  >();

  for (const acc of CHART_OF_ACCOUNTS) {
    accumulators.set(acc.code, {
      openingSigned: 0,
      periodDebits: 0,
      periodCredits: 0,
    });
  }

  for (const line of allLines) {
    const stats = accumulators.get(line.accountCode);
    if (!stats) continue;

    if (
      bounds.startDate &&
      /^\d{4}-\d{2}-\d{2}$/.test(line.date) &&
      line.date < bounds.startDate
    ) {
      stats.openingSigned += line.debit - line.credit;
    } else if (isIsoDateWithinBounds(line.date, bounds)) {
      stats.periodDebits += line.debit;
      stats.periodCredits += line.credit;
    }
  }

  let totalOpeningDebits = 0;
  let totalOpeningCredits = 0;
  let totalPeriodDebits = 0;
  let totalPeriodCredits = 0;
  let totalEndingDebits = 0;
  let totalEndingCredits = 0;

  const rows: TrialBalanceRow[] = CHART_OF_ACCOUNTS.map((acc) => {
    const stats = accumulators.get(acc.code)!;
    const openingSigned = roundMoney(stats.openingSigned);
    const periodDebits = roundMoney(stats.periodDebits);
    const periodCredits = roundMoney(stats.periodCredits);
    const endingSigned = roundMoney(openingSigned + periodDebits - periodCredits);

    const openingDebit = openingSigned > 0 ? openingSigned : 0;
    const openingCredit = openingSigned < 0 ? roundMoney(Math.abs(openingSigned)) : 0;
    const endingDebit = endingSigned > 0 ? endingSigned : 0;
    const endingCredit = endingSigned < 0 ? roundMoney(Math.abs(endingSigned)) : 0;

    totalOpeningDebits += openingDebit;
    totalOpeningCredits += openingCredit;
    totalPeriodDebits += periodDebits;
    totalPeriodCredits += periodCredits;
    totalEndingDebits += endingDebit;
    totalEndingCredits += endingCredit;

    return {
      code: acc.code,
      name: acc.name,
      category: acc.category,
      normalSide: acc.normalSide,
      openingDebit,
      openingCredit,
      periodDebits,
      periodCredits,
      endingDebit,
      endingCredit,
      netSignedEnding: endingSigned,
    };
  });

  const roundedOpeningDr = roundMoney(totalOpeningDebits);
  const roundedOpeningCr = roundMoney(totalOpeningCredits);
  const roundedPeriodDr = roundMoney(totalPeriodDebits);
  const roundedPeriodCr = roundMoney(totalPeriodCredits);
  const roundedEndingDr = roundMoney(totalEndingDebits);
  const roundedEndingCr = roundMoney(totalEndingCredits);

  const bankSummary = buildBankBalancesSummary(
    snapshot.bankBalances || [],
    snapshot.payments,
    snapshot.expenses
  );

  return {
    rows,
    totalOpeningDebits: roundedOpeningDr,
    totalOpeningCredits: roundedOpeningCr,
    totalPeriodDebits: roundedPeriodDr,
    totalPeriodCredits: roundedPeriodCr,
    totalEndingDebits: roundedEndingDr,
    totalEndingCredits: roundedEndingCr,
    isPeriodBalanced: Math.abs(roundedPeriodDr - roundedPeriodCr) < 0.005,
    isEndingBalanced: Math.abs(roundedEndingDr - roundedEndingCr) < 0.005,
    bookCashBalance: bankSummary.bookCashBalance,
    recordedBankTotal: bankSummary.totalRecordedBalance,
    reconciliationVariance: bankSummary.reconciliationVariance,
  };
}

export function buildBankBalancesSummary(
  bankBalances: BankBalance[],
  payments: Payment[],
  expenses: Expense[]
): BankBalancesSummary {
  let bankSubtotal = 0;
  let mobileMoneySubtotal = 0;
  let cashSubtotal = 0;
  let latestAsOfDate = '';

  const sortedAccounts = [...bankBalances].sort(
    (a, b) =>
      b.balance - a.balance || a.accountName.localeCompare(b.accountName)
  );

  for (const acc of sortedAccounts) {
    const bal = roundMoney(Math.max(0, Number(acc.balance) || 0));
    const type: BankAccountType = acc.accountType || 'bank';
    if (type === 'bank') bankSubtotal += bal;
    else if (type === 'mobile_money') mobileMoneySubtotal += bal;
    else cashSubtotal += bal;

    if (acc.asOfDate && (!latestAsOfDate || acc.asOfDate > latestAsOfDate)) {
      latestAsOfDate = acc.asOfDate;
    }
  }

  const totalRecordedBalance = roundMoney(
    bankSubtotal + mobileMoneySubtotal + cashSubtotal
  );

  let collectedTotal = 0;
  for (const p of payments) {
    collectedTotal += Math.max(0, Number(p.paidAmount) || 0);
  }
  let expenseTotal = 0;
  for (const e of expenses) {
    expenseTotal += Math.max(0, Number(e.amount) || 0);
  }
  const bookCashBalance = roundMoney(collectedTotal - expenseTotal);
  const reconciliationVariance = roundMoney(
    totalRecordedBalance - bookCashBalance
  );

  return {
    accountCount: sortedAccounts.length,
    totalRecordedBalance,
    bankSubtotal: roundMoney(bankSubtotal),
    mobileMoneySubtotal: roundMoney(mobileMoneySubtotal),
    cashSubtotal: roundMoney(cashSubtotal),
    bookCashBalance,
    reconciliationVariance,
    latestAsOfDate,
    accounts: sortedAccounts,
  };
}

export { getBankAccountTypeLabel };

export function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '0';
  }
  if (typeof value === 'boolean') {
    return value ? 'Yes' : 'No';
  }
  let text = String(value);
  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\n\r]/.test(text)) {
    return `"${text.replaceAll('"', '""')}"`;
  }
  return text;
}

function serializeCsvRows(
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>
): string {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }
  return lines.join('\r\n');
}

export function buildReportCsv(
  tab: ReportTabId,
  snapshot: AgencySnapshot,
  bounds: DateRangeBounds,
  referenceDate: Date = new Date()
): { filename: string; csvContent: string } {
  const dateStamp = toIsoDateUtc(referenceDate);
  const filtered = filterSnapshotByPeriod(snapshot, bounds);

  if (tab === 'financial') {
    const fin = buildFinancialReport(filtered.payments, filtered.expenses);
    const headers = [
      'Month',
      'Collected Revenue (ETB)',
      'Costs CoGS (ETB)',
      'Net Agency Profit (ETB)',
      'Owner Drawings (ETB)',
      'Retained Cash (ETB)',
    ];
    const rows: Array<Array<string | number>> = fin.monthlyRows.map((m) => [
      m.label,
      m.revenue,
      m.cogs,
      m.netProfit,
      m.drawings,
      m.retained,
    ]);
    rows.push([
      `TOTAL (${bounds.label})`,
      fin.collectedRevenue,
      fin.totalCogs,
      fin.netAgencyProfit,
      fin.ownersDrawings,
      fin.retainedCashBalance,
    ]);
    return {
      filename: `nexgrid-financial-pnl-${dateStamp}.csv`,
      csvContent: serializeCsvRows(headers, rows),
    };
  }

  if (tab === 'receivables') {
    const rec = buildReceivablesAgingReport(
      snapshot.payments,
      snapshot.documents,
      referenceDate
    );
    const headers = [
      'Customer',
      'Project / Contract',
      'Due Date',
      'Contract (ETB)',
      'Paid (ETB)',
      'Balance Due (ETB)',
      'Days Overdue',
      'Aging Bucket',
    ];
    const rows = rec.rows.map((r) => [
      r.customerName,
      r.projectTitle,
      r.dueDate,
      r.contractAmount,
      r.paidAmount,
      r.balanceDue,
      r.daysOverdue,
      r.bucket,
    ]);
    return {
      filename: `nexgrid-receivables-aging-${dateStamp}.csv`,
      csvContent: serializeCsvRows(headers, rows),
    };
  }

  if (tab === 'clients') {
    const clients = buildClientRevenueReport(
      snapshot.customers,
      filtered.payments,
      snapshot.domains,
      filtered.documents,
      snapshot.projects
    );
    const headers = [
      'Client Name',
      'Company',
      'Phone',
      'Status',
      'Projects',
      'Domains',
      'Contracted (ETB)',
      'Collected (ETB)',
      'Outstanding (ETB)',
      'Collection Rate (%)',
      'Revenue Share (%)',
    ];
    const rows = clients.rows.map((r) => [
      r.customer.name,
      r.customer.company,
      r.customer.phone,
      r.customer.status,
      r.projectCount,
      r.domainCount,
      r.contractedTotal,
      r.collectedTotal,
      r.outstandingTotal,
      r.collectionRatePct,
      r.revenueSharePct,
    ]);
    return {
      filename: `nexgrid-client-revenue-${dateStamp}.csv`,
      csvContent: serializeCsvRows(headers, rows),
    };
  }

  if (tab === 'domains') {
    const dom = buildDomainPortfolioReport(snapshot.domains, referenceDate);
    const headers = [
      'Domain Name',
      'Client',
      'Registrar',
      'Expiry Date',
      'Days Remaining',
      'Status',
      'Auto Renew',
      'Renewal Fee (ETB)',
    ];
    const rows = dom.rows.map((r) => [
      r.domain.domainName,
      r.domain.customerName || 'Customer',
      r.domain.registrar,
      r.domain.expiryDate,
      r.daysRemaining,
      r.status,
      r.domain.autoRenew,
      r.domain.renewalFee,
    ]);
    return {
      filename: `nexgrid-domain-renewals-${dateStamp}.csv`,
      csvContent: serializeCsvRows(headers, rows),
    };
  }

  if (tab === 'general_ledger') {
    const gl = buildGeneralLedgerReport(snapshot, bounds, 'all');
    const headers = [
      'Date',
      'Entry ID',
      'Account Code',
      'Account Name',
      'Type',
      'Description',
      'Counterparty',
      'Reference',
      'Debit (ETB)',
      'Credit (ETB)',
    ];
    const rows: Array<Array<string | number>> = gl.rows.map((r) => [
      r.date,
      r.entryId,
      r.accountCode,
      r.accountName,
      r.sourceLabel,
      r.description,
      r.counterparty,
      r.reference,
      r.debit,
      r.credit,
    ]);
    rows.push([
      '',
      '',
      '',
      `TOTAL (${bounds.label})`,
      '',
      '',
      '',
      gl.isBalanced ? 'Balanced' : 'Unbalanced',
      gl.totalDebits,
      gl.totalCredits,
    ]);
    return {
      filename: `nexgrid-general-ledger-${dateStamp}.csv`,
      csvContent: serializeCsvRows(headers, rows),
    };
  }

  if (tab === 'trial_balance') {
    const tb = buildTrialBalanceReport(snapshot, bounds);
    const headers = [
      'Account Code',
      'Account Name',
      'Category',
      'Opening Debit (ETB)',
      'Opening Credit (ETB)',
      'Period Debits (ETB)',
      'Period Credits (ETB)',
      'Ending Debit (ETB)',
      'Ending Credit (ETB)',
    ];
    const rows: Array<Array<string | number>> = tb.rows.map((r) => [
      r.code,
      r.name,
      r.category.toUpperCase(),
      r.openingDebit,
      r.openingCredit,
      r.periodDebits,
      r.periodCredits,
      r.endingDebit,
      r.endingCredit,
    ]);
    rows.push([
      '',
      `TOTAL (${bounds.label})`,
      tb.isEndingBalanced ? 'BALANCED' : 'OUT OF BALANCE',
      tb.totalOpeningDebits,
      tb.totalOpeningCredits,
      tb.totalPeriodDebits,
      tb.totalPeriodCredits,
      tb.totalEndingDebits,
      tb.totalEndingCredits,
    ]);
    return {
      filename: `nexgrid-trial-balance-${dateStamp}.csv`,
      csvContent: serializeCsvRows(headers, rows),
    };
  }

  if (tab === 'bank_balances') {
    const bankSummary = buildBankBalancesSummary(
      snapshot.bankBalances || [],
      snapshot.payments,
      snapshot.expenses
    );
    const headers = [
      'Account Name',
      'Bank / Provider',
      'Account Holder',
      'Type',
      'Account / Wallet #',
      'Branch / Wallet Tier',
      'SWIFT / Shortcode',
      'Status',
      'As-Of Date',
      'Recorded Balance (ETB)',
      'Notes',
    ];
    const rows: Array<Array<string | number>> = bankSummary.accounts.map((acc) => [
      acc.accountName,
      acc.bankName,
      acc.accountHolder || '',
      getBankAccountTypeLabel(acc.accountType),
      acc.accountNumber,
      acc.branchName || '',
      acc.swiftOrShortcode || '',
      acc.status === 'inactive' ? 'Inactive' : 'Active',
      acc.asOfDate,
      acc.balance,
      acc.notes,
    ]);
    rows.push([
      'TOTAL RECORDED BANK & CASH',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      bankSummary.latestAsOfDate || dateStamp,
      bankSummary.totalRecordedBalance,
      `Book Cash (1010): ${bankSummary.bookCashBalance} | Variance: ${bankSummary.reconciliationVariance}`,
    ]);
    return {
      filename: `nexgrid-bank-balances-${dateStamp}.csv`,
      csvContent: serializeCsvRows(headers, rows),
    };
  }

  const ops = buildOperationsReport(filtered.documents, filtered.smsLogs);
  const headers = [
    'Section',
    'Metric',
    'Count',
    'Value / Detail',
  ];
  const rows: Array<Array<string | number>> = [
    ['Quotes', 'Total Quotes Issued', ops.totalQuotes, ops.quotedValue],
    ['Quotes', 'Accepted Quotes', ops.acceptedQuotes, ops.acceptedValue],
    ['Quotes', 'Declined Quotes', ops.declinedQuotes, `${ops.quoteWinRatePct}% win rate`],
    ['Invoices', 'Total Invoices', ops.totalInvoices, ops.invoicedValue],
    ['Invoices', 'Collected on Invoices', ops.paidInvoices, ops.invoicedCollected],
    ['Invoices', 'Outstanding on Invoices', ops.overdueInvoices, ops.invoicedOutstanding],
    ['Invoices', 'Tax Billed (ETB)', ops.totalInvoices, ops.taxCollectedOrBilled],
    ...ops.smsByCategory.map((c) => [
      'SMS Dispatches',
      c.label,
      c.total,
      `Gateway: ${c.sentCount} / Manual: ${c.loggedCount} / Failed: ${c.failedCount}`,
    ]),
  ];
  return {
    filename: `nexgrid-pipeline-sms-report-${dateStamp}.csv`,
    csvContent: serializeCsvRows(headers, rows),
  };
}

export interface ReportPdfSummaryCard {
  label: string;
  value: string;
}

export interface ReportPdfSection {
  heading: string;
  headers: string[];
  colAligns?: Array<'left' | 'right'>;
  rows: string[][];
  totalsRow?: string[];
}

export interface ReportPdfExportPayload {
  filename: string;
  title: string;
  subtitle: string;
  orientation: 'portrait' | 'landscape';
  summaryCards: ReportPdfSummaryCard[];
  sections: ReportPdfSection[];
}

export function buildReportPdfPayload(
  tab: ReportTabId,
  snapshot: AgencySnapshot,
  bounds: DateRangeBounds,
  glAccountFilter: 'all' | AccountCode = 'all',
  referenceDate: Date = new Date()
): ReportPdfExportPayload {
  const dateStamp = toIsoDateUtc(referenceDate);
  const filtered = filterSnapshotByPeriod(snapshot, bounds);

  if (tab === 'financial') {
    const fin = buildFinancialReport(filtered.payments, filtered.expenses);
    return {
      filename: `nexgrid-financial-pnl-${dateStamp}.pdf`,
      title: 'Financial P&L Report',
      subtitle: `Period: ${bounds.label} · Generated ${dateStamp}`,
      orientation: 'portrait',
      summaryCards: [
        { label: 'Collected Revenue', value: formatMoney(fin.collectedRevenue) },
        { label: 'Direct CoGS', value: formatMoney(fin.totalCogs) },
        { label: 'Net Agency Profit', value: formatMoney(fin.netAgencyProfit) },
        { label: 'Retained Cash', value: formatMoney(fin.retainedCashBalance) },
      ],
      sections: [
        {
          heading: 'Monthly Cashflow Breakdown',
          headers: ['Month', 'Collected', 'CoGS', 'Net Profit', 'Drawings', 'Retained'],
          colAligns: ['left', 'right', 'right', 'right', 'right', 'right'],
          rows: fin.monthlyRows.map((m) => [
            m.label,
            formatMoney(m.revenue),
            formatMoney(m.cogs),
            formatMoney(m.netProfit),
            formatMoney(m.drawings),
            formatMoney(m.retained),
          ]),
          totalsRow: [
            `Total (${bounds.label})`,
            formatMoney(fin.collectedRevenue),
            formatMoney(fin.totalCogs),
            formatMoney(fin.netAgencyProfit),
            formatMoney(fin.ownersDrawings),
            formatMoney(fin.retainedCashBalance),
          ],
        },
        {
          heading: 'Collections by Payment Method',
          headers: ['Method', 'Payments', 'Collected Amount', 'Share'],
          colAligns: ['left', 'right', 'right', 'right'],
          rows: fin.paymentMethods.map((pm) => [
            pm.method,
            String(pm.count),
            formatMoney(pm.collectedAmount),
            `${pm.sharePct}%`,
          ]),
        },
      ],
    };
  }

  if (tab === 'general_ledger') {
    const gl = buildGeneralLedgerReport(snapshot, bounds, glAccountFilter);
    return {
      filename: `nexgrid-general-ledger-${dateStamp}.pdf`,
      title: 'General Ledger',
      subtitle: `Period: ${bounds.label} · Account: ${
        gl.selectedAccount
          ? `${gl.selectedAccount.code} ${gl.selectedAccount.name}`
          : 'All Accounts'
      } · Generated ${dateStamp}`,
      orientation: 'landscape',
      summaryCards: [
        { label: 'Journal Lines', value: String(gl.entryCount) },
        { label: 'Period Debits', value: formatMoney(gl.totalDebits) },
        { label: 'Period Credits', value: formatMoney(gl.totalCredits) },
        { label: 'Status', value: gl.isBalanced ? 'Balanced' : 'Unbalanced' },
      ],
      sections: [
        {
          heading: 'Journal Entries',
          headers: [
            'Date',
            'Entry ID',
            'Account',
            'Description',
            'Counterparty',
            'Debit',
            'Credit',
          ],
          colAligns: ['left', 'left', 'left', 'left', 'left', 'right', 'right'],
          rows: gl.rows.map((r) => [
            r.date,
            r.entryId,
            `${r.accountCode} ${r.accountName}`,
            r.description,
            r.counterparty || '-',
            r.debit > 0 ? formatMoney(r.debit) : '-',
            r.credit > 0 ? formatMoney(r.credit) : '-',
          ]),
          totalsRow: [
            '',
            '',
            `Total (${bounds.label})`,
            '',
            gl.isBalanced ? 'Balanced' : 'Unbalanced',
            formatMoney(gl.totalDebits),
            formatMoney(gl.totalCredits),
          ],
        },
      ],
    };
  }

  if (tab === 'trial_balance') {
    const tb = buildTrialBalanceReport(snapshot, bounds);
    return {
      filename: `nexgrid-trial-balance-${dateStamp}.pdf`,
      title: 'Trial Balance',
      subtitle: `Period: ${bounds.label} · Generated ${dateStamp}`,
      orientation: 'landscape',
      summaryCards: [
        { label: 'Period Debits', value: formatMoney(tb.totalPeriodDebits) },
        { label: 'Period Credits', value: formatMoney(tb.totalPeriodCredits) },
        { label: 'Ending Debits', value: formatMoney(tb.totalEndingDebits) },
        {
          label: 'Bank vs Book Variance',
          value: formatMoney(tb.reconciliationVariance),
        },
      ],
      sections: [
        {
          heading: 'Account Trial Balance',
          headers: [
            'Code',
            'Account Name',
            'Category',
            'Opening Dr',
            'Opening Cr',
            'Period Dr',
            'Period Cr',
            'Closing Dr',
            'Closing Cr',
          ],
          colAligns: [
            'left',
            'left',
            'left',
            'right',
            'right',
            'right',
            'right',
            'right',
            'right',
          ],
          rows: tb.rows.map((r) => [
            r.code,
            r.name,
            r.category.toUpperCase(),
            formatMoney(r.openingDebit),
            formatMoney(r.openingCredit),
            formatMoney(r.periodDebits),
            formatMoney(r.periodCredits),
            formatMoney(r.endingDebit),
            formatMoney(r.endingCredit),
          ]),
          totalsRow: [
            '',
            `Total (${bounds.label})`,
            tb.isEndingBalanced ? 'BALANCED' : 'UNBALANCED',
            formatMoney(tb.totalOpeningDebits),
            formatMoney(tb.totalOpeningCredits),
            formatMoney(tb.totalPeriodDebits),
            formatMoney(tb.totalPeriodCredits),
            formatMoney(tb.totalEndingDebits),
            formatMoney(tb.totalEndingCredits),
          ],
        },
      ],
    };
  }

  if (tab === 'bank_balances') {
    const bankSummary = buildBankBalancesSummary(
      snapshot.bankBalances || [],
      snapshot.payments,
      snapshot.expenses
    );
    return {
      filename: `nexgrid-bank-balances-${dateStamp}.pdf`,
      title: 'Bank & Cash Balances Reconciliation',
      subtitle: `Snapshot as of ${bankSummary.latestAsOfDate || dateStamp}`,
      orientation: 'landscape',
      summaryCards: [
        {
          label: 'Total Recorded Cash',
          value: formatMoney(bankSummary.totalRecordedBalance),
        },
        { label: 'Book Cash (1010)', value: formatMoney(bankSummary.bookCashBalance) },
        {
          label: 'Reconciliation Variance',
          value: formatMoney(bankSummary.reconciliationVariance),
        },
        { label: 'Accounts', value: String(bankSummary.accountCount) },
      ],
      sections: [
        {
          heading: 'Recorded Bank, Mobile Money & Cash Accounts',
          headers: [
            'Account Name',
            'Institution / Provider',
            'Type',
            'Account / Wallet #',
            'Status',
            'As-Of Date',
            'Balance',
          ],
          colAligns: ['left', 'left', 'left', 'left', 'left', 'left', 'right'],
          rows: bankSummary.accounts.map((acc) => [
            acc.accountName,
            acc.bankName,
            getBankAccountTypeLabel(acc.accountType),
            acc.accountNumber,
            acc.status === 'inactive' ? 'Inactive' : 'Active',
            acc.asOfDate,
            formatMoney(acc.balance),
          ]),
          totalsRow: [
            'Total Recorded Balance',
            '',
            '',
            '',
            '',
            bankSummary.latestAsOfDate || dateStamp,
            formatMoney(bankSummary.totalRecordedBalance),
          ],
        },
      ],
    };
  }

  if (tab === 'receivables') {
    const rec = buildReceivablesAgingReport(
      snapshot.payments,
      snapshot.documents,
      referenceDate
    );
    return {
      filename: `nexgrid-receivables-aging-${dateStamp}.pdf`,
      title: 'Receivables Aging Report',
      subtitle: `Point-in-time receivables as of ${dateStamp}`,
      orientation: 'portrait',
      summaryCards: [
        { label: 'Total Outstanding', value: formatMoney(rec.totalOutstanding) },
        { label: 'Overdue Amount', value: formatMoney(rec.overdueAmount) },
        { label: 'Current Balance', value: formatMoney(rec.currentAmount) },
        { label: 'Open Contracts', value: String(rec.openContractsCount) },
      ],
      sections: [
        {
          heading: 'Aging Buckets',
          headers: ['Bucket', 'Contracts', 'Balance Due'],
          colAligns: ['left', 'right', 'right'],
          rows: rec.buckets.map((b) => [
            b.label,
            String(b.count),
            formatMoney(b.amount),
          ]),
        },
        {
          heading: 'Open Client Balances',
          headers: ['Customer', 'Project / Contract', 'Due Date', 'Paid', 'Balance Due'],
          colAligns: ['left', 'left', 'left', 'right', 'right'],
          rows: rec.rows.map((r) => [
            r.customerName,
            r.projectTitle,
            r.dueDate || '-',
            formatMoney(r.paidAmount),
            formatMoney(r.balanceDue),
          ]),
          totalsRow: [
            'Total Open Receivables',
            `${rec.openContractsCount} contracts`,
            '',
            '',
            formatMoney(rec.totalOutstanding),
          ],
        },
      ],
    };
  }

  if (tab === 'clients') {
    const clients = buildClientRevenueReport(
      snapshot.customers,
      filtered.payments,
      snapshot.domains,
      filtered.documents,
      snapshot.projects
    );
    return {
      filename: `nexgrid-client-revenue-${dateStamp}.pdf`,
      title: 'Client Revenue Report',
      subtitle: `Period: ${bounds.label} · Generated ${dateStamp}`,
      orientation: 'landscape',
      summaryCards: [
        { label: 'Total Clients', value: String(clients.totalClients) },
        { label: 'Active Clients', value: String(clients.activeClients) },
        { label: 'Total Collected', value: formatMoney(clients.totalCollected) },
        { label: 'Total Outstanding', value: formatMoney(clients.totalOutstanding) },
      ],
      sections: [
        {
          heading: 'Revenue by Client',
          headers: [
            'Client',
            'Company',
            'Projects',
            'Domains',
            'Contracted',
            'Collected',
            'Outstanding',
            'Share',
          ],
          colAligns: ['left', 'left', 'right', 'right', 'right', 'right', 'right', 'right'],
          rows: clients.rows.map((r) => [
            r.customer.name,
            r.customer.company || '-',
            String(r.projectCount),
            String(r.domainCount),
            formatMoney(r.contractedTotal),
            formatMoney(r.collectedTotal),
            formatMoney(r.outstandingTotal),
            `${r.revenueSharePct}%`,
          ]),
          totalsRow: [
            `Total (${clients.totalClients} clients)`,
            '',
            '',
            '',
            '',
            formatMoney(clients.totalCollected),
            formatMoney(clients.totalOutstanding),
            '100%',
          ],
        },
      ],
    };
  }

  if (tab === 'domains') {
    const dom = buildDomainPortfolioReport(snapshot.domains, referenceDate);
    return {
      filename: `nexgrid-domain-renewals-${dateStamp}.pdf`,
      title: 'Domain Portfolio & Renewal Schedule',
      subtitle: `Snapshot as of ${dateStamp}`,
      orientation: 'portrait',
      summaryCards: [
        { label: 'Total Domains', value: String(dom.totalDomains) },
        { label: 'Due <= 30 Days', value: formatMoney(dom.dueWithin30DaysFee) },
        { label: 'Due <= 90 Days', value: formatMoney(dom.dueWithin90DaysFee) },
        { label: 'Annual Portfolio', value: formatMoney(dom.annualPortfolioFee) },
      ],
      sections: [
        {
          heading: 'Domain Renewal Schedule',
          headers: ['Domain', 'Client', 'Registrar', 'Expiry Date', 'Days Left', 'Fee'],
          colAligns: ['left', 'left', 'left', 'left', 'right', 'right'],
          rows: dom.rows.map((r) => [
            r.domain.domainName,
            r.domain.customerName || 'Customer',
            r.domain.registrar,
            r.domain.expiryDate,
            String(r.daysRemaining),
            formatMoney(r.domain.renewalFee),
          ]),
          totalsRow: [
            `Total (${dom.totalDomains} domains)`,
            '',
            '',
            '',
            '',
            formatMoney(dom.annualPortfolioFee),
          ],
        },
      ],
    };
  }

  const ops = buildOperationsReport(filtered.documents, filtered.smsLogs);
  return {
    filename: `nexgrid-pipeline-sms-report-${dateStamp}.pdf`,
    title: 'Pipeline & SMS Operations Report',
    subtitle: `Period: ${bounds.label} · Generated ${dateStamp}`,
    orientation: 'portrait',
    summaryCards: [
      { label: 'Quotes Issued', value: String(ops.totalQuotes) },
      { label: 'Quote Win Rate', value: `${ops.quoteWinRatePct}%` },
      { label: 'Invoices Billed', value: formatMoney(ops.invoicedValue) },
      { label: 'SMS Dispatches', value: String(ops.totalSms) },
    ],
    sections: [
      {
        heading: 'Quotes & Invoices Summary',
        headers: ['Category', 'Metric', 'Count', 'Amount / Detail'],
        colAligns: ['left', 'left', 'right', 'right'],
        rows: [
          ['Quotes', 'Total Quotes Issued', String(ops.totalQuotes), formatMoney(ops.quotedValue)],
          ['Quotes', 'Accepted Quotes', String(ops.acceptedQuotes), formatMoney(ops.acceptedValue)],
          ['Quotes', 'Declined Quotes', String(ops.declinedQuotes), `${ops.quoteWinRatePct}% win rate`],
          ['Invoices', 'Total Invoices', String(ops.totalInvoices), formatMoney(ops.invoicedValue)],
          ['Invoices', 'Collected on Invoices', String(ops.paidInvoices), formatMoney(ops.invoicedCollected)],
          ['Invoices', 'Outstanding on Invoices', String(ops.overdueInvoices), formatMoney(ops.invoicedOutstanding)],
          ['Invoices', 'Tax Billed', String(ops.totalInvoices), formatMoney(ops.taxCollectedOrBilled)],
        ],
      },
      {
        heading: 'SMS Delivery Breakdown',
        headers: ['Category', 'Total', 'Gateway Sent', 'Manual Logged', 'Failed'],
        colAligns: ['left', 'right', 'right', 'right', 'right'],
        rows: ops.smsByCategory.map((c) => [
          c.label,
          String(c.total),
          String(c.sentCount),
          String(c.loggedCount),
          String(c.failedCount),
        ]),
      },
    ],
  };
}

