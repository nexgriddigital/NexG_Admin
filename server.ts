import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  type AuthedRequest,
  createSessionForUser,
  hashPassword,
  isMasterConfigured,
  MASTER_EMAIL,
  MASTER_NAME,
  requireAuth,
  requireMaster,
  revokeSessionToken,
  syncMasterUserFromEnv,
  verifyPassword,
} from './server/auth';
import {
  db,
  generatePublicDocumentToken,
  seedInitialAgencyDataIfEmpty,
} from './server/db';
import {
  addOneYearToIsoDate,
  calculateDocumentTotals,
  computeInvoiceStatus,
  computePaymentStatus,
  generateNextDocumentNumber,
  normalizeSmsMsisdn,
  validateCustomerInput,
  validateDocumentInput,
  validateDomainInput,
  validateExpenseInput,
  validatePaymentInput,
} from './src/utils/nexgridLogic';
import type { DocumentLineItem, DocumentType, SmsCategory } from './src/types';

const PORT = Number(process.env.PORT) || 3000;
const VALID_SMS_CATEGORIES: SmsCategory[] = [
  'expiry_reminder',
  'payment_reminder',
  'payment_confirmation',
  'project_update',
  'update_inform',
];

function isPublicWebhookUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '169.254.169.254' ||
      host.endsWith('.local')
    ) {
      return false;
    }
    if (net.isIPv4(host)) {
      const parts = host.split('.').map(Number);
      if (
        parts[0] === 10 ||
        parts[0] === 127 ||
        (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
        (parts[0] === 192 && parts[1] === 168) ||
        (parts[0] === 169 && parts[1] === 254)
      ) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function getAgencySnapshotData() {
  const customers = db
    .prepare(
      `SELECT id, name, phone, email, address, company, notes, status, created_at AS createdAt
       FROM customers
       ORDER BY id DESC`
    )
    .all();

  const paymentRows = db
    .prepare(
      `SELECT p.id, p.customer_id AS customerId, c.name AS customerName, c.phone AS customerPhone,
              p.project_title AS projectTitle, p.contract_amount AS contractAmount,
              p.paid_amount AS paidAmount, p.due_date AS dueDate, p.paid_date AS paidDate,
              p.method, p.reference, p.notes, p.created_at AS createdAt
       FROM payments p
       JOIN customers c ON c.id = p.customer_id
       ORDER BY p.id DESC`
    )
    .all() as Array<{
      id: number;
      customerId: number;
      customerName: string;
      customerPhone: string;
      projectTitle: string;
      contractAmount: number;
      paidAmount: number;
      dueDate: string;
      paidDate: string;
      method: string;
      reference: string;
      notes: string;
      createdAt: string;
    }>;

  const payments = paymentRows.map((p) => ({
    ...p,
    status: computePaymentStatus(p.contractAmount, p.paidAmount, p.dueDate),
  }));

  const domainRows = db
    .prepare(
      `SELECT d.id, d.customer_id AS customerId, c.name AS customerName, c.phone AS customerPhone,
              d.domain_name AS domainName, d.registrar, d.registration_date AS registrationDate,
              d.expiry_date AS expiryDate, d.renewal_fee AS renewalFee,
              d.auto_renew AS autoRenewRaw, d.notes, d.created_at AS createdAt
       FROM domains d
       JOIN customers c ON c.id = d.customer_id
       ORDER BY d.expiry_date ASC`
    )
    .all() as Array<{
      id: number;
      customerId: number;
      customerName: string;
      customerPhone: string;
      domainName: string;
      registrar: string;
      registrationDate: string;
      expiryDate: string;
      renewalFee: number;
      autoRenewRaw: number;
      notes: string;
      createdAt: string;
    }>;

  const domains = domainRows.map(({ autoRenewRaw, ...rest }) => ({
    ...rest,
    autoRenew: autoRenewRaw === 1,
  }));

  const expenses = db
    .prepare(
      `SELECT id, category, title, amount, expense_date AS expenseDate,
              vendor_or_recipient AS vendorOrRecipient, project_ref AS projectRef,
              notes, created_at AS createdAt
       FROM expenses
       ORDER BY expense_date DESC, id DESC`
    )
    .all();

  const smsLogs = db
    .prepare(
      `SELECT id, customer_id AS customerId, recipient_name AS recipientName,
              phone, category, message, status, provider_info AS providerInfo,
              sent_by_name AS sentByName, created_at AS createdAt
       FROM sms_logs
       ORDER BY id DESC`
    )
    .all();

  const docRows = db
    .prepare(
      `SELECT d.id, d.doc_type AS docType, d.doc_number AS docNumber,
              d.customer_id AS customerId, c.name AS customerName,
              c.phone AS customerPhone, c.email AS customerEmail,
              c.address AS customerAddress, c.company AS customerCompany,
              d.title, d.issue_date AS issueDate, d.due_or_valid_date AS dueOrValidDate,
              d.base_status AS baseStatus, d.discount_amount AS discountAmount,
              d.tax_rate AS taxRate, d.paid_amount AS paidAmount,
              d.notes, d.public_token AS publicToken, d.responded_at AS respondedAt,
              d.created_at AS createdAt
       FROM billing_documents d
       JOIN customers c ON c.id = d.customer_id
       ORDER BY d.id DESC`
    )
    .all() as Array<{
    id: number;
    docType: DocumentType;
    docNumber: string;
    customerId: number;
    customerName: string;
    customerPhone: string;
    customerEmail: string;
    customerAddress: string;
    customerCompany: string;
    title: string;
    issueDate: string;
    dueOrValidDate: string;
    baseStatus: 'draft' | 'sent' | 'accepted' | 'declined' | 'paid';
    discountAmount: number;
    taxRate: number;
    paidAmount: number;
    notes: string;
    publicToken: string;
    respondedAt: string;
    createdAt: string;
  }>;

  const itemRows = db
    .prepare(
      `SELECT id, document_id AS documentId, description, quantity, unit_price AS unitPrice
       FROM billing_document_items
       ORDER BY sort_order ASC, id ASC`
    )
    .all() as Array<{
    id: number;
    documentId: number;
    description: string;
    quantity: number;
    unitPrice: number;
  }>;

  const itemsByDoc = new Map<number, DocumentLineItem[]>();
  for (const row of itemRows) {
    const list = itemsByDoc.get(row.documentId) ?? [];
    list.push({
      id: row.id,
      description: row.description,
      quantity: row.quantity,
      unitPrice: row.unitPrice,
    });
    itemsByDoc.set(row.documentId, list);
  }

  const documents = docRows.map((doc) => {
    const items = itemsByDoc.get(doc.id) ?? [];
    const totals = calculateDocumentTotals(items, doc.discountAmount, doc.taxRate);
    const status =
      doc.docType === 'quote'
        ? doc.baseStatus === 'paid'
          ? 'accepted'
          : doc.baseStatus
        : computeInvoiceStatus(
            doc.baseStatus,
            totals.total,
            doc.paidAmount,
            doc.dueOrValidDate
          );

    return {
      ...doc,
      items,
      subtotal: totals.subtotal,
      taxAmount: totals.taxAmount,
      totalAmount: totals.total,
      status,
    };
  });

  return { customers, payments, domains, expenses, smsLogs, documents };
}

function getPublicDocumentByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(token)) {
    return null;
  }

  const doc = db
    .prepare(
      `SELECT d.id, d.doc_type AS docType, d.doc_number AS docNumber,
              d.title, d.issue_date AS issueDate, d.due_or_valid_date AS dueOrValidDate,
              d.base_status AS baseStatus, d.discount_amount AS discountAmount,
              d.tax_rate AS taxRate, d.paid_amount AS paidAmount,
              d.notes, d.responded_at AS respondedAt,
              c.name AS customerName, c.company AS customerCompany,
              c.phone AS customerPhone, c.email AS customerEmail,
              c.address AS customerAddress
       FROM billing_documents d
       JOIN customers c ON c.id = d.customer_id
       WHERE d.public_token = ?
       LIMIT 1`
    )
    .get(token) as
    | {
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
        respondedAt: string;
        customerName: string;
        customerCompany: string;
        customerPhone: string;
        customerEmail: string;
        customerAddress: string;
      }
    | undefined;

  if (!doc) {
    return null;
  }

  const items = db
    .prepare(
      `SELECT description, quantity, unit_price AS unitPrice
       FROM billing_document_items
       WHERE document_id = ?
       ORDER BY sort_order ASC, id ASC`
    )
    .all(doc.id) as unknown as DocumentLineItem[];

  const totals = calculateDocumentTotals(items, doc.discountAmount, doc.taxRate);
  const status =
    doc.docType === 'quote'
      ? doc.baseStatus === 'paid'
        ? 'accepted'
        : doc.baseStatus
      : computeInvoiceStatus(
          doc.baseStatus,
          totals.total,
          doc.paidAmount,
          doc.dueOrValidDate
        );

  return {
    id: doc.id,
    docType: doc.docType,
    docNumber: doc.docNumber,
    title: doc.title,
    issueDate: doc.issueDate,
    dueOrValidDate: doc.dueOrValidDate,
    status,
    baseStatus: doc.baseStatus,
    discountAmount: doc.discountAmount,
    taxRate: doc.taxRate,
    paidAmount: doc.paidAmount,
    subtotal: totals.subtotal,
    taxAmount: totals.taxAmount,
    totalAmount: totals.total,
    notes: doc.notes,
    respondedAt: doc.respondedAt || '',
    customerName: doc.customerName,
    customerCompany: doc.customerCompany,
    customerPhone: doc.customerPhone,
    customerEmail: doc.customerEmail,
    customerAddress: doc.customerAddress,
    items,
  };
}

