import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { MessageSquare, Search, Send } from 'lucide-react';
import type { AgencySnapshot, SmsCategory } from '../types';
import { sendSms } from '../api/client';
import {
  getSmsSegmentInfo,
  interpolateSmsTemplate,
  SMS_TEMPLATE_DEFINITIONS,
} from '../utils/nexgridLogic';

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
}

export interface SmsComposerPrefill {
  category: SmsCategory;
  customerId: number | null;
  recipientName?: string;
  phone?: string;
  domain?: string;
  expiryDate?: string;
  renewalFee?: number;
  projectName?: string;
  amountDue?: number;
  amountPaid?: number;
  dueDate?: string;
  customNote?: string;
  documentLink?: string;
  documentLinkLabel?: string;
}

interface SmsCenterViewProps {
  snapshot: AgencySnapshot;
  onSnapshotChange: (next: AgencySnapshot) => void;
  prefill: SmsComposerPrefill | null;
}

export function SmsCenterView({
  snapshot,
  onSnapshotChange,
  prefill,
}: SmsCenterViewProps) {
  const [category, setCategory] = useState<SmsCategory>('expiry_reminder');
  const [customerId, setCustomerId] = useState<number | ''>(
    snapshot.customers[0]?.id ?? ''
  );
  const [recipientName, setRecipientName] = useState(
    snapshot.customers[0]?.name ?? ''
  );
  const [phone, setPhone] = useState(snapshot.customers[0]?.phone ?? '');
  const [customNote, setCustomNote] = useState('');
  const [docLink, setDocLink] = useState('');
  const [docLinkLabel, setDocLinkLabel] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const idempotencyKeyRef = useRef<string>(createIdempotencyKey());
  const [error, setError] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);

  const [logFilter, setLogFilter] = useState<'all' | SmsCategory>('all');
  const [logSearch, setLogSearch] = useState('');

  // Rotate idempotency key whenever the composed SMS content or recipient changes
  useEffect(() => {
    idempotencyKeyRef.current = createIdempotencyKey();
  }, [category, customerId, recipientName, phone, message]);

  // Apply prefill from Domain/Payment/Customer/Document quick triggers
  useEffect(() => {
    if (!prefill) return;
    setCategory(prefill.category);
    setCustomerId(prefill.customerId ?? '');
    const matchedCustomer = snapshot.customers.find(
      (c) => c.id === prefill.customerId
    );
    const name = prefill.recipientName || matchedCustomer?.name || 'Client';
    const targetPhone = prefill.phone || matchedCustomer?.phone || '';
    setRecipientName(name);
    setPhone(targetPhone);
    setCustomNote(prefill.customNote || '');
    setDocLink(prefill.documentLink || '');
    setDocLinkLabel(prefill.documentLinkLabel || '');
    setMessage(
      interpolateSmsTemplate(prefill.category, {
        customerName: name,
        domain: prefill.domain,
        expiryDate: prefill.expiryDate,
        renewalFee: prefill.renewalFee,
        projectName: prefill.projectName,
        amountDue: prefill.amountDue,
        amountPaid: prefill.amountPaid,
        dueDate: prefill.dueDate,
        customNote: prefill.customNote,
        documentLink: prefill.documentLink,
        documentLinkLabel: prefill.documentLinkLabel,
      })
    );
    setError(null);
    setSuccessBanner(null);
  }, [prefill, snapshot.customers]);

  // Initialize composer message on first load if empty
  useEffect(() => {
    if (!message && snapshot.customers.length > 0 && !prefill) {
      const c = snapshot.customers[0];
      const domain = snapshot.domains.find((d) => d.customerId === c.id);
      const payment = snapshot.payments.find((p) => p.customerId === c.id);
      setCustomerId(c.id);
      setRecipientName(c.name);
      setPhone(c.phone);
      setMessage(
        interpolateSmsTemplate(category, {
          customerName: c.name,
          domain: domain?.domainName,
          expiryDate: domain?.expiryDate,
          renewalFee: domain?.renewalFee,
          projectName: payment?.projectTitle,
          amountDue: payment
            ? Math.max(0, payment.contractAmount - payment.paidAmount)
            : 0,
          amountPaid: payment?.paidAmount ?? 0,
          dueDate: payment?.dueDate,
          customNote,
        })
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function regenerateFromSelection(
    nextCategory: SmsCategory,
    nextCustomerId: number | '',
    nextCustomNote: string,
    overrideName?: string,
    keepDocumentLink = true
  ) {
    const cust = snapshot.customers.find((c) => c.id === nextCustomerId);
    const domain = cust
      ? snapshot.domains.find((d) => d.customerId === cust.id)
      : undefined;
    const payment = cust
      ? snapshot.payments.find((p) => p.customerId === cust.id)
      : undefined;

    const name = cust?.name || overrideName || recipientName || 'Client';
    setMessage(
      interpolateSmsTemplate(nextCategory, {
        customerName: name,
        domain: domain?.domainName,
        expiryDate: domain?.expiryDate,
        renewalFee: domain?.renewalFee,
        projectName: payment?.projectTitle,
        amountDue: payment
          ? Math.max(0, payment.contractAmount - payment.paidAmount)
          : 0,
        amountPaid: payment?.paidAmount ?? 0,
        dueDate: payment?.dueDate,
        customNote: nextCustomNote,
        documentLink: keepDocumentLink ? docLink : undefined,
        documentLinkLabel: keepDocumentLink ? docLinkLabel : undefined,
      })
    );
  }

  function handleCustomerChange(val: string) {
    setDocLink('');
    setDocLinkLabel('');
    if (!val) {
      setCustomerId('');
      setRecipientName('');
      setPhone('');
      regenerateFromSelection(category, '', customNote, 'Client', false);
      return;
    }
    const id = Number(val);
    setCustomerId(id);
    const cust = snapshot.customers.find((c) => c.id === id);
    if (cust) {
      setRecipientName(cust.name);
      setPhone(cust.phone);
    }
    regenerateFromSelection(category, id, customNote, undefined, false);
  }

  function handleCategorySelect(nextCat: SmsCategory) {
    setCategory(nextCat);
    regenerateFromSelection(nextCat, customerId, customNote);
  }

  async function handleSendSms(e: React.FormEvent) {
    e.preventDefault();
    if (sendingRef.current) {
      return;
    }

    setError(null);
    setSuccessBanner(null);

    if (!phone.trim()) {
      setError('Recipient phone number is required.');
      return;
    }
    if (!message.trim()) {
      setError('SMS message body cannot be empty.');
      return;
    }

    sendingRef.current = true;
    setSending(true);
    try {
      const next = await sendSms({
        customerId: customerId ? Number(customerId) : null,
        recipientName: recipientName.trim() || 'Client',
        phone: phone.trim(),
        category,
        message: message.trim(),
        idempotencyKey: idempotencyKeyRef.current,
      });
      onSnapshotChange(next);
      idempotencyKeyRef.current = createIdempotencyKey();
      const latestLog = next.smsLogs[0];
      if (latestLog?.status === 'failed') {
        setError(
          `SMS delivery failed (${latestLog.providerInfo || 'gateway error'}). Recorded in history.`
        );
      } else if (latestLog?.status === 'sent') {
        setSuccessBanner(
          `Single SMS sent to ${recipientName || phone} (${latestLog.providerInfo}).`
        );
      } else {
        setSuccessBanner(`SMS recorded for ${recipientName || phone}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send SMS.');
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  const segmentInfo = useMemo(() => getSmsSegmentInfo(message), [message]);

  const filteredLogs = useMemo(() => {
    const q = logSearch.trim().toLowerCase();
    return snapshot.smsLogs.filter((l) => {
      if (logFilter !== 'all' && l.category !== logFilter) return false;
      if (!q) return true;
      return (
        l.recipientName.toLowerCase().includes(q) ||
        l.phone.toLowerCase().includes(q) ||
        l.message.toLowerCase().includes(q)
      );
    });
  }, [snapshot.smsLogs, logFilter, logSearch]);

  const categoryLabel = (cat: SmsCategory) =>
    SMS_TEMPLATE_DEFINITIONS.find((t) => t.id === cat)?.label ?? cat;

  return (
    <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      {/* Left: SMS Composer */}
      <section className="xl:col-span-5 rounded-xl border border-slate-200 bg-white p-5 self-start">
        <div className="border-b border-slate-200 pb-4">
          <h2 className="text-base font-semibold text-slate-900">
            SMS Composer
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Select one of the 5 agency message types or customize directly.
          </p>
        </div>

        <form onSubmit={handleSendSms} className="mt-4 space-y-4">
          {/* 5 SMS Template Types */}
          <div>
            <span className="block text-xs font-medium text-slate-600 mb-2">
              Message Type
            </span>
            <div
              className="grid grid-cols-1 sm:grid-cols-2 gap-2"
              role="group"
              aria-label="SMS template type"
            >
              {SMS_TEMPLATE_DEFINITIONS.map((tpl, idx) => {
                const active = category === tpl.id;
                return (
                  <motion.button
                    key={tpl.id}
                    type="button"
                    whileTap={{ scale: 0.985 }}
                    onClick={() => handleCategorySelect(tpl.id)}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors ${
                      idx === SMS_TEMPLATE_DEFINITIONS.length - 1
                        ? 'sm:col-span-2'
                        : ''
                    } ${
                      active
                        ? 'border-blue-700 bg-blue-50/70 text-blue-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-semibold">{tpl.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 line-clamp-1">
                      {tpl.shortDesc}
                    </div>
                  </motion.button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="sms-customer"
              className="block text-sm font-medium text-slate-700 mb-1"
            >
              Select Customer
            </label>
            <select
              id="sms-customer"
              value={customerId}
              onChange={(e) => handleCustomerChange(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            >
              <option value="">Manual Phone Entry</option>
              {snapshot.customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.phone})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="sms-recipient-name"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Recipient Name
              </label>
              <input
                id="sms-recipient-name"
                type="text"
                value={recipientName}
                onChange={(e) => setRecipientName(e.target.value)}
                placeholder="Client Name"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <div>
              <label
                htmlFor="sms-phone"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Phone Number *
              </label>
              <input
                id="sms-phone"
                type="tel"
                required
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+251911000000"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          </div>

          {(category === 'project_update' || category === 'update_inform') && (
            <div>
              <label
                htmlFor="sms-custom-note"
                className="block text-sm font-medium text-slate-700 mb-1"
              >
                Update Summary
              </label>
              <input
                id="sms-custom-note"
                type="text"
                value={customNote}
                onChange={(e) => {
                  const val = e.target.value;
                  setCustomNote(val);
                  regenerateFromSelection(category, customerId, val);
                }}
                placeholder="e.g. Staging site deployed for review"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>
          )}

          <div>
            <div className="flex items-center justify-between mb-1">
              <label
                htmlFor="sms-body"
                className="block text-sm font-medium text-slate-700"
              >
                SMS Message *
              </label>
              <span
                className={`font-mono text-xs tabular-nums ${
                  segmentInfo.segments > 1
                    ? 'text-amber-700 font-medium'
                    : 'text-slate-500'
                }`}
              >
                {segmentInfo.chars}/{segmentInfo.maxSingleChars} chars ·{' '}
                {segmentInfo.segments === 1
                  ? '1 SMS'
                  : `${segmentInfo.segments} SMS parts`}
              </span>
            </div>
            <textarea
              id="sms-body"
              rows={5}
              required
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 leading-relaxed focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            />
          </div>

          <AnimatePresence initial={false}>
            {error && (
              <motion.div
                key="sms-error"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16 }}
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {error}
              </motion.div>
            )}

            {successBanner && (
              <motion.div
                key="sms-success"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18 }}
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800"
              >
                {successBanner}
              </motion.div>
            )}
          </AnimatePresence>

          <motion.button
            type="submit"
            whileTap={{ scale: 0.985 }}
            disabled={sending}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60 transition-colors"
          >
            <Send className="h-4 w-4" />
            <span>{sending ? 'Dispatching...' : 'Send SMS'}</span>
          </motion.button>
        </form>
      </section>

      {/* Right: Dispatch Log */}
      <section className="xl:col-span-7 rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-5 py-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                SMS Dispatch History
              </h2>
              <p className="text-xs text-slate-500">
                Complete audit trail of client SMS notifications
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              {filteredLogs.length} message(s)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400" />
              <input
                type="search"
                value={logSearch}
                onChange={(e) => setLogSearch(e.target.value)}
                placeholder="Search recipient, phone, or message..."
                aria-label="Search SMS logs"
                className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
              />
            </div>

            <select
              aria-label="Filter SMS logs by category"
              value={logFilter}
              onChange={(e) =>
                setLogFilter(e.target.value as 'all' | SmsCategory)
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:border-blue-700 focus:outline-none focus:ring-2 focus:ring-blue-700/15"
            >
              <option value="all">All Categories</option>
              {SMS_TEMPLATE_DEFINITIONS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        {filteredLogs.length === 0 ? (
          <div className="p-10 text-center">
            <MessageSquare className="mx-auto h-8 w-8 text-slate-300" />
            <p className="mt-2 text-sm text-slate-600">
              No SMS logs match this filter.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100 max-h-[640px] overflow-y-auto">
            {filteredLogs.map((log, idx) => (
              <motion.li
                key={log.id}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.18, delay: Math.min(idx * 0.02, 0.16) }}
                className="px-5 py-4 hover:bg-slate-50/70 transition-colors"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">
                      {log.recipientName}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span className="font-mono text-slate-600 tabular-nums">
                      {log.phone}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-medium text-blue-700">
                      {categoryLabel(log.category)}
                    </span>
                    <span aria-hidden="true" className="text-slate-300">
                      ·
                    </span>
                    <span
                      className={
                        log.status === 'failed'
                          ? 'text-red-700 font-medium'
                          : 'text-emerald-700 font-medium'
                      }
                    >
                      {log.status === 'sent'
                        ? 'Delivered'
                        : log.status === 'logged'
                          ? 'Logged'
                          : 'Failed'}
                    </span>
                  </div>
                </div>
                <p className="mt-2 text-sm text-slate-700 leading-relaxed">
                  {log.message}
                </p>
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                  <span>
                    Sent by {log.sentByName || 'Admin'} ·{' '}
                    {log.providerInfo || 'Local Agency SMS Log'}
                  </span>
                  <span className="font-mono tabular-nums">
                    {log.createdAt.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
              </motion.li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
