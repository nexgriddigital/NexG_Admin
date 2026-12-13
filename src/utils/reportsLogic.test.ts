import test from 'node:test';
import assert from 'node:assert/strict';
import type { AgencySnapshot } from '../types';
import {
  buildBankBalancesSummary,
  buildClientRevenueReport,
  buildDomainPortfolioReport,
  buildFinancialReport,
  buildGeneralLedgerReport,
  buildOperationsReport,
  buildReceivablesAgingReport,
  buildReportCsv,
  buildReportPdfPayload,
  buildTrialBalanceReport,
  escapeCsvCell,
  filterSnapshotByPeriod,
  resolveReportDateRange,
} from './reportsLogic';

const SAMPLE_SNAPSHOT: AgencySnapshot = {
  customers: [
    {
      id: 1,
      name: 'Dawit Bekele',
      phone: '+251911245890',
      email: 'dawit@bekelearch.com',
      address: 'Bole',
      company: 'Bekele Architecture',
      notes: '',
      status: 'active',
      createdAt: '2026-10-01T10:00:00.000Z',
    },
    {
      id: 2,
      name: 'Sara Tadesse',
      phone: '+251922674312',
      email: 'sara@selamclinic.com',
      address: 'Kazanchis',
      company: 'Selam Clinic',
      notes: '',
      status: 'active',
      createdAt: '2026-11-01T10:00:00.000Z',
    },
  ],
  projects: [
    {
      id: 1,
      customerId: 1,
      customerName: 'Dawit Bekele',
      name: 'Architecture Portfolio',
      status: 'completed',
      budget: 2000,
      startDate: '2026-10-01',
      deadlineDate: '2026-10-15',
      description: '',
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 2,
      customerId: 2,
      customerName: 'Sara Tadesse',
      name: 'Clinic Portal',
      status: 'active',
      budget: 3000,
      startDate: '2026-11-01',
      deadlineDate: '2026-11-10',
      description: '',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 3,
      customerId: 2,
      customerName: 'Sara Tadesse',
      name: 'Phase 2 Booking',
      status: 'planning',
      budget: 1500,
      startDate: '2026-11-28',
      deadlineDate: '2026-12-20',
      description: '',
      createdAt: '2026-11-28T00:00:00.000Z',
    },
  ],
  payments: [
    {
      id: 1,
      customerId: 1,
      customerName: 'Dawit Bekele',
      customerPhone: '+251911245890',
      projectTitle: 'Architecture Portfolio',
      contractAmount: 2000,
      paidAmount: 2000,
      dueDate: '2026-10-15',
      paidDate: '2026-10-14',
      method: 'Bank Transfer — Commercial Bank of Ethiopia (CBE-1)',
      reference: 'CBE-1',
      notes: '',
      status: 'paid',
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 2,
      customerId: 2,
      customerName: 'Sara Tadesse',
      customerPhone: '+251922674312',
      projectTitle: 'Clinic Portal',
      contractAmount: 3000,
      paidAmount: 1000,
      dueDate: '2026-11-10',
      paidDate: '2026-11-05',
      method: 'Telebirr',
      reference: 'TL-99',
      notes: '',
      status: 'overdue',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 3,
      customerId: 2,
      customerName: 'Sara Tadesse',
      customerPhone: '+251922674312',
      projectTitle: 'Phase 2 Booking',
      contractAmount: 1500,
      paidAmount: 0,
      dueDate: '2026-12-20',
      paidDate: '',
      method: 'Cash',
      reference: '',
      notes: '',
      status: 'pending',
      createdAt: '2026-11-28T00:00:00.000Z',
    },
  ],
  domains: [
    {
      id: 1,
      customerId: 1,
      customerName: 'Dawit Bekele',
      customerPhone: '+251911245890',
      domainName: 'bekelearch.com',
      registrar: 'Namecheap',
      registrationDate: '2025-11-25',
      expiryDate: '2026-11-28',
      renewalFee: 500,
      autoRenew: false,
      notes: '',
      createdAt: '2026-10-01T00:00:00.000Z',
    },
    {
      id: 2,
      customerId: 2,
      customerName: 'Sara Tadesse',
      customerPhone: '+251922674312',
      domainName: 'selamclinic.com',
      registrar: 'Cloudflare',
      registrationDate: '2026-01-01',
      expiryDate: '2026-12-15',
      renewalFee: 700,
      autoRenew: true,
      notes: '',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
    {
      id: 3,
      customerId: 2,
      customerName: 'Sara Tadesse',
      customerPhone: '+251922674312',
      domainName: 'selamcare.et',
      registrar: 'Ethio Telecom',
      registrationDate: '2026-05-01',
      expiryDate: '2027-05-01',
      renewalFee: 1200,
      autoRenew: false,
      notes: '',
      createdAt: '2026-11-01T00:00:00.000Z',
    },
  ],
  expenses: [
    {
      id: 1,
      category: 'cogs',
      title: 'DigitalOcean Cluster',
      amount: 400,
      expenseDate: '2026-10-20',
      vendorOrRecipient: 'DigitalOcean',
      projectRef: 'Architecture Portfolio',
      notes: '',
      createdAt: '2026-10-20T00:00:00.000Z',
    },
    {
      id: 2,
      category: 'drawings',
      title: 'Owner Living Draw',
      amount: 600,
      expenseDate: '2026-11-18',
      vendorOrRecipient: 'Amanueal Getahun',
      projectRef: '',
      notes: '',
      createdAt: '2026-11-18T00:00:00.000Z',
    },
  ],
  smsLogs: [
    {
      id: 1,
      customerId: 1,
      recipientName: 'Dawit Bekele',
      phone: '+251911245890',
      category: 'expiry_reminder',
      message: 'Domain expires soon',
      status: 'sent',
      providerInfo: 'TEXTBEE (HTTP 201)',
      sentByName: 'Amanueal Getahun',
      createdAt: '2026-11-29T08:00:00.000Z',
    },
    {
      id: 2,
      customerId: 2,
      recipientName: 'Sara Tadesse',
      phone: '+251922674312',
      category: 'payment_reminder',
      message: 'Balance due',
      status: 'failed',
      providerInfo: 'Relay offline',
      sentByName: 'Amanueal Getahun',
      createdAt: '2026-11-12T08:00:00.000Z',
    },
  ],
  documents: [
    {
      id: 1,
      docType: 'quote',
      docNumber: 'QT-2026-001',
      customerId: 1,
      customerName: 'Dawit Bekele',
      title: 'Portfolio Quote',
      issueDate: '2026-10-05',
      dueOrValidDate: '2026-10-20',
      status: 'accepted',
      baseStatus: 'accepted',
      discountAmount: 0,
      taxRate: 0,
      paidAmount: 0,
      subtotal: 2000,
      taxAmount: 0,
      totalAmount: 2000,
      notes: '',
      items: [{ description: 'UI Build', quantity: 1, unitPrice: 2000 }],
      createdAt: '2026-10-05T00:00:00.000Z',
    },
    {
      id: 2,
      docType: 'invoice',
      docNumber: 'INV-2026-001',
      customerId: 2,
      customerName: 'Sara Tadesse',
      title: 'Clinic Invoice',
      issueDate: '2026-11-01',
      dueOrValidDate: '2026-11-10',
      status: 'overdue',
      baseStatus: 'sent',
      discountAmount: 0,
      taxRate: 15,
      paidAmount: 1000,
      subtotal: 2608.7,
      taxAmount: 391.3,
      totalAmount: 3000,
      notes: '',
      items: [{ description: 'Clinic App', quantity: 1, unitPrice: 2608.7 }],
      createdAt: '2026-11-01T00:00:00.000Z',
    },
  ],
  bankBalances: [
    {
      id: 1,
      accountName: 'CBE Agency Operating',
      bankName: 'Commercial Bank of Ethiopia',
      accountNumber: '1000123456789',
      accountHolder: 'Nexgrid Digital Solutions',
      branchName: 'Bole Branch',
      swiftOrShortcode: 'CBETETAA',
      accountType: 'bank',
      balance: 1600,
      asOfDate: '2026-11-30',
      status: 'active',
      notes: 'Primary bank account',
      createdAt: '2026-11-30T00:00:00.000Z',
    },
    {
      id: 2,
      accountName: 'Telebirr Merchant',
      bankName: 'Ethio Telecom Telebirr',
      accountNumber: '+251911000111',
      accountHolder: 'Nexgrid Digital Solutions',
      branchName: 'Telebirr Merchant / SuperApp',
      swiftOrShortcode: '*127#',
      accountType: 'mobile_money',
      balance: 400,
      asOfDate: '2026-11-30',
      status: 'active',
      notes: 'Digital collections wallet',
      createdAt: '2026-11-30T00:00:00.000Z',
    },
  ],
};

test('resolveReportDateRange calculates month, quarter, ytd, and custom ranges accurately', () => {
  const ref = new Date('2026-12-01T12:00:00Z');
  const monthBounds = resolveReportDateRange('this_month', '', '', ref);
  assert.equal(monthBounds.startDate, '2026-12-01');
  assert.equal(monthBounds.endDate, '2026-12-31');

  const quarterBounds = resolveReportDateRange('this_quarter', '', '', ref);
  assert.equal(quarterBounds.startDate, '2026-10-01');
  assert.equal(quarterBounds.endDate, '2026-12-31');
  assert.equal(quarterBounds.label, 'Q4 2026');

  const swappedCustom = resolveReportDateRange('custom', '2026-11-30', '2026-11-01', ref);
  assert.equal(swappedCustom.startDate, '2026-11-01');
  assert.equal(swappedCustom.endDate, '2026-11-30');
});

test('filterSnapshotByPeriod and buildFinancialReport compute P&L, monthly trend, and payment methods', () => {
  const allFin = buildFinancialReport(
    SAMPLE_SNAPSHOT.payments,
    SAMPLE_SNAPSHOT.expenses
  );
  assert.equal(allFin.contractedValue, 6500);
  assert.equal(allFin.collectedRevenue, 3000);
  assert.equal(allFin.outstandingReceivables, 3500);
  assert.equal(allFin.totalCogs, 400);
  assert.equal(allFin.netAgencyProfit, 2600);
  assert.equal(allFin.ownersDrawings, 600);
  assert.equal(allFin.retainedCashBalance, 2000);
  assert.equal(allFin.monthlyRows.length, 2);
  assert.equal(allFin.monthlyRows[0].month, '2026-10');
  assert.equal(allFin.monthlyRows[0].revenue, 2000);
  assert.equal(allFin.monthlyRows[0].cogs, 400);
  assert.equal(allFin.monthlyRows[1].month, '2026-11');
  assert.equal(allFin.monthlyRows[1].drawings, 600);

  assert.equal(allFin.paymentMethods[0].method, 'Bank Transfer');
  assert.equal(allFin.paymentMethods[0].collectedAmount, 2000);
  assert.equal(allFin.paymentMethods[1].method, 'Telebirr');

  const novOnly = filterSnapshotByPeriod(SAMPLE_SNAPSHOT, {
    startDate: '2026-11-01',
    endDate: '2026-11-30',
  });
  const novFin = buildFinancialReport(novOnly.payments, novOnly.expenses);
  assert.equal(novFin.collectedRevenue, 1000);
  assert.equal(novFin.totalCogs, 0);
  assert.equal(novFin.ownersDrawings, 600);
});

test('buildReceivablesAgingReport classifies current and overdue buckets cleanly', () => {
  const ref = new Date('2026-12-01T12:00:00Z');
  const report = buildReceivablesAgingReport(
    SAMPLE_SNAPSHOT.payments,
    SAMPLE_SNAPSHOT.documents,
    ref
  );
  assert.equal(report.totalOutstanding, 3500);
  assert.equal(report.overdueAmount, 2000);
  assert.equal(report.currentAmount, 1500);
  assert.equal(report.openContractsCount, 2);
  assert.equal(report.overdueContractsCount, 1);
  assert.equal(report.rows[0].projectTitle, 'Clinic Portal');
  assert.equal(report.rows[0].daysOverdue, 21);
  assert.equal(report.rows[0].bucket, '1_30');
  assert.equal(report.rows[1].bucket, 'current');
  assert.equal(report.unpaidInvoicesTotal, 2000);
});

test('buildClientRevenueReport, buildDomainPortfolioReport, and buildOperationsReport compute accurate metrics', () => {
  const ref = new Date('2026-12-01T12:00:00Z');
  const clients = buildClientRevenueReport(
    SAMPLE_SNAPSHOT.customers,
    SAMPLE_SNAPSHOT.payments,
    SAMPLE_SNAPSHOT.domains,
    SAMPLE_SNAPSHOT.documents,
    SAMPLE_SNAPSHOT.projects
  );
  assert.equal(clients.totalClients, 2);
  assert.equal(clients.rows[0].customer.name, 'Dawit Bekele');
  assert.equal(clients.rows[0].projectCount, 1);
  assert.equal(clients.rows[0].revenueSharePct, 66.7);
  assert.equal(clients.rows[1].customer.name, 'Sara Tadesse');
  assert.equal(clients.rows[1].projectCount, 2);
  assert.equal(clients.rows[1].outstandingTotal, 3500);

  const domains = buildDomainPortfolioReport(SAMPLE_SNAPSHOT.domains, ref);
  assert.equal(domains.totalDomains, 3);
  assert.equal(domains.expiredCount, 1);
  assert.equal(domains.expiringSoonCount, 1);
  assert.equal(domains.healthyCount, 1);
  assert.equal(domains.dueWithin30DaysFee, 1200);
  assert.equal(domains.annualPortfolioFee, 2400);

  const ops = buildOperationsReport(
    SAMPLE_SNAPSHOT.documents,
    SAMPLE_SNAPSHOT.smsLogs
  );
  assert.equal(ops.totalQuotes, 1);
  assert.equal(ops.acceptedQuotes, 1);
  assert.equal(ops.quoteWinRatePct, 100);
  assert.equal(ops.totalInvoices, 1);
  assert.equal(ops.invoicedOutstanding, 2000);
  assert.equal(ops.taxCollectedOrBilled, 391.3);
  assert.equal(ops.totalSms, 2);
  assert.equal(ops.sentToGatewaySms, 1);
  assert.equal(ops.failedSms, 1);
});

test('escapeCsvCell neutralizes spreadsheet formula injection and buildReportCsv outputs valid CSV', () => {
  assert.equal(escapeCsvCell('=CMD("calc")'), '"\'=CMD(""calc"")"');
  assert.equal(escapeCsvCell('+251911000000'), "'+251911000000");
  assert.equal(escapeCsvCell('Hello, "World"'), '"Hello, ""World"""');
  assert.equal(escapeCsvCell(1800), '1800');

  const bounds = resolveReportDateRange('all');
  const csv = buildReportCsv('financial', SAMPLE_SNAPSHOT, bounds, new Date('2026-12-01T12:00:00Z'));
  assert.match(csv.filename, /^nexgrid-financial-pnl-2026-12-01\.csv$/);
  assert.match(csv.csvContent, /Collected Revenue \(ETB\)/);
  assert.match(csv.csvContent, /TOTAL \(All Time\),3000,400,2600,600,2000/);
});

test('buildGeneralLedgerReport emits balanced double-entry lines and computes account running balances', () => {
  const allBounds = resolveReportDateRange('all');
  const glAll = buildGeneralLedgerReport(SAMPLE_SNAPSHOT, allBounds, 'all');

  // 3 contract recognitions (6) + 2 collections (4) + 2 expenses (4) = 14 lines
  assert.equal(glAll.entryCount, 14);
  assert.equal(glAll.isBalanced, true);
  assert.equal(glAll.totalDebits, glAll.totalCredits);
  assert.equal(glAll.totalDebits, 10500);
  assert.equal(glAll.rows[0].runningBalance, null);

  // November-only Cash & Bank (1010) ledger starts with Oct opening balance 2000 - 400 = 1600
  const novBounds = resolveReportDateRange('custom', '2026-11-01', '2026-11-30');
  const cashNov = buildGeneralLedgerReport(SAMPLE_SNAPSHOT, novBounds, '1010');
  assert.equal(cashNov.selectedAccount?.code, '1010');
  assert.equal(cashNov.openingBalance, 1600);
  assert.equal(cashNov.rows.length, 2); // +1000 receipt Nov 5, -600 drawing Nov 18
  assert.equal(cashNov.rows[0].runningBalance, 2600);
  assert.equal(cashNov.rows[1].runningBalance, 2000);
  assert.equal(cashNov.closingBalance, 2000);
});

test('buildTrialBalanceReport guarantees Debit == Credit across opening, period, and closing plus bank reconciliation', () => {
  const allBounds = resolveReportDateRange('all');
  const tbAll = buildTrialBalanceReport(SAMPLE_SNAPSHOT, allBounds);

  assert.equal(tbAll.isPeriodBalanced, true);
  assert.equal(tbAll.isEndingBalanced, true);
  assert.equal(tbAll.totalEndingDebits, 6500);
  assert.equal(tbAll.totalEndingCredits, 6500);

  const cashRow = tbAll.rows.find((r) => r.code === '1010')!;
  const arRow = tbAll.rows.find((r) => r.code === '1200')!;
  const revRow = tbAll.rows.find((r) => r.code === '4000')!;
  assert.equal(cashRow.endingDebit, 2000);
  assert.equal(arRow.endingDebit, 3500);
  assert.equal(revRow.endingCredit, 6500);
  assert.equal(tbAll.bookCashBalance, 2000);
  assert.equal(tbAll.recordedBankTotal, 2000);
  assert.equal(tbAll.reconciliationVariance, 0);

  const novBounds = resolveReportDateRange('custom', '2026-11-01', '2026-11-30');
  const tbNov = buildTrialBalanceReport(SAMPLE_SNAPSHOT, novBounds);
  assert.equal(tbNov.totalOpeningDebits, 2000);
  assert.equal(tbNov.totalOpeningCredits, 2000);
  assert.equal(tbNov.totalPeriodDebits, 6100);
  assert.equal(tbNov.totalPeriodCredits, 6100);
  assert.equal(tbNov.totalEndingDebits, 6500);
  assert.equal(tbNov.totalEndingCredits, 6500);
});

test('buildBankBalancesSummary and CSV exports for general_ledger, trial_balance, and bank_balances work cleanly', () => {
  const summary = buildBankBalancesSummary(
    SAMPLE_SNAPSHOT.bankBalances,
    SAMPLE_SNAPSHOT.payments,
    SAMPLE_SNAPSHOT.expenses
  );
  assert.equal(summary.accountCount, 2);
  assert.equal(summary.totalRecordedBalance, 2000);
  assert.equal(summary.bankSubtotal, 1600);
  assert.equal(summary.mobileMoneySubtotal, 400);
  assert.equal(summary.cashSubtotal, 0);
  assert.equal(summary.bookCashBalance, 2000);
  assert.equal(summary.reconciliationVariance, 0);
  assert.equal(summary.latestAsOfDate, '2026-11-30');

  const bounds = resolveReportDateRange('all');
  const ref = new Date('2026-12-01T12:00:00Z');

  const glCsv = buildReportCsv('general_ledger', SAMPLE_SNAPSHOT, bounds, ref);
  assert.equal(glCsv.filename, 'nexgrid-general-ledger-2026-12-01.csv');
  assert.match(glCsv.csvContent, /Account Code/);
  assert.match(glCsv.csvContent, /Balanced,10500,10500/);

  const tbCsv = buildReportCsv('trial_balance', SAMPLE_SNAPSHOT, bounds, ref);
  assert.equal(tbCsv.filename, 'nexgrid-trial-balance-2026-12-01.csv');
  assert.match(tbCsv.csvContent, /Ending Debit \(ETB\)/);
  assert.match(tbCsv.csvContent, /BALANCED,0,0,10500,10500,6500,6500/);

  const bankCsv = buildReportCsv('bank_balances', SAMPLE_SNAPSHOT, bounds, ref);
  assert.equal(bankCsv.filename, 'nexgrid-bank-balances-2026-12-01.csv');
  assert.match(bankCsv.csvContent, /Account Holder/);
  assert.match(bankCsv.csvContent, /CBETETAA/);
  assert.match(bankCsv.csvContent, /\*127#/);
  assert.match(bankCsv.csvContent, /CBE Agency Operating/);
  assert.match(bankCsv.csvContent, /TOTAL RECORDED BANK & CASH,,,,,,,,2026-11-30,2000/);
});

test('buildReportPdfPayload builds structured PDF data for all 8 report tabs', () => {
  const bounds = resolveReportDateRange('all');
  const ref = new Date('2026-12-13T12:00:00Z');
  const tabs = [
    'financial',
    'general_ledger',
    'trial_balance',
    'bank_balances',
    'receivables',
    'clients',
    'domains',
    'operations',
  ] as const;

  for (const tab of tabs) {
    const payload = buildReportPdfPayload(tab, SAMPLE_SNAPSHOT, bounds, 'all', ref);
    assert.match(payload.filename, /^nexgrid-.*-2026-12-13\.pdf$/);
    assert.ok(payload.title.length > 0);
    assert.ok(payload.summaryCards.length === 4);
    assert.ok(payload.sections.length >= 1);
    assert.ok(payload.sections[0].headers.length >= 3);
  }
});
