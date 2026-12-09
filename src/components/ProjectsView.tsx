import React, { useMemo, useState } from 'react';
import {
  Eye,
  FolderKanban,
  MessageSquare,
  Pencil,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  AgencySnapshot,
  Customer,
  Project,
  ProjectStatus,
} from '../types';
import {
  createProject,
  deleteProject,
  updateProject,
} from '../api/client';
import {
  buildCustomerProjectPortfolio,
  formatMoney,
  getProjectStatusLabel,
  PROJECT_STATUS_OPTIONS,
  validateProjectInput,
} from '../utils/nexgridLogic';
import { Modal } from './Modal';

interface ProjectsViewProps {
  snapshot: AgencySnapshot;
  onSnapshotChange: (next: AgencySnapshot) => void;
  onOpenSmsForProject: (project: Project) => void;
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

function statusClassName(status: ProjectStatus | 'legacy'): string {
  switch (status) {
    case 'completed':
      return 'text-emerald-700 font-semibold';
    case 'active':
      return 'text-blue-700 font-semibold';
    case 'planning':
      return 'text-slate-700 font-semibold';
    case 'on_hold':
      return 'text-amber-700 font-semibold';
    case 'cancelled':
      return 'text-red-700 font-medium';
    default:
      return 'text-slate-500 font-medium';
  }
}

export function ProjectsView({
  snapshot,
  onSnapshotChange,
  onOpenSmsForProject,
}: ProjectsViewProps) {
  const [search, setSearch] = useState('');
  const [customerFilter, setCustomerFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ProjectStatus>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingProject, setEditingProject] = useState<Project | null>(null);
  const [viewingProject, setViewingProject] = useState<Project | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [form, setForm] = useState({
    customerId: snapshot.customers[0]?.id ?? 0,
    name: '',
    status: 'active' as ProjectStatus,
    budget: '',
    startDate: todayIso(),
    deadlineDate: '',
    description: '',
  });

  const customerMap = useMemo(() => {
    const map = new Map<number, Customer>();
    for (const c of snapshot.customers) {
      map.set(c.id, c);
    }
    return map;
  }, [snapshot.customers]);

  const portfolioByProjectId = useMemo(() => {
    const map = new Map<
      number,
      ReturnType<typeof buildCustomerProjectPortfolio>[number]
    >();
    const seenCustomers = new Set<number>();
    for (const pr of snapshot.projects) {
      if (seenCustomers.has(pr.customerId)) continue;
      seenCustomers.add(pr.customerId);
      const list = buildCustomerProjectPortfolio(pr.customerId, snapshot);
      for (const item of list) {
        if (item.projectId !== null) {
          map.set(item.projectId, item);
        }
      }
    }
    return map;
  }, [snapshot]);

  const legacyUnlinkedItems = useMemo(() => {
    const list: Array<
      ReturnType<typeof buildCustomerProjectPortfolio>[number] & {
        customerName: string;
      }
    > = [];
    for (const c of snapshot.customers) {
      const items = buildCustomerProjectPortfolio(c.id, snapshot);
      for (const item of items) {
        if (item.isLegacyDerived) {
          list.push({ ...item, customerName: c.name });
        }
      }
    }
    return list;
  }, [snapshot]);

  const metrics = useMemo(() => {
    let activeOrPlanning = 0;
    let totalBudget = 0;
    let totalCollected = 0;
    let totalOutstanding = 0;
    const customerCounts = new Map<number, number>();

    for (const pr of snapshot.projects) {
      if (pr.status === 'active' || pr.status === 'planning') {
        activeOrPlanning += 1;
      }
      totalBudget += Math.max(0, Number(pr.budget) || 0);
      customerCounts.set(
        pr.customerId,
        (customerCounts.get(pr.customerId) ?? 0) + 1
      );
      const stats = portfolioByProjectId.get(pr.id);
      if (stats) {
        totalCollected += stats.paidAmount;
        totalOutstanding += stats.outstandingAmount;
      }
    }

    const multiProjectClients = Array.from(customerCounts.values()).filter(
      (count) => count > 1
    ).length;

    return {
      totalProjects: snapshot.projects.length,
      activeOrPlanning,
      totalBudget,
      totalCollected,
      totalOutstanding,
      multiProjectClients,
    };
  }, [snapshot.projects, portfolioByProjectId]);

  const filteredProjects = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.projects.filter((pr) => {
      if (
        customerFilter !== 'all' &&
        pr.customerId !== Number(customerFilter)
      ) {
        return false;
      }
      if (statusFilter !== 'all' && pr.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      const cust = customerMap.get(pr.customerId);
      return (
        pr.name.toLowerCase().includes(q) ||
        pr.description.toLowerCase().includes(q) ||
        (pr.customerName || cust?.name || '').toLowerCase().includes(q) ||
        (cust?.company || '').toLowerCase().includes(q)
      );
    });
  }, [snapshot.projects, customerFilter, statusFilter, search, customerMap]);

