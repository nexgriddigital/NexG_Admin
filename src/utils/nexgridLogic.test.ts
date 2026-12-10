import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addOneYearToIsoDate,
  buildCustomerProjectPortfolio,
  buildDocumentShareUrl,
  buildPdfFilename,
  calculateDocumentTotals,
  calculateDomainDaysRemaining,
  calculateFinancialSummary,
  calculatePaymentSummary,
  computeBankBalanceDeltaForPayment,
  computeInvoiceStatus,
  computePaymentStatus,
  computeUpdatedBankBalance,
  CREDITED_ACCOUNT_CASH_ON_HAND_LABEL,
  CREDITED_ACCOUNT_CASH_ON_HAND_VALUE,
  CREDITED_ACCOUNT_EXTERNAL_LABEL,
  CREDITED_ACCOUNT_EXTERNAL_VALUE,
  DIGITAL_WALLET_PRESETS,
  emailToDocId,
  ETHIOPIAN_BANK_PRESETS,
  formatBankDepositLabel,
  formatFirestoreErrorMessage,
  formatMoney,
  formatPaymentMethod,
  formatSavedCreditedAccountValue,
  generateNextDocumentNumber,
  getBankAccountTypeLabel,
  getCustomerProjects,
  getDefaultCreditedAccountValueForMethod,
  getDocumentWatermarkLabel,
  getDomainExpiryStatus,
  getMatchingBankAccountsForPaymentMethod,
  getPreferredBankAccountTypeForMethod,
  getProjectStatusLabel,
  getSmsSegmentInfo,
  inferCreditedAccountValueFromPayment,
  interpolateSmsTemplate,
  normalizeSmsMsisdn,
  parsePaymentMethod,
  parseSavedCreditedAccountId,
  PAYMENT_METHOD_CHOICES,
  resolveCreditedAccountSelection,
  SMS_MAX_CHARS,
  validateBankBalanceInput,
  validateCreditedAccountSelection,
  validateCustomerInput,
  validateDocumentInput,
  validateDomainInput,
  validateExpenseInput,
  validatePaymentInput,
  validateProjectInput,
} from './nexgridLogic';
import {
  GOOGLE_APPS_SCRIPT_OTP_TEMPLATE,
  isValidAppsScriptWebhookUrl,
  isValidEmailAddress,
  MASTER_OTP_EMAIL,
  normalizeActivationEmail,
  validateOtpCode,
} from './masterOtpLogic';
import {
  buildSmsUri,
  formatSmsStatusLabel,
  GOOGLE_APPS_SCRIPT_SMS_TEMPLATE,
  isValidSmsRelayUrl,
  sanitizeSmsDialNumber,
} from './smsGatewayLogic';
import type { AgencySnapshot, Expense, Payment } from '../types';

test('domain expiry calculations classify expired, critical, expiring_soon, and healthy', () => {
  const ref = new Date('2026-11-29T12:00:00Z');
  assert.equal(calculateDomainDaysRemaining('2026-11-25', ref), -4);
  assert.equal(getDomainExpiryStatus(-4), 'expired');

  assert.equal(calculateDomainDaysRemaining('2026-12-04', ref), 5);
  assert.equal(getDomainExpiryStatus(5), 'critical');

  assert.equal(calculateDomainDaysRemaining('2026-12-20', ref), 21);
  assert.equal(getDomainExpiryStatus(21), 'expiring_soon');

  assert.equal(calculateDomainDaysRemaining('2027-04-01', ref), 123);
  assert.equal(getDomainExpiryStatus(123), 'healthy');
});

test('addOneYearToIsoDate advances ISO date by 1 year cleanly', () => {
  assert.equal(addOneYearToIsoDate('2026-12-05'), '2027-12-05');
});

test('computePaymentStatus distinguishes paid, partial, pending, and overdue', () => {
  const ref = new Date('2026-11-29T12:00:00Z');
  assert.equal(computePaymentStatus(1000, 1000, '2026-11-01', ref), 'paid');
  assert.equal(computePaymentStatus(1000, 400, '2026-12-15', ref), 'partial');
  assert.equal(computePaymentStatus(1000, 0, '2026-12-15', ref), 'pending');
  assert.equal(computePaymentStatus(1000, 300, '2026-11-15', ref), 'overdue');
});

