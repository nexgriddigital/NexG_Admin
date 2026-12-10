import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRightLeft,
  Check,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  FileText,
  Link2,
  MessageSquare,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AgencySnapshot,
  BillingDocument,
  DocumentLineItem,
  DocumentStatus,
  DocumentType,
} from '../types';
import {
  buildDocumentShareUrl,
  calculateDocumentTotals,
  computeUpdatedBankBalance,
  CREDITED_ACCOUNT_CASH_ON_HAND_LABEL,
  CREDITED_ACCOUNT_CASH_ON_HAND_VALUE,
  CREDITED_ACCOUNT_EXTERNAL_LABEL,
  CREDITED_ACCOUNT_EXTERNAL_VALUE,
  formatBankDepositLabel,
  formatMoney,
  formatPaymentMethod,
  formatSavedCreditedAccountValue,
  generateNextDocumentNumber,
  getCustomerProjects,
  getDefaultCreditedAccountValueForMethod,
  getDocumentWatermarkLabel,
  getMatchingBankAccountsForPaymentMethod,
  parseSavedCreditedAccountId,
  PAYMENT_METHOD_CHOICES,
  resolveCreditedAccountSelection,
  validateCreditedAccountSelection,
  validateDocumentInput,
} from '../utils/nexgridLogic';
import {
  convertQuoteToInvoice,
  createDocument,
  deleteDocument,
  recordInvoicePayment,
  updateDocument,
} from '../api/client';
import { downloadDocumentPdf } from '../utils/documentPdf';
import { Modal } from './Modal';

interface InvoicesQuotesViewProps {
  snapshot: AgencySnapshot;
  onSnapshotChange: (next: AgencySnapshot) => void;
  onQuickSmsFromDocument: (doc: BillingDocument) => void;
}

type DocFilter = 'all' | 'invoice' | 'quote' | 'action_needed';

