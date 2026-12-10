import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, Globe, MessageSquare } from 'lucide-react';
import type { AgencySnapshot, DomainRecord, Payment, SmsCategory } from '../types';
import {
  calculateDomainDaysRemaining,
  calculateFinancialSummary,
  countDomainsNeedingAttention,
  formatMoney,
  getDomainExpiryStatus,
  getDomainStatusLabel,
  SMS_TEMPLATE_DEFINITIONS,
} from '../utils/nexgridLogic';
import { formatSmsStatusLabel } from '../utils/smsGatewayLogic';

export type AdminTab =
  | 'overview'
  | 'customers'
  | 'projects'
  | 'payments'
  | 'invoices'
  | 'domains'
  | 'sms'
  | 'expenses'
  | 'banking'
  | 'reports'
  | 'users'
  | 'settings';

interface OverviewViewProps {
  snapshot: AgencySnapshot;
  onNavigate: (tab: AdminTab) => void;
  onQuickSmsFromDomain: (domain: DomainRecord) => void;
  onQuickSmsFromPayment: (
    payment: Payment,
    category: 'payment_reminder' | 'payment_confirmation'
  ) => void;
}

export function OverviewView({
  snapshot,
  onNavigate,
  onQuickSmsFromDomain,
  onQuickSmsFromPayment,
}: OverviewViewProps) {
  const fin = calculateFinancialSummary(snapshot.payments, snapshot.expenses);
  const domainAlerts = countDomainsNeedingAttention(snapshot.domains);

  const urgentDomains = [...snapshot.domains]
    .sort(
      (a, b) =>
        calculateDomainDaysRemaining(a.expiryDate) -
        calculateDomainDaysRemaining(b.expiryDate)
    )
    .slice(0, 5);

  const recentPayments = snapshot.payments.slice(0, 5);
  const recentSms = snapshot.smsLogs.slice(0, 4);

  const categoryLabel = (cat: SmsCategory) =>
    SMS_TEMPLATE_DEFINITIONS.find((t) => t.id === cat)?.label ?? cat;

  return (
    <div className="space-y-6">
      {/* 4-Column KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
        >
          <p className="text-sm font-medium text-slate-500">Collected Revenue</p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 font-mono tabular-nums">
            {formatMoney(fin.grossRevenue)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            of {formatMoney(fin.totalContracted)} contracted
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.04, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
        >
          <p className="text-sm font-medium text-slate-500">
            Outstanding Receivables
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-amber-700 font-mono tabular-nums">
            {formatMoney(fin.totalOutstanding)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            {snapshot.payments.filter((p) => p.status === 'overdue').length}{' '}
            overdue <span aria-hidden="true">·</span>{' '}
            {snapshot.payments.filter((p) => p.status === 'partial').length}{' '}
            partial
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
        >
          <p className="text-sm font-medium text-slate-500">
            Retained Cash Balance
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-emerald-700 font-mono tabular-nums">
            {formatMoney(fin.retainedCashBalance)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            CoGS {formatMoney(fin.totalCogs)} <span aria-hidden="true">·</span>{' '}
            Draws {formatMoney(fin.ownersDrawings)}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22, delay: 0.12, ease: [0.22, 1, 0.36, 1] }}
          className="rounded-xl border border-slate-200 bg-white p-5 transition-colors hover:border-slate-300"
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-slate-500">
              Domain Expiry Alerts
            </p>
            {domainAlerts.criticalOrExpired > 0 && (
              <span
                className="relative flex h-2.5 w-2.5 shrink-0"
                title="Critical or expired domains require attention"
              >
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-red-600" />
              </span>
            )}
          </div>
          <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 font-mono tabular-nums">
            {domainAlerts.expiringWithin30Days}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">
            <span className="text-red-700 font-medium">
              {domainAlerts.criticalOrExpired} critical or expired
            </span>{' '}
            <span aria-hidden="true">·</span> {snapshot.domains.length} total
          </p>
        </motion.div>
      </div>

      {/* Main 2-Column Operational Workspace */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
        className="grid grid-cols-1 xl:grid-cols-2 gap-6"
      >
        {/* Domain Expiry Watchlist */}
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Domain Expiry Watchlist
              </h2>
              <p className="text-xs text-slate-500">
                Ordered by nearest expiration date
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('domains')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              <span>All Domains</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {urgentDomains.length === 0 ? (
            <div className="p-8 text-center">
              <Globe className="mx-auto h-7 w-7 text-slate-300" />
              <p className="mt-2 text-sm text-slate-600">
                No domains tracked yet.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">Domain</th>
                    <th className="px-4 py-2.5">Expiry</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-5 py-2.5 text-right">SMS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {urgentDomains.map((dom) => {
                    const days = calculateDomainDaysRemaining(dom.expiryDate);
                    const state = getDomainExpiryStatus(days);
                    const statusColor =
                      state === 'expired' || state === 'critical'
                        ? 'text-red-700 font-semibold'
                        : state === 'expiring_soon'
                          ? 'text-amber-700 font-semibold'
                          : 'text-emerald-700 font-medium';

                    return (
                      <tr
                        key={dom.id}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900 font-mono text-xs">
                            {dom.domainName}
                          </div>
                          <div className="text-xs text-slate-500">
                            {dom.customerName}
                          </div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
                          {dom.expiryDate}
                        </td>
                        <td
                          className={`px-4 py-3 text-xs whitespace-nowrap tabular-nums ${statusColor}`}
                        >
                          {getDomainStatusLabel(days)}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => onQuickSmsFromDomain(dom)}
                            aria-label={`Send expiry reminder SMS for ${dom.domainName}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-blue-700 whitespace-nowrap shrink-0"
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

        {/* Customer Payments Overview */}
        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Customer Payment Ledger
              </h2>
              <p className="text-xs text-slate-500">
                Contract balances and quick SMS actions
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('payments')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              <span>All Payments</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentPayments.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-600">
              No payment records logged yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/70 text-xs font-medium text-slate-500">
                  <tr>
                    <th className="px-5 py-2.5">Client & Project</th>
                    <th className="px-4 py-2.5 text-right">Paid / Total</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-5 py-2.5 text-right">SMS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {recentPayments.map((pay) => {
                    const statusColor =
                      pay.status === 'paid'
                        ? 'text-emerald-700 font-medium'
                        : pay.status === 'overdue'
                          ? 'text-red-700 font-semibold'
                          : pay.status === 'partial'
                            ? 'text-amber-700 font-semibold'
                            : 'text-slate-600 font-medium';
                    const statusText =
                      pay.status === 'paid'
                        ? 'Paid'
                        : pay.status === 'overdue'
                          ? 'Overdue'
                          : pay.status === 'partial'
                            ? 'Partial'
                            : 'Pending';

                    return (
                      <tr
                        key={pay.id}
                        className="hover:bg-slate-50/70 transition-colors"
                      >
                        <td className="px-5 py-3">
                          <div className="font-medium text-slate-900 text-xs">
                            {pay.projectTitle}
                          </div>
                          <div className="text-xs text-slate-500">
                            {pay.customerName}
                            {pay.creditedAccountLabel && (
                              <span className="text-slate-400">
                                {' '}
                                · {pay.creditedAccountLabel.split(' — ')[0]}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                          <span className="font-semibold text-slate-900">
                            {formatMoney(pay.paidAmount)}
                          </span>
                          <span className="text-slate-400">
                            {' '}
                            / {formatMoney(pay.contractAmount)}
                          </span>
                        </td>
                        <td
                          className={`px-4 py-3 text-xs whitespace-nowrap ${statusColor}`}
                        >
                          {statusText}
                        </td>
                        <td className="px-5 py-3 text-right">
                          <button
                            type="button"
                            onClick={() =>
                              onQuickSmsFromPayment(
                                pay,
                                pay.status === 'paid'
                                  ? 'payment_confirmation'
                                  : 'payment_reminder'
                              )
                            }
                            aria-label={`Send ${
                              pay.status === 'paid'
                                ? 'payment confirmation'
                                : 'payment reminder'
                            } SMS to ${pay.customerName}`}
                            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-blue-700 whitespace-nowrap shrink-0"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span>
                              {pay.status === 'paid' ? 'Confirm' : 'Remind'}
                            </span>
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
      </motion.div>

      {/* Bottom Row: Expenses Reconciliation + Recent SMS Activity */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, delay: 0.14, ease: [0.22, 1, 0.36, 1] }}
        className="grid grid-cols-1 xl:grid-cols-2 gap-6"
      >
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Agency Accounting Breakdown
              </h2>
              <p className="text-xs text-slate-500">
                Contract Worker P&L: Costs (CoGS) vs Personal (Owner&apos;s
                Drawings)
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('expenses')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              <span>Open Ledger</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <dl className="mt-4 space-y-3 text-sm">
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">Gross Customer Payments</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatMoney(fin.grossRevenue)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">Less: Costs (CoGS)</dt>
              <dd className="font-mono font-medium text-slate-700 tabular-nums">
                − {formatMoney(fin.totalCogs)}
              </dd>
            </div>
            <div className="flex items-center justify-between border-t border-slate-100 pt-2.5">
              <dt className="font-medium text-slate-900">Net Agency Profit</dt>
              <dd className="font-mono font-semibold text-slate-900 tabular-nums">
                {formatMoney(fin.netAgencyProfit)}
              </dd>
            </div>
            <div className="flex items-center justify-between">
              <dt className="text-slate-600">
                Less: Personal (Owner&apos;s Drawings)
              </dt>
              <dd className="font-mono font-medium text-slate-700 tabular-nums">
                − {formatMoney(fin.ownersDrawings)}
              </dd>
            </div>
            <div className="flex items-center justify-between border-t border-slate-200 pt-3">
              <dt className="font-semibold text-slate-900">
                Retained Operating Cash
              </dt>
              <dd className="font-mono font-bold text-emerald-700 tabular-nums">
                {formatMoney(fin.retainedCashBalance)}
              </dd>
            </div>
          </dl>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Recent SMS Activity
              </h2>
              <p className="text-xs text-slate-500">
                Latest expiry, payment, and project dispatches
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('sms')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap shrink-0"
            >
              <span>SMS Center</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {recentSms.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-600">
              No SMS dispatches yet.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {recentSms.map((log) => (
                <li key={log.id} className="px-5 py-3">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-900">
                      {log.recipientName}{' '}
                      <span className="font-mono font-normal text-slate-500">
                        · {log.phone}
                      </span>
                    </span>
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      <span className="font-medium text-blue-700">
                        {categoryLabel(log.category)}
                      </span>
                      <span
                        className={
                          log.status === 'failed'
                            ? 'text-red-700 font-medium'
                            : log.status === 'sent'
                              ? 'text-emerald-700 font-medium'
                              : 'text-amber-700 font-medium'
                        }
                      >
                        · {formatSmsStatusLabel(log.status)}
                      </span>
                    </div>
                  </div>
                  <p className="mt-1 text-xs text-slate-600 line-clamp-2">
                    {log.message}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      </motion.div>
    </div>
  );
}