test('financial summary calculates gross revenue, CoGS, net profit, owners drawings, and retained cash', () => {
  const payments: Payment[] = [
    {
      id: 1,
      customerId: 1,
      projectTitle: 'Web Portal',
      contractAmount: 2500,
      paidAmount: 2500,
      dueDate: '2026-11-01',
      paidDate: '2026-11-01',
      method: 'Bank Transfer',
      reference: 'TX-1',
      notes: '',
      status: 'paid',
      createdAt: '2026-11-01',
    },
    {
      id: 2,
      customerId: 2,
      projectTitle: 'E-Commerce Site',
      contractAmount: 1500,
      paidAmount: 600,
      dueDate: '2026-12-10',
      paidDate: '2026-11-20',
      method: 'Mobile Money',
      reference: 'TX-2',
      notes: '',
      status: 'partial',
      createdAt: '2026-11-20',
    },
  ];

  const expenses: Expense[] = [
    {
      id: 1,
      category: 'cogs',
      title: 'Cloud Hosting & Domain Bulk',
      amount: 450,
      expenseDate: '2026-11-05',
      vendorOrRecipient: 'Cloudflare / DigitalOcean',
      projectRef: 'Web Portal',
      notes: '',
      createdAt: '2026-11-05',
    },
    {
      id: 2,
      category: 'drawings',
      title: 'Monthly Owner Draw',
      amount: 900,
      expenseDate: '2026-11-25',
      vendorOrRecipient: 'Amanueal Getahun',
      projectRef: '',
      notes: '',
      createdAt: '2026-11-25',
    },
  ];

  const paySummary = calculatePaymentSummary(payments);
  assert.equal(paySummary.totalContracted, 4000);
  assert.equal(paySummary.totalCollected, 3100);
  assert.equal(paySummary.totalOutstanding, 900);

  const fin = calculateFinancialSummary(payments, expenses);
  assert.equal(fin.grossRevenue, 3100);
  assert.equal(fin.totalCogs, 450);
  assert.equal(fin.netAgencyProfit, 2650);
  assert.equal(fin.ownersDrawings, 900);
  assert.equal(fin.retainedCashBalance, 1750);
});

test('SMS template interpolation populates all 5 requested categories', () => {
  const expiryMsg = interpolateSmsTemplate('expiry_reminder', {
    customerName: 'Dawit Bekele',
    domain: 'bekelearch.com',
    expiryDate: '2026-12-06',
    renewalFee: 25,
  });
  assert.match(expiryMsg, /Dawit Bekele/);
  assert.match(expiryMsg, /bekelearch\.com/);
  assert.match(expiryMsg, /ETB 25\.00/);

  const confirmMsg = interpolateSmsTemplate('payment_confirmation', {
    customerName: 'Sara Tadesse',
    amountPaid: 800,
    amountDue: 400,
    projectName: 'Clinic Booking Web App',
  });
  assert.match(confirmMsg, /ETB 800\.00/);
  assert.match(confirmMsg, /ETB 400\.00/);
  assert.match(confirmMsg, /Clinic Booking Web App/);

  const reminderMsg = interpolateSmsTemplate('payment_reminder', {
    customerName: 'Meron',
    amountDue: 500,
    projectName: 'Logistics Site',
    dueDate: '2026-12-01',
  });
  assert.match(reminderMsg, /ETB 500\.00/);

  const projMsg = interpolateSmsTemplate('project_update', {
    customerName: 'Meron',
    projectName: 'Logistics Site',
    customNote: 'Staging link deployed for review',
  });
  assert.match(projMsg, /Staging link deployed for review/);

  const informMsg = interpolateSmsTemplate('update_inform', {
    customerName: 'Meron',
    customNote: 'Scheduled server maintenance Sunday 2am',
  });
  assert.match(informMsg, /Scheduled server maintenance Sunday 2am/);

  const welcomeMsg = interpolateSmsTemplate('welcome_greeting', {
    customerName: 'Dawit Bekele',
  });
  assert.match(welcomeMsg, /Welcome to Nexgrid Digital Solutions, Dawit Bekele!/);

  const fallbackDomainMsg = interpolateSmsTemplate('expiry_reminder', {
    customerName: 'Berekhet',
  });
  assert.doesNotMatch(fallbackDomainMsg, /your domain your domain/i);
  assert.match(fallbackDomainMsg, /your registered domain/);
  assert.doesNotMatch(fallbackDomainMsg, /ETB 0\.00/);

  for (const msg of [
    expiryMsg,
    confirmMsg,
    reminderMsg,
    projMsg,
    informMsg,
    welcomeMsg,
    fallbackDomainMsg,
  ]) {
    assert.equal(
      getSmsSegmentInfo(msg).segments,
      1,
      `Expected single SMS segment (<=160 chars) for: ${msg} (${msg.length} chars)`
    );
  }
});

test('getSmsSegmentInfo calculates GSM-7 and Unicode SMS segments accurately', () => {
  assert.equal(SMS_MAX_CHARS, 400);

  const shortGsm = getSmsSegmentInfo('Hello client, single SMS reminder.');
  assert.equal(shortGsm.encoding, 'GSM-7');
  assert.equal(shortGsm.segments, 1);
  assert.equal(shortGsm.maxChars, 400);

  const twoPartGsm = getSmsSegmentInfo('a'.repeat(161));
  assert.equal(twoPartGsm.encoding, 'GSM-7');
  assert.equal(twoPartGsm.segments, 2);

  const shortUnicode = getSmsSegmentInfo('ሰላም ደንበኛ');
  assert.equal(shortUnicode.encoding, 'Unicode');
  assert.equal(shortUnicode.maxSingleChars, 70);
  assert.equal(shortUnicode.segments, 1);
});