interface DocumentFormState {
  docType: DocumentType;
  docNumber: string;
  customerId: string;
  projectId: number | null;
  title: string;
  issueDate: string;
  dueOrValidDate: string;
  baseStatus: 'draft' | 'sent' | 'accepted' | 'declined' | 'paid';
  discountAmount: string;
  taxRate: string;
  paidAmount: string;
  notes: string;
  items: Array<{ description: string; quantity: string; unitPrice: string }>;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function plusDaysIso(days: number): string {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}

function statusMeta(status: DocumentStatus): { label: string; className: string } {
  switch (status) {
    case 'paid':
      return { label: 'Paid', className: 'text-emerald-700 font-semibold' };
    case 'accepted':
      return { label: 'ACCEPTED', className: 'text-emerald-700 font-semibold' };
    case 'partial':
      return { label: 'Partial', className: 'text-amber-700 font-semibold' };
    case 'overdue':
      return { label: 'Overdue', className: 'text-red-700 font-semibold' };
    case 'declined':
      return { label: 'REJECTED', className: 'text-red-700 font-semibold' };
    case 'draft':
      return { label: 'Draft', className: 'text-slate-500 font-medium' };
    case 'sent':
    default:
      return { label: 'Sent', className: 'text-blue-700 font-semibold' };
  }
}

export function InvoicesQuotesView({
  snapshot,
  onSnapshotChange,
  onQuickSmsFromDocument,
}: InvoicesQuotesViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<DocFilter>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingDoc, setEditingDoc] = useState<BillingDocument | null>(null);
  const [form, setForm] = useState<DocumentFormState>({
    docType: 'invoice',
    docNumber: '',
    customerId: '',
    projectId: null,
    title: '',
    issueDate: todayIso(),
    dueOrValidDate: plusDaysIso(14),
    baseStatus: 'sent',
    discountAmount: '0',
    taxRate: '0',
    paidAmount: '0',
    notes: '',
    items: [{ description: '', quantity: '1', unitPrice: '' }],
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [sendSmsAfterCreate, setSendSmsAfterCreate] = useState(false);
  const [copiedDocId, setCopiedDocId] = useState<number | null>(null);

  const [previewDoc, setPreviewDoc] = useState<BillingDocument | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<BillingDocument | null>(
    null
  );
  const [paymentForm, setPaymentForm] = useState({
    paymentAmount: '',
    paidDate: todayIso(),
    method: 'Cash',
    bankName: '',
    bankAccount: '',
    reference: '',
    syncToLedger: true,
    creditedAccountValue: '',
    creditBankBalance: true,
  });
  const [recordingPay, setRecordingPay] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);

  const [convertTarget, setConvertTarget] = useState<BillingDocument | null>(
    null
  );
  const [convertDueDate, setConvertDueDate] = useState(plusDaysIso(14));
  const [converting, setConverting] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<BillingDocument | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const metrics = useMemo(() => {
    const invoices = snapshot.documents.filter((d) => d.docType === 'invoice');
    const quotes = snapshot.documents.filter((d) => d.docType === 'quote');

    const totalInvoiced = invoices.reduce((sum, d) => sum + d.totalAmount, 0);
    const invoiceBalanceDue = invoices.reduce(
      (sum, d) => sum + Math.max(0, d.totalAmount - d.paidAmount),
      0
    );
    const unpaidInvoicesCount = invoices.filter(
      (d) => d.status !== 'paid'
    ).length;

    const openQuotes = quotes.filter(
      (d) => d.status === 'draft' || d.status === 'sent'
    );
    const openQuotesValue = openQuotes.reduce((sum, d) => sum + d.totalAmount, 0);
    const acceptedQuotes = quotes.filter((d) => d.status === 'accepted');
    const acceptedQuotesValue = acceptedQuotes.reduce(
      (sum, d) => sum + d.totalAmount,
      0
    );

    return {
      invoiceCount: invoices.length,
      totalInvoiced,
      invoiceBalanceDue,
      unpaidInvoicesCount,
      openQuotesCount: openQuotes.length,
      openQuotesValue,
      acceptedQuotesCount: acceptedQuotes.length,
      acceptedQuotesValue,
    };
  }, [snapshot.documents]);

  const filteredDocuments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return snapshot.documents.filter((doc) => {
      if (filter === 'invoice' && doc.docType !== 'invoice') return false;
      if (filter === 'quote' && doc.docType !== 'quote') return false;
      if (
        filter === 'action_needed' &&
        !(
          (doc.docType === 'invoice' &&
            (doc.status === 'overdue' ||
              doc.status === 'partial' ||
              doc.status === 'sent')) ||
          (doc.docType === 'quote' && doc.status === 'sent')
        )
      ) {
        return false;
      }
      if (!q) return true;
      return (
        doc.docNumber.toLowerCase().includes(q) ||
        doc.title.toLowerCase().includes(q) ||
        (doc.customerName || '').toLowerCase().includes(q) ||
        (doc.customerCompany || '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.documents, searchQuery, filter]);

  const parsedItems: DocumentLineItem[] = form.items.map((it) => ({
    description: it.description,
    quantity: Number(it.quantity) || 0,
    unitPrice: Number(it.unitPrice) || 0,
  }));

  const liveTotals = calculateDocumentTotals(
    parsedItems,
    Number(form.discountAmount) || 0,
    Number(form.taxRate) || 0
  );

  const projectMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const pr of snapshot.projects) {
      map.set(pr.id, pr.name);
    }
    return map;
  }, [snapshot.projects]);

  const customerProjects = useMemo(
    () => getCustomerProjects(Number(form.customerId), snapshot.projects),
    [form.customerId, snapshot.projects]
  );

  const paymentBankingMatch = useMemo(
    () =>
      getMatchingBankAccountsForPaymentMethod(
        paymentForm.method,
        snapshot.bankBalances || []
      ),
    [paymentForm.method, snapshot.bankBalances]
  );

  const selectedCreditedAccountId = useMemo(
    () => parseSavedCreditedAccountId(paymentForm.creditedAccountValue),
    [paymentForm.creditedAccountValue]
  );

  const selectedDepositBank = useMemo(
    () =>
      (snapshot.bankBalances || []).find(
        (b) => b.id === selectedCreditedAccountId
      ) || null,
    [snapshot.bankBalances, selectedCreditedAccountId]
  );

  function openCreateModal(docType: DocumentType) {
    const firstCustomerId = snapshot.customers[0]?.id ?? 0;
    const firstProj = getCustomerProjects(firstCustomerId, snapshot.projects)[0];
    setEditingDoc(null);
    setForm({
      docType,
      docNumber: generateNextDocumentNumber(docType, snapshot.documents),
      customerId: firstCustomerId ? String(firstCustomerId) : '',
      projectId: firstProj?.id ?? null,
      title: firstProj?.name ?? '',
      issueDate: todayIso(),
      dueOrValidDate: plusDaysIso(14),
      baseStatus: docType === 'quote' ? 'draft' : 'sent',
      discountAmount: '0',
      taxRate: '0',
      paidAmount: '0',
      notes:
        docType === 'quote'
          ? 'Quote valid for 14 days. 50% deposit upon project kickoff.'
          : 'Please include the invoice number on your bank or mobile transfer reference.',
      items: [{ description: '', quantity: '1', unitPrice: '' }],
    });
    setFormError(null);
    setSendSmsAfterCreate(false);
    setModalOpen(true);
  }

  function openEditModal(doc: BillingDocument) {
    setEditingDoc(doc);
    setForm({
      docType: doc.docType,
      docNumber: doc.docNumber,
      customerId: String(doc.customerId),
      projectId: doc.projectId ?? null,
      title: doc.title,
      issueDate: doc.issueDate,
      dueOrValidDate: doc.dueOrValidDate,
      baseStatus: doc.baseStatus,
      discountAmount: String(doc.discountAmount),
      taxRate: String(doc.taxRate),
      paidAmount: String(doc.paidAmount),
      notes: doc.notes,
      items:
        doc.items.length > 0
          ? doc.items.map((it) => ({
              description: it.description,
              quantity: String(it.quantity),
              unitPrice: String(it.unitPrice),
            }))
          : [{ description: '', quantity: '1', unitPrice: '' }],
    });
    setFormError(null);
    setModalOpen(true);
  }

  function handleDocTypeSwitch(nextType: DocumentType) {
    if (editingDoc) return;
    setForm((prev) => ({
      ...prev,
      docType: nextType,
      docNumber: generateNextDocumentNumber(nextType, snapshot.documents),
      baseStatus: nextType === 'quote' ? 'draft' : 'sent',
      paidAmount: nextType === 'quote' ? '0' : prev.paidAmount,
    }));
  }

  function addLineItemRow() {
    setForm((prev) => ({
      ...prev,
      items: [...prev.items, { description: '', quantity: '1', unitPrice: '' }],
    }));
  }

  function removeLineItemRow(index: number) {
    setForm((prev) => ({
      ...prev,
      items:
        prev.items.length > 1
          ? prev.items.filter((_, idx) => idx !== index)
          : prev.items,
    }));
  }

  function updateLineItemRow(
    index: number,
    field: 'description' | 'quantity' | 'unitPrice',
    value: string
  ) {
    setForm((prev) => ({
      ...prev,
      items: prev.items.map((row, idx) =>
        idx === index ? { ...row, [field]: value } : row
      ),
    }));
  }

  async function handleSaveDocument(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const payload = {
      docType: form.docType,
      docNumber: form.docNumber.trim(),
      customerId: Number(form.customerId),
      projectId: form.projectId,
      title: form.title.trim(),
      issueDate: form.issueDate,
      dueOrValidDate: form.dueOrValidDate,
      baseStatus: form.baseStatus,
      discountAmount: Number(form.discountAmount) || 0,
      taxRate: Number(form.taxRate) || 0,
      paidAmount: form.docType === 'quote' ? 0 : Number(form.paidAmount) || 0,
      notes: form.notes.trim(),
      items: form.items.map((it) => ({
        description: it.description.trim(),
        quantity: Number(it.quantity) || 0,
        unitPrice: Number(it.unitPrice) || 0,
      })),
    };

    const validationError = validateDocumentInput(payload);
    if (validationError) {
      setFormError(validationError);
      return;
    }

    setSaving(true);
    try {
      const next = editingDoc
        ? await updateDocument(editingDoc.id, payload)
        : await createDocument(payload);
      onSnapshotChange(next);
      setModalOpen(false);
      if (!editingDoc && sendSmsAfterCreate) {
        const created = next.documents.find(
          (d) => d.docNumber.toLowerCase() === payload.docNumber.toLowerCase()
        );
        if (created) {
          onQuickSmsFromDocument(created);
        }
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to save document.'
      );
    } finally {
      setSaving(false);
    }
  }

  function handleCopyShareLink(doc: BillingDocument) {
    if (!doc.publicToken || typeof window === 'undefined') return;
    const url = buildDocumentShareUrl(
      doc.publicToken,
      `${window.location.origin}${window.location.pathname}`
    );
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedDocId(doc.id);
    window.setTimeout(() => {
      setCopiedDocId((prev) => (prev === doc.id ? null : prev));
    }, 2000);
  }

  function openPaymentModal(doc: BillingDocument) {
    const remaining = Math.max(0, doc.totalAmount - doc.paidAmount);
    const defaultCredited = getDefaultCreditedAccountValueForMethod(
      'Cash',
      snapshot.bankBalances || []
    );
    const hasSavedDefault = parseSavedCreditedAccountId(defaultCredited) !== null;
    setPaymentTarget(doc);
    setPaymentForm({
      paymentAmount: remaining > 0 ? String(remaining) : '',
      paidDate: todayIso(),
      method: 'Cash',
      bankName: '',
      bankAccount: '',
      reference: '',
      syncToLedger: true,
      creditedAccountValue: defaultCredited,
      creditBankBalance: hasSavedDefault,
    });
    setPaymentError(null);
  }

  function handlePaymentMethodChange(nextMethod: string) {
    const nextCreditedValue = getDefaultCreditedAccountValueForMethod(
      nextMethod,
      snapshot.bankBalances || []
    );
    const resolved = resolveCreditedAccountSelection({
      selectionValue: nextCreditedValue,
      bankBalances: snapshot.bankBalances || [],
    });
    setPaymentForm((prev) => ({
      ...prev,
      method: nextMethod,
      bankName:
        nextMethod === 'Bank Transfer'
          ? resolved.bankBalance
            ? resolved.bankBalance.bankName
            : prev.bankName
          : '',
      bankAccount:
        nextMethod === 'Bank Transfer'
          ? resolved.bankBalance
            ? resolved.bankBalance.accountNumber
            : prev.bankAccount
          : '',
      creditedAccountValue: nextCreditedValue,
      creditBankBalance: Boolean(resolved.bankBalance),
    }));
  }

  function handleInvoiceCreditedAccountChange(nextValue: string) {
    const resolved = resolveCreditedAccountSelection({
      selectionValue: nextValue,
      bankBalances: snapshot.bankBalances || [],
    });
    setPaymentForm((prev) => ({
      ...prev,
      creditedAccountValue: nextValue,
      bankName:
        prev.method === 'Bank Transfer' && resolved.bankBalance
          ? resolved.bankBalance.bankName
          : prev.bankName,
      bankAccount:
        prev.method === 'Bank Transfer' && resolved.bankBalance
          ? resolved.bankBalance.accountNumber
          : prev.bankAccount,
      creditBankBalance: Boolean(resolved.bankBalance),
    }));
  }

  async function handleConfirmPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!paymentTarget) return;
    setPaymentError(null);

    const amount = Number(paymentForm.paymentAmount);
    if (!Number.isFinite(amount) || amount <= 0) {
      setPaymentError('Enter a payment amount greater than zero.');
      return;
    }

    const creditedErr = validateCreditedAccountSelection(
      amount,
      paymentForm.creditedAccountValue
    );
    if (creditedErr) {
      setPaymentError(creditedErr);
      return;
    }

    if (
      paymentForm.method === 'Bank Transfer' &&
      (!paymentForm.bankName.trim() || !paymentForm.bankAccount.trim())
    ) {
      setPaymentError('Enter both the bank name and account number for a Bank Transfer.');
      return;
    }

    const resolvedAccount = resolveCreditedAccountSelection({
      selectionValue: paymentForm.creditedAccountValue,
      bankBalances: snapshot.bankBalances || [],
      method: paymentForm.method,
      bankName: paymentForm.bankName,
      bankAccount: paymentForm.bankAccount,
    });

    const creditBankBalanceId =
      paymentForm.creditBankBalance && resolvedAccount.bankBalance
        ? resolvedAccount.bankBalance.id
        : null;

    setRecordingPay(true);
    try {
      const next = await recordInvoicePayment(paymentTarget.id, {
        paymentAmount: amount,
        paidDate: paymentForm.paidDate,
        method: formatPaymentMethod(
          paymentForm.method,
          paymentForm.bankName,
          paymentForm.bankAccount
        ),
        creditedAccountId: resolvedAccount.creditedAccountId,
        creditedAccountLabel: resolvedAccount.creditedAccountLabel,
        reference: paymentForm.reference.trim(),
        syncToLedger: paymentForm.syncToLedger,
        creditBankBalanceId,
      });
      onSnapshotChange(next);
      setPaymentTarget(null);
    } catch (err) {
      setPaymentError(
        err instanceof Error ? err.message : 'Failed to record invoice payment.'
      );
    } finally {
      setRecordingPay(false);
    }
  }

