import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { CheckCircle2, Download, Printer, XCircle } from 'lucide-react';
import type { DocumentStatus, PublicBillingDocument } from '../types';
import { fetchPublicDocument, respondToPublicQuote } from '../api/client';
import { formatMoney, getDocumentWatermarkLabel } from '../utils/nexgridLogic';
import { downloadDocumentPdf } from '../utils/documentPdf';
import { PhoenixLoader } from './PhoenixLoader';

interface PublicDocumentViewProps {
  token: string;
}

function publicStatusBadge(
  status: DocumentStatus,
  docType: PublicBillingDocument['docType']
): { label: string; className: string } {
  switch (status) {
    case 'accepted':
      return {
        label: 'ACCEPTED',
        className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      };
    case 'declined':
      return {
        label: 'REJECTED',
        className: 'border-red-200 bg-red-50 text-red-700',
      };
    case 'paid':
      return {
        label: 'PAID',
        className: 'border-emerald-200 bg-emerald-50 text-emerald-700',
      };
    case 'partial':
      return {
        label: 'PARTIAL',
        className: 'border-amber-200 bg-amber-50 text-amber-700',
      };
    case 'overdue':
      return {
        label: 'OVERDUE',
        className: 'border-red-200 bg-red-50 text-red-700',
      };
    case 'draft':
      return {
        label: 'DRAFT',
        className: 'border-slate-200 bg-slate-100 text-slate-600',
      };
    case 'sent':
    default:
      return {
        label: docType === 'quote' ? 'AWAITING RESPONSE' : 'SENT',
        className: 'border-blue-200 bg-blue-50 text-blue-700',
      };
  }
}

