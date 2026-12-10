import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  CreditCard,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { AgencySnapshot, Payment, PaymentStatus } from '../types';
import {
  createPayment,
  deletePayment,
  updatePayment,
} from '../api/client';
import {
  calculatePaymentSummary,
  computeBankBalanceDeltaForPayment,
  computeUpdatedBankBalance,
  CREDITED_ACCOUNT_CASH_ON_HAND_LABEL,
  CREDITED_ACCOUNT_CASH_ON_HAND_VALUE,
  CREDITED_ACCOUNT_EXTERNAL_LABEL,
  CREDITED_ACCOUNT_EXTERNAL_VALUE,
  formatBankDepositLabel,
  formatMoney,
  formatPaymentMethod,
  formatSavedCreditedAccountValue,
  getCustomerProjects,
  getDefaultCreditedAccountValueForMethod,
  getMatchingBankAccountsForPaymentMethod,
  inferCreditedAccountValueFromPayment,
  parsePaymentMethod,
  parseSavedCreditedAccountId,
  PAYMENT_METHOD_CHOICES,
  resolveCreditedAccountSelection,
  validateCreditedAccountSelection,
  validatePaymentInput,
} from '../utils/nexgridLogic';
import { Modal } from './Modal';

interface PaymentsViewProps {
  snapshot: AgencySnapshot;
  onSnapshotChange: (next: AgencySnapshot) => void;
  onQuickSmsFromPayment: (
    payment: Payment,
    category: 'payment_reminder' | 'payment_confirmation'
  ) => void;
}

