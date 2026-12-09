import React, { useMemo, useState } from 'react';
import {
  Globe,
  MessageSquare,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
} from 'lucide-react';
import type { AgencySnapshot, DomainRecord } from '../types';
import {
  createDomain,
  deleteDomain,
  renewDomain,
  updateDomain,
} from '../api/client';
import {
  calculateDomainDaysRemaining,
  countDomainsNeedingAttention,
  formatMoney,
  getCustomerProjects,
  getDomainExpiryStatus,
  getDomainStatusLabel,
  validateDomainInput,
} from '../utils/nexgridLogic';
import { Modal } from './Modal';

interface DomainsViewProps {
  snapshot: AgencySnapshot;
  onSnapshotChange: (next: AgencySnapshot) => void;
  onQuickSmsFromDomain: (domain: DomainRecord) => void;
}

export function DomainsView({
  snapshot,
  onSnapshotChange,
  onQuickSmsFromDomain,
}: DomainsViewProps) {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<
    'all' | 'attention' | 'expired' | 'healthy'
  >('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingDomain, setEditingDomain] = useState<DomainRecord | null>(null);
  const [renewTarget, setRenewTarget] = useState<DomainRecord | null>(null);
  const [recordAsCogs, setRecordAsCogs] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    customerId: snapshot.customers[0]?.id ?? 0,
    projectId: null as number | null,
    domainName: '',
    registrar: 'Namecheap',
    registrationDate: new Date().toISOString().slice(0, 10),
    expiryDate: '',
    renewalFee: '24',
    autoRenew: false,
    notes: '',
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

  const alerts = useMemo(
    () => countDomainsNeedingAttention(snapshot.domains),
    [snapshot.domains]
  );

  const totalRenewalAnnual = useMemo(
    () => snapshot.domains.reduce((sum, d) => sum + (d.renewalFee || 0), 0),
    [snapshot.domains]
  );

  const filteredDomains = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.domains.filter((d) => {
      const days = calculateDomainDaysRemaining(d.expiryDate);
      const status = getDomainExpiryStatus(days);

      if (filter === 'attention' && days > 30) return false;
      if (filter === 'expired' && status !== 'expired') return false;
      if (filter === 'healthy' && status !== 'healthy') return false;

      if (!q) return true;
      return (
        d.domainName.toLowerCase().includes(q) ||
        (d.customerName || '').toLowerCase().includes(q) ||
        d.registrar.toLowerCase().includes(q)
      );
    });
  }, [snapshot.domains, search, filter]);

  function openAddModal() {
    setEditingDomain(null);
    const defaultCustomerId = snapshot.customers[0]?.id ?? 0;
    const firstProj = getCustomerProjects(defaultCustomerId, snapshot.projects)[0];
    const oneYearOut = new Date();
    oneYearOut.setUTCFullYear(oneYearOut.getUTCFullYear() + 1);
    setForm({
      customerId: defaultCustomerId,
      projectId: firstProj?.id ?? null,
      domainName: '',
      registrar: 'Namecheap',
      registrationDate: new Date().toISOString().slice(0, 10),
      expiryDate: oneYearOut.toISOString().slice(0, 10),
      renewalFee: '24',
      autoRenew: false,
      notes: '',
    });
    setFormError(null);
    setModalOpen(true);
  }

  function openEditModal(d: DomainRecord) {
    setEditingDomain(d);
    setForm({
      customerId: d.customerId,
      projectId: d.projectId ?? null,
      domainName: d.domainName,
      registrar: d.registrar,
      registrationDate: d.registrationDate || '',
      expiryDate: d.expiryDate,
      renewalFee: String(d.renewalFee),
      autoRenew: d.autoRenew,
      notes: d.notes || '',
    });
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      customerId: Number(form.customerId),
      projectId: form.projectId,
      domainName: form.domainName,
      registrar: form.registrar,
      registrationDate: form.registrationDate,
      expiryDate: form.expiryDate,
      renewalFee: Number(form.renewalFee || 0),
      autoRenew: form.autoRenew,
      notes: form.notes,
    };

    const err = validateDomainInput(payload);
    if (err) {
      setFormError(err);
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      const next = editingDomain
        ? await updateDomain(editingDomain.id, payload)
        : await createDomain(payload);
      onSnapshotChange(next);
      setModalOpen(false);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to save domain.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmRenew() {
    if (!renewTarget) return;
    setSaving(true);
    try {
      const next = await renewDomain(renewTarget.id, recordAsCogs);
      onSnapshotChange(next);
      setRenewTarget(null);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to renew domain.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(d: DomainRecord) {
    try {
      const next = await deleteDomain(d.id);
      onSnapshotChange(next);
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Unable to delete domain.'
      );
    }
  }

  return (
    <div className="space-y-5">
      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Tracked Domains</p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
            {snapshot.domains.length}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Critical / Expired (≤7d)
          </p>
          <p className="mt-1.5 text-xl font-bold text-red-700 font-mono tabular-nums">
            {alerts.criticalOrExpired}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Expiring Soon (≤30d)
          </p>
          <p className="mt-1.5 text-xl font-bold text-amber-700 font-mono tabular-nums">
            {alerts.expiringWithin30Days}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">
            Annual Renewal Budget
          </p>
          <p className="mt-1.5 text-xl font-bold text-slate-900 font-mono tabular-nums">
            {formatMoney(totalRenewalAnnual)}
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
              placeholder="Search domain, client, registrar..."
              aria-label="Search domains"
              className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <div
            className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1"
            role="group"
            aria-label="Filter domains by expiry status"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'attention', label: 'Expiring ≤30d' },
                { id: 'expired', label: 'Expired' },
                { id: 'healthy', label: 'Healthy' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  filter === tab.id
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
          onClick={openAddModal}
          disabled={snapshot.customers.length === 0}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="h-4 w-4" />
          <span>Add Domain</span>
        </button>
      </div>

      {/* Domains Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        {filteredDomains.length === 0 ? (
          <div className="p-10 text-center">
            <Globe className="mx-auto h-8 w-8 text-slate-300" />
            <h3 className="mt-2 text-sm font-semibold text-slate-900">
              No domains match this filter
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Add client domains to monitor expiry countdowns and trigger
              timely SMS renewal notices.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr>
                  <th className="px-5 py-3">Domain Name</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Registrar</th>
                  <th className="px-4 py-3">Expiry Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Renewal Fee</th>
                  <th className="px-4 py-3">Auto-Renew</th>
                  <th className="px-5 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredDomains.map((d) => {
                  const days = calculateDomainDaysRemaining(d.expiryDate);
                  const state = getDomainExpiryStatus(days);
                  const statusClass =
                    state === 'expired' || state === 'critical'
                      ? 'text-red-700 font-semibold'
                      : state === 'expiring_soon'
                        ? 'text-amber-700 font-semibold'
                        : 'text-emerald-700 font-medium';

                  return (
                    <tr
                      key={d.id}
                      className="hover:bg-slate-50/80 transition-colors"
                    >
                      <td className="px-5 py-3.5">
                        <div className="font-mono text-xs font-semibold text-slate-900">
                          {d.domainName}
                        </div>
                        {d.notes && (
                          <div className="text-xs text-slate-500 truncate max-w-[220px]">
                            {d.notes}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-700">
                        <div>{d.customerName}</div>
                        <div className="font-mono text-slate-400">
                          {d.customerPhone}
                        </div>
                        {d.projectId && projectMap.get(d.projectId) && (
                          <div className="text-blue-700 font-medium">
                            {projectMap.get(d.projectId)}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600">
                        {d.registrar}
                      </td>
                      <td className="px-4 py-3.5 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {d.expiryDate}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-xs whitespace-nowrap tabular-nums ${statusClass}`}
                      >
                        {getDomainStatusLabel(days)}
                      </td>
                      <td className="px-4 py-3.5 text-right font-mono text-xs text-slate-800 tabular-nums whitespace-nowrap">
                        {formatMoney(d.renewalFee)}
                      </td>
                      <td className="px-4 py-3.5 text-xs text-slate-600 whitespace-nowrap">
                        {d.autoRenew ? 'Enabled' : 'Manual'}
                      </td>
                      <td className="px-5 py-3.5 text-right">
                        <div className="inline-flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setRenewTarget(d);
                              setRecordAsCogs(true);
                            }}
                            aria-label={`Renew ${d.domainName} by 1 year`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-emerald-700 whitespace-nowrap shrink-0"
                          >
                            <RefreshCw className="h-3.5 w-3.5" />
                            <span>Renew +1y</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => onQuickSmsFromDomain(d)}
                            aria-label={`Send expiry reminder SMS for ${d.domainName}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-blue-700 whitespace-nowrap shrink-0"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span>Expiry SMS</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(d)}
                            aria-label={`Edit ${d.domainName}`}
                            className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(d)}
                            aria-label={`Delete ${d.domainName}`}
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

      {/* Add/Edit Domain Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingDomain ? 'Edit Domain Record' : 'Add Tracked Domain'}
        subtitle="Monitor domain expiration dates, registrars, and client renewal fees."
      >
        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="dom-customer"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Customer *
              </label>
              <select
                id="dom-customer"
                value={form.customerId}
                onChange={(e) => {
                  const nextCustomerId = Number(e.target.value);
                  const nextProjects = getCustomerProjects(
                    nextCustomerId,
                    snapshot.projects
                  );
                  setForm({
                    ...form,
                    customerId: nextCustomerId,
                    projectId: nextProjects[0]?.id ?? null,
                  });
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                {snapshot.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="dom-name"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Domain Name *
              </label>
              <input
                id="dom-name"
                type="text"
                required
                value={form.domainName}
                onChange={(e) =>
                  setForm({ ...form, domainName: e.target.value })
                }
                placeholder="clientbrand.com"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          {customerProjects.length > 0 && (
            <div>
              <label
                htmlFor="dom-project"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Linked Customer Project (Optional)
              </label>
              <select
                id="dom-project"
                value={form.projectId ?? ''}
                onChange={(e) =>
                  setForm({
                    ...form,
                    projectId: e.target.value ? Number(e.target.value) : null,
                  })
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              >
                <option value="">-- Customer-wide / No specific project --</option>
                {customerProjects.map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.name} ({pr.status.replace('_', ' ')})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="dom-registrar"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Registrar
              </label>
              <input
                id="dom-registrar"
                type="text"
                value={form.registrar}
                onChange={(e) => setForm({ ...form, registrar: e.target.value })}
                placeholder="Namecheap, Cloudflare, Porkbun..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="dom-fee"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Annual Renewal Fee (ETB)
              </label>
              <input
                id="dom-fee"
                type="number"
                step="0.01"
                min="0"
                value={form.renewalFee}
                onChange={(e) =>
                  setForm({ ...form, renewalFee: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="dom-reg-date"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Registration Date
              </label>
              <input
                id="dom-reg-date"
                type="date"
                value={form.registrationDate}
                onChange={(e) =>
                  setForm({ ...form, registrationDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="dom-expiry"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Expiry Date *
              </label>
              <input
                id="dom-expiry"
                type="date"
                required
                value={form.expiryDate}
                onChange={(e) =>
                  setForm({ ...form, expiryDate: e.target.value })
                }
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={form.autoRenew}
              onChange={(e) =>
                setForm({ ...form, autoRenew: e.target.checked })
              }
              className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
            />
            <span>Auto-renew enabled on registrar account</span>
          </label>

          <div>
            <label
              htmlFor="dom-notes"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Notes
            </label>
            <textarea
              id="dom-notes"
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
                : editingDomain
                  ? 'Save Changes'
                  : 'Save Domain'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Renew Confirmation Modal */}
      <Modal
        open={Boolean(renewTarget)}
        onClose={() => setRenewTarget(null)}
        title="Renew Domain (+1 Year)"
        subtitle={renewTarget ? `${renewTarget.domainName} · ${renewTarget.registrar}` : ''}
      >
        {renewTarget && (
          <div className="space-y-4">
            <p className="text-sm text-slate-700">
              Advance the expiry date from{' '}
              <span className="font-mono font-semibold text-slate-900">
                {renewTarget.expiryDate}
              </span>{' '}
              by 1 full year.
            </p>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={recordAsCogs}
                onChange={(e) => setRecordAsCogs(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-700"
              />
              <span>
                Log {formatMoney(renewTarget.renewalFee)} renewal fee under Costs
                (CoGS)
              </span>
            </label>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setRenewTarget(null)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={handleConfirmRenew}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
              >
                {saving ? 'Renewing...' : 'Confirm +1 Year Renewal'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