async function startServer() {
  seedInitialAgencyDataIfEmpty();
  syncMasterUserFromEnv();

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Public auth status (no secrets leaked)
  app.get('/api/auth/status', (_req, res) => {
    res.json({
      masterConfigured: isMasterConfigured(),
      masterName: MASTER_NAME,
      masterEmail: MASTER_EMAIL,
      signupEnabled: false,
    });
  });

  // One-time Master User first-run password claim (locks once claimed or if env password is set)
  app.post('/api/auth/setup-master', (req, res) => {
    if (isMasterConfigured()) {
      res
        .status(403)
        .json({ error: 'Master account is already configured. Please sign in.' });
      return;
    }

    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';
    if (password.length < 8) {
      res
        .status(400)
        .json({ error: 'Master password must be at least 8 characters.' });
      return;
    }

    const passwordHash = hashPassword(password);

    const existing = db
      .prepare("SELECT id FROM users WHERE role = 'master' LIMIT 1")
      .get() as { id: number } | undefined;
    if (existing) {
      res
        .status(403)
        .json({ error: 'Master account is already configured. Please sign in.' });
      return;
    }

    const result = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, role, title, is_active)
         VALUES (?, ?, ?, 'master', 'Master Admin', 1)`
      )
      .run(MASTER_NAME, MASTER_EMAIL, passwordHash);

    const userId = Number(result.lastInsertRowid);
    const token = createSessionForUser(userId);
    const user = db
      .prepare(
        `SELECT id, name, email, role, title, is_active AS isActiveRaw, created_at AS createdAt
         FROM users WHERE id = ?`
      )
      .get(userId) as {
      id: number;
      name: string;
      email: string;
      role: 'master' | 'staff';
      title: string;
      isActiveRaw: number;
      createdAt: string;
    };

    res.status(201).json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        title: user.title,
        isActive: user.isActiveRaw === 1,
        createdAt: user.createdAt,
      },
    });
  });

  app.post('/api/auth/login', (req, res) => {
    const email =
      typeof req.body?.email === 'string'
        ? req.body.email.trim().toLowerCase()
        : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT id, name, email, password_hash AS passwordHash, role, title,
                is_active AS isActiveRaw, created_at AS createdAt
         FROM users
         WHERE lower(email) = ?
         LIMIT 1`
      )
      .get(email) as
      | {
          id: number;
          name: string;
          email: string;
          passwordHash: string;
          role: 'master' | 'staff';
          title: string;
          isActiveRaw: number;
          createdAt: string;
        }
      | undefined;

    if (!row || !verifyPassword(password, row.passwordHash)) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (row.isActiveRaw !== 1) {
      res.status(403).json({
        error: 'This account has been deactivated by the Master User.',
      });
      return;
    }

    const token = createSessionForUser(row.id);
    res.json({
      token,
      user: {
        id: row.id,
        name: row.name,
        email: row.email,
        role: row.role,
        title: row.title,
        isActive: row.isActiveRaw === 1,
        createdAt: row.createdAt,
      },
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    if (req.tokenHash) {
      revokeSessionToken(req.tokenHash);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    res.json({ user: req.user });
  });

  app.post('/api/auth/change-password', requireAuth, (req: AuthedRequest, res) => {
    const currentPassword =
      typeof req.body?.currentPassword === 'string'
        ? req.body.currentPassword
        : '';
    const newPassword =
      typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

    if (!currentPassword || newPassword.length < 8) {
      res.status(400).json({
        error: 'Current password is required and new password must be at least 8 characters.',
      });
      return;
    }

    const row = db
      .prepare('SELECT id, password_hash AS passwordHash FROM users WHERE id = ?')
      .get(req.user!.id) as { id: number; passwordHash: string } | undefined;

    if (!row || !verifyPassword(currentPassword, row.passwordHash)) {
      res.status(401).json({ error: 'Current password is incorrect.' });
      return;
    }

    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(newPassword),
      req.user!.id
    );
    res.json({ ok: true });
  });

  // Master-only Data Reset (Clear all records or Restore sample dataset)
  app.post('/api/settings/reset', requireAuth, requireMaster, (req, res) => {
    const mode = req.body?.mode === 'restore_demo' ? 'restore_demo' : 'clear_all';
    const confirmationText =
      typeof req.body?.confirmationText === 'string'
        ? req.body.confirmationText.trim()
        : '';

    if (confirmationText !== 'RESET') {
      res.status(400).json({
        error: 'Type RESET to confirm this action.',
      });
      return;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('DELETE FROM billing_documents').run();
      db.prepare('DELETE FROM sms_logs').run();
      db.prepare('DELETE FROM expenses').run();
      db.prepare('DELETE FROM domains').run();
      db.prepare('DELETE FROM payments').run();
      db.prepare('DELETE FROM customers').run();
      db.prepare(
        `INSERT OR REPLACE INTO app_meta (meta_key, meta_value) VALUES ('documents_seeded', '1')`
      ).run();
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    if (mode === 'restore_demo') {
      seedInitialAgencyDataIfEmpty();
    }

    res.json(getAgencySnapshotData());
  });

  // Master-only Team User Management (No public signup)
  app.get('/api/users', requireAuth, requireMaster, (_req, res) => {
    const rows = db
      .prepare(
        `SELECT id, name, email, role, title, is_active AS isActiveRaw, created_at AS createdAt
         FROM users
         ORDER BY CASE WHEN role = 'master' THEN 0 ELSE 1 END, id ASC`
      )
      .all() as Array<{
      id: number;
      name: string;
      email: string;
      role: 'master' | 'staff';
      title: string;
      isActiveRaw: number;
      createdAt: string;
    }>;

    res.json({
      users: rows.map(({ isActiveRaw, ...rest }) => ({
        ...rest,
        isActive: isActiveRaw === 1,
      })),
    });
  });

  app.post('/api/users', requireAuth, requireMaster, (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email =
      typeof req.body?.email === 'string'
        ? req.body.email.trim().toLowerCase()
        : '';
    const password =
      typeof req.body?.password === 'string' ? req.body.password : '';
    const title =
      typeof req.body?.title === 'string' && req.body.title.trim()
        ? req.body.title.trim()
        : 'Contract Developer';

    if (!name || !email || !email.includes('@')) {
      res.status(400).json({ error: 'Valid name and email are required.' });
      return;
    }
    if (password.length < 8) {
      res
        .status(400)
        .json({ error: 'Password must be at least 8 characters.' });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM users WHERE lower(email) = ? LIMIT 1')
      .get(email);
    if (existing) {
      res
        .status(409)
        .json({ error: 'A user with that email address already exists.' });
      return;
    }

    const passwordHash = hashPassword(password);
    const result = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, role, title, is_active)
         VALUES (?, ?, ?, 'staff', ?, 1)`
      )
      .run(name, email, passwordHash, title);

    const created = db
      .prepare(
        `SELECT id, name, email, role, title, is_active AS isActiveRaw, created_at AS createdAt
         FROM users WHERE id = ?`
      )
      .get(Number(result.lastInsertRowid)) as {
      id: number;
      name: string;
      email: string;
      role: 'master' | 'staff';
      title: string;
      isActiveRaw: number;
      createdAt: string;
    };

    res.status(201).json({
      user: {
        id: created.id,
        name: created.name,
        email: created.email,
        role: created.role,
        title: created.title,
        isActive: created.isActiveRaw === 1,
        createdAt: created.createdAt,
      },
    });
  });

  app.patch('/api/users/:id', requireAuth, requireMaster, (req, res) => {
    const userId = Number(req.params.id);
    const target = db
      .prepare('SELECT id, role FROM users WHERE id = ?')
      .get(userId) as { id: number; role: string } | undefined;

    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.role === 'master') {
      res
        .status(400)
        .json({ error: 'Master User permissions cannot be downgraded.' });
      return;
    }

    if (typeof req.body?.isActive === 'boolean') {
      db.prepare('UPDATE users SET is_active = ? WHERE id = ?').run(
        req.body.isActive ? 1 : 0,
        userId
      );
      if (!req.body.isActive) {
        db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      }
    }

    if (typeof req.body?.title === 'string' && req.body.title.trim()) {
      db.prepare('UPDATE users SET title = ? WHERE id = ?').run(
        req.body.title.trim(),
        userId
      );
    }

    if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
      if (req.body.password.length < 8) {
        res
          .status(400)
          .json({ error: 'New password must be at least 8 characters.' });
        return;
      }
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
        hashPassword(req.body.password),
        userId
      );
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    }

    const updated = db
      .prepare(
        `SELECT id, name, email, role, title, is_active AS isActiveRaw, created_at AS createdAt
         FROM users WHERE id = ?`
      )
      .get(userId) as {
      id: number;
      name: string;
      email: string;
      role: 'master' | 'staff';
      title: string;
      isActiveRaw: number;
      createdAt: string;
    };

    res.json({
      user: {
        id: updated.id,
        name: updated.name,
        email: updated.email,
        role: updated.role,
        title: updated.title,
        isActive: updated.isActiveRaw === 1,
        createdAt: updated.createdAt,
      },
    });
  });

  app.delete('/api/users/:id', requireAuth, requireMaster, (req, res) => {
    const userId = Number(req.params.id);
    const target = db
      .prepare('SELECT id, role FROM users WHERE id = ?')
      .get(userId) as { id: number; role: string } | undefined;

    if (!target) {
      res.status(404).json({ error: 'User not found.' });
      return;
    }
    if (target.role === 'master') {
      res.status(400).json({ error: 'Master User cannot be deleted.' });
      return;
    }

    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    res.json({ ok: true });
  });

  // Agency Data Snapshot
  app.get('/api/snapshot', requireAuth, (_req, res) => {
    res.json(getAgencySnapshotData());
  });

  // Customers CRUD
  app.post('/api/customers', requireAuth, (req, res) => {
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const address =
      typeof req.body?.address === 'string' ? req.body.address.trim() : '';
    const company =
      typeof req.body?.company === 'string' ? req.body.company.trim() : '';
    const notes =
      typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const status = req.body?.status === 'inactive' ? 'inactive' : 'active';

    const validationError = validateCustomerInput({ name, phone, address });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    db.prepare(
      `INSERT INTO customers (name, phone, email, address, company, notes, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(name, phone, email, address, company, notes, status);

    res.status(201).json(getAgencySnapshotData());
  });

  app.put('/api/customers/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const email =
      typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const address =
      typeof req.body?.address === 'string' ? req.body.address.trim() : '';
    const company =
      typeof req.body?.company === 'string' ? req.body.company.trim() : '';
    const notes =
      typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';
    const status = req.body?.status === 'inactive' ? 'inactive' : 'active';

    const validationError = validateCustomerInput({ name, phone, address });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const result = db
      .prepare(
        `UPDATE customers
         SET name = ?, phone = ?, email = ?, address = ?, company = ?, notes = ?, status = ?
         WHERE id = ?`
      )
      .run(name, phone, email, address, company, notes, status, id);

    if (result.changes === 0) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }

    res.json(getAgencySnapshotData());
  });

  app.delete('/api/customers/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const result = db.prepare('DELETE FROM customers WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Customer not found.' });
      return;
    }
    res.json(getAgencySnapshotData());
  });

  // Payments CRUD
  app.post('/api/payments', requireAuth, (req, res) => {
    const customerId = Number(req.body?.customerId);
    const projectTitle =
      typeof req.body?.projectTitle === 'string'
        ? req.body.projectTitle.trim()
        : '';
    const contractAmount = Number(req.body?.contractAmount);
    const paidAmount = Number(req.body?.paidAmount ?? 0);
    const dueDate =
      typeof req.body?.dueDate === 'string' ? req.body.dueDate.trim() : '';
    const paidDate =
      typeof req.body?.paidDate === 'string' ? req.body.paidDate.trim() : '';
    const method =
      typeof req.body?.method === 'string' && req.body.method.trim()
        ? req.body.method.trim()
        : 'Bank Transfer';
    const reference =
      typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
    const notes =
      typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    const validationError = validatePaymentInput({
      customerId,
      projectTitle,
      contractAmount,
      paidAmount,
    });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const customerExists = db
      .prepare('SELECT id FROM customers WHERE id = ?')
      .get(customerId);
    if (!customerExists) {
      res.status(404).json({ error: 'Selected customer does not exist.' });
      return;
    }

    db.prepare(
      `INSERT INTO payments (customer_id, project_title, contract_amount, paid_amount, due_date, paid_date, method, reference, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      customerId,
      projectTitle,
      contractAmount,
      paidAmount,
      dueDate,
      paidDate,
      method,
      reference,
      notes
    );

    res.status(201).json(getAgencySnapshotData());
  });

  app.put('/api/payments/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const customerId = Number(req.body?.customerId);
    const projectTitle =
      typeof req.body?.projectTitle === 'string'
        ? req.body.projectTitle.trim()
        : '';
    const contractAmount = Number(req.body?.contractAmount);
    const paidAmount = Number(req.body?.paidAmount ?? 0);
    const dueDate =
      typeof req.body?.dueDate === 'string' ? req.body.dueDate.trim() : '';
    const paidDate =
      typeof req.body?.paidDate === 'string' ? req.body.paidDate.trim() : '';
    const method =
      typeof req.body?.method === 'string' && req.body.method.trim()
        ? req.body.method.trim()
        : 'Bank Transfer';
    const reference =
      typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
    const notes =
      typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    const validationError = validatePaymentInput({
      customerId,
      projectTitle,
      contractAmount,
      paidAmount,
    });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const result = db
      .prepare(
        `UPDATE payments
         SET customer_id = ?, project_title = ?, contract_amount = ?, paid_amount = ?,
             due_date = ?, paid_date = ?, method = ?, reference = ?, notes = ?
         WHERE id = ?`
      )
      .run(
        customerId,
        projectTitle,
        contractAmount,
        paidAmount,
        dueDate,
        paidDate,
        method,
        reference,
        notes,
        id
      );

    if (result.changes === 0) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }

    res.json(getAgencySnapshotData());
  });

  app.delete('/api/payments/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const result = db.prepare('DELETE FROM payments WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Payment record not found.' });
      return;
    }
    res.json(getAgencySnapshotData());
  });

  // Domains CRUD + 1-year renewal
  app.post('/api/domains', requireAuth, (req, res) => {
    const customerId = Number(req.body?.customerId);
    const domainName =
      typeof req.body?.domainName === 'string'
        ? req.body.domainName.trim().toLowerCase()
        : '';
    const registrar =
      typeof req.body?.registrar === 'string' && req.body.registrar.trim()
        ? req.body.registrar.trim()
        : 'Namecheap';
    const registrationDate =
      typeof req.body?.registrationDate === 'string'
        ? req.body.registrationDate.trim()
        : '';
    const expiryDate =
      typeof req.body?.expiryDate === 'string'
        ? req.body.expiryDate.trim()
        : '';
    const renewalFee = Math.max(0, Number(req.body?.renewalFee ?? 20));
    const autoRenew = req.body?.autoRenew ? 1 : 0;
    const notes =
      typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    const validationError = validateDomainInput({
      customerId,
      domainName,
      expiryDate,
    });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const customerExists = db
      .prepare('SELECT id FROM customers WHERE id = ?')
      .get(customerId);
    if (!customerExists) {
      res.status(404).json({ error: 'Selected customer does not exist.' });
      return;
    }

    db.prepare(
      `INSERT INTO domains (customer_id, domain_name, registrar, registration_date, expiry_date, renewal_fee, auto_renew, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      customerId,
      domainName,
      registrar,
      registrationDate,
      expiryDate,
      renewalFee,
      autoRenew,
      notes
    );

    res.status(201).json(getAgencySnapshotData());
  });

  app.put('/api/domains/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const customerId = Number(req.body?.customerId);
    const domainName =
      typeof req.body?.domainName === 'string'
        ? req.body.domainName.trim().toLowerCase()
        : '';
    const registrar =
      typeof req.body?.registrar === 'string' && req.body.registrar.trim()
        ? req.body.registrar.trim()
        : 'Namecheap';
    const registrationDate =
      typeof req.body?.registrationDate === 'string'
        ? req.body.registrationDate.trim()
        : '';
    const expiryDate =
      typeof req.body?.expiryDate === 'string'
        ? req.body.expiryDate.trim()
        : '';
    const renewalFee = Math.max(0, Number(req.body?.renewalFee ?? 20));
    const autoRenew = req.body?.autoRenew ? 1 : 0;
    const notes =
      typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    const validationError = validateDomainInput({
      customerId,
      domainName,
      expiryDate,
    });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const result = db
      .prepare(
        `UPDATE domains
         SET customer_id = ?, domain_name = ?, registrar = ?, registration_date = ?,
             expiry_date = ?, renewal_fee = ?, auto_renew = ?, notes = ?
         WHERE id = ?`
      )
      .run(
        customerId,
        domainName,
        registrar,
        registrationDate,
        expiryDate,
        renewalFee,
        autoRenew,
        notes,
        id
      );

    if (result.changes === 0) {
      res.status(404).json({ error: 'Domain record not found.' });
      return;
    }

    res.json(getAgencySnapshotData());
  });

  app.post('/api/domains/:id/renew', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const row = db
      .prepare(
        'SELECT id, domain_name AS domainName, registrar, expiry_date AS expiryDate, renewal_fee AS renewalFee FROM domains WHERE id = ?'
      )
      .get(id) as
      | {
          id: number;
          domainName: string;
          registrar: string;
          expiryDate: string;
          renewalFee: number;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Domain record not found.' });
      return;
    }

    const nextExpiry = addOneYearToIsoDate(row.expiryDate);
    db.prepare('UPDATE domains SET expiry_date = ? WHERE id = ?').run(
      nextExpiry,
      id
    );

    if (req.body?.recordAsCogs && row.renewalFee > 0) {
      db.prepare(
        `INSERT INTO expenses (category, title, amount, expense_date, vendor_or_recipient, project_ref, notes)
         VALUES ('cogs', ?, ?, ?, ?, ?, ?)`
      ).run(
        `Domain Renewal: ${row.domainName}`,
        row.renewalFee,
        new Date().toISOString().slice(0, 10),
        row.registrar,
        row.domainName,
        `Renewed through ${nextExpiry}`
      );
    }

    res.json(getAgencySnapshotData());
  });

  app.delete('/api/domains/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const result = db.prepare('DELETE FROM domains WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Domain record not found.' });
      return;
    }
    res.json(getAgencySnapshotData());
  });

  // Expenses CRUD (CoGS vs Owner's Drawings)
  app.post('/api/expenses', requireAuth, (req, res) => {
    const category = req.body?.category === 'drawings' ? 'drawings' : 'cogs';
    const title =
      typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const amount = Number(req.body?.amount);
    const expenseDate =
      typeof req.body?.expenseDate === 'string'
        ? req.body.expenseDate.trim()
        : '';
    const vendorOrRecipient =
      typeof req.body?.vendorOrRecipient === 'string'
        ? req.body.vendorOrRecipient.trim()
        : '';
    const projectRef =
      typeof req.body?.projectRef === 'string'
        ? req.body.projectRef.trim()
        : '';
    const notes =
      typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    const validationError = validateExpenseInput({ title, amount, expenseDate });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    db.prepare(
      `INSERT INTO expenses (category, title, amount, expense_date, vendor_or_recipient, project_ref, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).run(
      category,
      title,
      amount,
      expenseDate,
      vendorOrRecipient,
      projectRef,
      notes
    );

    res.status(201).json(getAgencySnapshotData());
  });

  app.put('/api/expenses/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const category = req.body?.category === 'drawings' ? 'drawings' : 'cogs';
    const title =
      typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const amount = Number(req.body?.amount);
    const expenseDate =
      typeof req.body?.expenseDate === 'string'
        ? req.body.expenseDate.trim()
        : '';
    const vendorOrRecipient =
      typeof req.body?.vendorOrRecipient === 'string'
        ? req.body.vendorOrRecipient.trim()
        : '';
    const projectRef =
      typeof req.body?.projectRef === 'string'
        ? req.body.projectRef.trim()
        : '';
    const notes =
      typeof req.body?.notes === 'string' ? req.body.notes.trim() : '';

    const validationError = validateExpenseInput({ title, amount, expenseDate });
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const result = db
      .prepare(
        `UPDATE expenses
         SET category = ?, title = ?, amount = ?, expense_date = ?, vendor_or_recipient = ?, project_ref = ?, notes = ?
         WHERE id = ?`
      )
      .run(
        category,
        title,
        amount,
        expenseDate,
        vendorOrRecipient,
        projectRef,
        notes,
        id
      );

    if (result.changes === 0) {
      res.status(404).json({ error: 'Expense record not found.' });
      return;
    }

    res.json(getAgencySnapshotData());
  });

  app.delete('/api/expenses/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const result = db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Expense record not found.' });
      return;
    }
    res.json(getAgencySnapshotData());
  });

  // Invoices & Quotes CRUD + Quote-to-Invoice Conversion + Invoice Payment
  function parseDocumentBody(body: Record<string, unknown>) {
    const docType: DocumentType = body?.docType === 'quote' ? 'quote' : 'invoice';
    const docNumber =
      typeof body?.docNumber === 'string' ? body.docNumber.trim() : '';
    const customerId = Number(body?.customerId);
    const title = typeof body?.title === 'string' ? body.title.trim() : '';
    const issueDate =
      typeof body?.issueDate === 'string' ? body.issueDate.trim() : '';
    const dueOrValidDate =
      typeof body?.dueOrValidDate === 'string'
        ? body.dueOrValidDate.trim()
        : '';
    const allowedStatuses = ['draft', 'sent', 'accepted', 'declined', 'paid'] as const;
    const rawStatus =
      typeof body?.baseStatus === 'string' ? body.baseStatus : 'sent';
    const baseStatus = (allowedStatuses as readonly string[]).includes(rawStatus)
      ? (rawStatus as 'draft' | 'sent' | 'accepted' | 'declined' | 'paid')
      : 'sent';
    const discountAmount = Math.max(0, Number(body?.discountAmount ?? 0));
    const taxRate = Math.max(0, Number(body?.taxRate ?? 0));
    const paidAmount =
      docType === 'quote' ? 0 : Math.max(0, Number(body?.paidAmount ?? 0));
    const notes = typeof body?.notes === 'string' ? body.notes.trim() : '';
    const rawItems = Array.isArray(body?.items) ? body.items : [];
    const items: DocumentLineItem[] = rawItems.map((it) => {
      const rec = (it ?? {}) as Record<string, unknown>;
      return {
        description:
          typeof rec.description === 'string' ? rec.description.trim() : '',
        quantity: Number(rec.quantity ?? 0),
        unitPrice: Number(rec.unitPrice ?? 0),
      };
    });

    return {
      docType,
      docNumber,
      customerId,
      title,
      issueDate,
      dueOrValidDate,
      baseStatus,
      discountAmount,
      taxRate,
      paidAmount,
      notes,
      items,
    };
  }

  app.post('/api/documents', requireAuth, (req, res) => {
    const parsed = parseDocumentBody((req.body ?? {}) as Record<string, unknown>);
    const validationError = validateDocumentInput(parsed);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const customerExists = db
      .prepare('SELECT id FROM customers WHERE id = ?')
      .get(parsed.customerId);
    if (!customerExists) {
      res.status(404).json({ error: 'Selected customer does not exist.' });
      return;
    }

    const dup = db
      .prepare('SELECT id FROM billing_documents WHERE lower(doc_number) = lower(?) LIMIT 1')
      .get(parsed.docNumber);
    if (dup) {
      res
        .status(409)
        .json({ error: `Document number ${parsed.docNumber} already exists.` });
      return;
    }

    const publicToken = generatePublicDocumentToken();
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = db
        .prepare(
          `INSERT INTO billing_documents
             (doc_type, doc_number, customer_id, title, issue_date, due_or_valid_date, base_status, discount_amount, tax_rate, paid_amount, notes, public_token)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          parsed.docType,
          parsed.docNumber,
          parsed.customerId,
          parsed.title,
          parsed.issueDate,
          parsed.dueOrValidDate,
          parsed.baseStatus,
          parsed.discountAmount,
          parsed.taxRate,
          parsed.paidAmount,
          parsed.notes,
          publicToken
        );

      const docId = Number(result.lastInsertRowid);
      const insertItem = db.prepare(
        `INSERT INTO billing_document_items (document_id, description, quantity, unit_price, sort_order)
         VALUES (?, ?, ?, ?, ?)`
      );
      parsed.items.forEach((item, idx) => {
        insertItem.run(docId, item.description, item.quantity, item.unitPrice, idx);
      });

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.status(201).json(getAgencySnapshotData());
  });

  app.put('/api/documents/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const parsed = parseDocumentBody((req.body ?? {}) as Record<string, unknown>);
    const validationError = validateDocumentInput(parsed);
    if (validationError) {
      res.status(400).json({ error: validationError });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM billing_documents WHERE id = ?')
      .get(id);
    if (!existing) {
      res.status(404).json({ error: 'Invoice or quote not found.' });
      return;
    }

    const customerExists = db
      .prepare('SELECT id FROM customers WHERE id = ?')
      .get(parsed.customerId);
    if (!customerExists) {
      res.status(404).json({ error: 'Selected customer does not exist.' });
      return;
    }

    const dup = db
      .prepare(
        'SELECT id FROM billing_documents WHERE lower(doc_number) = lower(?) AND id != ? LIMIT 1'
      )
      .get(parsed.docNumber, id);
    if (dup) {
      res
        .status(409)
        .json({ error: `Document number ${parsed.docNumber} already exists.` });
      return;
    }

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE billing_documents
         SET doc_type = ?, doc_number = ?, customer_id = ?, title = ?,
             issue_date = ?, due_or_valid_date = ?, base_status = ?,
             discount_amount = ?, tax_rate = ?, paid_amount = ?, notes = ?
         WHERE id = ?`
      ).run(
        parsed.docType,
        parsed.docNumber,
        parsed.customerId,
        parsed.title,
        parsed.issueDate,
        parsed.dueOrValidDate,
        parsed.baseStatus,
        parsed.discountAmount,
        parsed.taxRate,
        parsed.paidAmount,
        parsed.notes,
        id
      );

      db.prepare('DELETE FROM billing_document_items WHERE document_id = ?').run(
        id
      );
      const insertItem = db.prepare(
        `INSERT INTO billing_document_items (document_id, description, quantity, unit_price, sort_order)
         VALUES (?, ?, ?, ?, ?)`
      );
      parsed.items.forEach((item, idx) => {
        insertItem.run(id, item.description, item.quantity, item.unitPrice, idx);
      });

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json(getAgencySnapshotData());
  });

  app.post('/api/documents/:id/convert', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const quote = db
      .prepare(
        `SELECT id, doc_type AS docType, doc_number AS docNumber, customer_id AS customerId,
                title, discount_amount AS discountAmount, tax_rate AS taxRate, notes
         FROM billing_documents WHERE id = ?`
      )
      .get(id) as
      | {
          id: number;
          docType: DocumentType;
          docNumber: string;
          customerId: number;
          title: string;
          discountAmount: number;
          taxRate: number;
          notes: string;
        }
      | undefined;

    if (!quote) {
      res.status(404).json({ error: 'Quote not found.' });
      return;
    }
    if (quote.docType !== 'quote') {
      res.status(400).json({ error: 'Only quotes can be converted into invoices.' });
      return;
    }

    const quoteItems = db
      .prepare(
        `SELECT description, quantity, unit_price AS unitPrice
         FROM billing_document_items
         WHERE document_id = ?
         ORDER BY sort_order ASC, id ASC`
      )
      .all(id) as unknown as DocumentLineItem[];

    const existingInvoices = db
      .prepare(
        `SELECT doc_type AS docType, doc_number AS docNumber
         FROM billing_documents
         WHERE doc_type = 'invoice'`
      )
      .all() as Array<{ docType: DocumentType; docNumber: string }>;

    const nextNumber = generateNextDocumentNumber('invoice', existingInvoices);
    const today = new Date().toISOString().slice(0, 10);
    const dueDate =
      typeof req.body?.dueDate === 'string' && req.body.dueDate.trim()
        ? req.body.dueDate.trim()
        : new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE billing_documents SET base_status = 'accepted' WHERE id = ?`
      ).run(id);

      const resInsert = db
        .prepare(
          `INSERT INTO billing_documents
             (doc_type, doc_number, customer_id, title, issue_date, due_or_valid_date, base_status, discount_amount, tax_rate, paid_amount, notes, public_token)
           VALUES ('invoice', ?, ?, ?, ?, ?, 'sent', ?, ?, 0, ?, ?)`
        )
        .run(
          nextNumber,
          quote.customerId,
          quote.title,
          today,
          dueDate,
          quote.discountAmount,
          quote.taxRate,
          quote.notes
            ? `${quote.notes}\nConverted from Quote ${quote.docNumber}.`
            : `Converted from Quote ${quote.docNumber}.`,
          generatePublicDocumentToken()
        );

      const newDocId = Number(resInsert.lastInsertRowid);
      const insertItem = db.prepare(
        `INSERT INTO billing_document_items (document_id, description, quantity, unit_price, sort_order)
         VALUES (?, ?, ?, ?, ?)`
      );
      quoteItems.forEach((item, idx) => {
        insertItem.run(newDocId, item.description, item.quantity, item.unitPrice, idx);
      });

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.status(201).json(getAgencySnapshotData());
  });

  app.post('/api/documents/:id/payment', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const paymentAmount = Number(req.body?.paymentAmount ?? 0);
    const paidDate =
      typeof req.body?.paidDate === 'string' && req.body.paidDate.trim()
        ? req.body.paidDate.trim()
        : new Date().toISOString().slice(0, 10);
    const method =
      typeof req.body?.method === 'string' && req.body.method.trim()
        ? req.body.method.trim()
        : 'Bank Transfer';
    const reference =
      typeof req.body?.reference === 'string' ? req.body.reference.trim() : '';
    const syncToLedger = Boolean(req.body?.syncToLedger);

    if (!Number.isFinite(paymentAmount) || paymentAmount <= 0) {
      res
        .status(400)
        .json({ error: 'Payment amount must be greater than zero.' });
      return;
    }

    const doc = db
      .prepare(
        `SELECT id, doc_type AS docType, doc_number AS docNumber, customer_id AS customerId,
                title, discount_amount AS discountAmount, tax_rate AS taxRate, paid_amount AS paidAmount
         FROM billing_documents WHERE id = ?`
      )
      .get(id) as
      | {
          id: number;
          docType: DocumentType;
          docNumber: string;
          customerId: number;
          title: string;
          discountAmount: number;
          taxRate: number;
          paidAmount: number;
        }
      | undefined;

    if (!doc) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }
    if (doc.docType !== 'invoice') {
      res.status(400).json({ error: 'Payments can only be recorded on invoices.' });
      return;
    }

    const items = db
      .prepare(
        `SELECT description, quantity, unit_price AS unitPrice
         FROM billing_document_items WHERE document_id = ?`
      )
      .all(id) as unknown as DocumentLineItem[];

    const totals = calculateDocumentTotals(items, doc.discountAmount, doc.taxRate);
    const nextPaid = Number((doc.paidAmount + paymentAmount).toFixed(2));
    const nextBaseStatus = nextPaid >= totals.total ? 'paid' : 'sent';

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare(
        `UPDATE billing_documents SET paid_amount = ?, base_status = ? WHERE id = ?`
      ).run(nextPaid, nextBaseStatus, id);

      if (syncToLedger) {
        db.prepare(
          `INSERT INTO payments (customer_id, project_title, contract_amount, paid_amount, due_date, paid_date, method, reference, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          doc.customerId,
          `${doc.title} (${doc.docNumber})`,
          totals.total,
          nextPaid,
          '',
          paidDate,
          method,
          reference,
          `Recorded from Invoice ${doc.docNumber}`
        );
      }

      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }

    res.json(getAgencySnapshotData());
  });

  app.delete('/api/documents/:id', requireAuth, (req, res) => {
    const id = Number(req.params.id);
    const result = db.prepare('DELETE FROM billing_documents WHERE id = ?').run(id);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Invoice or quote not found.' });
      return;
    }
    res.json(getAgencySnapshotData());
  });

  // Public Client Shareable Quote / Invoice Portal (unguessable token-scoped)
  app.get('/api/public/documents/:token', (req, res) => {
    const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
    const found = getPublicDocumentByToken(token);
    if (!found) {
      res
        .status(404)
        .json({ error: 'This quote or invoice link is invalid or no longer available.' });
      return;
    }
    const { id: _internalId, ...publicDoc } = found;
    res.json(publicDoc);
  });

  app.post('/api/public/documents/:token/respond', (req, res) => {
    const token = typeof req.params.token === 'string' ? req.params.token.trim() : '';
    const found = getPublicDocumentByToken(token);
    if (!found) {
      res
        .status(404)
        .json({ error: 'This quote link is invalid or no longer available.' });
      return;
    }

    if (found.docType !== 'quote') {
      res.status(400).json({ error: 'Only quotes can be accepted or rejected.' });
      return;
    }

    const rawDecision =
      typeof req.body?.decision === 'string'
        ? req.body.decision.trim().toLowerCase()
        : '';
    const targetBaseStatus =
      rawDecision === 'accepted'
        ? 'accepted'
        : rawDecision === 'rejected' || rawDecision === 'declined'
          ? 'declined'
          : null;

    if (!targetBaseStatus) {
      res
        .status(400)
        .json({ error: 'Invalid response. Choose accepted or rejected.' });
      return;
    }

    if (
      found.baseStatus === 'accepted' ||
      found.baseStatus === 'declined'
    ) {
      if (found.baseStatus === targetBaseStatus) {
        const { id: _internalId, ...publicDoc } = found;
        res.json(publicDoc);
        return;
      }
      const existingLabel =
        found.baseStatus === 'accepted' ? 'ACCEPTED' : 'REJECTED';
      res.status(409).json({
        error: `This quote has already been marked as ${existingLabel}. Contact Nexgrid Digital Solutions to request a revision.`,
      });
      return;
    }

    db.prepare(
      `UPDATE billing_documents
       SET base_status = ?, responded_at = datetime('now')
       WHERE id = ?`
    ).run(targetBaseStatus, found.id);

    const updated = getPublicDocumentByToken(token);
    if (!updated) {
      res.status(404).json({ error: 'Quote not found after update.' });
      return;
    }
    const { id: _internalId, ...publicDoc } = updated;
    res.json(publicDoc);
  });

  // SMS Dispatch & History Log (with in-flight lock + idempotency + 30s duplicate guard)
  const inFlightSmsRequests = new Map<
    string,
    Promise<{ statusCode: number; payload: unknown }>
  >();

  app.post('/api/sms/send', requireAuth, async (req: AuthedRequest, res) => {
    const customerId =
      req.body?.customerId && Number(req.body.customerId) > 0
        ? Number(req.body.customerId)
        : null;
    const recipientName =
      typeof req.body?.recipientName === 'string'
        ? req.body.recipientName.trim()
        : '';
    const phone =
      typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const category = req.body?.category as SmsCategory;
    const message =
      typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const idempotencyKey =
      typeof req.body?.idempotencyKey === 'string'
        ? req.body.idempotencyKey.trim().slice(0, 128)
        : '';

    if (!phone) {
      res.status(400).json({ error: 'Recipient phone number is required.' });
      return;
    }
    if (!VALID_SMS_CATEGORIES.includes(category)) {
      res.status(400).json({ error: 'Invalid SMS template category.' });
      return;
    }
    if (!message) {
      res.status(400).json({ error: 'SMS message text cannot be empty.' });
      return;
    }

    const msisdn = normalizeSmsMsisdn(phone) || phone;
    const lockKey = idempotencyKey
      ? `key:${idempotencyKey}`
      : `msg:${msisdn}:${message}`;
    const contentLockKey = `msg:${msisdn}:${message}`;

    const activePromise =
      inFlightSmsRequests.get(lockKey) ??
      inFlightSmsRequests.get(contentLockKey);
    if (activePromise) {
      const result = await activePromise;
      res.status(result.statusCode).json(result.payload);
      return;
    }

    const work = (async (): Promise<{ statusCode: number; payload: unknown }> => {
      if (idempotencyKey) {
        const existingByKey = db
          .prepare('SELECT id FROM sms_logs WHERE idempotency_key = ? LIMIT 1')
          .get(idempotencyKey) as { id: number } | undefined;
        if (existingByKey) {
          return { statusCode: 200, payload: getAgencySnapshotData() };
        }
      }

      // Guard against accidental double-submits of the exact same SMS within 30 seconds
      const recentCandidates = db
        .prepare(
          `SELECT id, phone, message
           FROM sms_logs
           WHERE message = ?
             AND status IN ('sent', 'logged')
             AND created_at >= datetime('now', '-30 seconds')
           ORDER BY id DESC
           LIMIT 10`
        )
        .all(message) as Array<{ id: number; phone: string; message: string }>;

      const alreadySentRecently = recentCandidates.some(
        (row) => (normalizeSmsMsisdn(row.phone) || row.phone) === msisdn
      );
      if (alreadySentRecently) {
        return {
          statusCode: 409,
          payload: {
            error:
              'Duplicate SMS prevented: this exact message was already sent to this number within the last 30 seconds.',
          },
        };
      }

      let finalRecipientName = recipientName || 'Client';
      if (customerId) {
        const cust = db
          .prepare('SELECT name FROM customers WHERE id = ?')
          .get(customerId) as { name: string } | undefined;
        if (cust && !recipientName) {
          finalRecipientName = cust.name;
        }
      }

      let status: 'sent' | 'logged' | 'failed' = 'logged';
      let providerInfo = 'Local Agency SMS Log';

      const smsEthiopiaKey = (process.env.SMS_ETHIOPIA_API_KEY || '').trim();
      const smsEthiopiaEndpoint = (
        process.env.SMS_ETHIOPIA_ENDPOINT || 'https://smsethiopia.com/api/sms/send'
      ).trim();
      const webhookUrl = (process.env.SMS_WEBHOOK_URL || '').trim();

      if (smsEthiopiaKey && isPublicWebhookUrl(smsEthiopiaEndpoint)) {
        try {
          const resp = await fetch(smsEthiopiaEndpoint, {
            method: 'POST',
            signal: AbortSignal.timeout(15000),
            headers: {
              'Content-Type': 'application/json',
              KEY: smsEthiopiaKey,
            },
            body: JSON.stringify({
              msisdn,
              text: message,
            }),
          });
          if (resp.ok) {
            status = 'sent';
            providerInfo = `SMSEthiopia API (${resp.status})`;
          } else {
            status = 'failed';
            providerInfo = `SMSEthiopia API error (${resp.status})`;
          }
        } catch {
          status = 'failed';
          providerInfo = 'SMSEthiopia API unreachable';
        }
      } else if (webhookUrl && isPublicWebhookUrl(webhookUrl)) {
        try {
          const resp = await fetch(webhookUrl, {
            method: 'POST',
            signal: AbortSignal.timeout(15000),
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              to: phone,
              recipientName: finalRecipientName,
              category,
              message,
              sender: 'Nexgrid Digital Solutions',
            }),
          });
          if (resp.ok) {
            status = 'sent';
            providerInfo = `SMS Webhook (${resp.status})`;
          } else {
            status = 'failed';
            providerInfo = `SMS Webhook error (${resp.status})`;
          }
        } catch {
          status = 'failed';
          providerInfo = 'SMS Webhook unreachable';
        }
      }

      db.prepare(
        `INSERT INTO sms_logs (customer_id, recipient_name, phone, category, message, status, provider_info, sent_by_name, idempotency_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        customerId,
        finalRecipientName,
        phone,
        category,
        message,
        status,
        providerInfo,
        req.user?.name || MASTER_NAME,
        idempotencyKey || null
      );

      return { statusCode: 201, payload: getAgencySnapshotData() };
    })();

    inFlightSmsRequests.set(lockKey, work);
    inFlightSmsRequests.set(contentLockKey, work);
    try {
      const result = await work;
      res.status(result.statusCode).json(result.payload);
    } finally {
      inFlightSmsRequests.delete(lockKey);
      inFlightSmsRequests.delete(contentLockKey);
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexHtmlPath = path.join(distDir, 'index.html');
    app.use('/api/*', (_req, res) => {
      res.status(404).json({ error: 'API route not found.' });
    });
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      if (!fs.existsSync(indexHtmlPath)) {
        res
          .status(503)
          .send('Frontend build not found. Run "npm run build" before starting in production.');
        return;
      }
      res.sendFile(indexHtmlPath);
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Nexgrid Admin System listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Nexgrid server:', err);
  process.exit(1);
});