  function openAddModal(prefillCustomerId?: number, prefillTitle?: string, prefillBudget?: number) {
    setEditingProject(null);
    const defaultCustomerId =
      prefillCustomerId ??
      (customerFilter !== 'all'
        ? Number(customerFilter)
        : snapshot.customers[0]?.id ?? 0);
    setForm({
      customerId: defaultCustomerId,
      name: prefillTitle || '',
      status: 'active',
      budget:
        typeof prefillBudget === 'number' && prefillBudget > 0
          ? String(prefillBudget)
          : '',
      startDate: todayIso(),
      deadlineDate: '',
      description: '',
    });
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(pr: Project) {
    setEditingProject(pr);
    setForm({
      customerId: pr.customerId,
      name: pr.name,
      status: pr.status,
      budget: pr.budget ? String(pr.budget) : '0',
      startDate: pr.startDate || '',
      deadlineDate: pr.deadlineDate || '',
      description: pr.description || '',
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      customerId: Number(form.customerId),
      name: form.name.trim(),
      status: form.status,
      budget: Number(form.budget || 0),
      startDate: form.startDate,
      deadlineDate: form.deadlineDate,
      description: form.description.trim(),
    };

    const err = validateProjectInput(payload);
    if (err) {
      setFormError(err);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const next = editingProject
        ? await updateProject(editingProject.id, payload)
        : await createProject(payload);
      onSnapshotChange(next);
      if (viewingProject && editingProject && viewingProject.id === editingProject.id) {
        const refreshed = next.projects.find((p) => p.id === editingProject.id) || null;
        setViewingProject(refreshed);
      }
      setModalOpen(false);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to save project.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    setFormError(null);
    try {
      const next = await deleteProject(deleteTarget.id);
      onSnapshotChange(next);
      if (viewingProject?.id === deleteTarget.id) {
        setViewingProject(null);
      }
      setDeleteTarget(null);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to delete project.'
      );
    } finally {
      setDeleting(false);
    }
  }

  const viewingDetails = useMemo(() => {
    if (!viewingProject) return null;
    const customer = customerMap.get(viewingProject.customerId);
    const normName = viewingProject.name.trim().toLowerCase();
    const payments = snapshot.payments.filter(
      (p) =>
        p.customerId === viewingProject.customerId &&
        (p.projectId === viewingProject.id ||
          ((p.projectId === undefined || p.projectId === null) &&
            p.projectTitle.trim().toLowerCase() === normName))
    );
    const documents = snapshot.documents.filter(
      (d) =>
        d.customerId === viewingProject.customerId &&
        (d.projectId === viewingProject.id ||
          ((d.projectId === undefined || d.projectId === null) &&
            d.title.trim().toLowerCase() === normName))
    );
    const domains = snapshot.domains.filter(
      (d) => d.projectId === viewingProject.id
    );
    const expenses = snapshot.expenses.filter(
      (e) =>
        e.projectId === viewingProject.id ||
        ((e.projectId === undefined || e.projectId === null) &&
          e.projectRef.trim().toLowerCase() === normName)
    );
    return { customer, payments, documents, domains, expenses };
  }, [viewingProject, snapshot, customerMap]);

  return (
    <div className="space-y-5">
      {/* 4-Column Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Projects</p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
            {metrics.totalProjects}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {metrics.multiProjectClients} multi-project client(s)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Active &amp; Planning
          </p>
          <p className="mt-1.5 text-xl font-bold text-blue-700 font-mono tabular-nums">
            {metrics.activeOrPlanning}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            In delivery or scoping
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Total Project Budgets
          </p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
            {formatMoney(metrics.totalBudget)}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Planned scope across portfolio
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Collected / Balance Due
          </p>
          <p className="mt-1.5 text-xl font-bold text-emerald-700 font-mono tabular-nums">
            {formatMoney(metrics.totalCollected)}
          </p>
          <p className="mt-1 text-xs text-amber-700 font-mono tabular-nums">
            {formatMoney(metrics.totalOutstanding)} open balance
          </p>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search project or customer..."
              aria-label="Search projects"
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <select
            aria-label="Filter projects by customer"
            value={customerFilter}
            onChange={(e) => setCustomerFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
          >
            <option value="all">All Customers</option>
            {snapshot.customers.map((c) => {
              const count = snapshot.projects.filter(
                (p) => p.customerId === c.id
              ).length;
              return (
                <option key={c.id} value={c.id}>
                  {c.name} ({count})
                </option>
              );
            })}
          </select>

          <div
            className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
            role="group"
            aria-label="Filter projects by status"
          >
            <button
              type="button"
              onClick={() => setStatusFilter('all')}
              className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                statusFilter === 'all'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All
            </button>
            {PROJECT_STATUS_OPTIONS.map((opt) => (
              <button
                key={opt.value}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === opt.value
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={() => openAddModal()}
          disabled={snapshot.customers.length === 0}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Add Project</span>
        </button>
      </div>

      {/* Legacy unlinked records helper (if any unlinked titles exist) */}
      {legacyUnlinkedItems.length > 0 && (
        <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-semibold text-blue-900">
                Unlinked Billing Projects Detected ({legacyUnlinkedItems.length})
              </h3>
              <p className="text-xs text-blue-800/80">
                These project names appear in existing payments or quotes/invoices
                without a dedicated Project record yet.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {legacyUnlinkedItems.slice(0, 6).map((item) => (
              <button
                key={item.key}
                type="button"
                onClick={() =>
                  openAddModal(
                    item.customerId,
                    item.name,
                    item.contractedAmount || item.budget
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-3 py-1.5 text-xs font-medium text-blue-900 hover:bg-blue-50"
              >
                <Plus className="h-3.5 w-3.5 text-blue-700" />
                <span>
                  Create &ldquo;{item.name}&rdquo; ({item.customerName})
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Projects Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {filteredProjects.length === 0 ? (
          <div className="p-10 text-center">
            <FolderKanban className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-2 text-sm font-semibold text-slate-900">
              {snapshot.customers.length === 0
                ? 'Add a customer first before creating projects'
                : 'No projects match this filter'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Assign multiple websites, apps, or retainers to any customer and
              link their payments, quotes, invoices, domains, and CoGS.
            </p>
            {snapshot.customers.length > 0 && (
              <button
                type="button"
                onClick={() => openAddModal()}
                className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Project</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Project</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Timeline</th>
                  <th className="px-4 py-3 text-right">Budget</th>
                  <th className="px-4 py-3 text-right">Paid / Balance</th>
                  <th className="px-4 py-3 text-right">Linked</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredProjects.map((pr) => {
                  const cust = customerMap.get(pr.customerId);
                  const stats = portfolioByProjectId.get(pr.id);
                  const customerTotalProjects = snapshot.projects.filter(
                    (p) => p.customerId === pr.customerId
                  ).length;
                  const docsCount =
                    (stats?.quoteCount ?? 0) + (stats?.invoiceCount ?? 0);

                  return (
                    <tr
                      key={pr.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="px-5 py-3.5 max-w-[260px]">
                        <div className="font-semibold text-slate-900">
                          {pr.name}
                        </div>
                        {pr.description && (
                          <div className="text-xs text-slate-500 line-clamp-1">
                            {pr.description}
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3.5">
                        <div className="text-xs font-medium text-slate-900">
                          {pr.customerName || cust?.name || 'Unknown'}
                        </div>
                        <div className="text-xs text-slate-500">
                          {cust?.company || cust?.phone || '—'}
                          {customerTotalProjects > 1 && (
                            <span className="text-blue-700 font-medium">
                              {' '}
                              · {customerTotalProjects} projects
                            </span>
                          )}
                        </div>
                      </td>

                      <td
                        className={`px-4 py-3.5 text-xs whitespace-nowrap ${statusClassName(pr.status)}`}
                      >
                        {getProjectStatusLabel(pr.status)}
                      </td>

                      <td className="px-4 py-3.5 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <div>{pr.startDate || '—'}</div>
                        <div className="text-slate-400">
                          Due: {pr.deadlineDate || '—'}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {formatMoney(pr.budget)}
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900">
                          {formatMoney(stats?.paidAmount ?? 0)}
                        </div>
                        <div
                          className={
                            (stats?.outstandingAmount ?? 0) > 0
                              ? 'text-amber-700'
                              : 'text-slate-400'
                          }
                        >
                          Due {formatMoney(stats?.outstandingAmount ?? 0)}
                        </div>
                      </td>

                      <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                        <div>
                          {stats?.paymentCount ?? 0} pay · {docsCount} doc
                        </div>
                        <div className="text-slate-400">
                          {stats?.domainCount ?? 0} domain
                        </div>
                      </td>

                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewingProject(pr)}
                            aria-label={`View details for ${pr.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenSmsForProject(pr)}
                            aria-label={`Send SMS update for ${pr.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-blue-700"
                          >
                            <MessageSquare className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(pr)}
                            aria-label={`Edit ${pr.name}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteTarget(pr)}
                            aria-label={`Delete ${pr.name}`}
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

      {/* Add / Edit Project Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingProject ? 'Edit Project' : 'Add Customer Project'}
        subtitle="A single customer can hold multiple independent projects, payments, quotes, and domains."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="proj-customer"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Customer *
              </label>
              <select
                id="proj-customer"
                required
                value={form.customerId}
                onChange={(e) =>
                  setForm({ ...form, customerId: Number(e.target.value) })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                {snapshot.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.company ? `(${c.company})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="proj-status"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Project Status
              </label>
              <select
                id="proj-status"
                value={form.status}
                onChange={(e) =>
                  setForm({ ...form, status: e.target.value as ProjectStatus })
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

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="proj-name"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Project Name *
              </label>
              <input
                id="proj-name"
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Phase 2 Mobile App"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="proj-budget"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Estimated Budget (ETB)
              </label>
              <input
                id="proj-budget"
                type="number"
                min="0"
                step="0.01"
                value={form.budget}
                onChange={(e) => setForm({ ...form, budget: e.target.value })}
                placeholder="0.00"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="proj-start"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Start Date
              </label>
              <input
                id="proj-start"
                type="date"
                value={form.startDate}
                onChange={(e) =>
                  setForm({ ...form, startDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="proj-deadline"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Target Deadline
              </label>
              <input
                id="proj-deadline"
                type="date"
                value={form.deadlineDate}
                onChange={(e) =>
                  setForm({ ...form, deadlineDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="proj-desc"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Scope &amp; Deliverables
            </label>
            <textarea
              id="proj-desc"
              rows={3}
              value={form.description}
              onChange={(e) =>
                setForm({ ...form, description: e.target.value })
              }
              placeholder="Summary of deliverables, milestones, or tech stack..."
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
                : editingProject
                  ? 'Save Changes'
                  : 'Create Project'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Project Detail Modal */}
      <Modal
        open={Boolean(viewingProject)}
        onClose={() => setViewingProject(null)}
        title={viewingProject?.name || ''}
        subtitle={
          viewingProject
            ? `${viewingProject.customerName || viewingDetails?.customer?.name || 'Customer'} · ${getProjectStatusLabel(viewingProject.status)}`
            : ''
        }
        maxWidthClass="max-w-2xl"
      >
        {viewingProject && viewingDetails && (
          <div className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 border-b border-slate-200 pb-4 text-sm">
              <div>
                <p className="text-xs text-slate-500">Budget</p>
                <p className="font-mono font-semibold text-slate-900">
                  {formatMoney(viewingProject.budget)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Start Date</p>
                <p className="font-mono text-slate-900">
                  {viewingProject.startDate || '—'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Target Deadline</p>
                <p className="font-mono text-slate-900">
                  {viewingProject.deadlineDate || '—'}
                </p>
              </div>
              {viewingProject.description && (
                <div className="sm:col-span-3">
                  <p className="text-xs text-slate-500">Scope Summary</p>
                  <p className="text-slate-700 mt-0.5">
                    {viewingProject.description}
                  </p>
                </div>
              )}
            </div>

            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-2">
                Linked Payments ({viewingDetails.payments.length})
              </h3>
              {viewingDetails.payments.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No payments linked to this project yet.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {viewingDetails.payments.map((p) => (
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

            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-2">
                Quotes &amp; Invoices ({viewingDetails.documents.length})
              </h3>
              {viewingDetails.documents.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No quotes or invoices linked to this project yet.
                </p>
              ) : (
                <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {viewingDetails.documents.map((d) => (
                    <li
                      key={d.id}
                      className="flex items-center justify-between px-3.5 py-2 text-xs"
                    >
                      <span>
                        <span className="font-mono font-semibold text-slate-900">
                          {d.docNumber}
                        </span>{' '}
                        <span className="text-slate-600">· {d.title}</span>
                      </span>
                      <span className="font-mono tabular-nums text-slate-700">
                        {formatMoney(d.totalAmount)} ({d.status.toUpperCase()})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-2">
                  Linked Domains ({viewingDetails.domains.length})
                </h3>
                {viewingDetails.domains.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No domains linked to this project.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {viewingDetails.domains.map((dom) => (
                      <li
                        key={dom.id}
                        className="flex items-center justify-between px-3.5 py-2 text-xs"
                      >
                        <span className="font-mono font-medium text-slate-900">
                          {dom.domainName}
                        </span>
                        <span className="font-mono text-slate-500">
                          {dom.expiryDate}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-2">
                  Direct Expenses ({viewingDetails.expenses.length})
                </h3>
                {viewingDetails.expenses.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    No expenses logged for this project.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                    {viewingDetails.expenses.map((exp) => (
                      <li
                        key={exp.id}
                        className="flex items-center justify-between px-3.5 py-2 text-xs"
                      >
                        <span className="text-slate-900 truncate mr-2">
                          {exp.title}
                        </span>
                        <span className="font-mono text-slate-700 whitespace-nowrap">
                          {formatMoney(exp.amount)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => {
                  const target = viewingProject;
                  setViewingProject(null);
                  openEditModal(target);
                }}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Edit Project
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = viewingProject;
                  setViewingProject(null);
                  onOpenSmsForProject(target);
                }}
                className="inline-flex items-center gap-2 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Send Project SMS</span>
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Project Confirmation */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Project"
        subtitle={deleteTarget?.name}
      >
        <p className="text-sm text-slate-600">
          Delete project{' '}
          <strong className="text-slate-900">{deleteTarget?.name}</strong>?
          Existing payments, quotes, invoices, and domains will remain intact
          with their project link cleared.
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
            disabled={deleting}
            onClick={handleConfirmDelete}
            className="rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
          >
            {deleting ? 'Deleting...' : 'Delete Project'}
          </button>
        </div>
      </Modal>
    </div>
  );
}