export function PaymentsView({
  snapshot,
  onSnapshotChange,
  onQuickSmsFromPayment,
}: PaymentsViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | PaymentStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingPayment, setEditingPayment] = useState<Payment | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    customerId: snapshot.customers[0]?.id ?? 0,
    projectId: null as number | null,
    projectTitle: '',
    contractAmount: '',
    paidAmount: '',
    dueDate: new Date().toISOString().slice(0, 10),
    paidDate: new Date().toISOString().slice(0, 10),
    method: 'Cash',
    bankName: '',
    bankAccount: '',
    reference: '',
    notes: '',
    creditedAccountValue: '',
    creditBankBalance: true,
  });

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

  const bankingMatch = useMemo(
    () =>
      getMatchingBankAccountsForPaymentMethod(
        form.method,
        snapshot.bankBalances || []
      ),
    [form.method, snapshot.bankBalances]
  );

  const selectedCreditedAccountId = useMemo(
    () => parseSavedCreditedAccountId(form.creditedAccountValue),
    [form.creditedAccountValue]
  );

  const selectedDepositBank = useMemo(
    () =>
      (snapshot.bankBalances || []).find(
        (b) => b.id === selectedCreditedAccountId
      ) || null,
    [snapshot.bankBalances, selectedCreditedAccountId]
  );

  const summary = useMemo(
    () => calculatePaymentSummary(snapshot.payments),
    [snapshot.payments]
  );

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.payments.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (!q) return true;
      return (
        p.projectTitle.toLowerCase().includes(q) ||
        (p.customerName || '').toLowerCase().includes(q) ||
        (p.creditedAccountLabel || '').toLowerCase().includes(q) ||
        p.reference.toLowerCase().includes(q)
      );
    });
  }, [snapshot.payments, search, statusFilter]);

  function openAddModal() {
    const defaultCustomerId = snapshot.customers[0]?.id ?? 0;
    const firstProj = getCustomerProjects(defaultCustomerId, snapshot.projects)[0];
    const defaultCredited = getDefaultCreditedAccountValueForMethod(
      'Cash',
      snapshot.bankBalances || []
    );
    const hasSavedDefault = parseSavedCreditedAccountId(defaultCredited) !== null;
    setEditingPayment(null);
    setForm({
      customerId: defaultCustomerId,
      projectId: firstProj?.id ?? null,
      projectTitle: firstProj?.name ?? '',
      contractAmount: firstProj && firstProj.budget > 0 ? String(firstProj.budget) : '',
      paidAmount: '0',
      dueDate: new Date().toISOString().slice(0, 10),
      paidDate: new Date().toISOString().slice(0, 10),
      method: 'Cash',
      bankName: '',
      bankAccount: '',
      reference: '',
      notes: '',
      creditedAccountValue: defaultCredited,
      creditBankBalance: hasSavedDefault,
    });
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(p: Payment) {
    const parsedMethod = parsePaymentMethod(p.method);
    const inferredAccount = inferCreditedAccountValueFromPayment(
      p,
      snapshot.bankBalances || []
    );
    setEditingPayment(p);
    setForm({
      customerId: p.customerId,
      projectId: p.projectId ?? null,
      projectTitle: p.projectTitle,
      contractAmount: String(p.contractAmount),
      paidAmount: String(p.paidAmount),
      dueDate: p.dueDate || '',
      paidDate: p.paidDate || '',
      method: parsedMethod.method,
      bankName: parsedMethod.bankName,
      bankAccount: parsedMethod.bankAccount,
      reference: p.reference || '',
      notes: p.notes || '',
      creditedAccountValue: inferredAccount,
      creditBankBalance: false,
    });
    setFormError(null);
    setModalOpen(true);
  }

  function handleMethodChange(nextMethod: string) {
    const nextCreditedValue = getDefaultCreditedAccountValueForMethod(
      nextMethod,
      snapshot.bankBalances || []
    );
    const resolved = resolveCreditedAccountSelection({
      selectionValue: nextCreditedValue,
      bankBalances: snapshot.bankBalances || [],
    });
    setForm((prev) => ({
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
      creditBankBalance: !editingPayment && Boolean(resolved.bankBalance),
    }));
  }

  function handleCreditedAccountChange(nextValue: string) {
    const resolved = resolveCreditedAccountSelection({
      selectionValue: nextValue,
      bankBalances: snapshot.bankBalances || [],
    });
    setForm((prev) => ({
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
      creditBankBalance: resolved.bankBalance
        ? editingPayment
          ? prev.creditBankBalance
          : true
        : false,
    }));
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const paidAmt = Number(form.paidAmount || 0);

    const creditedErr = validateCreditedAccountSelection(
      paidAmt,
      form.creditedAccountValue
    );
    if (creditedErr) {
      setFormError(creditedErr);
      return;
    }

    if (
      form.method === 'Bank Transfer' &&
      (!form.bankName.trim() || !form.bankAccount.trim())
    ) {
      setFormError(
        'Enter both the bank name and account number for a Bank Transfer.'
      );
      return;
    }

    const resolvedAccount = resolveCreditedAccountSelection({
      selectionValue: form.creditedAccountValue,
      bankBalances: snapshot.bankBalances || [],
      method: form.method,
      bankName: form.bankName,
      bankAccount: form.bankAccount,
    });

    const basePayload = {
      customerId: Number(form.customerId),
      projectId: form.projectId,
      projectTitle: form.projectTitle,
      contractAmount: Number(form.contractAmount),
      paidAmount: paidAmt,
      dueDate: form.dueDate,
      paidDate: form.paidDate,
      method: formatPaymentMethod(form.method, form.bankName, form.bankAccount),
      creditedAccountId: resolvedAccount.creditedAccountId,
      creditedAccountLabel: resolvedAccount.creditedAccountLabel,
      reference: form.reference,
      notes: form.notes,
    };

    const err = validatePaymentInput(basePayload);
    if (err) {
      setFormError(err);
      return;
    }

    const balanceDelta = computeBankBalanceDeltaForPayment({
      isEditing: Boolean(editingPayment),
      applyBalanceUpdate: form.creditBankBalance,
      previousPaidAmount: editingPayment?.paidAmount ?? 0,
      nextPaidAmount: basePayload.paidAmount,
      previousAccountId: editingPayment?.creditedAccountId ?? null,
      nextAccountId: resolvedAccount.bankBalance?.id ?? null,
    });

    setSaving(true);
    setFormError(null);
    try {
      const next = editingPayment
        ? await updatePayment(editingPayment.id, {
            ...basePayload,
            creditBankBalanceId:
              Math.abs(balanceDelta) >= 0.01 && resolvedAccount.bankBalance
                ? resolvedAccount.bankBalance.id
                : null,
            bankBalanceDelta: balanceDelta,
          })
        : await createPayment({
            ...basePayload,
            creditBankBalanceId:
              balanceDelta > 0 && resolvedAccount.bankBalance
                ? resolvedAccount.bankBalance.id
                : null,
          });
      onSnapshotChange(next);
      setModalOpen(false);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to save payment.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(p: Payment) {
    try {
      const next = await deletePayment(p.id);
      onSnapshotChange(next);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to delete payment.'
      );
    }
  }

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Contracted</p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
            {formatMoney(summary.totalContracted)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Collected</p>
          <p className="mt-1.5 text-xl font-bold text-emerald-700 font-mono tabular-nums">
            {formatMoney(summary.totalCollected)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Balance Receivable</p>
          <p className="mt-1.5 text-xl font-bold text-amber-700 font-mono tabular-nums">
            {formatMoney(summary.totalOutstanding)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Overdue Invoices</p>
          <p className="mt-1.5 text-xl font-bold text-red-700 font-mono tabular-nums">
            {summary.overdueCount}
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer, project, account, ref..."
              aria-label="Search payments"
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div
            className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
            role="group"
            aria-label="Filter payments by status"
          >
            {(['all', 'paid', 'partial', 'overdue', 'pending'] as const).map(
              (tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setStatusFilter(tab)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    statusFilter === tab
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.charAt(0).toUpperCase() + tab.slice(1)}
                </button>
              )
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          disabled={snapshot.customers.length === 0}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Record Payment</span>
        </button>
      </div>

      {/* Payments Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {filteredPayments.length === 0 ? (
          <div className="p-10 text-center">
            <CreditCard className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-2 text-sm font-semibold text-slate-900">
              No payment records found
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Record a customer project contract and track installments or full
              settlements.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Customer & Project</th>
                  <th className="px-4 py-3 text-right">Contract</th>
                  <th className="px-4 py-3 text-right">Paid</th>
                  <th className="px-4 py-3 text-right">Balance</th>
                  <th className="px-4 py-3">Method & Ref</th>
                  <th className="px-4 py-3">Credited Account</th>
                  <th className="px-4 py-3">Due Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredPayments.map((p) => {
                  const balance = Math.max(0, p.contractAmount - p.paidAmount);
                  const statusClass =
                    p.status === 'paid'
                      ? 'text-emerald-700 font-medium'
                      : p.status === 'overdue'
                        ? 'text-red-700 font-semibold'
                        : p.status === 'partial'
                          ? 'text-amber-700 font-semibold'
                          : 'text-slate-600 font-medium';
                  const creditedParts = (p.creditedAccountLabel || '')
                    .split(' — ')
                    .map((part) => part.trim())
                    .filter(Boolean);

                  return (
                    <tr
                      key={p.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">
                          {p.projectTitle}
                        </div>
                        <div className="text-xs text-slate-500">
                          {p.customerName}
                          {p.projectId &&
                            projectMap.get(p.projectId) &&
                            projectMap.get(p.projectId) !== p.projectTitle && (
                              <span className="text-blue-700">
                                {' '}
                                · {projectMap.get(p.projectId)}
                              </span>
                            )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatMoney(p.contractAmount)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                        {formatMoney(p.paidAmount)}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                          balance > 0 ? 'text-amber-700' : 'text-slate-400'
                        }`}
                      >
                        {formatMoney(balance)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        <div>{p.method || '—'}</div>
                        <div className="font-mono text-slate-400">
                          {p.reference || 'No ref'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        {creditedParts.length > 0 ? (
                          <>
                            <div className="font-medium text-slate-800">
                              {creditedParts[0]}
                            </div>
                            {creditedParts[1] && (
                              <div className="text-slate-500">
                                {creditedParts.slice(1).join(' — ')}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-slate-400">
                            {p.paidAmount > 0 ? 'Not specified' : 'Pending'}
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        {p.dueDate || '—'}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-xs whitespace-nowrap ${statusClass}`}
                      >
                        {p.status.charAt(0).toUpperCase() + p.status.slice(1)}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              onQuickSmsFromPayment(
                                p,
                                p.status === 'paid'
                                  ? 'payment_confirmation'
                                  : 'payment_reminder'
                              )
                            }
                            aria-label={`Send ${
                              p.status === 'paid' ? 'confirmation' : 'reminder'
                            } SMS for ${p.projectTitle}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-blue-700 whitespace-nowrap shrink-0"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span>
                              {p.status === 'paid' ? 'Confirm SMS' : 'Remind SMS'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            aria-label={`Edit payment for ${p.projectTitle}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(p)}
                            aria-label={`Delete payment for ${p.projectTitle}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-4 w-4" />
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
      </div>

      {/* Record / Edit Payment Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingPayment ? 'Update Payment Record' : 'Record Customer Payment'}
        subtitle="Track contract totals, partial deposits, and payment references."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <label
              htmlFor="pay-customer"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Customer *
            </label>
            <select
              id="pay-customer"
              value={form.customerId}
              onChange={(e) => {
                const nextCustomerId = Number(e.target.value);
                const nextProjects = getCustomerProjects(
                  nextCustomerId,
                  snapshot.projects
                );
                const firstProj = nextProjects[0] ?? null;
                setForm({
                  ...form,
                  customerId: nextCustomerId,
                  projectId: firstProj?.id ?? null,
                  projectTitle: firstProj
                    ? firstProj.name
                    : editingPayment
                      ? form.projectTitle
                      : '',
                  contractAmount:
                    !form.contractAmount && firstProj && firstProj.budget > 0
                      ? String(firstProj.budget)
                      : form.contractAmount,
                });
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            >
              {snapshot.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} {c.company ? `(${c.company})` : ''}
                </option>
              ))}
            </select>
          </div>

          {customerProjects.length > 0 && (
            <div>
              <label
                htmlFor="pay-project-select"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Linked Customer Project
              </label>
              <select
                id="pay-project-select"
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
                    projectTitle: chosen ? chosen.name : form.projectTitle,
                    contractAmount:
                      !form.contractAmount && chosen && chosen.budget > 0
                        ? String(chosen.budget)
                        : form.contractAmount,
                  });
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                <option value="">-- Custom / Unlinked Title --</option>
                {customerProjects.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.name} ({pr.status.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor="pay-title"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Project / Invoice Title *
            </label>
            <input
              id="pay-title"
              type="text"
              required
              value={form.projectTitle}
              onChange={(e) => setForm({ ...form, projectTitle: e.target.value })}
              placeholder="e.g. Company Web Portal Build"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="pay-contract"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Contract Amount (ETB) *
              </label>
              <input
                id="pay-contract"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.contractAmount}
                onChange={(e) =>
                  setForm({ ...form, contractAmount: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="pay-paid"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Amount Paid (ETB)
              </label>
              <input
                id="pay-paid"
                type="number"
                step="0.01"
                min="0"
                value={form.paidAmount}
                onChange={(e) => setForm({ ...form, paidAmount: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="pay-due"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Due Date
              </label>
              <input
                id="pay-due"
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="pay-date"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Last Payment Date
              </label>
              <input
                id="pay-date"
                type="date"
                value={form.paidDate}
                onChange={(e) => setForm({ ...form, paidDate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="pay-method"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Payment Method
              </label>
              <select
                id="pay-method"
                value={form.method}
                onChange={(e) => handleMethodChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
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
                htmlFor="pay-ref"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Transaction Reference
              </label>
              <input
                id="pay-ref"
                type="text"
                value={form.reference}
                onChange={(e) => setForm({ ...form, reference: e.target.value })}
                placeholder="e.g. CBE-90412"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          {/* Always-visible Credited Account Selector */}
          <div>
            <label
              htmlFor="pay-credited-account"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Account Credited{' '}
              {Number(form.paidAmount) > 0 ? '*' : '(Optional until paid)'}
            </label>
            <select
              id="pay-credited-account"
              required={Number(form.paidAmount) > 0}
              value={form.creditedAccountValue}
              onChange={(e) => handleCreditedAccountChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            >
              <option value="">
                {Number(form.paidAmount) > 0
                  ? '-- Choose which account was credited --'
                  : 'Not credited yet (ETB 0.00 paid)'}
              </option>
              {bankingMatch.matching.length > 0 && (
                <optgroup label="Matching Payment Channel">
                  {bankingMatch.matching.map((acc) => (
                    <option
                      key={acc.id}
                      value={formatSavedCreditedAccountValue(acc.id)}
                    >
                      {formatBankDepositLabel(acc)} · {formatMoney(acc.balance)}
                    </option>
                  ))}
                </optgroup>
              )}
              {bankingMatch.others.length > 0 && (
                <optgroup label="All Other Saved Accounts">
                  {bankingMatch.others.map((acc) => (
                    <option
                      key={acc.id}
                      value={formatSavedCreditedAccountValue(acc.id)}
                    >
                      {formatBankDepositLabel(acc)} · {formatMoney(acc.balance)}
                    </option>
                  ))}
                </optgroup>
              )}
              {editingPayment?.creditedAccountId &&
                !bankingMatch.activeAll.some(
                  (acc) => acc.id === editingPayment.creditedAccountId
                ) && (
                  <optgroup label="Previously Recorded Account">
                    <option
                      value={formatSavedCreditedAccountValue(
                        editingPayment.creditedAccountId
                      )}
                    >
                      {editingPayment.creditedAccountLabel ||
                        `Account #${editingPayment.creditedAccountId}`}
                    </option>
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
            {form.method === 'Bank Transfer' && (
              <motion.div
                key="pay-bank-details"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-3"
              >
                <div>
                  <label
                    htmlFor="pay-bank-name"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Bank Name *
                  </label>
                  <input
                    id="pay-bank-name"
                    type="text"
                    required
                    value={form.bankName}
                    onChange={(e) =>
                      setForm({ ...form, bankName: e.target.value })
                    }
                    placeholder="e.g. Commercial Bank of Ethiopia"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                  />
                </div>

                <div>
                  <label
                    htmlFor="pay-bank-account"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Account Number *
                  </label>
                  <input
                    id="pay-bank-account"
                    type="text"
                    required
                    value={form.bankAccount}
                    onChange={(e) =>
                      setForm({ ...form, bankAccount: e.target.value })
                    }
                    placeholder="e.g. 1000123456789"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
                  />
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {selectedDepositBank &&
            Number(form.paidAmount) > 0 &&
            (() => {
              const previewDelta = computeBankBalanceDeltaForPayment({
                isEditing: Boolean(editingPayment),
                applyBalanceUpdate: true,
                previousPaidAmount: editingPayment?.paidAmount ?? 0,
                nextPaidAmount: Number(form.paidAmount || 0),
                previousAccountId: editingPayment?.creditedAccountId ?? null,
                nextAccountId: selectedDepositBank.id,
              });
              if (Math.abs(previewDelta) < 0.01) return null;
              return (
                <div className="space-y-1.5 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3">
                  <label className="flex items-start gap-2.5 text-xs text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.creditBankBalance}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          creditBankBalance: e.target.checked,
                        })
                      }
                      className="mt-0.5 rounded border-slate-300 text-emerald-700 focus:ring-emerald-700"
                    />
                    <span>
                      {editingPayment
                        ? `Also adjust ${selectedDepositBank.accountName} balance by ${
                            previewDelta >= 0 ? '+' : '−'
                          }${formatMoney(Math.abs(previewDelta))}`
                        : `Also add ${formatMoney(previewDelta)} to ${
                            selectedDepositBank.accountName
                          } balance`}
                    </span>
                  </label>

                  {form.creditBankBalance && (
                    <p className="pl-6 text-[11px] font-mono text-emerald-800 tabular-nums">
                      {selectedDepositBank.accountName}:{' '}
                      {formatMoney(selectedDepositBank.balance)} &rarr;{' '}
                      <strong>
                        {formatMoney(
                          computeUpdatedBankBalance(
                            selectedDepositBank.balance,
                            previewDelta
                          )
                        )}
                      </strong>
                    </p>
                  )}
                </div>
              );
            })()}

          <div>
            <label
              htmlFor="pay-notes"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Notes
            </label>
            <textarea
              id="pay-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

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
                : editingPayment
                  ? 'Save Changes'
                  : 'Save Payment'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
