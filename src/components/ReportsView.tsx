import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  Download,
  FileSpreadsheet,
  Globe,
  MessageSquare,
  Printer,
  Search,
  Users,
} from 'lucide-react';
import type {
  AgencySnapshot,
  AppUser,
  DomainRecord,
  Payment,
} from '../types';
import type { AdminTab } from './OverviewView';
import {
  calculateDomainDaysRemaining,
  formatMoney,
  getDomainExpiryStatus,
  getDomainStatusLabel,
} from '../utils/nexgridLogic';
import {
  buildClientRevenueReport,
  buildDomainPortfolioReport,
  buildFinancialReport,
  buildOperationsReport,
  buildReceivablesAgingReport,
  buildReportCsv,
  filterSnapshotByPeriod,
  resolveReportDateRange,
  type ReportPeriodPreset,
  type ReportTabId,
} from '../utils/reportsLogic';

interface ReportsViewProps {
  snapshot: AgencySnapshot;
  currentUser: AppUser;
  onNavigate: (tab: AdminTab) => void;
  onQuickSmsFromDomain: (domain: DomainRecord) => void;
  onQuickSmsFromPayment: (
    payment: Payment,
    category: 'payment_reminder' | 'payment_confirmation'
  ) => void;
}

const REPORT_TABS: Array<{
  id: ReportTabId;
  label: string;
  subtitle: string;
}> = [
  {
    id: 'financial',
    label: 'Financial P&L',
    subtitle: 'Revenue, direct CoGS, net profit, owner drawings & monthly cash flow',
  },
  {
    id: 'receivables',
    label: 'Receivables Aging',
    subtitle: 'Open client balances grouped by overdue aging buckets',
  },
  {
    id: 'clients',
    label: 'Client Revenue',
    subtitle: 'Per-client contracted value, collections, balances & revenue share',
  },
  {
    id: 'domains',
    label: 'Domain Renewals',
    subtitle: 'Upcoming renewal liability, registrar mix & expiry urgency',
  },
  {
    id: 'operations',
    label: 'Pipeline & SMS',
    subtitle: 'Quote conversion rate, invoice tax & settlement, and SMS delivery metrics',
  },
];

