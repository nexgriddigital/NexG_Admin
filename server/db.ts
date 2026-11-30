import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function generatePublicDocumentToken(): string {
  return crypto.randomBytes(16).toString('base64url');
}

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.resolve(process.cwd(), 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'nexgrid.db');
export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK(role IN ('master', 'staff')),
    title TEXT NOT NULL DEFAULT 'Contract Developer',
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sessions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL,
    company TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'inactive')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    project_title TEXT NOT NULL,
    contract_amount REAL NOT NULL,
    paid_amount REAL NOT NULL DEFAULT 0,
    due_date TEXT NOT NULL DEFAULT '',
    paid_date TEXT NOT NULL DEFAULT '',
    method TEXT NOT NULL DEFAULT 'Bank Transfer',
    reference TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS domains (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    domain_name TEXT NOT NULL,
    registrar TEXT NOT NULL DEFAULT 'Namecheap',
    registration_date TEXT NOT NULL DEFAULT '',
    expiry_date TEXT NOT NULL,
    renewal_fee REAL NOT NULL DEFAULT 20,
    auto_renew INTEGER NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS expenses (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    category TEXT NOT NULL CHECK(category IN ('cogs', 'drawings')),
    title TEXT NOT NULL,
    amount REAL NOT NULL,
    expense_date TEXT NOT NULL,
    vendor_or_recipient TEXT NOT NULL DEFAULT '',
    project_ref TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS sms_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
    recipient_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    category TEXT NOT NULL CHECK(category IN ('expiry_reminder', 'payment_reminder', 'payment_confirmation', 'project_update', 'update_inform')),
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'logged' CHECK(status IN ('sent', 'logged', 'failed')),
    provider_info TEXT NOT NULL DEFAULT '',
    sent_by_name TEXT NOT NULL DEFAULT '',
    idempotency_key TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS app_meta (
    meta_key TEXT PRIMARY KEY,
    meta_value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS billing_documents (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    doc_type TEXT NOT NULL CHECK(doc_type IN ('quote', 'invoice')),
    doc_number TEXT NOT NULL UNIQUE,
    customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    issue_date TEXT NOT NULL,
    due_or_valid_date TEXT NOT NULL DEFAULT '',
    base_status TEXT NOT NULL DEFAULT 'sent' CHECK(base_status IN ('draft', 'sent', 'accepted', 'declined', 'paid')),
    discount_amount REAL NOT NULL DEFAULT 0,
    tax_rate REAL NOT NULL DEFAULT 0,
    paid_amount REAL NOT NULL DEFAULT 0,
    notes TEXT NOT NULL DEFAULT '',
    public_token TEXT,
    responded_at TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS billing_document_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    document_id INTEGER NOT NULL REFERENCES billing_documents(id) ON DELETE CASCADE,
    description TEXT NOT NULL,
    quantity REAL NOT NULL DEFAULT 1,
    unit_price REAL NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0
  );
`);

const smsLogCols = db.prepare('PRAGMA table_info(sms_logs)').all() as Array<{ name: string }>;
if (!smsLogCols.some((c) => c.name === 'idempotency_key')) {
  db.exec('ALTER TABLE sms_logs ADD COLUMN idempotency_key TEXT');
}
db.exec(
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_logs_idempotency ON sms_logs(idempotency_key) WHERE idempotency_key IS NOT NULL'
);

const billingDocCols = db.prepare('PRAGMA table_info(billing_documents)').all() as Array<{ name: string }>;
if (!billingDocCols.some((c) => c.name === 'public_token')) {
  db.exec('ALTER TABLE billing_documents ADD COLUMN public_token TEXT');
}
if (!billingDocCols.some((c) => c.name === 'responded_at')) {
  db.exec("ALTER TABLE billing_documents ADD COLUMN responded_at TEXT NOT NULL DEFAULT ''");
}
db.exec(
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_billing_documents_public_token ON billing_documents(public_token) WHERE public_token IS NOT NULL'
);
const docsMissingToken = db
  .prepare("SELECT id FROM billing_documents WHERE public_token IS NULL OR public_token = ''")
  .all() as Array<{ id: number }>;
if (docsMissingToken.length > 0) {
  const assignToken = db.prepare('UPDATE billing_documents SET public_token = ? WHERE id = ?');
  for (const row of docsMissingToken) {
    assignToken.run(generatePublicDocumentToken(), row.id);
  }
}

function offsetIsoDate(daysOffset: number): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + daysOffset);
  return d.toISOString().slice(0, 10);
}

export function seedSampleDocumentsForCustomers(customerIds: {
  c1: number;
  c2: number;
  c3: number;
  c4: number;
  c5: number;
}): void {
  const existingDocs = db
    .prepare('SELECT COUNT(*) AS cnt FROM billing_documents')
    .get() as { cnt: number };
  if (existingDocs.cnt > 0) {
    return;
  }

  const year = new Date().getUTCFullYear();
  const insertDoc = db.prepare(
    `INSERT INTO billing_documents (doc_type, doc_number, customer_id, title, issue_date, due_or_valid_date, base_status, discount_amount, tax_rate, paid_amount, notes, public_token)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertItem = db.prepare(
    `INSERT INTO billing_document_items (document_id, description, quantity, unit_price, sort_order)
     VALUES (?, ?, ?, ?, ?)`
  );

  const d1 = Number(
    insertDoc.run(
      'invoice',
      `INV-${year}-001`,
      customerIds.c1,
      'Architecture Portfolio Redesign',
      offsetIsoDate(-25),
      offsetIsoDate(-15),
      'paid',
      0,
      0,
      1800,
      'Settled in full via CBE Bank Transfer (CBE-90412).',
      generatePublicDocumentToken()
    ).lastInsertRowid
  );
  insertItem.run(d1, 'Custom responsive portfolio UI & CMS setup', 1, 1450, 0);
  insertItem.run(d1, 'Domain configuration & launch optimization', 1, 350, 1);

  const d2 = Number(
    insertDoc.run(
      'invoice',
      `INV-${year}-002`,
      customerIds.c2,
      'Clinic Appointment Web App',
      offsetIsoDate(-10),
      offsetIsoDate(10),
      'sent',
      0,
      0,
      1400,
      '60% kickoff deposit received. Remaining 40% due on staging sign-off.',
      generatePublicDocumentToken()
    ).lastInsertRowid
  );
  insertItem.run(d2, 'Patient booking portal & calendar workflow', 1, 1900, 0);
  insertItem.run(d2, 'SMS appointment reminder integration', 1, 500, 1);

  const d3 = Number(
    insertDoc.run(
      'invoice',
      `INV-${year}-003`,
      customerIds.c3,
      'Wholesale Export Catalog',
      offsetIsoDate(-22),
      offsetIsoDate(-4),
      'sent',
      0,
      0,
      500,
      'Balance overdue after deployment. Follow up via phone or SMS.',
      generatePublicDocumentToken()
    ).lastInsertRowid
  );
  insertItem.run(d3, 'B2B export catalog storefront & product filter', 1, 1500, 0);

  const q1 = Number(
    insertDoc.run(
      'quote',
      `QT-${year}-001`,
      customerIds.c5,
      'Nova E-Commerce Storefront (Phase 2)',
      offsetIsoDate(-2),
      offsetIsoDate(14),
      'sent',
      200,
      0,
      0,
      'Includes local mobile checkout integration and 30 days post-launch support.',
      generatePublicDocumentToken()
    ).lastInsertRowid
  );
  insertItem.run(q1, 'Storefront UI & product catalog architecture', 1, 2200, 0);
  insertItem.run(q1, 'Cart, checkout & order notification workflow', 1, 1200, 1);

  const q2 = Number(
    insertDoc.run(
      'quote',
      `QT-${year}-002`,
      customerIds.c4,
      'Fleet Shipment Status Portal Upgrade',
      offsetIsoDate(-1),
      offsetIsoDate(21),
      'draft',
      0,
      0,
      0,
      'Draft proposal awaiting client confirmation on tracking milestones.',
      generatePublicDocumentToken()
    ).lastInsertRowid
  );
  insertItem.run(q2, 'Waybill lookup dashboard & client status feed', 1, 1450, 0);
  insertItem.run(q2, 'Automated SMS status alerts setup', 1, 500, 1);

  db.prepare(
    `INSERT OR REPLACE INTO app_meta (meta_key, meta_value) VALUES ('documents_seeded', '1')`
  ).run();
}

export function seedInitialDocumentsIfFirstMigration(): void {
  const flag = db
    .prepare(`SELECT meta_value AS val FROM app_meta WHERE meta_key = 'documents_seeded'`)
    .get() as { val: string } | undefined;
  if (flag?.val === '1') {
    return;
  }

  const custRows = db
    .prepare('SELECT id FROM customers ORDER BY id ASC LIMIT 5')
    .all() as Array<{ id: number }>;
  if (custRows.length >= 5) {
    seedSampleDocumentsForCustomers({
      c1: custRows[0].id,
      c2: custRows[1].id,
      c3: custRows[2].id,
      c4: custRows[3].id,
      c5: custRows[4].id,
    });
  } else {
    db.prepare(
      `INSERT OR REPLACE INTO app_meta (meta_key, meta_value) VALUES ('documents_seeded', '1')`
    ).run();
  }
}

export function seedInitialAgencyDataIfEmpty(): void {
  const countRow = db.prepare('SELECT COUNT(*) AS cnt FROM customers').get() as { cnt: number };
  if (countRow.cnt > 0) {
    seedInitialDocumentsIfFirstMigration();
    return;
  }

  const insertCustomer = db.prepare(
    `INSERT INTO customers (name, phone, email, address, company, notes, status)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  const c1 = Number(
    insertCustomer.run(
      'Dawit Bekele',
      '+251911245890',
      'dawit@bekelearch.com',
      'Bole Sub-City, Woreda 03, Addis Ababa',
      'Bekele Architecture Studio',
      'Portfolio website + annual domain/hosting retainer',
      'active'
    ).lastInsertRowid
  );
  const c2 = Number(
    insertCustomer.run(
      'Sara Tadesse',
      '+251922674312',
      'sara@selamclinic.com',
      'Kazanchis Business District, Suite 4B',
      'Selam Medical Clinic',
      'Patient booking portal and SMS appointment link',
      'active'
    ).lastInsertRowid
  );
  const c3 = Number(
    insertCustomer.run(
      'Yonas Kebede',
      '+251933819044',
      'yonas@abyssiniaroast.com',
      'Piassa Churchill Ave, Building 12',
      'Abyssinia Coffee Exports',
      'B2B wholesale catalog and inquiry platform',
      'active'
    ).lastInsertRowid
  );
  const c4 = Number(
    insertCustomer.run(
      'Hanna Girma',
      '+251913554210',
      'hanna@girmalogistics.et',
      'Kality Industrial Zone, Gate 2',
      'Girma Freight & Logistics',
      'Shipment tracking landing site',
      'active'
    ).lastInsertRowid
  );
  const c5 = Number(
    insertCustomer.run(
      'Michael Tesfaye',
      '+251944102938',
      'michael@novaretail.co',
      'CMC Michael Road, Plaza 8',
      'Nova Retail Group',
      'E-commerce storefront build (Phase 2 pending)',
      'active'
    ).lastInsertRowid
  );

  const insertPayment = db.prepare(
    `INSERT INTO payments (customer_id, project_title, contract_amount, paid_amount, due_date, paid_date, method, reference, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertPayment.run(
    c1,
    'Architecture Portfolio Redesign',
    1800,
    1800,
    offsetIsoDate(-15),
    offsetIsoDate(-16),
    'Bank Transfer',
    'CBE-90412',
    'Final milestone settled in full'
  );
  insertPayment.run(
    c2,
    'Clinic Appointment Web App',
    2400,
    1400,
    offsetIsoDate(10),
    offsetIsoDate(-5),
    'Telebirr',
    'TELE-7712',
    '60% deposit paid, 40% due upon staging sign-off'
  );
  insertPayment.run(
    c3,
    'Wholesale Export Catalog',
    1500,
    500,
    offsetIsoDate(-4),
    offsetIsoDate(-20),
    'Bank Transfer',
    'AWASH-331',
    'Balance overdue after deployment'
  );
  insertPayment.run(
    c4,
    'Freight Tracking Portal',
    2100,
    2100,
    offsetIsoDate(-25),
    offsetIsoDate(-26),
    'Bank Transfer',
    'CBE-88104',
    'Paid in full'
  );
  insertPayment.run(
    c5,
    'Nova E-Commerce Storefront',
    3200,
    0,
    offsetIsoDate(14),
    '',
    '',
    '',
    'Awaiting initial 50% kickoff invoice'
  );

  const insertDomain = db.prepare(
    `INSERT INTO domains (customer_id, domain_name, registrar, registration_date, expiry_date, renewal_fee, auto_renew, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertDomain.run(
    c1,
    'bekelearch.com',
    'Namecheap',
    offsetIsoDate(-360),
    offsetIsoDate(5),
    24,
    0,
    'Critical renewal: notify client this week'
  );
  insertDomain.run(
    c2,
    'selamclinic.com',
    'Cloudflare',
    offsetIsoDate(-346),
    offsetIsoDate(19),
    18,
    1,
    'Auto-renew enabled on agency card'
  );
  insertDomain.run(
    c3,
    'abyssiniaroast.com',
    'Porkbun',
    offsetIsoDate(-368),
    offsetIsoDate(-3),
    22,
    0,
    'Grace period active — confirm renewal payment'
  );
  insertDomain.run(
    c4,
    'girmalogistics.et',
    'Ethio Telecom',
    offsetIsoDate(-240),
    offsetIsoDate(125),
    35,
    0,
    'Annual .et renewal managed manually'
  );
  insertDomain.run(
    c5,
    'novaretail.co',
    'Namecheap',
    offsetIsoDate(-120),
    offsetIsoDate(245),
    32,
    1,
    'Primary storefront domain'
  );

  const insertExpense = db.prepare(
    `INSERT INTO expenses (category, title, amount, expense_date, vendor_or_recipient, project_ref, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  );

  insertExpense.run(
    'cogs',
    'DigitalOcean VPS & Managed DB Cluster',
    185,
    offsetIsoDate(-12),
    'DigitalOcean',
    'Shared Agency Hosting',
    'Monthly production droplets for client sites'
  );
  insertExpense.run(
    'cogs',
    'Domain Registration & SSL Renewals',
    142,
    offsetIsoDate(-8),
    'Namecheap / Cloudflare',
    'Client Retainers',
    'Bulk client domain & DNS services'
  );
  insertExpense.run(
    'cogs',
    'UI Component & Font Licensing',
    95,
    offsetIsoDate(-18),
    'Studio Foundry',
    'Clinic Appointment Web App',
    'Direct project asset cost'
  );
  insertExpense.run(
    'drawings',
    'Owner Personal Draw — November Living Stipend',
    1200,
    offsetIsoDate(-10),
    'Amanueal Getahun',
    '',
    'Contract worker personal withdrawal'
  );
  insertExpense.run(
    'drawings',
    'Owner Personal Draw — Home Internet & Studio Rent',
    350,
    offsetIsoDate(-3),
    'Amanueal Getahun',
    '',
    'Personal owner drawing'
  );

  const insertSms = db.prepare(
    `INSERT INTO sms_logs (customer_id, recipient_name, phone, category, message, status, provider_info, sent_by_name)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertSms.run(
    c1,
    'Dawit Bekele',
    '+251911245890',
    'payment_confirmation',
    'Hello Dawit Bekele, we confirm receipt of ETB 1,800.00 for Architecture Portfolio Redesign. Remaining balance: ETB 0.00. Thank you for working with Nexgrid Digital Solutions.',
    'logged',
    'Local Agency SMS Log',
    'Amanueal Getahun'
  );
  insertSms.run(
    c3,
    'Yonas Kebede',
    '+251933819044',
    'payment_reminder',
    'Hello Yonas Kebede, this is a friendly reminder from Nexgrid Digital Solutions regarding your balance of ETB 1,000.00 for Wholesale Export Catalog. Thank you.',
    'logged',
    'Local Agency SMS Log',
    'Amanueal Getahun'
  );
  insertSms.run(
    c1,
    'Dawit Bekele',
    '+251911245890',
    'expiry_reminder',
    'Hello Dawit Bekele, your domain bekelearch.com expires in 5 days. Please arrange renewal (ETB 24.00) with Nexgrid Digital Solutions to avoid service interruption.',
    'logged',
    'Local Agency SMS Log',
    'Amanueal Getahun'
  );
  insertSms.run(
    c2,
    'Sara Tadesse',
    '+251922674312',
    'project_update',
    'Hello Sara Tadesse, project update from Nexgrid Digital Solutions on Clinic Appointment Web App: Booking calendar staging link is live for your review.',
    'logged',
    'Local Agency SMS Log',
    'Amanueal Getahun'
  );

  seedSampleDocumentsForCustomers({ c1, c2, c3, c4, c5 });
}