test('input validators catch empty or invalid required fields', () => {
  assert.ok(validateCustomerInput({ name: '', phone: '0911', address: 'Addis' }));
  assert.equal(validateCustomerInput({ name: 'Abebe', phone: '+251911000000', address: 'Bole' }), null);
  assert.ok(validatePaymentInput({ customerId: 0, projectTitle: 'Site', contractAmount: 100, paidAmount: 0 }));
  assert.ok(validateDomainInput({ customerId: 1, domainName: 'invalid', expiryDate: '2026-12-01' }));
  assert.ok(validateExpenseInput({ title: 'Hosting', amount: -5, expenseDate: '2026-11-29' }));
});

test('normalizeSmsMsisdn converts Ethiopian phone numbers to 251... format', () => {
  assert.equal(normalizeSmsMsisdn('+251911245890'), '251911245890');
  assert.equal(normalizeSmsMsisdn('0911245890'), '251911245890');
  assert.equal(normalizeSmsMsisdn('0712345678'), '251712345678');
  assert.equal(normalizeSmsMsisdn('251 911 245 890'), '251911245890');
});

test('formatMoney formats Ethiopian Birr (ETB) cleanly', () => {
  assert.equal(formatMoney(1800), 'ETB 1,800.00');
  assert.equal(formatMoney(0), 'ETB 0.00');
  assert.equal(formatMoney(-450.5), '-ETB 450.50');
  assert.equal(formatMoney(Number.NaN), 'ETB 0.00');
});

test('document totals, invoice status, numbering, and validation work accurately', () => {
  const totals = calculateDocumentTotals(
    [
      { description: 'Custom Web Design & Build', quantity: 1, unitPrice: 25000 },
      { description: 'Domain & Annual Hosting', quantity: 2, unitPrice: 1500 },
    ],
    1000,
    15
  );
  assert.equal(totals.subtotal, 28000);
  assert.equal(totals.discount, 1000);
  assert.equal(totals.taxableAmount, 27000);
  assert.equal(totals.taxAmount, 4050);
  assert.equal(totals.total, 31050);

  const ref = new Date('2026-11-29T12:00:00Z');
  assert.equal(computeInvoiceStatus('draft', 5000, 0, '2026-11-01', ref), 'draft');
  assert.equal(computeInvoiceStatus('sent', 5000, 5000, '2026-12-10', ref), 'paid');
  assert.equal(computeInvoiceStatus('sent', 5000, 2000, '2026-12-10', ref), 'partial');
  assert.equal(computeInvoiceStatus('sent', 5000, 2000, '2026-11-10', ref), 'overdue');

  const nextQuote = generateNextDocumentNumber(
    'quote',
    [
      { docType: 'quote', docNumber: 'QT-2026-001' },
      { docType: 'quote', docNumber: 'QT-2026-004' },
      { docType: 'invoice', docNumber: 'INV-2026-009' },
    ],
    2026
  );
  assert.equal(nextQuote, 'QT-2026-005');

  assert.ok(
    validateDocumentInput({
      customerId: 1,
      title: 'Web Portal',
      docNumber: 'INV-2026-001',
      issueDate: '2026-11-29',
      items: [],
      discountAmount: 0,
      taxRate: 0,
      paidAmount: 0,
    })
  );
  assert.equal(
    validateDocumentInput({
      customerId: 1,
      title: 'Web Portal',
      docNumber: 'INV-2026-001',
      issueDate: '2026-11-29',
      items: [{ description: 'Frontend build', quantity: 1, unitPrice: 12000 }],
      discountAmount: 0,
      taxRate: 0,
      paidAmount: 0,
    }),
    null
  );

  const shareUrl = buildDocumentShareUrl('tok_Abc123xyz', 'https://nexgrid.example.com/');
  assert.equal(shareUrl, 'https://nexgrid.example.com/?doc=tok_Abc123xyz');
  assert.equal(
    buildDocumentShareUrl('tok_Abc123xyz', 'https://nexgriddigital.github.io/NexG_Admin/index.html'),
    'https://nexgriddigital.github.io/NexG_Admin/?doc=tok_Abc123xyz'
  );

  const smsWithLink = interpolateSmsTemplate('update_inform', {
    customerName: 'Michael',
    customNote: 'Quote QT-2026-005 (ETB 12,000.00) is ready.',
    documentLink: shareUrl,
    documentLinkLabel: 'View & Accept',
  });
  assert.match(smsWithLink, /View & Accept: https:\/\/nexgrid\.example\.com\/\?doc=tok_Abc123xyz/);

  assert.equal(buildPdfFilename('QT-2026-002', 'quote'), 'QT-2026-002.pdf');
  assert.equal(buildPdfFilename('   ', 'invoice'), 'nexgrid-invoice.pdf');
});

