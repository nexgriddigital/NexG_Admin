import React, { useMemo, useState } from 'react';
import { Pencil, Plus, Receipt, Search, Trash2 } from 'lucide-react';
import type { AgencySnapshot, Expense, ExpenseCategory } from '../types';
import {
  createExpense,
  deleteExpense,
  updateExpense,
} from '../api/client';
import {
  calculateFinancialSummary,
  formatMoney,
  validateExpenseInput,
} from '../utils/nexgridLogic';
import { Modal } from './Modal';

interface ExpensesViewProps {
  snapshot: AgencySnapshot;
  onSnapshotChange: (next: AgencySnapshot) => void;
}

export function ExpensesView({
  snapshot,
  onSnapshotChange,
}: ExpensesViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<'all' | ExpenseCategory>(
    'all'
  );
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingExpense, setEditingExpense] = useState<Expense | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    category: 'cogs' as ExpenseCategory,
    title: '',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
    vendorOrRecipient: '',
    projectId: null as number | null,
    projectRef: '',
    notes: '',
  });

  const customerMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const c of snapshot.customers) {
      map.set(c.id, c.name);
    }
    return map;
  }, [snapshot.customers]);

  const fin = useMemo(
    () => calculateFinancialSummary(snapshot.payments, snapshot.expenses),
    [snapshot.payments, snapshot.expenses]
  );

  const filteredExpenses = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.expenses.filter((exp) => {
      if (categoryFilter !== 'all' && exp.category !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        exp.title.toLowerCase().includes(q) ||
        exp.vendorOrRecipient.toLowerCase().includes(q) ||
        exp.projectRef.toLowerCase().includes(q)
      );
    });
  }, [snapshot.expenses, categoryFilter, search]);

  function openAddModal(defaultCategory: ExpenseCategory = 'cogs') {
    setEditingExpense(null);
    setForm({
      category: defaultCategory,
      title: '',
      amount: '',
      expenseDate: new Date().toISOString().slice(0, 10),
      vendorOrRecipient:
        defaultCategory === 'drawings' ? 'Amanueal Getahun' : '',
      projectId: null,
      projectRef: '',
      notes: '',
    });
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(exp: Expense) {
    setEditingExpense(exp);
    setForm({
      category: exp.category,
      title: exp.title,
      amount: String(exp.amount),
      expenseDate: exp.expenseDate,
      vendorOrRecipient: exp.vendorOrRecipient,
      projectId: exp.projectId ?? null,
      projectRef: exp.projectRef,
      notes: exp.notes,
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      category: form.category,
      title: form.title,
      amount: Number(form.amount),
      expenseDate: form.expenseDate,
      vendorOrRecipient: form.vendorOrRecipient,
      projectId: form.projectId,
      projectRef: form.projectRef,
      notes: form.notes,
    };

    const err = validateExpenseInput(payload);
    if (err) {
      setFormError(err);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const next = editingExpense
        ? await updateExpense(editingExpense.id, payload)
        : await createExpense(payload);
      onSnapshotChange(next);
      setModalOpen(false);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to save expense.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(exp: Expense) {
    try {
      const next = await deleteExpense(exp.id);
      onSnapshotChange(next);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to delete expense.'
      );
    }
  }

  return (
    <div className="space-y-5">
      {/* Financial Breakdown Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Gross Revenue</p>
          <p className="mt-1.5 text-lg font-bold text-slate-900 font-mono tabular-nums">
            {formatMoney(fin.grossRevenue)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Costs (CoGS)</p>
          <p className="mt-1.5 text-lg font-bold text-slate-900 font-mono tabular-nums">
            {formatMoney(fin.totalCogs)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Net Agency Profit</p>
          <p className="mt-1.5 text-lg font-bold text-blue-700 font-mono tabular-nums">
            {formatMoney(fin.netAgencyProfit)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Personal (Owner&apos;s Drawings)
          </p>
          <p className="mt-1.5 text-lg font-bold text-amber-700 font-mono tabular-nums">
            {formatMoney(fin.ownersDrawings)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Retained Cash</p>
          <p className="mt-1.5 text-lg font-bold text-emerald-700 font-mono tabular-nums">
            {formatMoney(fin.retainedCashBalance)}
          </p>
        </div>
      </div>

      {/* Filter & Actions */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search expense, vendor, project..."
              aria-label="Search expenses"
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div
            className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
            role="group"
            aria-label="Filter expenses by category"
          >
            {(
              [
                { id: 'all', label: 'All Expenses' },
                { id: 'cogs', label: 'Costs (CoGS)' },
                { id: 'drawings', label: "Personal (Owner's Drawings)" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setCategoryFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  categoryFilter === tab.id
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            openAddModal(categoryFilter === 'drawings' ? 'drawings' : 'cogs')
          }
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Record Expense</span>
        </button>
      </div>

      {/* Expenses Ledger Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {filteredExpenses.length === 0 ? (
          <div className="p-10 text-center">
            <Receipt className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-2 text-sm font-semibold text-slate-900">
              No expense entries match
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Log Costs (CoGS) or Personal (Owner&apos;s Drawings) to track true
              agency cash flow.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Date</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Description</th>
                  <th className="px-4 py-3">Vendor / Recipient</th>
                  <th className="px-4 py-3">Project Ref</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredExpenses.map((exp) => (
                  <tr
                    key={exp.id}
                    className="hover:bg-slate-50/80 transition-colors"
                  >
                    <td className="px-5 py-3.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {exp.expenseDate}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                      <span
                        className={
                          exp.category === 'cogs'
                            ? 'font-semibold text-blue-700'
                            : 'font-semibold text-amber-700'
                        }
                      >
                        {exp.category === 'cogs'
                          ? 'Costs (CoGS)'
                          : "Personal (Owner's Drawings)"}
                      </span>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="font-medium text-slate-900">
                        {exp.title}
                      </div>
                      {exp.notes && (
                        <div className="text-xs text-slate-500">
                          {exp.notes}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-700">
                      {exp.vendorOrRecipient || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-xs text-slate-500">
                      {exp.projectRef || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatMoney(exp.amount)}
                    </td>
                    <td className="px-5 py-3.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(exp)}
                          aria-label={`Edit expense ${exp.title}`}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDelete(exp)}
                          aria-label={`Delete expense ${exp.title}`}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add/Edit Expense Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingExpense ? 'Edit Expense Entry' : 'Record Agency Expense'}
        subtitle="Separate direct agency Costs (CoGS) from Personal (Owner's Drawings)."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div>
            <span className="block text-sm font-medium text-slate-700 mb-1.5">
              Expense Type *
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setForm({ ...form, category: 'cogs' })}
                className={`rounded-lg border p-3 text-left transition-colors ${
                  form.category === 'cogs'
                    ? 'border-blue-700 bg-blue-50/70 text-blue-900'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-semibold">Costs (CoGS)</div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Hosting, domains, software, subcontractors
                </div>
              </button>

              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    category: 'drawings',
                    vendorOrRecipient:
                      form.vendorOrRecipient || 'Amanueal Getahun',
                  })
                }
                className={`rounded-lg border p-3 text-left transition-colors ${
                  form.category === 'drawings'
                    ? 'border-amber-700 bg-amber-50/70 text-amber-950'
                    : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                <div className="text-xs font-semibold">
                  Personal (Owner&apos;s Drawings)
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Contract owner personal withdrawals
                </div>
              </button>
            </div>
          </div>

          <div>
            <label
              htmlFor="exp-title"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Description *
            </label>
            <input
              id="exp-title"
              type="text"
              required
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
              placeholder={
                form.category === 'cogs'
                  ? 'e.g. DigitalOcean Production Server'
                  : 'e.g. Monthly Owner Living Draw'
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="exp-amount"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Amount (ETB) *
              </label>
              <input
                id="exp-amount"
                type="number"
                step="0.01"
                min="0.01"
                required
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="exp-date"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Date *
              </label>
              <input
                id="exp-date"
                type="date"
                required
                value={form.expenseDate}
                onChange={(e) =>
                  setForm({ ...form, expenseDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="exp-vendor"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                {form.category === 'cogs' ? 'Vendor / Provider' : 'Recipient'}
              </label>
              <input
                id="exp-vendor"
                type="text"
                value={form.vendorOrRecipient}
                onChange={(e) =>
                  setForm({ ...form, vendorOrRecipient: e.target.value })
                }
                placeholder={
                  form.category === 'cogs'
                    ? 'e.g. Cloudflare'
                    : 'Amanueal Getahun'
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="exp-project"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Project Reference
              </label>
              <input
                id="exp-project"
                type="text"
                value={form.projectRef}
                onChange={(e) =>
                  setForm({ ...form, projectRef: e.target.value })
                }
                placeholder="Optional project link"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          {snapshot.projects.length > 0 && (
            <div>
              <label
                htmlFor="exp-project-select"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Link to Customer Project (Optional)
              </label>
              <select
                id="exp-project-select"
                value={form.projectId ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  if (!val) {
                    setForm({ ...form, projectId: null });
                    return;
                  }
                  const pid = Number(val);
                  const chosen = snapshot.projects.find((pr) => pr.id === pid);
                  setForm({
                    ...form,
                    projectId: pid,
                    projectRef: chosen ? chosen.name : form.projectRef,
                  });
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                <option value="">-- Shared / Manual Reference --</option>
                {snapshot.projects.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.name} — {pr.customerName || customerMap.get(pr.customerId) || 'Client'}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label
              htmlFor="exp-notes"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Notes
            </label>
            <textarea
              id="exp-notes"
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
                : editingExpense
                  ? 'Save Changes'
                  : 'Save Expense'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