  async function handleConfirmConvert(e: React.FormEvent) {
    e.preventDefault();
    if (!convertTarget) return;
    setConverting(true);
    setActionError(null);
    try {
      const next = await convertQuoteToInvoice(convertTarget.id, convertDueDate);
      onSnapshotChange(next);
      setConvertTarget(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to convert quote to invoice.'
      );
    } finally {
      setConverting(false);
    }
  }

  async function handleDownloadPdf() {
    if (!previewDoc || downloadingPdf) return;
    setActionError(null);
    setDownloadingPdf(true);
    try {
      await downloadDocumentPdf(previewDoc);
    } catch {
      setActionError('Unable to generate PDF file. Please try Print instead.');
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleDeleteConfirmed() {
    if (!deleteTarget) return;
    setDeleting(true);
    setActionError(null);
    try {
      const next = await deleteDocument(deleteTarget.id);
      onSnapshotChange(next);
      if (previewDoc?.id === deleteTarget.id) {
        setPreviewDoc(null);
      }
      setDeleteTarget(null);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Failed to delete document.'
      );
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
        >
          <p className="text-xs font-medium text-slate-500">Invoiced Value</p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {formatMoney(metrics.totalInvoiced)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.invoiceCount} total invoice(s)
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
        >
          <p className="text-xs font-medium text-slate-500">
            Invoice Balance Due
          </p>
          <p className="mt-2 text-2xl font-bold text-amber-700 font-mono tabular-nums">
            {formatMoney(metrics.invoiceBalanceDue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.unpaidInvoicesCount} unpaid or partial invoice(s)
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
        >
          <p className="text-xs font-medium text-slate-500">
            Open Quotes Pipeline
          </p>
          <p className="mt-2 text-2xl font-bold text-blue-700 font-mono tabular-nums">
            {formatMoney(metrics.openQuotesValue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.openQuotesCount} draft or sent quote(s)
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
        >
          <p className="text-xs font-medium text-slate-500">Accepted Quotes</p>
          <p className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {formatMoney(metrics.acceptedQuotesValue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {metrics.acceptedQuotesCount} converted or approved
          </p>
        </motion.div>
      </div>

      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search # or client or project..."
              aria-label="Search invoices and quotes"
              className="w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div
            role="group"
            aria-label="Filter documents"
            className="inline-flex items-center rounded-lg bg-slate-100 p-1"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'invoice', label: 'Invoices' },
                { id: 'quote', label: 'Quotes' },
                { id: 'action_needed', label: 'Open / Unpaid' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setFilter(opt.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === opt.id
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            onClick={() => openCreateModal('quote')}
            disabled={snapshot.customers.length === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>New Quote</span>
          </motion.button>

          <motion.button
            type="button"
            whileTap={{ scale: 0.98 }}
            onClick={() => openCreateModal('invoice')}
            disabled={snapshot.customers.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>New Invoice</span>
          </motion.button>
        </div>
      </div>

      <AnimatePresence initial={false}>
        {actionError && (
          <motion.div
            key="doc-action-error"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16 }}
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-sm text-red-700"
          >
            {actionError}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Documents Table */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {filteredDocuments.length === 0 ? (
          <div className="p-10 text-center">
            <FileText className="mx-auto h-7 w-7 text-slate-400" />
            <p className="mt-2 text-sm font-medium text-slate-700">
              {snapshot.customers.length === 0
                ? 'Add a customer first before issuing a quote or invoice.'
                : 'No quotes or invoices match this filter.'}
            </p>
            {snapshot.customers.length > 0 && (
              <div className="mt-4 flex items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => openCreateModal('quote')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create Quote</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal('invoice')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Create Invoice</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Number & Type</th>
                  <th className="py-3 px-4">Client & Project</th>
                  <th className="py-3 px-4">Issued / Due</th>
                  <th className="py-3 px-4 text-right">Total</th>
                  <th className="py-3 px-4 text-right">Balance Due</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredDocuments.map((doc) => {
                  const balanceDue =
                    doc.docType === 'invoice'
                      ? Math.max(0, doc.totalAmount - doc.paidAmount)
                      : null;
                  const meta = statusMeta(doc.status);

                  return (
                    <tr
                      key={doc.id}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-mono text-xs font-semibold text-slate-900">
                          {doc.docNumber}
                        </div>
                        <div className="text-xs text-slate-500">
                          {doc.docType === 'quote' ? 'Quote' : 'Invoice'}{' '}
                          <span aria-hidden="true">·</span> {doc.items.length}{' '}
                          item(s)
                        </div>
                      </td>

                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">
                          {doc.title}
                        </div>
                        <div className="text-xs text-slate-500">
                          {doc.customerName}
                          {doc.customerCompany ? ` · ${doc.customerCompany}` : ''}
                          {doc.projectId &&
                            projectMap.get(doc.projectId) &&
                            projectMap.get(doc.projectId) !== doc.title && (
                              <span className="text-blue-700">
                                {' '}
                                · {projectMap.get(doc.projectId)}
                              </span>
                            )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap tabular-nums">
                        <div>{doc.issueDate}</div>
                        <div className="text-slate-400">
                          {doc.docType === 'quote' ? 'Valid: ' : 'Due: '}
                          {doc.dueOrValidDate || '—'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right font-mono text-xs font-semibold text-slate-900 whitespace-nowrap tabular-nums">
                        {formatMoney(doc.totalAmount)}
                      </td>

                      <td
                        className={`py-3.5 px-4 text-right font-mono text-xs font-semibold whitespace-nowrap tabular-nums ${
                          balanceDue === null
                            ? 'text-slate-400'
                            : balanceDue > 0
                              ? 'text-amber-700'
                              : 'text-emerald-700'
                        }`}
                      >
                        {balanceDue === null ? '—' : formatMoney(balanceDue)}
                      </td>

                      <td
                        className={`py-3.5 px-4 text-xs whitespace-nowrap ${meta.className}`}
                      >
                        {meta.label}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setPreviewDoc(doc)}
                            aria-label={`Preview ${doc.docNumber}`}
                            title="Preview & Print"
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-blue-700"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>View</span>
                          </button>

                          {doc.docType === 'quote' && doc.status !== 'declined' && (
                            <button
                              type="button"
                              onClick={() => {
                                setConvertDueDate(plusDaysIso(14));
                                setConvertTarget(doc);
                              }}
                              aria-label={`Convert ${doc.docNumber} to invoice`}
                              title="Convert to Invoice"
                              className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-2 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                            >
                              <ArrowRightLeft className="h-3.5 w-3.5" />
                              <span>Convert</span>
                            </button>
                          )}

                          {doc.docType === 'invoice' &&
                            balanceDue !== null &&
                            balanceDue > 0 && (
                              <button
                                type="button"
                                onClick={() => openPaymentModal(doc)}
                                aria-label={`Record payment for ${doc.docNumber}`}
                                title="Record Payment"
                                className="inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50/70 px-2 py-1 text-xs font-semibold text-emerald-700 hover:bg-emerald-100"
                              >
                                <CreditCard className="h-3.5 w-3.5" />
                                <span>Pay</span>
                              </button>
                            )}

                          {doc.publicToken && (
                            <button
                              type="button"
                              onClick={() => handleCopyShareLink(doc)}
                              aria-label={`Copy share link for ${doc.docNumber}`}
                              title={
                                copiedDocId === doc.id
                                  ? 'Link copied'
                                  : 'Copy client link'
                              }
                              className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                            >
                              {copiedDocId === doc.id ? (
                                <Check className="h-3.5 w-3.5 text-emerald-600" />
                              ) : (
                                <Link2 className="h-3.5 w-3.5" />
                              )}
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => onQuickSmsFromDocument(doc)}
                            aria-label={`Send link via SMS for ${doc.docNumber}`}
                            title="Send Link via SMS"
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => openEditModal(doc)}
                            aria-label={`Edit ${doc.docNumber}`}
                            title="Edit"
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeleteTarget(doc)}
                            aria-label={`Delete ${doc.docNumber}`}
                            title="Delete"
                            className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Create / Edit Quote or Invoice Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingDoc
            ? `Edit ${editingDoc.docType === 'quote' ? 'Quote' : 'Invoice'} (${editingDoc.docNumber})`
            : form.docType === 'quote'
              ? 'Create New Quote'
              : 'Create New Invoice'
        }
        subtitle="Line items and totals are calculated in Ethiopian Birr (ETB)."
        maxWidthClass="max-w-2xl"
      >
        <form onSubmit={handleSaveDocument} className="space-y-4">
          {!editingDoc && (
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => handleDocTypeSwitch('quote')}
                className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                  form.docType === 'quote'
                    ? 'border-blue-700 bg-blue-50/70 text-blue-900 font-semibold'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div>Quote / Proposal</div>
                <div className="font-normal text-slate-500">
                  Estimate before client approval
                </div>
              </button>
              <button
                type="button"
                onClick={() => handleDocTypeSwitch('invoice')}
                className={`rounded-lg border px-3 py-2 text-left text-xs transition-colors ${
                  form.docType === 'invoice'
                    ? 'border-blue-700 bg-blue-50/70 text-blue-900 font-semibold'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div>Client Invoice</div>
                <div className="font-normal text-slate-500">
                  Billable statement with payment tracking
                </div>
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="doc-number"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Document # *
              </label>
              <input
                id="doc-number"
                type="text"
                required
                value={form.docNumber}
                onChange={(e) =>
                  setForm({ ...form, docNumber: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="doc-customer"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Customer *
              </label>
              <select
                id="doc-customer"
                required
                value={form.customerId}
                onChange={(e) => {
                  const val = e.target.value;
                  const nextProjects = getCustomerProjects(
                    Number(val),
                    snapshot.projects
                  );
                  const firstProj = nextProjects[0] ?? null;
                  setForm({
                    ...form,
                    customerId: val,
                    projectId: firstProj?.id ?? null,
                    title: firstProj ? firstProj.name : form.title,
                  });
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                <option value="">Select client...</option>
                {snapshot.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.company ? `(${c.company})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="doc-status"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Status
              </label>
              <select
                id="doc-status"
                value={form.baseStatus}
                onChange={(e) =>
                  setForm({
                    ...form,
                    baseStatus: e.target.value as DocumentFormState['baseStatus'],
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                <option value="draft">Draft</option>
                <option value="sent">Sent</option>
                {form.docType === 'quote' ? (
                  <>
                    <option value="accepted">ACCEPTED</option>
                    <option value="declined">REJECTED</option>
                  </>
                ) : (
                  <option value="paid">Paid</option>
                )}
              </select>
            </div>
          </div>

          {customerProjects.length > 0 && (
            <div>
              <label
                htmlFor="doc-project-select"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Linked Customer Project
              </label>
              <select
                id="doc-project-select"
                value={form.projectId ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setForm({ ...form, projectId: null });
                    return;
                  }
                  const pid = Number(val);
                  const chosen = customerProjects.find((pr) => pr.id === pid);
                  setForm({
                    ...form,
                    projectId: pid,
                    title: chosen ? chosen.name : form.title,
                  });
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                <option value="">-- Custom / Unlinked Document --</option>
                {customerProjects.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.name} ({pr.status.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-1">
              <label
                htmlFor="doc-issue-date"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Issue Date *
              </label>
              <input
                id="doc-issue-date"
                type="date"
                required
                value={form.issueDate}
                onChange={(e) =>
                  setForm({ ...form, issueDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div className="sm:col-span-1">
              <label
                htmlFor="doc-due-date"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                {form.docType === 'quote' ? 'Valid Until' : 'Due Date'}
              </label>
              <input
                id="doc-due-date"
                type="date"
                value={form.dueOrValidDate}
                onChange={(e) =>
                  setForm({ ...form, dueOrValidDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div className="sm:col-span-1">
              <label
                htmlFor="doc-title"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Project Title *
              </label>
              <input
                id="doc-title"
                type="text"
                required
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                placeholder="e.g. Company Website Redesign"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          {/* Line Items */}
          <div className="pt-2 border-t border-slate-200 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-900">
                Line Items
              </span>
              <button
                type="button"
                onClick={addLineItemRow}
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Line Item</span>
              </button>
            </div>

            <div className="space-y-2">
              {form.items.map((item, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                >
                  <input
                    type="text"
                    required
                    aria-label={`Item ${idx + 1} description`}
                    placeholder="Service or deliverable description"
                    value={item.description}
                    onChange={(e) =>
                      updateLineItemRow(idx, 'description', e.target.value)
                    }
                    className="sm:col-span-6 rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    aria-label={`Item ${idx + 1} quantity`}
                    placeholder="Qty"
                    value={item.quantity}
                    onChange={(e) =>
                      updateLineItemRow(idx, 'quantity', e.target.value)
                    }
                    className="sm:col-span-2 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    aria-label={`Item ${idx + 1} unit price ETB`}
                    placeholder="Unit ETB"
                    value={item.unitPrice}
                    onChange={(e) =>
                      updateLineItemRow(idx, 'unitPrice', e.target.value)
                    }
                    className="sm:col-span-3 rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                  <div className="sm:col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeLineItemRow(idx)}
                      disabled={form.items.length === 1}
                      aria-label={`Remove line item ${idx + 1}`}
                      className="rounded-md p-2 text-slate-400 hover:bg-red-50 hover:text-red-700 disabled:opacity-30"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Discount, Tax, Paid Amount */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200">
            <div>
              <label
                htmlFor="doc-discount"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Discount (ETB)
              </label>
              <input
                id="doc-discount"
                type="number"
                min="0"
                step="0.01"
                value={form.discountAmount}
                onChange={(e) =>
                  setForm({ ...form, discountAmount: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="doc-tax"
                className="block text-xs font-medium text-slate-700 mb-1"
              >
                Tax / VAT (%)
              </label>
              <input
                id="doc-tax"
                type="number"
                min="0"
                max="100"
                step="0.1"
                value={form.taxRate}
                onChange={(e) => setForm({ ...form, taxRate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            {form.docType === 'invoice' && (
              <div>
                <label
                  htmlFor="doc-paid"
                  className="block text-xs font-medium text-slate-700 mb-1"
                >
                  Amount Paid (ETB)
                </label>
                <input
                  id="doc-paid"
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.paidAmount}
                  onChange={(e) =>
                    setForm({ ...form, paidAmount: e.target.value })
                  }
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
                />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 border-y border-slate-200 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4 text-slate-600 font-mono tabular-nums">
              <span>Subtotal: {formatMoney(liveTotals.subtotal)}</span>
              {liveTotals.discount > 0 && (
                <span>Discount: −{formatMoney(liveTotals.discount)}</span>
              )}
              {liveTotals.taxAmount > 0 && (
                <span>Tax: +{formatMoney(liveTotals.taxAmount)}</span>
              )}
            </div>
            <div className="text-sm font-bold text-slate-900 font-mono tabular-nums">
              Total: {formatMoney(liveTotals.total)}
            </div>
          </div>

          <div>
            <label
              htmlFor="doc-notes"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Notes & Payment Terms
            </label>
            <textarea
              id="doc-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            />
          </div>

          {!editingDoc && (
            <label className="flex items-start gap-2.5 rounded-lg border border-blue-100 bg-blue-50/50 px-3.5 py-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={sendSmsAfterCreate}
                onChange={(e) => setSendSmsAfterCreate(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
              />
              <span>
                <span className="font-semibold text-slate-900">
                  Send shareable link via SMS after creating
                </span>
                <span className="block text-slate-500 mt-0.5">
                  {form.docType === 'quote'
                    ? 'Opens SMS Center with a direct link where the customer can review and Accept or Reject this quote.'
                    : 'Opens SMS Center with a direct link for the customer to view this invoice.'}
                </span>
              </span>
            </label>
          )}

          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {saving
                ? 'Saving...'
                : editingDoc
                  ? 'Save Changes'
                  : form.docType === 'quote'
                    ? 'Create Quote'
                    : 'Create Invoice'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Document Print / Preview Modal */}
      <Modal
        open={Boolean(previewDoc)}
        onClose={() => setPreviewDoc(null)}
        title={
          previewDoc
            ? `${previewDoc.docType === 'quote' ? 'Quote' : 'Invoice'} ${previewDoc.docNumber}`
            : 'Document Preview'
        }
        subtitle="Formatted client statement ready for print or PDF export"
        maxWidthClass="max-w-3xl"
      >
        {previewDoc && (() => {
          const watermarkLabel = getDocumentWatermarkLabel(previewDoc.status);
          return (
          <div className="space-y-5">
            <div className="printable-document relative overflow-hidden space-y-6 bg-white">
              {watermarkLabel && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none select-none absolute inset-0 z-0 flex items-center justify-center overflow-hidden"
                >
                  <div className="-rotate-[26deg] rounded-xl border-4 border-emerald-600/20 px-8 py-2.5 text-center text-4xl sm:text-5xl font-black tracking-[0.24em] text-emerald-600/15 uppercase">
                    {watermarkLabel}
                  </div>
                </div>
              )}

              {/* Document Header */}
              <div className="relative z-10 flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b border-slate-200 pb-5">
                <div className="flex items-start gap-3.5">
                  <div className="h-12 w-12 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
                    <img
                      src="./src/assets/images/nexgrid_phoenix_logo_1796807467274.jpg"
                      alt="Nexgrid Digital Solutions logo"
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-contain object-center p-0.5"
                    />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">
                      Nexgrid Digital Solutions
                    </h3>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Web Development Agency · Contract Worker Operations
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      Addis Ababa, Ethiopia
                    </p>
                  </div>
                </div>
                <div className="sm:text-right">
                  <div className="text-xs font-semibold tracking-wide text-blue-700">
                    {previewDoc.docType === 'quote' ? 'PROPOSAL QUOTE' : 'INVOICE'}
                  </div>
                  <div className="mt-0.5 font-mono text-base font-bold text-slate-900">
                    {previewDoc.docNumber}
                  </div>
                  <div className="mt-1 text-xs text-slate-500 tabular-nums">
                    Issued: {previewDoc.issueDate}
                    {previewDoc.dueOrValidDate
                      ? ` · ${previewDoc.docType === 'quote' ? 'Valid Until' : 'Due'}: ${previewDoc.dueOrValidDate}`
                      : ''}
                  </div>
                </div>
              </div>

              {/* Client & Project */}
              <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <p className="text-xs font-medium text-slate-500">Billed To</p>
                  <p className="mt-1 font-semibold text-slate-900">
                    {previewDoc.customerName}
                  </p>
                  {previewDoc.customerCompany && (
                    <p className="text-xs text-slate-700">
                      {previewDoc.customerCompany}
                    </p>
                  )}
                  <p className="text-xs text-slate-500">
                    {previewDoc.customerPhone}
                    {previewDoc.customerEmail ? ` · ${previewDoc.customerEmail}` : ''}
                  </p>
                  {previewDoc.customerAddress && (
                    <p className="text-xs text-slate-500">
                      {previewDoc.customerAddress}
                    </p>
                  )}
                </div>

                <div className="sm:text-right">
                  <p className="text-xs font-medium text-slate-500">Project</p>
                  <p className="mt-1 font-semibold text-slate-900">
                    {previewDoc.title}
                  </p>
                  {!watermarkLabel && (
                    <p className={`mt-1 text-xs ${statusMeta(previewDoc.status).className}`}>
                      Status: {statusMeta(previewDoc.status).label}
                    </p>
                  )}
                </div>
              </div>

              {/* Line Items Table */}
              <div className="relative z-10 overflow-x-auto border-y border-slate-200">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50/60 text-xs font-semibold text-slate-500">
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3 text-right">Qty</th>
                      <th className="py-2.5 px-3 text-right">Unit Price</th>
                      <th className="py-2.5 px-3 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {previewDoc.items.map((item, i) => (
                      <tr key={i}>
                        <td className="py-2.5 px-3 text-slate-800">
                          {item.description}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-600 tabular-nums">
                          {item.quantity}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono text-slate-600 tabular-nums">
                          {formatMoney(item.unitPrice)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatMoney(item.quantity * item.unitPrice)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Totals Summary */}
              <div className="relative z-10 flex flex-col sm:flex-row justify-between gap-4">
                <div className="text-xs text-slate-600 max-w-md">
                  {previewDoc.notes && (
                    <>
                      <p className="font-semibold text-slate-700 mb-1">
                        Notes & Terms
                      </p>
                      <p className="whitespace-pre-line leading-relaxed">
                        {previewDoc.notes}
                      </p>
                    </>
                  )}
                </div>

                <dl className="w-full sm:w-64 space-y-1.5 text-xs font-mono tabular-nums">
                  <div className="flex justify-between text-slate-600">
                    <dt>Subtotal</dt>
                    <dd>{formatMoney(previewDoc.subtotal)}</dd>
                  </div>
                  {previewDoc.discountAmount > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <dt>Discount</dt>
                      <dd>−{formatMoney(previewDoc.discountAmount)}</dd>
                    </div>
                  )}
                  {previewDoc.taxRate > 0 && (
                    <div className="flex justify-between text-slate-600">
                      <dt>Tax ({previewDoc.taxRate}%)</dt>
                      <dd>+{formatMoney(previewDoc.taxAmount)}</dd>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
                    <dt>Total</dt>
                    <dd>{formatMoney(previewDoc.totalAmount)}</dd>
                  </div>
                  {previewDoc.docType === 'invoice' && (
                    <>
                      <div className="flex justify-between text-emerald-700">
                        <dt>Paid</dt>
                        <dd>{formatMoney(previewDoc.paidAmount)}</dd>
                      </div>
                      <div className="flex justify-between border-t border-slate-100 pt-1 font-bold text-slate-900">
                        <dt>Balance Due</dt>
                        <dd>
                          {formatMoney(
                            Math.max(0, previewDoc.totalAmount - previewDoc.paidAmount)
                          )}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>
              </div>
            </div>

            <div className="no-print flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
              <div className="flex flex-wrap items-center gap-2">
                {previewDoc.publicToken && typeof window !== 'undefined' && (
                  <>
                    <button
                      type="button"
                      onClick={() => handleCopyShareLink(previewDoc)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {copiedDocId === previewDoc.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Link2 className="h-3.5 w-3.5" />
                      )}
                      <span>
                        {copiedDocId === previewDoc.id ? 'Link Copied' : 'Copy Link'}
                      </span>
                    </button>

                    <a
                      href={buildDocumentShareUrl(
                        previewDoc.publicToken,
                        `${window.location.origin}${window.location.pathname}`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Open Client Link</span>
                    </a>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    const target = previewDoc;
                    setPreviewDoc(null);
                    onQuickSmsFromDocument(target);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Send Link via SMS</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {previewDoc.docType === 'quote' &&
                  previewDoc.status !== 'declined' && (
                    <button
                      type="button"
                      onClick={() => {
                        setConvertDueDate(plusDaysIso(14));
                        setConvertTarget(previewDoc);
                        setPreviewDoc(null);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      <span>Convert to Invoice</span>
                    </button>
                  )}

                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Print</span>
                </button>

                <button
                  type="button"
                  disabled={downloadingPdf}
                  onClick={handleDownloadPdf}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60 transition-colors"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{downloadingPdf ? 'Downloading...' : 'Download PDF'}</span>
                </button>
              </div>
            </div>
          </div>
          );
        })()}
      </Modal>

      {/* Record Invoice Payment Modal */}
      <Modal
        open={Boolean(paymentTarget)}
        onClose={() => setPaymentTarget(null)}
        title="Record Invoice Payment"
        subtitle={
          paymentTarget
            ? `${paymentTarget.docNumber} · ${paymentTarget.customerName}`
            : ''
        }
      >
        <form onSubmit={handleConfirmPayment} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="inv-pay-amount"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Payment Amount (ETB) *
              </label>
              <input
                id="inv-pay-amount"
                type="number"
                min="0.01"
                step="0.01"
                required
                value={paymentForm.paymentAmount}
                onChange={(e) =>
                  setPaymentForm({ ...paymentForm, paymentAmount: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="inv-pay-date"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Payment Date
              </label>
              <input
                id="inv-pay-date"
                type="date"
                value={paymentForm.paidDate}
                onChange={(e) =>
                  setPaymentForm({ ...paymentForm, paidDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="inv-pay-method"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Method
              </label>
              <select
                id="inv-pay-method"
                value={paymentForm.method}
                onChange={(e) => handlePaymentMethodChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              >
                {PAYMENT_METHOD_CHOICES.map((choice) => (
                  <option key={choice} value={choice}>
                    {choice}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="inv-pay-ref"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Transaction Reference
              </label>
              <input
                id="inv-pay-ref"
                type="text"
                value={paymentForm.reference}
                onChange={(e) =>
                  setPaymentForm({ ...paymentForm, reference: e.target.value })
                }
                placeholder="e.g. CBE-99142"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          {/* Always-visible Credited Account Selector */}
          <div>
            <label
              htmlFor="inv-pay-credited-account"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Account Credited *
            </label>
            <select
              id="inv-pay-credited-account"
              required
              value={paymentForm.creditedAccountValue}
              onChange={(e) => handleInvoiceCreditedAccountChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            >
              <option value="">-- Choose which account was credited --</option>
              {paymentBankingMatch.matching.length > 0 && (
                <optgroup label="Matching Payment Channel">
                  {paymentBankingMatch.matching.map((acc) => (
                    <option
                      key={acc.id}
                      value={formatSavedCreditedAccountValue(acc.id)}
                    >
                      {formatBankDepositLabel(acc)} · {formatMoney(acc.balance)}
                    </option>
                  ))}
                </optgroup>
              )}
              {paymentBankingMatch.others.length > 0 && (
                <optgroup label="All Other Saved Accounts">
                  {paymentBankingMatch.others.map((acc) => (
                    <option
                      key={acc.id}
                      value={formatSavedCreditedAccountValue(acc.id)}
                    >
                      {formatBankDepositLabel(acc)} · {formatMoney(acc.balance)}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Other Receipt Options">
                <option value={CREDITED_ACCOUNT_CASH_ON_HAND_VALUE}>
                  {CREDITED_ACCOUNT_CASH_ON_HAND_LABEL}
                </option>
                <option value={CREDITED_ACCOUNT_EXTERNAL_VALUE}>
                  {CREDITED_ACCOUNT_EXTERNAL_LABEL}
                </option>
              </optgroup>
            </select>
          </div>

          <AnimatePresence initial={false}>
            {paymentForm.method === 'Bank Transfer' && (
              <motion.div
                key="inv-bank-details"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3"
              >
                <div>
                  <label
                    htmlFor="inv-pay-bank-name"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Bank Name *
                  </label>
                  <input
                    id="inv-pay-bank-name"
                    type="text"
                    required
                    value={paymentForm.bankName}
                    onChange={(e) =>
                      setPaymentForm({ ...paymentForm, bankName: e.target.value })
                    }
                    placeholder="e.g. Commercial Bank of Ethiopia"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="inv-pay-bank-account"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Account Number *
                  </label>
                  <input
                    id="inv-pay-bank-account"
                    type="text"
                    required
                    value={paymentForm.bankAccount}
                    onChange={(e) =>
                      setPaymentForm({
                        ...paymentForm,
                        bankAccount: e.target.value,
                      })
                    }
                    placeholder="e.g. 1000123456789"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50/60 p-3">
            <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={paymentForm.syncToLedger}
                onChange={(e) =>
                  setPaymentForm({
                    ...paymentForm,
                    syncToLedger: e.target.checked,
                  })
                }
                className="mt-0.5 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
              />
              <span>
                Also record this invoice payment in the{' '}
                <strong>Customer Payment Ledger</strong> (updates Overview P&amp;L)
              </span>
            </label>

            {selectedDepositBank && (
              <div className="pt-2.5 border-t border-slate-200/80 space-y-1.5">
                <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={paymentForm.creditBankBalance}
                    onChange={(e) =>
                      setPaymentForm({
                        ...paymentForm,
                        creditBankBalance: e.target.checked,
                      })
                    }
                    className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                  />
                  <span>
                    Also add{' '}
                    {Number(paymentForm.paymentAmount) > 0
                      ? formatMoney(Number(paymentForm.paymentAmount))
                      : 'payment amount'}{' '}
                    to <strong>{selectedDepositBank.accountName}</strong> balance
                  </span>
                </label>

                {paymentForm.creditBankBalance &&
                  Number(paymentForm.paymentAmount) > 0 && (
                    <p className="pl-6 text-[11px] font-mono text-emerald-800 tabular-nums">
                      {selectedDepositBank.accountName}:{' '}
                      {formatMoney(selectedDepositBank.balance)} &rarr;{' '}
                      <strong>
                        {formatMoney(
                          computeUpdatedBankBalance(
                            selectedDepositBank.balance,
                            Number(paymentForm.paymentAmount)
                          )
                        )}
                      </strong>
                    </p>
                  )}
              </div>
            )}
          </div>

          {paymentError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {paymentError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setPaymentTarget(null)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={recordingPay}
              className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {recordingPay ? 'Saving...' : 'Save Payment'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Convert Quote to Invoice Modal */}
      <Modal
        open={Boolean(convertTarget)}
        onClose={() => setConvertTarget(null)}
        title="Convert Quote to Invoice"
        subtitle={
          convertTarget
            ? `${convertTarget.docNumber} · ${convertTarget.title}`
            : ''
        }
      >
        <form onSubmit={handleConfirmConvert} className="space-y-4">
          <p className="text-sm text-slate-600 leading-relaxed">
            This will mark{' '}
            <strong className="text-slate-900">
              {convertTarget?.docNumber}
            </strong>{' '}
            as Accepted and create a new billable Invoice with all line items and
            amounts copied over.
          </p>

          <div>
            <label
              htmlFor="convert-due-date"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Invoice Due Date
            </label>
            <input
              id="convert-due-date"
              type="date"
              required
              value={convertDueDate}
              onChange={(e) => setConvertDueDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setConvertTarget(null)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={converting}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {converting ? 'Converting...' : 'Create Invoice from Quote'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={`Delete ${deleteTarget?.docType === 'quote' ? 'Quote' : 'Invoice'}`}
        subtitle={deleteTarget?.docNumber}
      >
        <p className="text-sm text-slate-600">
          Delete{' '}
          <strong className="text-slate-900">{deleteTarget?.docNumber}</strong>{' '}
          ({deleteTarget?.title})? This action cannot be undone.
        </p>
        <div className="mt-5 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => setDeleteTarget(null)}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleDeleteConfirmed}
            disabled={deleting}
            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
          >
            {deleting ? 'Deleting...' : 'Delete'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
