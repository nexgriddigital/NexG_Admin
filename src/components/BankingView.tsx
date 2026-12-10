import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Banknote,
  Check,
  Copy,
  Download,
  FileSpreadsheet,
  Landmark,
  Pencil,
  Plus,
  Search,
  Smartphone,
  Trash2,
} from 'lucide-react';
import type {
  AgencySnapshot,
  BankAccountType,
  BankBalance,
} from '../types';
import type { AdminTab } from './OverviewView';
import {
  createBankBalance,
  deleteBankBalance,
  updateBankBalance,
} from '../api/client';
import {
  DIGITAL_WALLET_PRESETS,
  ETHIOPIAN_BANK_PRESETS,
  formatMoney,
  getBankAccountTypeLabel,
  validateBankBalanceInput,
  type BankInstitutionPreset,
} from '../utils/nexgridLogic';
import {
  buildBankBalancesSummary,
  buildFinancialReport,
  buildReportCsv,
  resolveReportDateRange,
} from '../utils/reportsLogic';
import { Modal } from './Modal';

interface BankingViewProps {
  snapshot: AgencySnapshot;
  onSnapshotChange: (next: AgencySnapshot) => void;
  onNavigate: (tab: AdminTab) => void;
}

export function BankingView({
  snapshot,
  onSnapshotChange,
  onNavigate,
}: BankingViewProps) {
  const [typeFilter, setTypeFilter] = useState<'all' | BankAccountType>('all');
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingAccount, setEditingAccount] = useState<BankBalance | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const [form, setForm] = useState({
    accountName: '',
    bankName: '',
    accountNumber: '',
    accountHolder: '',
    branchName: '',
    swiftOrShortcode: '',
    accountType: 'bank' as BankAccountType,
    balance: '',
    asOfDate: new Date().toISOString().slice(0, 10),
    status: 'active' as 'active' | 'inactive',
    notes: '',
  });

  const summary = useMemo(
    () =>
      buildBankBalancesSummary(
        snapshot.bankBalances || [],
        snapshot.payments,
        snapshot.expenses
      ),
    [snapshot.bankBalances, snapshot.payments, snapshot.expenses]
  );

  const financialSummary = useMemo(
    () => buildFinancialReport(snapshot.payments, snapshot.expenses),
    [snapshot.payments, snapshot.expenses]
  );

  const bankCount = useMemo(
    () => summary.accounts.filter((a) => a.accountType === 'bank').length,
    [summary.accounts]
  );
  const walletCount = useMemo(
    () =>
      summary.accounts.filter((a) => a.accountType === 'mobile_money').length,
    [summary.accounts]
  );

  const filteredAccounts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return summary.accounts.filter((acc) => {
      if (typeFilter !== 'all' && acc.accountType !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        acc.accountName.toLowerCase().includes(q) ||
        acc.bankName.toLowerCase().includes(q) ||
        acc.accountNumber.toLowerCase().includes(q) ||
        (acc.accountHolder || '').toLowerCase().includes(q) ||
        (acc.branchName || '').toLowerCase().includes(q) ||
        (acc.swiftOrShortcode || '').toLowerCase().includes(q) ||
        acc.notes.toLowerCase().includes(q)
      );
    });
  }, [summary.accounts, typeFilter, search]);

  function openAddModal(defaultType: BankAccountType = 'bank') {
    setEditingAccount(null);
    setForm({
      accountName: '',
      bankName: defaultType === 'cash' ? 'Agency Petty Cash' : '',
      accountNumber: '',
      accountHolder: 'Nexgrid Digital Solutions',
      branchName: '',
      swiftOrShortcode: '',
      accountType: defaultType,
      balance: '',
      asOfDate: new Date().toISOString().slice(0, 10),
      status: 'active',
      notes: '',
    });
    setFormError(null);
    setActionError(null);
    setModalOpen(true);
  }

  function openEditModal(acc: BankBalance) {
    setEditingAccount(acc);
    setForm({
      accountName: acc.accountName,
      bankName: acc.bankName,
      accountNumber: acc.accountNumber,
      accountHolder: acc.accountHolder || '',
      branchName: acc.branchName || '',
      swiftOrShortcode: acc.swiftOrShortcode || '',
      accountType: acc.accountType,
      balance: String(acc.balance),
      asOfDate: acc.asOfDate,
      status: acc.status === 'inactive' ? 'inactive' : 'active',
      notes: acc.notes,
    });
    setFormError(null);
    setActionError(null);
    setModalOpen(true);
  }

  function applyPreset(preset: BankInstitutionPreset) {
    const suggestedLabel =
      preset.accountType === 'mobile_money'
        ? `${preset.label} Wallet`
        : `${preset.label} Operating Account`;
    setForm((prev) => ({
      ...prev,
      accountType: preset.accountType,
      bankName: preset.bankName,
      swiftOrShortcode: preset.swiftOrShortcode,
      branchName: preset.defaultBranch,
      accountName: prev.accountName.trim() ? prev.accountName : suggestedLabel,
    }));
  }

  async function handleCopyAccountNumber(acc: BankBalance) {
    if (!acc.accountNumber) return;
    try {
      await navigator.clipboard.writeText(acc.accountNumber);
      setCopiedId(acc.id);
      window.setTimeout(() => {
        setCopiedId((current) => (current === acc.id ? null : current));
      }, 2000);
    } catch {
      setActionError('Unable to copy account number to clipboard.');
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      accountName: form.accountName.trim(),
      bankName: form.bankName.trim(),
      accountNumber: form.accountNumber.trim(),
      accountHolder: form.accountHolder.trim(),
      branchName: form.branchName.trim(),
      swiftOrShortcode: form.swiftOrShortcode.trim(),
      accountType: form.accountType,
      balance: Number(form.balance),
      asOfDate: form.asOfDate.trim(),
      status: form.status,
      notes: form.notes.trim(),
    };

    const err = validateBankBalanceInput(payload);
    if (err) {
      setFormError(err);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const next = editingAccount
        ? await updateBankBalance(editingAccount.id, payload)
        : await createBankBalance(payload);
      onSnapshotChange(next);
      setModalOpen(false);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to save bank or wallet account.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: number) {
    setDeletingId(id);
    setActionError(null);
    try {
      const next = await deleteBankBalance(id);
      onSnapshotChange(next);
      setConfirmDeleteId(null);
    } catch (error) {
      setActionError(
        error instanceof Error ? error.message : 'Unable to delete account.'
      );
    } finally {
      setDeletingId(null);
    }
  }

  function handleExportCsv() {
    const { filename, csvContent } = buildReportCsv(
      'bank_balances',
      snapshot,
      resolveReportDateRange('all')
    );
    const blob = new Blob([`\uFEFF${csvContent}`], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setExportMessage(`Downloaded ${filename}`);
  }

  const activePresets =
    form.accountType === 'bank'
      ? ETHIOPIAN_BANK_PRESETS
      : form.accountType === 'mobile_money'
        ? DIGITAL_WALLET_PRESETS
        : [];

  return (
    <div className="space-y-6">
      {/* 4-Column Treasury KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Total Recorded Bank &amp; Wallets
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
            {formatMoney(summary.totalRecordedBalance)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {summary.accountCount} tracked account(s)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">Bank Accounts</p>
          <p className="mt-2 text-2xl font-bold text-blue-700 font-mono tabular-nums">
            {formatMoney(summary.bankSubtotal)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {bankCount} bank account(s)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Digital Wallets (Telebirr, CBE Birr…)
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
            {formatMoney(summary.mobileMoneySubtotal)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            {walletCount} wallet(s) · Cash {formatMoney(summary.cashSubtotal)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-medium text-slate-500">
            Book Cash Variance
          </p>
          <p
            className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
              Math.abs(summary.reconciliationVariance) < 0.01
                ? 'text-emerald-700'
                : 'text-amber-700'
            }`}
          >
            {formatMoney(summary.reconciliationVariance)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            GL Book Cash (1010): {formatMoney(summary.bookCashBalance)}
          </p>
        </div>
      </div>

      {/* Filter & Actions Bar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search bank, Telebirr, holder, branch, or #..."
              aria-label="Search bank accounts and wallets"
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div
            className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
            role="group"
            aria-label="Filter accounts by type"
          >
            {(
              [
                { id: 'all', label: 'All Accounts' },
                { id: 'bank', label: 'Bank Accounts' },
                { id: 'mobile_money', label: 'Wallets (Telebirr & Mobile)' },
                { id: 'cash', label: 'Cash on Hand' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setTypeFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  typeFilter === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {exportMessage && (
            <span
              role="status"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>{exportMessage}</span>
            </span>
          )}

          <button
            type="button"
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            onClick={() => openAddModal('mobile_money')}
            className="inline-flex items-center justify-center gap-2 rounded-lg border border-emerald-700 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-800 hover:bg-emerald-100 transition-colors whitespace-nowrap shrink-0"
          >
            <Smartphone className="h-4 w-4" />
            <span>Add Wallet (Telebirr)</span>
          </button>

          <button
            type="button"
            onClick={() => openAddModal('bank')}
            className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="h-4 w-4" />
            <span>Add Bank Account</span>
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-700"
        >
          {actionError}
        </div>
      )}

      {/* Bank Accounts & Digital Wallets Directory */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Bank Accounts &amp; Digital Wallets Directory
            </h2>
            <p className="text-xs text-slate-500">
              Full account details, branch / USSD codes, Telebirr &amp; mobile wallets · Latest balance date:{' '}
              <span className="font-mono font-medium text-slate-700">
                {summary.latestAsOfDate || '—'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap"
          >
            <span>Open Trial Balance &amp; Ledger</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>

        {filteredAccounts.length === 0 ? (
          <div className="p-10 text-center">
            <Landmark className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-2 text-sm font-semibold text-slate-900">
              {summary.accountCount === 0
                ? 'No bank accounts or wallets recorded yet'
                : 'No accounts match this filter'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              {summary.accountCount === 0
                ? 'Add your commercial bank accounts, Telebirr / CBE Birr / M-Pesa wallets, or cash on hand.'
                : 'Try clearing the search query or switching account type filters.'}
            </p>
            {summary.accountCount === 0 && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={() => openAddModal('bank')}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add First Bank Account</span>
                </button>
                <button
                  type="button"
                  onClick={() => openAddModal('mobile_money')}
                  className="inline-flex items-center gap-2 rounded-lg border border-emerald-700 bg-emerald-50 px-4 py-2 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <Smartphone className="h-3.5 w-3.5" />
                  <span>Add Telebirr Wallet</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <>
            <div className="p-5 grid grid-cols-1 lg:grid-cols-2 gap-4">
              {filteredAccounts.map((acc) => {
                const confirming = confirmDeleteId === acc.id;
                const isDeleting = deletingId === acc.id;
                const isCopied = copiedId === acc.id;
                const isWallet = acc.accountType === 'mobile_money';
                const isCash = acc.accountType === 'cash';
                const isInactive = acc.status === 'inactive';

                const Icon = isWallet ? Smartphone : isCash ? Banknote : Landmark;
                const iconBoxClass = isWallet
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : isCash
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-blue-50 text-blue-700 border-blue-200';

                return (
                  <article
                    key={acc.id}
                    className={`rounded-xl border p-5 transition-colors flex flex-col justify-between gap-4 ${
                      isInactive
                        ? 'border-slate-200 bg-slate-50/70'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <div className="space-y-4">
                      {/* Card Header */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-start gap-3 min-w-0">
                          <div
                            className={`h-10 w-10 rounded-lg border flex items-center justify-center shrink-0 ${iconBoxClass}`}
                          >
                            <Icon className="h-5 w-5" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="text-sm font-bold text-slate-900 truncate">
                                {acc.accountName}
                              </h3>
                              <span
                                className={`text-[11px] font-semibold ${
                                  isInactive ? 'text-slate-400' : 'text-emerald-700'
                                }`}
                              >
                                {isInactive ? 'Inactive' : 'Active'}
                              </span>
                            </div>
                            <p className="text-xs font-medium text-slate-600 mt-0.5">
                              {acc.bankName}
                              <span className="text-slate-400"> · </span>
                              <span className="text-slate-500">
                                {isWallet
                                  ? 'Digital Wallet'
                                  : getBankAccountTypeLabel(acc.accountType)}
                              </span>
                            </p>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <p className="font-mono text-lg font-bold text-slate-900 tabular-nums">
                            {formatMoney(acc.balance)}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                            As of {acc.asOfDate}
                          </p>
                        </div>
                      </div>

                      {/* Account / Wallet Structured Details Grid */}
                      <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2.5 rounded-lg bg-slate-50/80 border border-slate-100 p-3.5 text-xs">
                        <div className="sm:col-span-2 flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70">
                          <div>
                            <dt className="text-[11px] font-medium text-slate-500">
                              {isWallet
                                ? 'Wallet Phone / Merchant ID'
                                : isCash
                                  ? 'Cashbox Reference'
                                  : 'Account Number'}
                            </dt>
                            <dd className="mt-0.5 font-mono text-sm font-semibold text-slate-900 break-all">
                              {acc.accountNumber || '—'}
                            </dd>
                          </div>
                          {acc.accountNumber && (
                            <button
                              type="button"
                              onClick={() => handleCopyAccountNumber(acc)}
                              aria-label={`Copy account number for ${acc.accountName}`}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3.5 w-3.5 text-emerald-700" />
                                  <span className="text-emerald-700">Copied</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3.5 w-3.5" />
                                  <span>Copy</span>
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        <div>
                          <dt className="text-[11px] font-medium text-slate-500">
                            {isWallet ? 'Wallet Holder' : 'Account Holder'}
                          </dt>
                          <dd className="mt-0.5 font-medium text-slate-800 truncate">
                            {acc.accountHolder || '—'}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-[11px] font-medium text-slate-500">
                            {isWallet
                              ? 'Wallet Service / Tier'
                              : isCash
                                ? 'Custodian / Location'
                                : 'Branch Name'}
                          </dt>
                          <dd className="mt-0.5 font-medium text-slate-800 truncate">
                            {acc.branchName || '—'}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-[11px] font-medium text-slate-500">
                            {isWallet ? 'USSD / Shortcode' : 'SWIFT / BIC'}
                          </dt>
                          <dd className="mt-0.5 font-mono font-medium text-slate-800">
                            {acc.swiftOrShortcode || '—'}
                          </dd>
                        </div>

                        <div>
                          <dt className="text-[11px] font-medium text-slate-500">
                            Channel Type
                          </dt>
                          <dd className="mt-0.5 font-medium text-slate-800">
                            {getBankAccountTypeLabel(acc.accountType)}
                          </dd>
                        </div>
                      </dl>

                      {acc.notes && (
                        <p className="text-xs text-slate-600 leading-relaxed">
                          {acc.notes}
                        </p>
                      )}
                    </div>

                    {/* Card Footer Actions */}
                    <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                      {confirming ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => handleDelete(acc.id)}
                            className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                          >
                            {isDeleting ? 'Deleting...' : 'Confirm Delete'}
                          </button>
                          <button
                            type="button"
                            disabled={isDeleting}
                            onClick={() => setConfirmDeleteId(null)}
                            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditModal(acc)}
                            aria-label={`Edit ${acc.accountName}`}
                            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-blue-700"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                            <span>Edit Details</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(acc.id)}
                            aria-label={`Delete ${acc.accountName}`}
                            className="inline-flex items-center rounded-md border border-slate-200 bg-white p-1.5 text-slate-500 hover:border-red-200 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>

            <div className="border-t border-slate-200 bg-slate-50 px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-slate-900">
              <span>Filtered Total ({filteredAccounts.length} account(s))</span>
              <span className="font-mono text-blue-700 tabular-nums">
                {formatMoney(
                  filteredAccounts.reduce((sum, a) => sum + a.balance, 0)
                )}
              </span>
            </div>
          </>
        )}
      </section>

      {/* Bottom Grid: Payment Channels + GL Cash Reconciliation */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Client Deposits by Settlement Channel
              </h3>
              <p className="text-xs text-slate-500">
                Cumulative cash inflows recorded in customer payments
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('payments')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap"
            >
              <span>Payments</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {financialSummary.paymentMethods.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500">
              No collected payments recorded yet.
            </p>
          ) : (
            <div className="mt-4 space-y-3.5">
              {financialSummary.paymentMethods.map((pm) => (
                <div key={pm.method} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-800">
                      {pm.method}{' '}
                      <span className="text-slate-400">· {pm.count} txn</span>
                    </span>
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatMoney(pm.collectedAmount)}{' '}
                      <span className="text-slate-400 font-normal">
                        ({pm.sharePct}%)
                      </span>
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-100 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-blue-700"
                      style={{
                        width: `${Math.max(4, Math.min(100, pm.sharePct))}%`,
                      }}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-3">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Book Cash vs Recorded Bank &amp; Wallet Reconciliation
              </h3>
              <p className="text-xs text-slate-500">
                Comparing GL Account 1010 (Cash &amp; Bank) against reported
                account &amp; wallet balances
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap"
            >
              <span>Reports</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">
                Total Recorded Bank &amp; Wallets
              </dt>
              <dd className="font-mono font-semibold text-blue-700 tabular-nums">
                {formatMoney(summary.totalRecordedBalance)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">
                GL Book Cash (<span className="font-mono">1010</span> Net)
              </dt>
              <dd className="font-mono font-medium text-slate-900 tabular-nums">
                {formatMoney(summary.bookCashBalance)}
              </dd>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 pt-3">
              <dt className="font-semibold text-slate-900">
                Reconciliation Variance
              </dt>
              <dd
                className={`font-mono font-bold tabular-nums ${
                  Math.abs(summary.reconciliationVariance) < 0.01
                    ? 'text-emerald-700'
                    : 'text-amber-700'
                }`}
              >
                {formatMoney(summary.reconciliationVariance)}
              </dd>
            </div>
          </dl>
        </section>
      </div>

      {/* Add / Edit Bank Account or Digital Wallet Modal */}
      <Modal
        open={modalOpen}
        title={
          editingAccount
            ? 'Edit Bank Account / Wallet'
            : form.accountType === 'mobile_money'
              ? 'Add Digital Wallet (Telebirr, CBE Birr...)'
              : form.accountType === 'cash'
                ? 'Add Cash on Hand Account'
                : 'Add Bank Account'
        }
        subtitle="Store full bank or mobile wallet details and current balance"
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
            >
              {formError}
            </div>
          )}

          {/* Account Type Switch */}
          <div>
            <label
              htmlFor="banking-account-type"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Channel Type *
            </label>
            <select
              id="banking-account-type"
              value={form.accountType}
              onChange={(e) =>
                setForm({
                  ...form,
                  accountType: e.target.value as BankAccountType,
                })
              }
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            >
              <option value="bank">Bank Account</option>
              <option value="mobile_money">
                Digital Wallet (Telebirr, CBE Birr, M-Pesa…)
              </option>
              <option value="cash">Cash on Hand</option>
            </select>
          </div>

          {/* Quick-Pick Provider Presets */}
          {activePresets.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <p className="text-xs font-semibold text-slate-700">
                  {form.accountType === 'mobile_money'
                    ? 'Quick-Pick Digital Wallet'
                    : 'Quick-Pick Ethiopian Bank'}
                </p>
                <span className="text-[11px] font-medium text-slate-400">
                  {activePresets.length}{' '}
                  {form.accountType === 'mobile_money' ? 'wallets' : 'banks'}
                </span>
              </div>
              <div
                className={`flex flex-wrap gap-1.5 ${
                  activePresets.length > 10
                    ? 'max-h-36 overflow-y-auto rounded-lg border border-slate-200/80 bg-slate-50/40 p-2'
                    : ''
                }`}
              >
                {activePresets.map((preset) => {
                  const selected = form.bankName === preset.bankName;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyPreset(preset)}
                      className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                        selected
                          ? 'border-blue-700 bg-blue-50 text-blue-800'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="banking-account-name"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {form.accountType === 'mobile_money'
                  ? 'Wallet Label *'
                  : 'Account Label *'}
              </label>
              <input
                id="banking-account-name"
                type="text"
                required
                value={form.accountName}
                onChange={(e) =>
                  setForm({ ...form, accountName: e.target.value })
                }
                placeholder={
                  form.accountType === 'mobile_money'
                    ? 'e.g., Telebirr Merchant Wallet'
                    : 'e.g., CBE Agency Operating'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="banking-institution"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {form.accountType === 'mobile_money'
                  ? 'Wallet Provider *'
                  : 'Bank / Institution *'}
              </label>
              <input
                id="banking-institution"
                type="text"
                required
                value={form.bankName}
                onChange={(e) => setForm({ ...form, bankName: e.target.value })}
                placeholder={
                  form.accountType === 'mobile_money'
                    ? 'e.g., Ethio Telecom (Telebirr)'
                    : 'e.g., Commercial Bank of Ethiopia'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="banking-account-number"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {form.accountType === 'mobile_money'
                  ? 'Wallet Phone / Merchant ID'
                  : form.accountType === 'cash'
                    ? 'Cashbox Reference'
                    : 'Account Number'}
              </label>
              <input
                id="banking-account-number"
                type="text"
                value={form.accountNumber}
                onChange={(e) =>
                  setForm({ ...form, accountNumber: e.target.value })
                }
                placeholder={
                  form.accountType === 'mobile_money'
                    ? '+251911245890 or Merchant ID'
                    : 'e.g., 100048291042'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="banking-account-holder"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {form.accountType === 'mobile_money'
                  ? 'Wallet Holder Name'
                  : 'Account Holder Name'}
              </label>
              <input
                id="banking-account-holder"
                type="text"
                value={form.accountHolder}
                onChange={(e) =>
                  setForm({ ...form, accountHolder: e.target.value })
                }
                placeholder="e.g., Nexgrid Digital Solutions"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label
                htmlFor="banking-branch-name"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {form.accountType === 'mobile_money'
                  ? 'Wallet Service / Tier'
                  : form.accountType === 'cash'
                    ? 'Custodian / Location'
                    : 'Branch Name'}
              </label>
              <input
                id="banking-branch-name"
                type="text"
                value={form.branchName}
                onChange={(e) =>
                  setForm({ ...form, branchName: e.target.value })
                }
                placeholder={
                  form.accountType === 'mobile_money'
                    ? 'e.g., Telebirr Merchant / SuperApp'
                    : 'e.g., Bole Medhanialem Branch'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="banking-swift-shortcode"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                {form.accountType === 'mobile_money'
                  ? 'USSD / Shortcode'
                  : 'SWIFT / BIC Code'}
              </label>
              <input
                id="banking-swift-shortcode"
                type="text"
                value={form.swiftOrShortcode}
                onChange={(e) =>
                  setForm({ ...form, swiftOrShortcode: e.target.value })
                }
                placeholder={
                  form.accountType === 'mobile_money'
                    ? 'e.g., *127#'
                    : 'e.g., CBETETAA'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
            <div>
              <label
                htmlFor="banking-balance-amount"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Balance (ETB) *
              </label>
              <input
                id="banking-balance-amount"
                type="number"
                required
                min="0"
                step="0.01"
                value={form.balance}
                onChange={(e) => setForm({ ...form, balance: e.target.value })}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="banking-as-of-date"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                As-Of Date *
              </label>
              <input
                id="banking-as-of-date"
                type="date"
                required
                value={form.asOfDate}
                onChange={(e) => setForm({ ...form, asOfDate: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="banking-status"
                className="block text-xs font-semibold text-slate-700 mb-1"
              >
                Status
              </label>
              <select
                id="banking-status"
                value={form.status}
                onChange={(e) =>
                  setForm({
                    ...form,
                    status:
                      e.target.value === 'inactive' ? 'inactive' : 'active',
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="banking-notes"
              className="block text-xs font-semibold text-slate-700 mb-1"
            >
              Notes
            </label>
            <textarea
              id="banking-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Statement reference, merchant till info, or reconciliation note..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-50"
            >
              {saving
                ? 'Saving...'
                : editingAccount
                  ? 'Update Account'
                  : 'Save Account'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