export function PublicDocumentView({ token }: PublicDocumentViewProps) {
  const [doc, setDoc] = useState<PublicBillingDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [responding, setResponding] = useState<'accepted' | 'rejected' | null>(
    null
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);
    fetchPublicDocument(token)
      .then((data) => {
        if (active) setDoc(data);
      })
      .catch((err) => {
        if (active) {
          setLoadError(
            err instanceof Error
              ? err.message
              : 'This quote or invoice link is invalid or no longer available.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [token]);

  async function handleQuoteDecision(decision: 'accepted' | 'rejected') {
    if (!doc) return;
    setActionError(null);
    setActionSuccess(null);
    setResponding(decision);
    try {
      const updated = await respondToPublicQuote(token, decision);
      setDoc(updated);
      setActionSuccess(
        decision === 'accepted'
          ? `Quote ${updated.docNumber} has been marked as ACCEPTED.`
          : `Quote ${updated.docNumber} has been marked as REJECTED.`
      );
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Unable to record your response.'
      );
    } finally {
      setResponding(null);
    }
  }

  async function handleDownloadPdf() {
    if (!doc || downloadingPdf) return;
    setActionError(null);
    setDownloadingPdf(true);
    try {
      await downloadDocumentPdf(doc);
    } catch {
      setActionError('Unable to generate PDF file. Please try Print instead.');
    } finally {
      setDownloadingPdf(false);
    }
  }

  if (loading) {
    return <PhoenixLoader message="Loading document..." />;
  }

  if (loadError || !doc) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-xl border border-slate-200 bg-white p-6 text-center space-y-3">
          <div className="mx-auto h-12 w-12 overflow-hidden rounded-xl border border-slate-200 bg-white">
            <img
              src="./src/assets/images/nexgrid_phoenix_logo_1796807467274.jpg"
              alt="Nexgrid Digital Solutions logo"
              referrerPolicy="no-referrer"
              className="h-full w-full object-contain object-center p-0.5"
            />
          </div>
          <h1 className="text-base font-semibold text-slate-900">
            Document Unavailable
          </h1>
          <p className="text-sm text-slate-600">
            {loadError || 'This quote or invoice link could not be found.'}
          </p>
        </div>
      </div>
    );
  }

  const badge = publicStatusBadge(doc.status, doc.docType);
  const canRespondToQuote =
    doc.docType === 'quote' &&
    doc.baseStatus !== 'accepted' &&
    doc.baseStatus !== 'declined';
  const balanceDue = Math.max(0, doc.totalAmount - doc.paidAmount);
  const watermarkLabel = getDocumentWatermarkLabel(doc.status);

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-slate-50 py-8 px-4 sm:px-6">
      <div className="mx-auto max-w-3xl space-y-4">
        <motion.div
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
          className="printable-document relative overflow-hidden rounded-xl border border-slate-200 bg-white p-6 sm:p-8 space-y-6 print:!opacity-100 print:!transform-none"
        >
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

          {/* Header */}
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
                <h1 className="text-lg font-bold text-slate-900">
                  Nexgrid Digital Solutions
                </h1>
                <p className="mt-0.5 text-xs text-slate-500">
                  Web Development Agency · Contract Worker Operations
                </p>
                <p className="mt-0.5 text-xs text-slate-500">
                  Addis Ababa, Ethiopia
                </p>
              </div>
            </div>

            <div className="sm:text-right space-y-1">
              <div className="text-xs font-semibold tracking-wide text-blue-700">
                {doc.docType === 'quote' ? 'PROPOSAL QUOTE' : 'INVOICE'}
              </div>
              <div className="font-mono text-base font-bold text-slate-900">
                {doc.docNumber}
              </div>
              <div className="inline-flex items-center">
                <span
                  className={`inline-block rounded-md border px-2 py-0.5 text-[11px] font-semibold tracking-wide ${badge.className}`}
                >
                  {badge.label}
                </span>
              </div>
              <div className="text-xs text-slate-500 tabular-nums">
                Issued: {doc.issueDate}
                {doc.dueOrValidDate
                  ? ` · ${doc.docType === 'quote' ? 'Valid Until' : 'Due'}: ${doc.dueOrValidDate}`
                  : ''}
              </div>
            </div>
          </div>

          {/* Client & Project */}
          <div className="relative z-10 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs font-medium text-slate-500">Prepared For</p>
              <p className="mt-1 font-semibold text-slate-900">
                {doc.customerName}
              </p>
              {doc.customerCompany && (
                <p className="text-xs text-slate-600">{doc.customerCompany}</p>
              )}
              <p className="text-xs text-slate-500">
                {doc.customerPhone}
                {doc.customerEmail ? ` · ${doc.customerEmail}` : ''}
              </p>
              {doc.customerAddress && (
                <p className="text-xs text-slate-500">{doc.customerAddress}</p>
              )}
            </div>

            <div className="sm:text-right">
              <p className="text-xs font-medium text-slate-500">Project</p>
              <p className="mt-1 font-semibold text-slate-900">{doc.title}</p>
              {doc.respondedAt && (
                <p className="mt-1 text-xs text-slate-500 tabular-nums">
                  Client response recorded: {doc.respondedAt.slice(0, 16).replace('T', ' ')}
                </p>
              )}
            </div>
          </div>

          {/* Line Items */}
          <div className="relative z-10 overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-3">Description</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Unit Price</th>
                  <th className="py-2.5 px-3 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {doc.items.map((item, i) => (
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

          {/* Totals & Notes */}
          <div className="relative z-10 flex flex-col sm:flex-row justify-between gap-4">
            <div className="text-xs text-slate-600 max-w-md">
              {doc.notes && (
                <>
                  <p className="font-semibold text-slate-700 mb-1">
                    Notes & Terms
                  </p>
                  <p className="whitespace-pre-line leading-relaxed">
                    {doc.notes}
                  </p>
                </>
              )}
            </div>

            <dl className="w-full sm:w-64 space-y-1.5 text-xs font-mono tabular-nums">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd>{formatMoney(doc.subtotal)}</dd>
              </div>
              {doc.discountAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <dt>Discount</dt>
                  <dd>−{formatMoney(doc.discountAmount)}</dd>
                </div>
              )}
              {doc.taxRate > 0 && (
                <div className="flex justify-between text-slate-600">
                  <dt>Tax ({doc.taxRate}%)</dt>
                  <dd>+{formatMoney(doc.taxAmount)}</dd>
                </div>
              )}
              <div className="flex justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
                <dt>Total</dt>
                <dd>{formatMoney(doc.totalAmount)}</dd>
              </div>
              {doc.docType === 'invoice' && (
                <>
                  <div className="flex justify-between text-emerald-700">
                    <dt>Paid</dt>
                    <dd>{formatMoney(doc.paidAmount)}</dd>
                  </div>
                  <div className="flex justify-between border-t border-slate-100 pt-1 font-bold text-slate-900">
                    <dt>Balance Due</dt>
                    <dd>{formatMoney(balanceDue)}</dd>
                  </div>
                </>
              )}
            </dl>
          </div>

          {/* Feedback Banners */}
          <AnimatePresence initial={false}>
            {actionError && (
              <motion.div
                key="error"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.18 }}
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
              >
                {actionError}
              </motion.div>
            )}

            {actionSuccess && (
              <motion.div
                key="success"
                initial={{ opacity: 0, scale: 0.98, y: -4 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
              >
                {actionSuccess}
              </motion.div>
            )}

            {!actionSuccess && doc.docType === 'quote' && doc.baseStatus === 'accepted' && (
              <motion.div
                key="accepted-persisted"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                role="status"
                className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
              >
                This quote has been <span className="font-bold">ACCEPTED</span>. Nexgrid Digital Solutions has updated your project status.
              </motion.div>
            )}

            {!actionSuccess && doc.docType === 'quote' && doc.baseStatus === 'declined' && (
              <motion.div
                key="rejected-persisted"
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.2 }}
                role="status"
                className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                This quote has been marked as <span className="font-bold">REJECTED</span>.
              </motion.div>
            )}
          </AnimatePresence>

          {/* Client Action Footer */}
          <div className="no-print relative z-10 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-5">
            <div className="flex flex-wrap items-center gap-2">
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                <Printer className="h-4 w-4" />
                <span>Print</span>
              </motion.button>

              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                disabled={downloadingPdf}
                onClick={handleDownloadPdf}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 transition-colors disabled:opacity-60"
              >
                <Download className="h-4 w-4" />
                <span>{downloadingPdf ? 'Downloading...' : 'Download PDF'}</span>
              </motion.button>
            </div>

            {canRespondToQuote && (
              <div className="flex flex-wrap items-center gap-2.5">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  disabled={responding !== null}
                  onClick={() => handleQuoteDecision('rejected')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-4 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 transition-colors disabled:opacity-60"
                >
                  <XCircle className="h-4 w-4" />
                  <span>
                    {responding === 'rejected' ? 'Submitting...' : 'Reject Quote'}
                  </span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  disabled={responding !== null}
                  onClick={() => handleQuoteDecision('accepted')}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 transition-colors disabled:opacity-60"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>
                    {responding === 'accepted' ? 'Accepting...' : 'Accept Quote'}
                  </span>
                </motion.button>
              </div>
            )}
          </div>
        </motion.div>
      </div>
    </div>
    </MotionConfig>
  );
}
