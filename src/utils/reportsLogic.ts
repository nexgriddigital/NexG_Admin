import type {
  AgencySnapshot,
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
  getDomainExpiryStatus,
  parsePaymentMethod,
  SMS_TEMPLATE_DEFINITIONS,
  type DomainExpiryStatus,
} from './nexgridLogic';

export type ReportTabId =
  | 'financial'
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