test('payment method choices, formatting, and round-trip parsing work cleanly', () => {
  assert.deepEqual(
    [...PAYMENT_METHOD_CHOICES],
    ['Cash', 'Bank Transfer', 'Cheque', 'Telebirr']
  );

  const formattedBank = formatPaymentMethod(
    'Bank Transfer',
    'Commercial Bank of Ethiopia',
    '1000123456789'
  );
  assert.equal(
    formattedBank,
    'Bank Transfer — Commercial Bank of Ethiopia (1000123456789)'
  );
  assert.deepEqual(parsePaymentMethod(formattedBank), {
    method: 'Bank Transfer',
    bankName: 'Commercial Bank of Ethiopia',
    bankAccount: '1000123456789',
  });

  assert.equal(formatPaymentMethod('Telebirr', 'Ignored', 'Ignored'), 'Telebirr');
  assert.deepEqual(parsePaymentMethod('Cheque'), {
    method: 'Cheque',
    bankName: '',
    bankAccount: '',
  });
  assert.deepEqual(parsePaymentMethod('Mobile Banking'), {
    method: 'Telebirr',
    bankName: '',
    bankAccount: '',
  });
});

test('emailToDocId encodes emails deterministically matching Firestore rule escapes without collisions', () => {
  assert.equal(
    emailToDocId('  Nexgrid.Dev+team_1-ops@Gmail.com '),
    'nexgrid_dot_dev_plus_team_u_1_dash_ops_at_gmail_dot_com'
  );
  assert.notEqual(
    emailToDocId('a.b@nexgrid.lol'),
    emailToDocId('a_dot_b@nexgrid.lol')
  );
});

test('masterOtpLogic validates Apps Script webhook URLs, 6-digit OTPs, and targets Master Email', () => {
  assert.equal(MASTER_OTP_EMAIL, 'nexgriddigital@gmail.com');
  assert.match(GOOGLE_APPS_SCRIPT_OTP_TEMPLATE, /nexgriddigital@gmail\.com/);
  assert.match(GOOGLE_APPS_SCRIPT_OTP_TEMPLATE, /function doGet\(e\)/);
  assert.match(GOOGLE_APPS_SCRIPT_OTP_TEMPLATE, /function doPost\(e\)/);
  assert.match(GOOGLE_APPS_SCRIPT_OTP_TEMPLATE, /ContentService\.MimeType\.JSON/);

  assert.equal(
    isValidAppsScriptWebhookUrl(
      'https://script.google.com/macros/s/AKfycbx123_Abc-XYZ/exec'
    ),
    true
  );
  assert.equal(
    isValidAppsScriptWebhookUrl(
      'https://script.google.com/a/macros/nexgrid.lol/macros/s/AKfycbx123/exec'
    ),
    true
  );
  assert.equal(
    isValidAppsScriptWebhookUrl('https://evil.example.com/macros/s/abc/exec'),
    false
  );
  assert.equal(
    isValidAppsScriptWebhookUrl('http://script.google.com/macros/s/abc/exec'),
    false
  );
  assert.equal(
    isValidAppsScriptWebhookUrl('https://script.google.com/macros/s/abc/dev'),
    false
  );

  assert.equal(validateOtpCode('482910'), true);
  assert.equal(validateOtpCode(' 009123 '), true);
  assert.equal(validateOtpCode('12345'), false);
  assert.equal(validateOtpCode('12345a'), false);

  assert.equal(
    normalizeActivationEmail('  User@Nexgrid.Lol '),
    'user@nexgrid.lol'
  );
  assert.equal(isValidEmailAddress('user@nexgrid.lol'), true);
  assert.equal(isValidEmailAddress('bad-email'), false);
});

test('smsGatewayLogic builds safe sms: URIs, validates Apps Script URLs, and formats status labels', () => {
  assert.equal(sanitizeSmsDialNumber('+251 999-607-940'), '+251999607940');
  assert.equal(sanitizeSmsDialNumber('javascript:alert(1)'), null);
  assert.equal(sanitizeSmsDialNumber('123'), null);

  const uri = buildSmsUri('+251 999 607 940', 'Hello Yohannes, invoice ready.');
  assert.equal(
    uri,
    'sms:+251999607940?body=Hello%20Yohannes%2C%20invoice%20ready.'
  );
  assert.equal(buildSmsUri('javascript:alert(1)', 'Hello'), null);
  assert.equal(buildSmsUri('+251999607940', '   '), null);

  assert.equal(
    isValidSmsRelayUrl('https://script.google.com/macros/s/AKfycb123_abc/exec'),
    true
  );
  assert.equal(
    isValidSmsRelayUrl('https://evil.example.com/sms'),
    false
  );

  assert.equal(formatSmsStatusLabel('sent'), 'Sent to Gateway');
  assert.equal(formatSmsStatusLabel('logged'), 'Log Only (Manual)');
  assert.equal(formatSmsStatusLabel('failed'), 'Failed');

  assert.match(GOOGLE_APPS_SCRIPT_SMS_TEMPLATE, /function doGet\(e\)/);
  assert.match(GOOGLE_APPS_SCRIPT_SMS_TEMPLATE, /function doPost\(e\)/);
  assert.match(GOOGLE_APPS_SCRIPT_SMS_TEMPLATE, /TEXTBEE/);
  assert.match(GOOGLE_APPS_SCRIPT_SMS_TEMPLATE, /TEXTBEE_SIM_SLOT/);
  assert.match(GOOGLE_APPS_SCRIPT_SMS_TEMPLATE, /SMSETHIOPIA/);
  assert.match(GOOGLE_APPS_SCRIPT_SMS_TEMPLATE, /AFROMESSAGE/);
});