const PERIOD_PRESETS: Array<{ id: ReportPeriodPreset; label: string }> = [
  { id: 'all', label: 'All Time' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_30_days', label: 'Last 30 Days' },
  { id: 'this_quarter', label: 'This Quarter' },
  { id: 'ytd', label: 'Year to Date' },
  { id: 'custom', label: 'Custom' },
];

export function ReportsView({
  snapshot,
  currentUser,
  onNavigate,
  onQuickSmsFromDomain,
  onQuickSmsFromPayment,
}: ReportsViewProps) {
  const [activeReport, setActiveReport] = useState<ReportTabId>('financial');
  const [periodPreset, setPeriodPreset] = useState<ReportPeriodPreset>('all');
  const [customStart, setCustomStart] = useState(() => {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      .toISOString()
      .slice(0, 10);
  });
  const [customEnd, setCustomEnd] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [clientSearch, setClientSearch] = useState('');
  const [exportMessage, setExportMessage] = useState<string | null>(null);

  const bounds = useMemo(
    () => resolveReportDateRange(periodPreset, customStart, customEnd),
    [periodPreset, customStart, customEnd]
  );

  const filtered = useMemo(
    () => filterSnapshotByPeriod(snapshot, bounds),
    [snapshot, bounds]
  );

  const financialReport = useMemo(
    () => buildFinancialReport(filtered.payments, filtered.expenses),
    [filtered.payments, filtered.expenses]
  );

  const receivablesReport = useMemo(
    () => buildReceivablesAgingReport(snapshot.payments, snapshot.documents),
    [snapshot.payments, snapshot.documents]
  );

  const clientReport = useMemo(
    () =>
      buildClientRevenueReport(
        snapshot.customers,
        filtered.payments,
        snapshot.domains,
        filtered.documents,
        snapshot.projects
      ),
    [
      snapshot.customers,
      filtered.payments,
      snapshot.domains,
      filtered.documents,
      snapshot.projects,
    ]
  );

  const filteredClientRows = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return clientReport.rows;
    return clientReport.rows.filter(
      (r) =>
        r.customer.name.toLowerCase().includes(q) ||
        r.customer.company.toLowerCase().includes(q) ||
        r.customer.phone.toLowerCase().includes(q)
    );
  }, [clientReport.rows, clientSearch]);

  const domainReport = useMemo(
    () => buildDomainPortfolioReport(snapshot.domains),
    [snapshot.domains]
  );

  const operationsReport = useMemo(
    () => buildOperationsReport(filtered.documents, filtered.smsLogs),
    [filtered.documents, filtered.smsLogs]
  );

  const activeTabMeta =
    REPORT_TABS.find((t) => t.id === activeReport) ?? REPORT_TABS[0];
  const isPointInTimeReport =
    activeReport === 'receivables' || activeReport === 'domains';

  function handleExportCsv() {
    const { filename, csvContent } = buildReportCsv(
      activeReport,
      snapshot,
      bounds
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

  function handlePrintReport() {
    setExportMessage(null);
    window.print();
  }

  const maxMonthlyBar = useMemo(() => {
    let peak = 1;
    for (const row of financialReport.monthlyRows) {
      peak = Math.max(peak, row.revenue, row.cogs + row.drawings);
    }
    return peak;
  }, [financialReport.monthlyRows]);

  const generatedStamp = useMemo(
    () => new Date().toISOString().slice(0, 16).replace('T', ' '),
    []
  );

  return (
    <div className="space-y-6">
      {/* Control Toolbar (hidden when printing) */}
      <div className="no-print space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div
            className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1"
            role="tablist"
            aria-label="Business report views"
          >
            {REPORT_TABS.map((tab) => {
              const selected = activeReport === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => {
                    setActiveReport(tab.id);
                    setExportMessage(null);
                  }}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    selected
                      ? 'bg-blue-700 text-white'
                      : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Export CSV</span>
            </button>

            <button
              type="button"
              onClick={handlePrintReport}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Save PDF</span>
            </button>
          </div>
        </div>

        {/* Reporting Period Filter Bar */}
        <div className="rounded-xl border border-slate-200 bg-white px-4 py-3 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-slate-500 mr-1">
              {isPointInTimeReport ? 'Snapshot Mode:' : 'Reporting Period:'}
            </span>
            {isPointInTimeReport ? (
              <span className="text-xs font-medium text-slate-700">
                Live point-in-time status as of today ({new Date().toISOString().slice(0, 10)})
              </span>
            ) : (
              <div
                className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1"
                role="group"
                aria-label="Report period presets"
              >
                {PERIOD_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      setPeriodPreset(preset.id);
                      setExportMessage(null);
                    }}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      periodPreset === preset.id
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {!isPointInTimeReport && periodPreset === 'custom' && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <label htmlFor="report-start-date" className="text-slate-500">
                From
              </label>
              <input
                id="report-start-date"
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
              />
              <label htmlFor="report-end-date" className="text-slate-500">
                To
              </label>
              <input
                id="report-end-date"
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 font-mono text-xs text-slate-900 focus:border-blue-700 focus:outline-none"
              />
            </div>
          )}

          {exportMessage && (
            <div
              role="status"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>{exportMessage}</span>
            </div>
          )}
        </div>
      </div>

      {/* Printable Executive Report Surface */}
      <div className="printable-report space-y-6">
        {/* Report Masthead */}
        <section className="rounded-xl border border-slate-200 bg-white p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight text-slate-900">
              {activeTabMeta.label} Report
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {activeTabMeta.subtitle}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span>Nexgrid Digital Solutions</span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-700">
              {isPointInTimeReport ? 'As of Today' : bounds.label}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{generatedStamp} UTC</span>
            <span aria-hidden="true">·</span>
            <span>Prepared by {currentUser.name}</span>
          </div>
        </section>

        {/* 1. FINANCIAL P&L & CASH FLOW */}
        {activeReport === 'financial' && (
          <motion.div
            key="report-financial"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="space-y-6"
          >
            {/* 4-Column KPI Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Collected Revenue
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatMoney(financialReport.collectedRevenue)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                  {financialReport.collectionRatePct}% of{' '}
                  {formatMoney(financialReport.contractedValue)}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Direct Costs (CoGS)
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatMoney(financialReport.totalCogs)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                  {financialReport.cogsCount} entries{' '}
                  <span aria-hidden="true">·</span>{' '}
                  {financialReport.cogsRatioPct}% of revenue
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Net Agency Profit
                </p>
                <p
                  className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                    financialReport.netAgencyProfit >= 0
                      ? 'text-blue-700'
                      : 'text-red-700'
                  }`}
                >
                  {formatMoney(financialReport.netAgencyProfit)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                  {financialReport.profitMarginPct}% operating margin
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Retained Cash Balance
                </p>
                <p
                  className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                    financialReport.retainedCashBalance >= 0
                      ? 'text-emerald-700'
                      : 'text-red-700'
                  }`}
                >
                  {formatMoney(financialReport.retainedCashBalance)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                  After {formatMoney(financialReport.ownersDrawings)} drawings
                </p>
              </div>
            </div>

            {financialReport.paymentCount === 0 &&
            financialReport.cogsCount === 0 &&
            financialReport.drawingsCount === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center">
                <BarChart3 className="mx-auto h-8 w-8 text-slate-300" />
                <h3 className="mt-2 text-sm font-semibold text-slate-900">
                  No financial activity in this period
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Widen the reporting period to All Time or log payments and
                  expenses.
                </p>
                {periodPreset !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setPeriodPreset('all')}
                    className="no-print mt-4 rounded-lg bg-blue-700 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-800"
                  >
                    Switch to All Time
                  </button>
                )}
              </div>
            ) : (
              <>
                {/* Income Statement + Payment Channel Split */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                  <section className="xl:col-span-7 rounded-xl border border-slate-200 bg-white p-5">
                    <div className="border-b border-slate-200 pb-3">
                      <h3 className="text-base font-semibold text-slate-900">
                        Income &amp; Cash Flow Statement
                      </h3>
                      <p className="text-xs text-slate-500">
                        Reconciling collected payments, direct CoGS, and owner
                        drawings
                      </p>
                    </div>

                    <dl className="mt-4 space-y-2.5 text-sm">
                      <div className="flex items-center justify-between">
                        <dt className="text-slate-600">
                          Total Contracted Value ({financialReport.paymentCount}{' '}
                          projects)
                        </dt>
                        <dd className="font-mono text-slate-700 tabular-nums">
                          {formatMoney(financialReport.contractedValue)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="font-medium text-slate-900">
                          Gross Collected Revenue
                        </dt>
                        <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatMoney(financialReport.collectedRevenue)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="text-slate-600">
                          Uncollected Contract Balances
                        </dt>
                        <dd className="font-mono text-amber-700 tabular-nums">
                          {formatMoney(financialReport.outstandingReceivables)}
                        </dd>
                      </div>
                      <div className="border-t border-slate-100 pt-2.5 flex items-center justify-between">
                        <dt className="text-slate-600">
                          Less: Direct Agency Costs (CoGS)
                        </dt>
                        <dd className="font-mono text-slate-700 tabular-nums">
                          − {formatMoney(financialReport.totalCogs)}
                        </dd>
                      </div>
                      <div className="border-t border-slate-200 pt-2.5 flex items-center justify-between">
                        <dt className="font-semibold text-slate-900">
                          Net Agency Operating Profit
                        </dt>
                        <dd className="font-mono font-bold text-blue-700 tabular-nums">
                          {formatMoney(financialReport.netAgencyProfit)}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between">
                        <dt className="text-slate-600">
                          Less: Personal Owner&apos;s Drawings (
                          {financialReport.drawingsCount} entries)
                        </dt>
                        <dd className="font-mono text-slate-700 tabular-nums">
                          − {formatMoney(financialReport.ownersDrawings)}
                        </dd>
                      </div>
                      <div className="border-t border-slate-200 pt-3 flex items-center justify-between">
                        <dt className="font-semibold text-slate-900">
                          Net Retained Operating Cash
                        </dt>
                        <dd
                          className={`font-mono font-bold tabular-nums ${
                            financialReport.retainedCashBalance >= 0
                              ? 'text-emerald-700'
                              : 'text-red-700'
                          }`}
                        >
                          {formatMoney(financialReport.retainedCashBalance)}
                        </dd>
                      </div>
                    </dl>
                  </section>

                  <section className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5">
                    <div className="border-b border-slate-200 pb-3">
                      <h3 className="text-base font-semibold text-slate-900">
                        Collections by Payment Method
                      </h3>
                      <p className="text-xs text-slate-500">
                        Cash-in distribution across settlement channels
                      </p>
                    </div>

                    {financialReport.paymentMethods.length === 0 ? (
                      <p className="py-8 text-center text-xs text-slate-500">
                        No collected payments recorded in this period.
                      </p>
                    ) : (
                      <div className="mt-4 space-y-3.5">
                        {financialReport.paymentMethods.map((pm) => (
                          <div key={pm.method} className="space-y-1.5">
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-slate-800">
                                {pm.method}{' '}
                                <span className="text-slate-400">
                                  · {pm.count} txn
                                </span>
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
                </div>

                {/* Monthly Cashflow Visual + Ledger Table */}
                {financialReport.monthlyRows.length > 0 && (
                  <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                    <div className="border-b border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <h3 className="text-base font-semibold text-slate-900">
                          Monthly Revenue vs Outflows
                        </h3>
                        <p className="text-xs text-slate-500">
                          Collected revenue compared against combined CoGS &amp;
                          owner drawings
                        </p>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-xs bg-blue-700" />
                          <span>Collected Revenue</span>
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <span className="h-2.5 w-2.5 rounded-xs bg-amber-500" />
                          <span>CoGS + Drawings</span>
                        </span>
                      </div>
                    </div>

                    <div className="px-5 pt-5 pb-3 border-b border-slate-100 overflow-x-auto">
                      <div className="min-w-[480px] flex items-end gap-4 h-40">
                        {financialReport.monthlyRows.map((row) => {
                          const revHeight = Math.round(
                            (row.revenue / maxMonthlyBar) * 100
                          );
                          const outTotal = row.cogs + row.drawings;
                          const outHeight = Math.round(
                            (outTotal / maxMonthlyBar) * 100
                          );
                          return (
                            <div
                              key={row.month}
                              className="flex-1 min-w-[56px] flex flex-col items-center gap-1.5 h-full justify-end"
                            >
                              <div className="w-full flex items-end justify-center gap-1.5 h-28">
                                <div
                                  title={`Revenue: ${formatMoney(row.revenue)}`}
                                  className="w-4 rounded-t-sm bg-blue-700 transition-all"
                                  style={{
                                    height: `${Math.max(row.revenue > 0 ? 6 : 2, revHeight)}%`,
                                  }}
                                />
                                <div
                                  title={`Outflows: ${formatMoney(outTotal)}`}
                                  className="w-4 rounded-t-sm bg-amber-500 transition-all"
                                  style={{
                                    height: `${Math.max(outTotal > 0 ? 6 : 2, outHeight)}%`,
                                  }}
                                />
                              </div>
                              <span className="font-mono text-[11px] text-slate-500 whitespace-nowrap">
                                {row.label}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                          <tr>
                            <th className="px-5 py-2.5">Month</th>
                            <th className="px-4 py-2.5 text-right">
                              Collected Revenue
                            </th>
                            <th className="px-4 py-2.5 text-right">
                              Costs (CoGS)
                            </th>
                            <th className="px-4 py-2.5 text-right">
                              Net Profit
                            </th>
                            <th className="px-4 py-2.5 text-right">Drawings</th>
                            <th className="px-5 py-2.5 text-right">
                              Retained Cash
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {financialReport.monthlyRows.map((m) => (
                            <tr
                              key={m.month}
                              className="hover:bg-slate-50/70 transition-colors"
                            >
                              <td className="px-5 py-3 text-xs font-medium text-slate-900 whitespace-nowrap">
                                {m.label}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                {formatMoney(m.revenue)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                {formatMoney(m.cogs)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs font-medium text-blue-700 tabular-nums whitespace-nowrap">
                                {formatMoney(m.netProfit)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs text-amber-700 tabular-nums whitespace-nowrap">
                                {formatMoney(m.drawings)}
                              </td>
                              <td
                                className={`px-5 py-3 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                                  m.retained >= 0
                                    ? 'text-emerald-700'
                                    : 'text-red-700'
                                }`}
                              >
                                {formatMoney(m.retained)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
              </>
            )}
          </motion.div>
        )}

        {/* 2. RECEIVABLES & AGING REPORT */}
        {activeReport === 'receivables' && (
          <motion.div
            key="report-receivables"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="space-y-6"
          >
            {/* 4 Aging Bucket Summary Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {receivablesReport.buckets.map((bucket) => {
                const colorClass =
                  bucket.id === '60_plus' || bucket.id === '31_60'
                    ? 'text-red-700'
                    : bucket.id === '1_30'
                      ? 'text-amber-700'
                      : 'text-slate-900';
                return (
                  <div
                    key={bucket.id}
                    className="rounded-xl border border-slate-200 bg-white p-5"
                  >
                    <p className="text-xs font-medium text-slate-500">
                      {bucket.label}
                    </p>
                    <p
                      className={`mt-2 text-2xl font-bold font-mono tabular-nums ${colorClass}`}
                    >
                      {formatMoney(bucket.amount)}
                    </p>
                    <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                      {bucket.count} open contract(s)
                    </p>
                  </div>
                );
              })}
            </div>

            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Open Customer Receivables Schedule
                  </h3>
                  <p className="text-xs text-slate-500">
                    Total Outstanding:{' '}
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatMoney(receivablesReport.totalOutstanding)}
                    </span>{' '}
                    <span aria-hidden="true">·</span> Overdue:{' '}
                    <span className="font-mono font-semibold text-red-700 tabular-nums">
                      {formatMoney(receivablesReport.overdueAmount)}
                    </span>
                  </p>
                </div>
              </div>

              {receivablesReport.rows.length === 0 ? (
                <div className="p-10 text-center">
                  <p className="text-sm font-semibold text-slate-900">
                    All customer contracts are paid in full
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    No open or overdue receivables remain in your ledger.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-5 py-3">Customer &amp; Project</th>
                        <th className="px-4 py-3">Due Date</th>
                        <th className="px-4 py-3">Aging Status</th>
                        <th className="px-4 py-3 text-right">Contract</th>
                        <th className="px-4 py-3 text-right">Paid</th>
                        <th className="px-4 py-3 text-right">Balance Due</th>
                        <th className="no-print px-5 py-3 text-right">
                          Follow-Up
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {receivablesReport.rows.map((row) => (
                        <tr
                          key={row.payment.id}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="px-5 py-3">
                            <div className="font-medium text-slate-900 text-xs">
                              {row.projectTitle}
                            </div>
                            <div className="text-xs text-slate-500">
                              {row.customerName}
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                            {row.dueDate}
                          </td>
                          <td
                            className={`px-4 py-3 text-xs whitespace-nowrap font-medium ${
                              row.daysOverdue > 30
                                ? 'text-red-700'
                                : row.daysOverdue > 0
                                  ? 'text-amber-700'
                                  : 'text-slate-600'
                            }`}
                          >
                            {row.daysOverdue > 0
                              ? `${row.daysOverdue}d overdue`
                              : 'Current'}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                            {formatMoney(row.contractAmount)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                            {formatMoney(row.paidAmount)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-amber-800 tabular-nums whitespace-nowrap">
                            {formatMoney(row.balanceDue)}
                          </td>
                          <td className="no-print px-5 py-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                onQuickSmsFromPayment(
                                  row.payment,
                                  'payment_reminder'
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-blue-700 whitespace-nowrap"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              <span>Remind</span>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Unpaid Formal Invoices Section */}
            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Unpaid Formal Invoices
                  </h3>
                  <p className="text-xs text-slate-500">
                    Open invoice documents totaling{' '}
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatMoney(receivablesReport.unpaidInvoicesTotal)}
                    </span>
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('invoices')}
                  className="no-print text-xs font-semibold text-blue-700 hover:text-blue-800"
                >
                  Manage Invoices
                </button>
              </div>

              {receivablesReport.unpaidInvoices.length === 0 ? (
                <p className="p-8 text-center text-xs text-slate-500">
                  No unpaid formal invoices.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-5 py-2.5">Invoice #</th>
                        <th className="px-4 py-2.5">Client &amp; Title</th>
                        <th className="px-4 py-2.5">Due Date</th>
                        <th className="px-4 py-2.5">Status</th>
                        <th className="px-5 py-2.5 text-right">Balance Due</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {receivablesReport.unpaidInvoices.map((inv) => (
                        <tr
                          key={inv.doc.id}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="px-5 py-3 font-mono text-xs font-semibold text-slate-900 whitespace-nowrap">
                            {inv.doc.docNumber}
                          </td>
                          <td className="px-4 py-3 text-xs">
                            <span className="font-medium text-slate-900">
                              {inv.customerName}
                            </span>{' '}
                            <span aria-hidden="true">·</span>{' '}
                            <span className="text-slate-500">
                              {inv.doc.title}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                            {inv.doc.dueOrValidDate || '—'}
                          </td>
                          <td
                            className={`px-4 py-3 text-xs font-medium whitespace-nowrap ${
                              inv.daysOverdue > 0
                                ? 'text-red-700'
                                : 'text-amber-700'
                            }`}
                          >
                            {inv.daysOverdue > 0
                              ? `Overdue ${inv.daysOverdue}d`
                              : 'Open'}
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatMoney(inv.balanceDue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </motion.div>
        )}

        {/* 3. CLIENT REVENUE & LIFETIME VALUE REPORT */}
        {activeReport === 'clients' && (
          <motion.div
            key="report-clients"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="space-y-6"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Total Client Roster
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {clientReport.totalClients}
                </p>
                <p className="mt-1.5 text-xs text-slate-500">
                  {clientReport.activeClients} active{' '}
                  <span aria-hidden="true">·</span>{' '}
                  {clientReport.clientsWithRevenue} paying in period
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Collected from Clients
                </p>
                <p className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
                  {formatMoney(clientReport.totalCollected)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500">
                  Across {bounds.label}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Client Outstanding Balances
                </p>
                <p className="mt-2 text-2xl font-bold text-amber-700 font-mono tabular-nums">
                  {formatMoney(clientReport.totalOutstanding)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500">
                  Remaining across period contracts
                </p>
              </div>
            </div>

            <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Client Revenue &amp; Account Concentration
                  </h3>
                  <p className="text-xs text-slate-500">
                    Ranked by collected revenue with collection efficiency and
                    share %
                  </p>
                </div>

                <div className="no-print relative min-w-[220px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-slate-400" />
                  <input
                    type="search"
                    value={clientSearch}
                    onChange={(e) => setClientSearch(e.target.value)}
                    placeholder="Filter client or company..."
                    aria-label="Filter client revenue report"
                    className="w-full rounded-lg border border-slate-300 bg-white pl-8 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none"
                  />
                </div>
              </div>

              {filteredClientRows.length === 0 ? (
                <div className="p-10 text-center">
                  <Users className="mx-auto h-8 w-8 text-slate-300" />
                  <p className="mt-2 text-sm text-slate-600">
                    No client accounts match this filter.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-5 py-3">Client</th>
                        <th className="px-4 py-3 text-right">Projects</th>
                        <th className="px-4 py-3 text-right">Domains</th>
                        <th className="px-4 py-3 text-right">Contracted</th>
                        <th className="px-4 py-3 text-right">Collected</th>
                        <th className="px-4 py-3 text-right">Outstanding</th>
                        <th className="px-4 py-3 text-right">Collection</th>
                        <th className="px-5 py-3 text-right">Rev Share</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredClientRows.map((row) => (
                        <tr
                          key={row.customer.id}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="px-5 py-3">
                            <div className="font-medium text-slate-900 text-xs">
                              {row.customer.name}
                            </div>
                            <div className="text-xs text-slate-500">
                              {row.customer.company || row.customer.phone}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                            {row.projectCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                            {row.domainCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                            {formatMoney(row.contractedTotal)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                            {formatMoney(row.collectedTotal)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-amber-700 tabular-nums whitespace-nowrap">
                            {formatMoney(row.outstandingTotal)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                            {row.collectionRatePct}%
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-blue-700 tabular-nums">
                            {row.revenueSharePct}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </motion.div>
        )}

        {/* 4. DOMAIN PORTFOLIO & RENEWAL FORECAST REPORT */}
        {activeReport === 'domains' && (
          <motion.div
            key="report-domains"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="space-y-6"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Tracked Domains
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {domainReport.totalDomains}
                </p>
                <p className="mt-1.5 text-xs text-slate-500">
                  {domainReport.autoRenewCount} auto-renew{' '}
                  <span aria-hidden="true">·</span>{' '}
                  {domainReport.manualRenewCount} manual
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Due Within 30 Days
                </p>
                <p className="mt-2 text-2xl font-bold text-red-700 font-mono tabular-nums">
                  {formatMoney(domainReport.dueWithin30DaysFee)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500">
                  {domainReport.expiredCount +
                    domainReport.criticalCount +
                    domainReport.expiringSoonCount}{' '}
                  domain(s) urgent
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  90-Day Renewal Liability
                </p>
                <p className="mt-2 text-2xl font-bold text-amber-700 font-mono tabular-nums">
                  {formatMoney(domainReport.dueWithin90DaysFee)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500">
                  Includes expired &amp; 90-day renewals
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Annual Portfolio Value
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatMoney(domainReport.annualPortfolioFee)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500">
                  {domainReport.registrars.length} registrar(s)
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
              <section className="xl:col-span-4 rounded-xl border border-slate-200 bg-white p-5 self-start">
                <div className="border-b border-slate-200 pb-3">
                  <h3 className="text-base font-semibold text-slate-900">
                    Registrar Breakdown
                  </h3>
                  <p className="text-xs text-slate-500">
                    Domain count &amp; annual fees by registrar
                  </p>
                </div>

                {domainReport.registrars.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-500">
                    No registrars tracked yet.
                  </p>
                ) : (
                  <ul className="mt-4 divide-y divide-slate-100 text-xs">
                    {domainReport.registrars.map((reg) => (
                      <li
                        key={reg.registrar}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <div>
                          <span className="font-semibold text-slate-900">
                            {reg.registrar}
                          </span>
                          <span className="ml-2 text-slate-500">
                            {reg.count} domain(s)
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatMoney(reg.annualFee)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="xl:col-span-8 rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 px-5 py-4 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Domain Renewal Schedule
                    </h3>
                    <p className="text-xs text-slate-500">
                      Sorted by nearest expiry date
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('domains')}
                    className="no-print text-xs font-semibold text-blue-700 hover:text-blue-800"
                  >
                    Open Domain Tracker
                  </button>
                </div>

                {domainReport.rows.length === 0 ? (
                  <div className="p-10 text-center">
                    <Globe className="mx-auto h-8 w-8 text-slate-300" />
                    <p className="mt-2 text-sm text-slate-600">
                      No domains tracked yet.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                        <tr>
                          <th className="px-5 py-2.5">Domain &amp; Client</th>
                          <th className="px-4 py-2.5">Registrar</th>
                          <th className="px-4 py-2.5">Expiry</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Fee</th>
                          <th className="no-print px-5 py-2.5 text-right">
                            SMS
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {domainReport.rows.map((row) => {
                          const days = calculateDomainDaysRemaining(
                            row.domain.expiryDate
                          );
                          const state = getDomainExpiryStatus(days);
                          const statusColor =
                            state === 'expired' || state === 'critical'
                              ? 'text-red-700 font-semibold'
                              : state === 'expiring_soon'
                                ? 'text-amber-700 font-semibold'
                                : 'text-emerald-700 font-medium';
                          return (
                            <tr
                              key={row.domain.id}
                              className="hover:bg-slate-50/70 transition-colors"
                            >
                              <td className="px-5 py-3">
                                <div className="font-mono text-xs font-semibold text-slate-900">
                                  {row.domain.domainName}
                                </div>
                                <div className="text-xs text-slate-500">
                                  {row.domain.customerName}{' '}
                                  <span aria-hidden="true">·</span>{' '}
                                  {row.domain.autoRenew
                                    ? 'Auto-renew'
                                    : 'Manual'}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600">
                                {row.domain.registrar}
                              </td>
                              <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                                {row.domain.expiryDate}
                              </td>
                              <td
                                className={`px-4 py-3 text-xs whitespace-nowrap tabular-nums ${statusColor}`}
                              >
                                {getDomainStatusLabel(days)}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                                {formatMoney(row.domain.renewalFee)}
                              </td>
                              <td className="no-print px-5 py-3 text-right">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onQuickSmsFromDomain(row.domain)
                                  }
                                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-blue-700 whitespace-nowrap"
                                >
                                  <MessageSquare className="h-3.5 w-3.5" />
                                  <span>Remind</span>
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            </div>
          </motion.div>
        )}

        {/* 5. SALES PIPELINE, INVOICING & SMS OPERATIONS REPORT */}
        {activeReport === 'operations' && (
          <motion.div
            key="report-operations"
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
            className="space-y-6"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Quote Acceptance Rate
                </p>
                <p className="mt-2 text-2xl font-bold text-blue-700 font-mono tabular-nums">
                  {operationsReport.quoteWinRatePct}%
                </p>
                <p className="mt-1.5 text-xs text-slate-500">
                  {operationsReport.acceptedQuotes} of{' '}
                  {operationsReport.totalQuotes} quotes accepted
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Accepted Quote Value
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {formatMoney(operationsReport.acceptedValue)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                  of {formatMoney(operationsReport.quotedValue)} quoted
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  Formal Invoicing &amp; Tax
                </p>
                <p className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums">
                  {formatMoney(operationsReport.invoicedCollected)}
                </p>
                <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
                  Billed {formatMoney(operationsReport.invoicedValue)}{' '}
                  <span aria-hidden="true">·</span> Tax{' '}
                  {formatMoney(operationsReport.taxCollectedOrBilled)}
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <p className="text-xs font-medium text-slate-500">
                  SMS Dispatches
                </p>
                <p className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums">
                  {operationsReport.totalSms}
                </p>
                <p className="mt-1.5 text-xs text-slate-500">
                  <span className="text-emerald-700 font-medium">
                    {operationsReport.sentToGatewaySms} gateway
                  </span>{' '}
                  <span aria-hidden="true">·</span>{' '}
                  <span>{operationsReport.loggedManualSms} manual</span>{' '}
                  <span aria-hidden="true">·</span>{' '}
                  <span className="text-red-700 font-medium">
                    {operationsReport.failedSms} failed
                  </span>
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="border-b border-slate-200 pb-3 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      Quotes &amp; Invoices Summary
                    </h3>
                    <p className="text-xs text-slate-500">
                      Pipeline conversion &amp; billing status in {bounds.label}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('invoices')}
                    className="no-print text-xs font-semibold text-blue-700 hover:text-blue-800"
                  >
                    Open Billing
                  </button>
                </div>

                <dl className="mt-4 space-y-2.5 text-sm">
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-600">Total Quotes Issued</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                      {operationsReport.totalQuotes} (
                      {formatMoney(operationsReport.quotedValue)})
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-600">
                      Accepted / Declined / Pending Quotes
                    </dt>
                    <dd className="font-mono text-xs text-slate-700 tabular-nums">
                      {operationsReport.acceptedQuotes} accepted{' '}
                      <span aria-hidden="true">·</span>{' '}
                      {operationsReport.declinedQuotes} rejected{' '}
                      <span aria-hidden="true">·</span>{' '}
                      {operationsReport.pendingQuotes} open
                    </dd>
                  </div>
                  <div className="border-t border-slate-100 pt-2.5 flex items-center justify-between">
                    <dt className="text-slate-600">Total Formal Invoices</dt>
                    <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                      {operationsReport.totalInvoices} (
                      {formatMoney(operationsReport.invoicedValue)})
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-600">
                      Paid / Partial / Overdue Invoices
                    </dt>
                    <dd className="font-mono text-xs text-slate-700 tabular-nums">
                      {operationsReport.paidInvoices} paid{' '}
                      <span aria-hidden="true">·</span>{' '}
                      {operationsReport.partialInvoices} partial{' '}
                      <span aria-hidden="true">·</span>{' '}
                      {operationsReport.overdueInvoices} overdue
                    </dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-slate-600">
                      Invoice Outstanding Balance
                    </dt>
                    <dd className="font-mono font-semibold text-amber-700 tabular-nums">
                      {formatMoney(operationsReport.invoicedOutstanding)}
                    </dd>
                  </div>
                </dl>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <div className="border-b border-slate-200 px-5 py-4 flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      SMS Dispatch Volume by Template
                    </h3>
                    <p className="text-xs text-slate-500">
                      Client notifications sent during {bounds.label}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('sms')}
                    className="no-print text-xs font-semibold text-blue-700 hover:text-blue-800"
                  >
                    Open SMS Center
                  </button>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                      <tr>
                        <th className="px-5 py-2.5">Message Category</th>
                        <th className="px-4 py-2.5 text-right">Gateway</th>
                        <th className="px-4 py-2.5 text-right">Manual</th>
                        <th className="px-4 py-2.5 text-right">Failed</th>
                        <th className="px-5 py-2.5 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {operationsReport.smsByCategory.map((cat) => (
                        <tr
                          key={cat.category}
                          className="hover:bg-slate-50/70 transition-colors"
                        >
                          <td className="px-5 py-3 text-xs font-medium text-slate-900">
                            {cat.label}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-emerald-700 tabular-nums">
                            {cat.sentCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                            {cat.loggedCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-red-700 tabular-nums">
                            {cat.failedCount}
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                            {cat.total}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}
