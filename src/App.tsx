import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import {
  BarChart3,
  CreditCard,
  FileText,
  FolderKanban,
  Globe,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Receipt,
  Settings,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { onAuthStateChanged } from 'firebase/auth';
import type {
  AgencySnapshot,
  AppUser,
  BillingDocument,
  Customer,
  DomainRecord,
  Payment,
  Project,
} from './types';
import {
  ensureInitialAgencyDataSeeded,
  fetchSnapshot,
  logoutSession,
  refreshAuthVerification,
  resolveAuthorizedUser,
} from './api/client';
import { auth } from './lib/firebase';
import { AuthScreen } from './components/AuthScreen';
import { CustomersView } from './components/CustomersView';
import { ProjectsView } from './components/ProjectsView';
import { DomainsView } from './components/DomainsView';
import { ExpensesView } from './components/ExpensesView';
import { BankingView } from './components/BankingView';
import { InvoicesQuotesView } from './components/InvoicesQuotesView';
import { type AdminTab, OverviewView } from './components/OverviewView';
import { PaymentsView } from './components/PaymentsView';
import {
  SmsCenterView,
  type SmsComposerPrefill,
} from './components/SmsCenterView';
import { SettingsView } from './components/SettingsView';
import { ReportsView } from './components/ReportsView';
import { UsersView } from './components/UsersView';
import { PublicDocumentView } from './components/PublicDocumentView';
import { PhoenixLoader } from './components/PhoenixLoader';
import {
  buildDocumentShareUrl,
  formatFirestoreErrorMessage,
  formatMoney,
} from './utils/nexgridLogic';

interface NavItem {
  id: AdminTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  masterOnly?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: LayoutDashboard },
  { id: 'customers', label: 'Customers', icon: Users },
  { id: 'projects', label: 'Projects', icon: FolderKanban },
  { id: 'payments', label: 'Payments', icon: CreditCard },
  { id: 'invoices', label: 'Quotes & Invoices', icon: FileText },
  { id: 'domains', label: 'Domain Expiry', icon: Globe },
  { id: 'sms', label: 'SMS Center', icon: MessageSquare },
  { id: 'expenses', label: 'Expenses', icon: Receipt },
  { id: 'banking', label: 'Banking', icon: Landmark },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'users', label: 'Team Users', icon: ShieldCheck, masterOnly: true },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [authInitializing, setAuthInitializing] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [currentUser, setCurrentUser] = useState<AppUser | null>(null);
  const [snapshot, setSnapshot] = useState<AgencySnapshot | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [smsPrefill, setSmsPrefill] = useState<SmsComposerPrefill | null>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);

  const [publicDocToken] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('doc')?.trim() || '';
  });

  async function bootstrapAndLoadWorkspace(user: AppUser): Promise<void> {
    setLoadingSnapshot(true);
    setWorkspaceError(null);
    try {
      await ensureInitialAgencyDataSeeded(user.role);
      const data = await fetchSnapshot();
      setSnapshot(data);
    } catch (err) {
      setWorkspaceError(
        formatFirestoreErrorMessage(err, 'Failed to load agency records.')
      );
    } finally {
      setLoadingSnapshot(false);
    }
  }

  useEffect(() => {
    if (publicDocToken) {
      setAuthInitializing(false);
      return;
    }

    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;
      setAuthError(null);
      setWorkspaceError(null);

      if (!firebaseUser) {
        setCurrentUser(null);
        setUnverifiedEmail(null);
        setSnapshot(null);
        setSmsPrefill(null);
        setAuthInitializing(false);
        return;
      }

      setAuthInitializing(true);
      try {
        const result = await resolveAuthorizedUser(firebaseUser);
        if (!active) return;

        if (result.needsEmailVerification) {
          setCurrentUser(null);
          setSnapshot(null);
          setSmsPrefill(null);
          setUnverifiedEmail(result.unverifiedEmail || firebaseUser.email || null);
          setAuthInitializing(false);
          return;
        }

        if (!result.user) {
          await logoutSession();
          setCurrentUser(null);
          setUnverifiedEmail(null);
          setSnapshot(null);
          setSmsPrefill(null);
          setSessionNotice(
            result.denialReason ||
              'Access denied. This email is not authorized.'
          );
          setAuthInitializing(false);
          return;
        }

        setSessionNotice(null);
        setUnverifiedEmail(null);
        setCurrentUser(result.user);
        setAuthInitializing(false);
        if (active) {
          await bootstrapAndLoadWorkspace(result.user);
        }
      } catch (err) {
        if (!active) return;
        setAuthError(
          formatFirestoreErrorMessage(
            err,
            'Unable to verify your Nexgrid Admin session.'
          )
        );
        setAuthInitializing(false);
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [publicDocToken]);

  useEffect(() => {
    if (!currentUser || publicDocToken) return;
    if (
      activeTab === 'projects' ||
      activeTab === 'invoices' ||
      activeTab === 'overview' ||
      activeTab === 'banking' ||
      activeTab === 'reports'
    ) {
      fetchSnapshot()
        .then(setSnapshot)
        .catch(() => {});
    }
  }, [activeTab, currentUser, publicDocToken]);

  async function handleRefreshVerification() {
    const refreshed = await refreshAuthVerification();
    if (!refreshed) {
      setUnverifiedEmail(null);
      return;
    }
    const result = await resolveAuthorizedUser(refreshed);
    if (result.needsEmailVerification) {
      setSessionNotice(
        'Email is not verified yet. Click the link in your inbox, then try again.'
      );
      return;
    }
    if (!result.user) {
      await logoutSession();
      setUnverifiedEmail(null);
      setSessionNotice(
        result.denialReason || 'Access denied. This email is not authorized.'
      );
      return;
    }
    setSessionNotice(null);
    setUnverifiedEmail(null);
    setCurrentUser(result.user);
    await bootstrapAndLoadWorkspace(result.user);
  }

  async function handleSignOut() {
    await logoutSession();
    setSessionNotice(null);
    setWorkspaceError(null);
    setUnverifiedEmail(null);
    setCurrentUser(null);
    setSnapshot(null);
    setSmsPrefill(null);
    setActiveTab('overview');
  }

  function handleQuickSmsFromDomain(domain: DomainRecord) {
    setSmsPrefill({
      category: 'expiry_reminder',
      customerId: domain.customerId,
      projectId: domain.projectId ?? null,
      domainId: domain.id,
      recipientName: domain.customerName,
      phone: domain.customerPhone,
      domain: domain.domainName,
      expiryDate: domain.expiryDate,
      renewalFee: domain.renewalFee,
    });
    setActiveTab('sms');
  }

  function handleQuickSmsFromPayment(
    payment: Payment,
    category: 'payment_reminder' | 'payment_confirmation'
  ) {
    setSmsPrefill({
      category,
      customerId: payment.customerId,
      projectId: payment.projectId ?? null,
      recipientName: payment.customerName,
      phone: payment.customerPhone,
      projectName: payment.projectTitle,
      amountPaid: payment.paidAmount,
      amountDue: Math.max(0, payment.contractAmount - payment.paidAmount),
      dueDate: payment.dueDate,
    });
    setActiveTab('sms');
  }

  function handleOpenSmsForCustomer(
    customer: Customer,
    projectId?: number | null
  ) {
    const selectedProject =
      projectId != null
        ? snapshot?.projects.find(
            (pr) => pr.id === projectId && pr.customerId === customer.id
          )
        : snapshot?.projects.find((pr) => pr.customerId === customer.id);

    const linkedDomain =
      (selectedProject &&
        snapshot?.domains.find(
          (d) => d.customerId === customer.id && d.projectId === selectedProject.id
        )) ||
      snapshot?.domains.find((d) => d.customerId === customer.id);

    const linkedPayment =
      (selectedProject &&
        snapshot?.payments.find(
          (p) =>
            p.customerId === customer.id &&
            (p.projectId === selectedProject.id ||
              p.projectTitle.trim().toLowerCase() ===
                selectedProject.name.trim().toLowerCase())
        )) ||
      snapshot?.payments.find((p) => p.customerId === customer.id);

    setSmsPrefill({
      category:
        selectedProject || linkedPayment || linkedDomain
          ? 'project_update'
          : 'welcome_greeting',
      customerId: customer.id,
      projectId: selectedProject?.id ?? null,
      domainId: linkedDomain?.id ?? null,
      recipientName: customer.name,
      phone: customer.phone,
      domain: linkedDomain?.domainName,
      expiryDate: linkedDomain?.expiryDate,
      renewalFee: linkedDomain?.renewalFee,
      projectName: selectedProject?.name || linkedPayment?.projectTitle,
      amountDue: linkedPayment
        ? Math.max(0, linkedPayment.contractAmount - linkedPayment.paidAmount)
        : 0,
      amountPaid: linkedPayment?.paidAmount ?? 0,
      dueDate: linkedPayment?.dueDate || selectedProject?.deadlineDate,
    });
    setActiveTab('sms');
  }

  function handleQuickSmsFromProject(project: Project) {
    const customer = snapshot?.customers.find((c) => c.id === project.customerId);
    if (customer) {
      handleOpenSmsForCustomer(customer, project.id);
      return;
    }
    setSmsPrefill({
      category: 'project_update',
      customerId: project.customerId,
      projectId: project.id,
      recipientName: project.customerName || 'Client',
      phone: project.customerPhone || '',
      projectName: project.name,
      dueDate: project.deadlineDate,
    });
    setActiveTab('sms');
  }

  function handleQuickSmsFromDocument(doc: BillingDocument) {
    const shareUrl = doc.publicToken
      ? buildDocumentShareUrl(
          doc.publicToken,
          `${window.location.origin}${window.location.pathname}`
        )
      : undefined;

    if (doc.docType === 'quote') {
      setSmsPrefill({
        category: 'update_inform',
        customerId: doc.customerId,
        projectId: doc.projectId ?? null,
        recipientName: doc.customerName,
        phone: doc.customerPhone,
        projectName: `${doc.title} (${doc.docNumber})`,
        customNote: `Quote ${doc.docNumber} (${formatMoney(doc.totalAmount)}) is ready.`,
        documentLink: shareUrl,
        documentLinkLabel: 'View & Accept',
      });
    } else {
      const balance = Math.max(0, doc.totalAmount - doc.paidAmount);
      setSmsPrefill({
        category: balance <= 0 ? 'payment_confirmation' : 'payment_reminder',
        customerId: doc.customerId,
        projectId: doc.projectId ?? null,
        recipientName: doc.customerName,
        phone: doc.customerPhone,
        projectName: `${doc.title} (${doc.docNumber})`,
        amountPaid: doc.paidAmount,
        amountDue: balance,
        dueDate: doc.dueOrValidDate,
        documentLink: shareUrl,
        documentLinkLabel: balance <= 0 ? 'Receipt' : 'View Invoice',
      });
    }
    setActiveTab('sms');
  }

  if (publicDocToken) {
    return <PublicDocumentView token={publicDocToken} />;
  }

  if (authInitializing) {
    return <PhoenixLoader message="Loading Nexgrid Admin System..." />;
  }

  if (authError && !currentUser) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="max-w-md w-full rounded-xl border border-red-200 bg-white p-6 text-center">
          <h1 className="text-base font-semibold text-slate-900">
            Connection Error
          </h1>
          <p className="mt-1.5 text-sm text-red-700">{authError}</p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-4 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <AuthScreen
        notice={sessionNotice}
        onClearNotice={() => setSessionNotice(null)}
        unverifiedEmail={unverifiedEmail}
        onRefreshVerification={handleRefreshVerification}
        onSignOutUnverified={handleSignOut}
      />
    );
  }

  const visibleNavItems = NAV_ITEMS.filter(
    (item) => !item.masterOnly || currentUser.role === 'master'
  );

  const activeNavLabel =
    visibleNavItems.find((i) => i.id === activeTab)?.label ?? 'Overview';

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Mobile Backdrop */}
      <AnimatePresence>
        {mobileNavOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-[1px] lg:hidden"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
        )}
      </AnimatePresence>

      {/* Sidebar Navigation (256px) */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-40 w-64 border-r border-slate-200 bg-white flex flex-col transition-transform duration-200 lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 ${
          mobileNavOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white">
              <img
                src="./src/assets/images/nexgrid_phoenix_logo_1796807467274.jpg"
                alt="Nexgrid Digital Solutions logo"
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain object-center p-0.5"
              />
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap truncate">
                Nexgrid Admin
              </div>
              <div className="text-xs text-slate-500 truncate">
                Nexgrid Digital Solutions
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(false)}
            aria-label="Close navigation menu"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav
          aria-label="Primary workspace navigation"
          className="flex-1 overflow-y-auto px-3 py-4 space-y-1"
        >
          {visibleNavItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setActiveTab(item.id);
                  setMobileNavOpen(false);
                }}
                aria-current={active ? 'page' : undefined}
                className={`relative w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'text-blue-700 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="nexgrid-active-nav"
                    transition={{
                      type: 'spring',
                      stiffness: 420,
                      damping: 34,
                    }}
                    className="absolute inset-0 rounded-lg bg-blue-50"
                    aria-hidden="true"
                  />
                )}
                <Icon
                  className={`relative z-10 h-4 w-4 shrink-0 ${
                    active ? 'text-blue-700' : 'text-slate-400'
                  }`}
                />
                <span className="relative z-10">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-200 p-4 space-y-3">
          <div className="text-xs">
            <div className="font-semibold text-slate-900 truncate">
              {currentUser.name}
            </div>
            <div className="text-slate-500 truncate">
              {currentUser.role === 'master' ? 'Master User' : 'Team Staff'}{' '}
              <span aria-hidden="true">·</span> {currentUser.title}
            </div>
          </div>

          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 hover:text-slate-900 transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="no-print sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur px-4 sm:px-6 lg:px-8 py-3.5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>

            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="hidden sm:inline text-slate-500 whitespace-nowrap">
                Nexgrid Digital Solutions
              </span>
              <span
                aria-hidden="true"
                className="hidden sm:inline text-slate-300"
              >
                /
              </span>
              <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 truncate">
                {activeNavLabel}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeTab !== 'sms' && (
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => setActiveTab('sms')}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 hover:text-blue-700 transition-colors whitespace-nowrap shrink-0"
              >
                <MessageSquare className="h-3.5 w-3.5" />
                <span>Send SMS</span>
              </motion.button>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {workspaceError && !snapshot ? (
            <div className="max-w-lg mx-auto mt-10 rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm">
              <h2 className="text-base font-semibold text-slate-900">
                Database Connection Issue
              </h2>
              <p className="mt-2 text-sm text-red-700">{workspaceError}</p>
              <div className="mt-5 flex items-center justify-center gap-3">
                <button
                  type="button"
                  disabled={loadingSnapshot}
                  onClick={() => void bootstrapAndLoadWorkspace(currentUser)}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
                >
                  {loadingSnapshot ? 'Retrying...' : 'Retry Connection'}
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Sign Out
                </button>
              </div>
            </div>
          ) : loadingSnapshot || !snapshot ? (
            <div className="space-y-6">
              <PhoenixLoader
                fullScreen={false}
                message="Loading agency records..."
                subtitle=""
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-28 rounded-xl border border-slate-200 bg-white animate-pulse p-5"
                  />
                ))}
              </div>
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={activeTab}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              >
                {activeTab === 'overview' && (
                  <OverviewView
                    snapshot={snapshot}
                    onNavigate={setActiveTab}
                    onQuickSmsFromDomain={handleQuickSmsFromDomain}
                    onQuickSmsFromPayment={handleQuickSmsFromPayment}
                  />
                )}

                {activeTab === 'customers' && (
                  <CustomersView
                    snapshot={snapshot}
                    onSnapshotChange={setSnapshot}
                    onOpenSmsForCustomer={handleOpenSmsForCustomer}
                  />
                )}

                {activeTab === 'projects' && (
                  <ProjectsView
                    snapshot={snapshot}
                    onSnapshotChange={setSnapshot}
                    onOpenSmsForProject={handleQuickSmsFromProject}
                  />
                )}

                {activeTab === 'payments' && (
                  <PaymentsView
                    snapshot={snapshot}
                    onSnapshotChange={setSnapshot}
                    onQuickSmsFromPayment={handleQuickSmsFromPayment}
                  />
                )}

                {activeTab === 'invoices' && (
                  <InvoicesQuotesView
                    snapshot={snapshot}
                    onSnapshotChange={setSnapshot}
                    onQuickSmsFromDocument={handleQuickSmsFromDocument}
                  />
                )}

                {activeTab === 'domains' && (
                  <DomainsView
                    snapshot={snapshot}
                    onSnapshotChange={setSnapshot}
                    onQuickSmsFromDomain={handleQuickSmsFromDomain}
                  />
                )}

                {activeTab === 'sms' && (
                  <SmsCenterView
                    snapshot={snapshot}
                    onSnapshotChange={setSnapshot}
                    prefill={smsPrefill}
                    currentUserRole={currentUser.role}
                    onOpenSettings={() => setActiveTab('settings')}
                  />
                )}

                {activeTab === 'expenses' && (
                  <ExpensesView
                    snapshot={snapshot}
                    onSnapshotChange={setSnapshot}
                  />
                )}

                {activeTab === 'banking' && (
                  <BankingView
                    snapshot={snapshot}
                    onSnapshotChange={setSnapshot}
                    onNavigate={setActiveTab}
                  />
                )}

                {activeTab === 'reports' && (
                  <ReportsView
                    snapshot={snapshot}
                    currentUser={currentUser}
                    onSnapshotChange={setSnapshot}
                    onNavigate={setActiveTab}
                    onQuickSmsFromDomain={handleQuickSmsFromDomain}
                    onQuickSmsFromPayment={handleQuickSmsFromPayment}
                  />
                )}

                {activeTab === 'users' && (
                  <UsersView currentUser={currentUser} />
                )}

                {activeTab === 'settings' && (
                  <SettingsView
                    currentUser={currentUser}
                    snapshot={snapshot}
                    onSnapshotChange={setSnapshot}
                  />
                )}
              </motion.div>
            </AnimatePresence>
          )}
        </main>
      </div>
    </div>
    </MotionConfig>
  );
}