test('multi-project portfolio supports multiple explicit projects per customer plus legacy records', () => {
  assert.ok(validateProjectInput({ customerId: 0, name: 'Site', budget: 100 }));
  assert.ok(validateProjectInput({ customerId: 1, name: '   ', budget: 100 }));
  assert.ok(validateProjectInput({ customerId: 1, name: 'Site', budget: -10 }));
  assert.equal(validateProjectInput({ customerId: 1, name: 'Site', budget: 0 }), null);
  assert.equal(getProjectStatusLabel('on_hold'), 'On Hold');

  const snapshotSlice: Pick<
    AgencySnapshot,
    'projects' | 'payments' | 'domains' | 'documents' | 'expenses'
  > = {
    projects: [
      {
        id: 10,
        customerId: 1,
        name: 'Website Redesign',
        status: 'completed',
        budget: 2000,
        startDate: '2026-10-01',
        deadlineDate: '2026-10-30',
        description: '',
        createdAt: '2026-10-01',
      },
      {
        id: 11,
        customerId: 1,
        name: 'Mobile Companion App',
        status: 'active',
        budget: 3500,
        startDate: '2026-11-10',
        deadlineDate: '2026-12-20',
        description: '',
        createdAt: '2026-11-10',
      },
    ],
    payments: [
      {
        id: 101,
        customerId: 1,
        projectId: 10,
        projectTitle: 'Website Redesign',
        contractAmount: 2000,
        paidAmount: 2000,
        dueDate: '2026-10-30',
        paidDate: '2026-10-28',
        method: 'Cash',
        reference: '',
        notes: '',
        status: 'paid',
        createdAt: '2026-10-01',
      },
      {
        id: 102,
        customerId: 1,
        projectId: 11,
        projectTitle: 'Mobile Companion App',
        contractAmount: 3500,
        paidAmount: 1500,
        dueDate: '2026-12-20',
        paidDate: '2026-11-15',
        method: 'Telebirr',
        reference: '',
        notes: '',
        status: 'partial',
        createdAt: '2026-11-15',
      },
      {
        id: 103,
        customerId: 1,
        projectId: null,
        projectTitle: 'Legacy Maintenance Retainer',
        contractAmount: 500,
        paidAmount: 500,
        dueDate: '2026-09-01',
        paidDate: '2026-09-01',
        method: 'Cash',
        reference: '',
        notes: '',
        status: 'paid',
        createdAt: '2026-09-01',
      },
    ],
    domains: [
      {
        id: 201,
        customerId: 1,
        projectId: 10,
        domainName: 'client.et',
        registrar: 'Ethio Telecom',
        registrationDate: '2026-01-01',
        expiryDate: '2027-01-01',
        renewalFee: 35,
        autoRenew: false,
        notes: '',
        createdAt: '2026-01-01',
      },
    ],
    documents: [
      {
        id: 301,
        docType: 'quote',
        docNumber: 'QT-2026-010',
        customerId: 1,
        projectId: 11,
        title: 'Mobile Companion App',
        issueDate: '2026-11-10',
        dueOrValidDate: '2026-11-24',
        status: 'accepted',
        baseStatus: 'accepted',
        discountAmount: 0,
        taxRate: 0,
        paidAmount: 0,
        subtotal: 3500,
        taxAmount: 0,
        totalAmount: 3500,
        notes: '',
        items: [{ description: 'Mobile App', quantity: 1, unitPrice: 3500 }],
        createdAt: '2026-11-10',
      },
    ],
    expenses: [
      {
        id: 401,
        category: 'cogs',
        title: 'App Store Dev Account',
        amount: 250,
        expenseDate: '2026-11-12',
        vendorOrRecipient: 'Apple',
        projectId: 11,
        projectRef: 'Mobile Companion App',
        notes: '',
        createdAt: '2026-11-12',
      },
    ],
  };

  assert.equal(getCustomerProjects(1, snapshotSlice.projects).length, 2);

  const portfolio = buildCustomerProjectPortfolio(1, snapshotSlice);
  assert.equal(portfolio.length, 3);
  assert.equal(portfolio[0].projectId, 10);
  assert.equal(portfolio[0].domainCount, 1);
  assert.equal(portfolio[0].paidAmount, 2000);

  assert.equal(portfolio[1].projectId, 11);
  assert.equal(portfolio[1].quoteCount, 1);
  assert.equal(portfolio[1].expenseTotal, 250);
  assert.equal(portfolio[1].outstandingAmount, 2000);

  assert.equal(portfolio[2].isLegacyDerived, true);
  assert.equal(portfolio[2].name, 'Legacy Maintenance Retainer');
});

