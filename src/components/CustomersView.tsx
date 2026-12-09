import React, { useMemo, useState } from 'react';
import {
  Eye,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import type { AgencySnapshot, Customer, ProjectStatus } from '../types';
import {
  createCustomer,
  createProject,
  deleteCustomer,
  updateCustomer,
} from '../api/client';
import {
  buildCustomerProjectPortfolio,
  formatMoney,
  getProjectStatusLabel,
  PROJECT_STATUS_OPTIONS,
  validateCustomerInput,
  validateProjectInput,
} from '../utils/nexgridLogic';
import { Modal } from './Modal';

interface CustomersViewProps {
  snapshot: AgencySnapshot;
  onSnapshotChange: (next: AgencySnapshot) => void;
  onOpenSmsForCustomer: (customer: Customer, projectId?: number | null) => void;
}

const EMPTY_FORM = {
  name: '',
  phone: '',
  email: '',
  address: '',
  company: '',
  notes: '',
  status: 'active' as 'active' | 'inactive',
};

const EMPTY_PROJECT_FORM = {
  name: '',
  status: 'active' as ProjectStatus,
  budget: '',
  startDate: new Date().toISOString().slice(0, 10),
  deadlineDate: '',
  description: '',
};

export function CustomersView({
  snapshot,
  onSnapshotChange,
  onOpenSmsForCustomer,
}: CustomersViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [viewingCustomer, setViewingCustomer] = useState<Customer | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [projectModalCustomer, setProjectModalCustomer] =
    useState<Customer | null>(null);
  const [projectForm, setProjectForm] = useState(EMPTY_PROJECT_FORM);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [savingProject, setSavingProject] = useState(false);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.customers.filter((c) => {
      if (statusFilter !== 'all' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q) ||
        c.company.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
      );
    });
  }, [snapshot.customers, search, statusFilter]);

  function openAddModal() {
    setEditingCustomer(null);
    setForm(EMPTY_FORM);
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(c: Customer) {
    setEditingCustomer(c);
    setForm({
      name: c.name,
      phone: c.phone,
      email: c.email,
      address: c.address,
      company: c.company,
      notes: c.notes,
      status: c.status,
    });
    setFormError(null);
    setModalOpen(true);
  }

  function openAddProjectForCustomer(c: Customer) {
    setProjectModalCustomer(c);
    setProjectForm({
      ...EMPTY_PROJECT_FORM,
      startDate: new Date().toISOString().slice(0, 10),
    });
    setProjectError(null);
  }

  async function handleSaveProjectForCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!projectModalCustomer) return;

    const payload = {
      customerId: projectModalCustomer.id,
      name: projectForm.name.trim(),
      status: projectForm.status,
      budget: Number(projectForm.budget || 0),
      startDate: projectForm.startDate,
      deadlineDate: projectForm.deadlineDate,
      description: projectForm.description.trim(),
    };
    const err = validateProjectInput(payload);
    if (err) {
      setProjectError(err);
      return;
    }

    setSavingProject(true);
    setProjectError(null);
    try {
      const next = await createProject(payload);
      onSnapshotChange(next);
      setProjectModalCustomer(null);
    } catch (error) {
      setProjectError(
        error instanceof Error ? error.message : 'Unable to create project.'
      );
    } finally {
      setSavingProject(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const err = validateCustomerInput(form);
    if (err) {
      setFormError(err);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const next = editingCustomer
        ? await updateCustomer(editingCustomer.id, form)
        : await createCustomer(form);
      onSnapshotChange(next);
      setModalOpen(false);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to save customer.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(c: Customer) {
    try {
      const next = await deleteCustomer(c.id);
      onSnapshotChange(next);
      if (viewingCustomer?.id === c.id) {
        setViewingCustomer(null);
      }
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to delete customer.'
      );
    }
  }

  function getCustomerMetrics(customerId: number) {
    const portfolio = buildCustomerProjectPortfolio(customerId, snapshot);
    const domains = snapshot.domains.filter((d) => d.customerId === customerId);
    const payments = snapshot.payments.filter((p) => p.customerId === customerId);
    const documents = snapshot.documents.filter(
      (d) => d.customerId === customerId
    );
    const totalContract = payments.reduce((sum, p) => sum + p.contractAmount, 0);
    const totalPaid = payments.reduce((sum, p) => sum + p.paidAmount, 0);
    return {
      projectCount: portfolio.length,
      portfolio,
      domainCount: domains.length,
      outstanding: Math.max(0, totalContract - totalPaid),
      domains,
      payments,
      documents,
    };
  }

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-1 flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, address, company..."
              aria-label="Search customers"
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
            role="group"
            aria-label="Filter customers by status"
          >
            {(['all', 'active', 'inactive'] as const).map((tab) => (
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
                {tab === 'all' ? 'All' : tab === 'active' ? 'Active' : 'Inactive'}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Add Customer</span>
        </button>
      </div>

      {/* Customer Directory Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {filteredCustomers.length === 0 ? (
          <div className="p-10 text-center">
            <Users className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-2 text-sm font-semibold text-slate-900">
              No matching customers
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Add a client with their phone number and address to track domains,
              payments, and SMS alerts.
            </p>
            <button
              type="button"
              onClick={openAddModal}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Add First Customer</span>
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Name & Company</th>
                  <th className="px-4 py-3">Phone & Email</th>
                  <th className="px-4 py-3">Address</th>
                  <th className="px-4 py-3 text-right">Projects</th>
                  <th className="px-4 py-3 text-right">Domains</th>
                  <th className="px-4 py-3 text-right">Balance Due</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredCustomers.map((c) => {
                  const m = getCustomerMetrics(c.id);
                  return (
                    <tr
                      key={c.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-semibold text-slate-900">
                          {c.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          {c.company || 'Individual Client'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-mono text-xs text-slate-900 tabular-nums">
                          {c.phone}
                        </div>
                        <div className="text-xs text-slate-500">
                          {c.email || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 max-w-[240px]">
                        <span className="line-clamp-2">{c.address}</span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums">
                        <span
                          className={
                            m.projectCount > 1
                              ? 'font-semibold text-blue-700'
                              : 'text-slate-700'
                          }
                        >
                          {m.projectCount}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {m.domainCount}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                          m.outstanding > 0 ? 'text-amber-700' : 'text-emerald-700'
                        }`}
                      >
                        {formatMoney(m.outstanding)}
                      </td>
                      <td className="px-4 py-3.5 text-xs whitespace-nowrap">
                        <span
                          className={
                            c.status === 'active'
                              ? 'text-emerald-700 font-medium'
                              : 'text-slate-500 font-medium'
                          }
                        >
                          {c.status === 'active' ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingCustomer(c)}
                            aria-label={`View details for ${c.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenSmsForCustomer(c)}
                            aria-label={`Send SMS to ${c.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                          >
                            <MessageSquare className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(c)}
                            aria-label={`Edit ${c.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(c)}
                            aria-label={`Delete ${c.name}`}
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

      {/* Add/Edit Customer Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingCustomer ? 'Edit Customer' : 'Add New Customer'}
        subtitle="Store client contact details for payments, domain tracking, and SMS outreach."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="cust-name"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Full Name *
              </label>
              <input
                id="cust-name"
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Dawit Bekele"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="cust-phone"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Phone Number (SMS) *
              </label>
              <input
                id="cust-phone"
                type="tel"
                required
                value={form.phone}
                onChange={(e) => setForm({ ...form, phone: e.target.value })}
                placeholder="+251911000000"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="cust-company"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Company / Organization
              </label>
              <input
                id="cust-company"
                type="text"
                value={form.company}
                onChange={(e) => setForm({ ...form, company: e.target.value })}
                placeholder="e.g. Bekele Architecture"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="cust-email"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Email Address
              </label>
              <input
                id="cust-email"
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                placeholder="client@company.com"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="cust-address"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Physical / Business Address *
            </label>
            <input
              id="cust-address"
              type="text"
              required
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
              placeholder="Street, Sub-City, City"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="cust-status"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Account Status
              </label>
              <select
                id="cust-status"
                value={form.status}
                onChange={(e) =>
                  setForm({
                    ...form,
                    status: e.target.value === 'inactive' ? 'inactive' : 'active',
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </div>
          </div>

          <div>
            <label
              htmlFor="cust-notes"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Contract & Project Notes
            </label>
            <textarea
              id="cust-notes"
              rows={2}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="Scope summary, preferred contact hours..."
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
                : editingCustomer
                  ? 'Save Changes'
                  : 'Save Customer'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Customer Detail Modal */}
      <Modal
        open={Boolean(viewingCustomer)}
        onClose={() => setViewingCustomer(null)}
        title={viewingCustomer?.name || ''}
        subtitle={viewingCustomer?.company || 'Customer Profile'}
        maxWidthClass="max-w-2xl"
      >
        {viewingCustomer &&
          (() => {
            const m = getCustomerMetrics(viewingCustomer.id);
            return (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 border-b border-slate-200 pb-4 text-sm">
                  <div>
                    <p className="text-xs text-slate-500">Phone</p>
                    <p className="font-mono text-slate-900">
                      {viewingCustomer.phone}
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Email</p>
                    <p className="text-slate-900">
                      {viewingCustomer.email || '—'}
                    </p>
                  </div>
                  <div className="sm:col-span-2">
                    <p className="text-xs text-slate-500">Address</p>
                    <p className="text-slate-900">{viewingCustomer.address}</p>
                  </div>
                  {viewingCustomer.notes && (
                    <div className="sm:col-span-2">
                      <p className="text-xs text-slate-500">Notes</p>
                      <p className="text-slate-700">{viewingCustomer.notes}</p>
                    </div>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <h3 className="text-sm font-semibold text-slate-900">
                      Projects ({m.portfolio.length})
                    </h3>
                    <button
                      type="button"
                      onClick={() => openAddProjectForCustomer(viewingCustomer)}
                      className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Add Project</span>
                    </button>
                  </div>
                  {m.portfolio.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No projects assigned to this customer yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {m.portfolio.map((item) => {
                        const docCount = item.quoteCount + item.invoiceCount;
                        return (
                          <li
                            key={item.key}
                            className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-slate-900">
                                {item.name}
                              </div>
                              <div className="text-slate-500">
                                {getProjectStatusLabel(item.status)} ·{' '}
                                {item.paymentCount} pay · {docCount} doc ·{' '}
                                {item.domainCount} domain
                              </div>
                            </div>
                            <div className="flex items-center gap-2.5 shrink-0">
                              <div className="text-right font-mono tabular-nums">
                                <div className="font-semibold text-slate-900">
                                  {formatMoney(
                                    item.contractedAmount || item.budget
                                  )}
                                </div>
                                {item.outstandingAmount > 0 && (
                                  <div className="text-amber-700">
                                    Due {formatMoney(item.outstandingAmount)}
                                  </div>
                                )}
                              </div>
                              {item.projectId !== null && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenSmsForCustomer(
                                      viewingCustomer,
                                      item.projectId
                                    );
                                    setViewingCustomer(null);
                                  }}
                                  aria-label={`Send SMS for project ${item.name}`}
                                  title="Send SMS for this project"
                                  className="rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 hover:text-blue-700"
                                >
                                  <MessageSquare className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-2">
                    Linked Domains ({m.domains.length})
                  </h3>
                  {m.domains.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No domains registered for this customer.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {m.domains.map((d) => (
                        <li
                          key={d.id}
                          className="flex items-center justify-between px-3.5 py-2 text-xs"
                        >
                          <span className="font-mono font-medium text-slate-900">
                            {d.domainName}
                          </span>
                          <span className="font-mono text-slate-500 tabular-nums">
                            Expires {d.expiryDate}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-2">
                    Quotes &amp; Invoices ({m.documents.length})
                  </h3>
                  {m.documents.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No quotes or invoices issued yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {m.documents.map((doc) => (
                        <li
                          key={doc.id}
                          className="flex items-center justify-between px-3.5 py-2 text-xs"
                        >
                          <span className="truncate mr-2">
                            <span className="font-mono font-semibold text-slate-900">
                              {doc.docNumber}
                            </span>{' '}
                            <span className="text-slate-600">· {doc.title}</span>
                          </span>
                          <span className="font-mono tabular-nums text-slate-700 whitespace-nowrap">
                            {formatMoney(doc.totalAmount)} (
                            {doc.status.toUpperCase()})
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div>
                  <h3 className="text-sm font-semibold text-slate-900 mb-2">
                    Payment History ({m.payments.length})
                  </h3>
                  {m.payments.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No payments recorded yet.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                      {m.payments.map((p) => (
                        <li
                          key={p.id}
                          className="flex items-center justify-between px-3.5 py-2 text-xs"
                        >
                          <span className="font-medium text-slate-900">
                            {p.projectTitle}
                          </span>
                          <span className="font-mono tabular-nums text-slate-700">
                            {formatMoney(p.paidAmount)} /{' '}
                            {formatMoney(p.contractAmount)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="flex justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onOpenSmsForCustomer(viewingCustomer);
                      setViewingCustomer(null);
                    }}
                    className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
                  >
                    <MessageSquare className="h-4 w-4" />
                    <span>Compose SMS</span>
                  </button>
                </div>
              </div>
            );
          })()}
      </Modal>

      {/* Quick Add Project Modal for Viewing Customer */}
      <Modal
        open={Boolean(projectModalCustomer)}
        onClose={() => setProjectModalCustomer(null)}
        title={`Add Project for ${projectModalCustomer?.name || ''}`}
        subtitle="Create an additional project under this customer account."
      >
        <form onSubmit={handleSaveProjectForCustomer} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="cust-proj-name"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Project Name *
              </label>
              <input
                id="cust-proj-name"
                type="text"
                required
                value={projectForm.name}
                onChange={(e) =>
                  setProjectForm({ ...projectForm, name: e.target.value })
                }
                placeholder="e.g. Mobile App Build"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="cust-proj-status"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Status
              </label>
              <select
                id="cust-proj-status"
                value={projectForm.status}
                onChange={(e) =>
                  setProjectForm({
                    ...projectForm,
                    status: e.target.value as ProjectStatus,
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                {PROJECT_STATUS_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label
                htmlFor="cust-proj-budget"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Budget (ETB)
              </label>
              <input
                id="cust-proj-budget"
                type="number"
                min="0"
                step="0.01"
                value={projectForm.budget}
                onChange={(e) =>
                  setProjectForm({ ...projectForm, budget: e.target.value })
                }
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="cust-proj-start"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Start Date
              </label>
              <input
                id="cust-proj-start"
                type="date"
                value={projectForm.startDate}
                onChange={(e) =>
                  setProjectForm({ ...projectForm, startDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
            <div>
              <label
                htmlFor="cust-proj-deadline"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Deadline
              </label>
              <input
                id="cust-proj-deadline"
                type="date"
                value={projectForm.deadlineDate}
                onChange={(e) =>
                  setProjectForm({
                    ...projectForm,
                    deadlineDate: e.target.value,
                  })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="cust-proj-desc"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Description
            </label>
            <textarea
              id="cust-proj-desc"
              rows={2}
              value={projectForm.description}
              onChange={(e) =>
                setProjectForm({ ...projectForm, description: e.target.value })
              }
              placeholder="Deliverables or scope summary..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none"
            />
          </div>

          {projectError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
            >
              {projectError}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setProjectModalCustomer(null)}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingProject}
              className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {savingProject ? 'Creating...' : 'Create Project'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