test('getDocumentWatermarkLabel returns ACCEPTED or PAID only for settled/accepted documents', () => {
  assert.equal(getDocumentWatermarkLabel('accepted'), 'ACCEPTED');
  assert.equal(getDocumentWatermarkLabel('paid'), 'PAID');
  assert.equal(getDocumentWatermarkLabel('draft'), null);
  assert.equal(getDocumentWatermarkLabel('sent'), null);
  assert.equal(getDocumentWatermarkLabel('partial'), null);
  assert.equal(getDocumentWatermarkLabel('overdue'), null);
  assert.equal(getDocumentWatermarkLabel('declined'), null);
});

test('validateBankBalanceInput and getBankAccountTypeLabel validate and label bank accounts cleanly', () => {
  assert.equal(getBankAccountTypeLabel('bank'), 'Bank Account');
  assert.equal(getBankAccountTypeLabel('mobile_money'), 'Mobile Money');
  assert.equal(getBankAccountTypeLabel('cash'), 'Cash on Hand');

  assert.ok(
    validateBankBalanceInput({
      accountName: '   ',
      bankName: 'CBE',
      balance: 1000,
      asOfDate: '2026-12-01',
    })
  );
  assert.ok(
    validateBankBalanceInput({
      accountName: 'Operating',
      bankName: '',
      balance: 1000,
      asOfDate: '2026-12-01',
    })
  );
  assert.ok(
    validateBankBalanceInput({
      accountName: 'Operating',
      bankName: 'CBE',
      balance: -1,
      asOfDate: '2026-12-01',
    })
  );
  assert.ok(
    validateBankBalanceInput({
      accountName: 'Operating',
      bankName: 'CBE',
      balance: 500,
      asOfDate: ' ',
    })
  );
  assert.equal(
    validateBankBalanceInput({
      accountName: 'Operating',
      bankName: 'CBE',
      balance: 0,
      asOfDate: '2026-12-01',
    }),
    null
  );
});

test('ETHIOPIAN_BANK_PRESETS and DIGITAL_WALLET_PRESETS provide all Ethiopian banks and Telebirr/mobile wallets', () => {
  assert.equal(ETHIOPIAN_BANK_PRESETS.length, 32);
  const bankLabels = ETHIOPIAN_BANK_PRESETS.map((p) => p.label);
  const bankNames = ETHIOPIAN_BANK_PRESETS.map((p) => p.bankName);
  assert.equal(new Set(bankLabels).size, ETHIOPIAN_BANK_PRESETS.length);
  assert.equal(new Set(bankNames).size, ETHIOPIAN_BANK_PRESETS.length);
  for (const expected of [
    'Commercial Bank of Ethiopia',
    'Awash Bank',
    'Bank of Abyssinia',
    'Dashen Bank',
    'Cooperative Bank of Oromia',
    'Hibret Bank',
    'Wegagen Bank',
    'Nib International Bank',
    'Zemen Bank',
    'Oromia Bank',
    'Lion International Bank',
    'Bunna Bank',
    'Berhan Bank',
    'Abay Bank',
    'Addis International Bank',
    'Global Bank Ethiopia',
    'Enat Bank',
    'ZamZam Bank',
    'Hijra Bank',
    'Goh Betoch Bank',
    'Amhara Bank',
    'Tsedey Bank',
    'Siinqee Bank',
    'Ahadu Bank',
    'Tsehay Bank',
    'Gadaa Bank',
    'Shabelle Bank',
    'Rammis Bank',
    'Siket Bank',
    'Sidama Bank',
    'Omo Bank',
    'Development Bank of Ethiopia',
  ]) {
    assert.ok(bankNames.includes(expected), `Missing Ethiopian bank: ${expected}`);
  }
  assert.ok(ETHIOPIAN_BANK_PRESETS.every((p) => p.accountType === 'bank'));
  assert.ok(
    ETHIOPIAN_BANK_PRESETS.every((p) => /^[A-Z]{4}ET[A-Z0-9]{2}$/.test(p.swiftOrShortcode))
  );

  const walletLabels = DIGITAL_WALLET_PRESETS.map((p) => p.label);
  assert.ok(walletLabels.includes('Telebirr'));
  assert.ok(walletLabels.includes('CBE Birr'));
  assert.ok(walletLabels.includes('M-Pesa'));
  assert.ok(
    DIGITAL_WALLET_PRESETS.every((p) => p.accountType === 'mobile_money')
  );
  const telebirr = DIGITAL_WALLET_PRESETS.find((p) => p.label === 'Telebirr')!;
  assert.equal(telebirr.swiftOrShortcode, '*127#');
});

test('payment-to-banking helpers match accounts by channel and compute updated balances cleanly', () => {
  assert.equal(getPreferredBankAccountTypeForMethod('Bank Transfer'), 'bank');
  assert.equal(getPreferredBankAccountTypeForMethod('Cheque'), 'bank');
  assert.equal(getPreferredBankAccountTypeForMethod('Telebirr'), 'mobile_money');
  assert.equal(getPreferredBankAccountTypeForMethod('Cash'), 'cash');

  const accounts = [
    {
      id: 1,
      accountName: 'CBE Operating',
      bankName: 'Commercial Bank of Ethiopia',
      accountNumber: '1000123456789',
      accountType: 'bank' as const,
      balance: 2128.55,
      asOfDate: '2026-12-01',
      status: 'active' as const,
      notes: '',
      createdAt: '2026-12-01',
    },
    {
      id: 2,
      accountName: 'Old Inactive Bank',
      bankName: 'Dashen Bank',
      accountNumber: '5000111222',
      accountType: 'bank' as const,
      balance: 0,
      asOfDate: '2026-12-01',
      status: 'inactive' as const,
      notes: '',
      createdAt: '2026-12-01',
    },
    {
      id: 3,
      accountName: 'Telebirr Merchant',
      bankName: 'Ethio Telecom (Telebirr)',
      accountNumber: '+251911245890',
      accountType: 'mobile_money' as const,
      balance: 950,
      asOfDate: '2026-12-01',
      status: 'active' as const,
      notes: '',
      createdAt: '2026-12-01',
    },
    {
      id: 4,
      accountName: 'Office Petty Cash',
      bankName: 'Agency Petty Cash',
      accountNumber: '',
      accountType: 'cash' as const,
      balance: 400,
      asOfDate: '2026-12-01',
      status: 'active' as const,
      notes: '',
      createdAt: '2026-12-01',
    },
  ];

  const bankMatch = getMatchingBankAccountsForPaymentMethod('Bank Transfer', accounts);
  assert.equal(bankMatch.activeAll.length, 3);
  assert.deepEqual(
    bankMatch.matching.map((a) => a.id),
    [1]
  );
  assert.deepEqual(
    bankMatch.others.map((a) => a.id),
    [3, 4]
  );

  const walletMatch = getMatchingBankAccountsForPaymentMethod('Telebirr', accounts);
  assert.deepEqual(
    walletMatch.matching.map((a) => a.id),
    [3]
  );

  assert.equal(computeUpdatedBankBalance(2128.55, 11000.1), 13128.65);
  assert.equal(computeUpdatedBankBalance(100, -150), 0);

  assert.equal(
    formatBankDepositLabel(accounts[0]),
    'CBE Operating — Commercial Bank of Ethiopia (1000123456789)'
  );
  assert.equal(
    formatBankDepositLabel(accounts[3]),
    'Office Petty Cash — Agency Petty Cash'
  );
});

test('credited account selection, resolution, inference, validation, and balance delta helpers work cleanly', () => {
  const accounts = [
    {
      id: 1,
      accountName: 'CBE Operating',
      bankName: 'Commercial Bank of Ethiopia',
      accountNumber: '100048291042',
      accountType: 'bank' as const,
      balance: 2500,
      asOfDate: '2026-12-01',
      status: 'active' as const,
      notes: '',
      createdAt: '2026-12-01',
    },
    {
      id: 3,
      accountName: 'Telebirr Merchant',
      bankName: 'Ethio Telecom (Telebirr)',
      accountNumber: '+251911245890',
      accountType: 'mobile_money' as const,
      balance: 800,
      asOfDate: '2026-12-01',
      status: 'active' as const,
      notes: '',
      createdAt: '2026-12-01',
    },
  ];

  assert.equal(formatSavedCreditedAccountValue(1), 'account:1');
  assert.equal(parseSavedCreditedAccountId('account:1'), 1);
  assert.equal(parseSavedCreditedAccountId(CREDITED_ACCOUNT_CASH_ON_HAND_VALUE), null);
  assert.equal(parseSavedCreditedAccountId(''), null);

  assert.equal(
    getDefaultCreditedAccountValueForMethod('Bank Transfer', accounts),
    'account:1'
  );
  assert.equal(
    getDefaultCreditedAccountValueForMethod('Telebirr', accounts),
    'account:3'
  );
  // No cash account configured -> defaults to Cash on Hand choice in the list
  assert.equal(
    getDefaultCreditedAccountValueForMethod('Cash', accounts),
    CREDITED_ACCOUNT_CASH_ON_HAND_VALUE
  );

  const savedResolution = resolveCreditedAccountSelection({
    selectionValue: 'account:1',
    bankBalances: accounts,
  });
  assert.equal(savedResolution.creditedAccountId, 1);
  assert.equal(
    savedResolution.creditedAccountLabel,
    'CBE Operating — Commercial Bank of Ethiopia (100048291042)'
  );
  assert.equal(savedResolution.bankBalance?.id, 1);

  const cashResolution = resolveCreditedAccountSelection({
    selectionValue: CREDITED_ACCOUNT_CASH_ON_HAND_VALUE,
    bankBalances: accounts,
  });
  assert.equal(cashResolution.creditedAccountId, null);
  assert.equal(cashResolution.creditedAccountLabel, CREDITED_ACCOUNT_CASH_ON_HAND_LABEL);

  const extBankResolution = resolveCreditedAccountSelection({
    selectionValue: CREDITED_ACCOUNT_EXTERNAL_VALUE,
    bankBalances: accounts,
    method: 'Bank Transfer',
    bankName: 'Dashen Bank',
    bankAccount: '99887766',
  });
  assert.equal(extBankResolution.creditedAccountId, null);
  assert.equal(
    extBankResolution.creditedAccountLabel,
    'External Bank — Dashen Bank (99887766)'
  );

  const genericExtResolution = resolveCreditedAccountSelection({
    selectionValue: CREDITED_ACCOUNT_EXTERNAL_VALUE,
    bankBalances: accounts,
    method: 'Cheque',
  });
  assert.equal(genericExtResolution.creditedAccountLabel, CREDITED_ACCOUNT_EXTERNAL_LABEL);

  // Validation requires a selection when paidAmount > 0, allows empty when paidAmount === 0
  assert.ok(validateCreditedAccountSelection(500, ''));
  assert.equal(validateCreditedAccountSelection(500, 'account:1'), null);
  assert.equal(validateCreditedAccountSelection(0, ''), null);

  // Inference from explicit ID, Cash label, legacy Bank Transfer string
  assert.equal(
    inferCreditedAccountValueFromPayment(
      {
        creditedAccountId: 3,
        creditedAccountLabel: 'Telebirr Merchant',
        method: 'Telebirr',
        paidAmount: 800,
      },
      accounts
    ),
    'account:3'
  );
  assert.equal(
    inferCreditedAccountValueFromPayment(
      {
        creditedAccountId: null,
        creditedAccountLabel: CREDITED_ACCOUNT_CASH_ON_HAND_LABEL,
        method: 'Cash',
        paidAmount: 200,
      },
      accounts
    ),
    CREDITED_ACCOUNT_CASH_ON_HAND_VALUE
  );
  assert.equal(
    inferCreditedAccountValueFromPayment(
      {
        method: 'Bank Transfer — Commercial Bank of Ethiopia (100048291042)',
        paidAmount: 1000,
      },
      accounts
    ),
    'account:1'
  );

  // Balance delta computation on create & edit
  assert.equal(
    computeBankBalanceDeltaForPayment({
      isEditing: false,
      applyBalanceUpdate: true,
      previousPaidAmount: 0,
      nextPaidAmount: 1500,
      previousAccountId: null,
      nextAccountId: 1,
    }),
    1500
  );
  assert.equal(
    computeBankBalanceDeltaForPayment({
      isEditing: true,
      applyBalanceUpdate: true,
      previousPaidAmount: 1000,
      nextPaidAmount: 1500,
      previousAccountId: 1,
      nextAccountId: 1,
    }),
    500
  );
  assert.equal(
    computeBankBalanceDeltaForPayment({
      isEditing: true,
      applyBalanceUpdate: true,
      previousPaidAmount: 1000,
      nextPaidAmount: 1500,
      previousAccountId: null,
      nextAccountId: 3,
    }),
    1500
  );
  assert.equal(
    computeBankBalanceDeltaForPayment({
      isEditing: true,
      applyBalanceUpdate: false,
      previousPaidAmount: 1000,
      nextPaidAmount: 1500,
      previousAccountId: 1,
      nextAccountId: 1,
    }),
    0
  );
});

test('formatFirestoreErrorMessage turns offline and permission JSON errors into friendly messages', () => {
  const offlineJson = JSON.stringify({
    error: 'Failed to get document because the client is offline.',
    operationType: 'write',
    path: 'meta/config',
  });
  assert.match(
    formatFirestoreErrorMessage(new Error(offlineJson)),
    /Could not reach Cloud Firestore/
  );

  const permJson = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    operationType: 'list',
    path: 'customers',
  });
  assert.match(
    formatFirestoreErrorMessage(new Error(permJson)),
    /do not have permission/
  );

  assert.equal(
    formatFirestoreErrorMessage(new Error('Custom network hiccup')),
    'Custom network hiccup'
  );
});
