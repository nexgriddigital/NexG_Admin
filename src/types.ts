export type UserRole = 'master' | 'staff';

export interface AppUser {
  id: number;
  name: string;
  email: string;
  role: UserRole;
  title: string;
  isActive: boolean;
  createdAt: string;
}

export interface AuthStatusResponse {
  masterConfigured: boolean;
  masterName: string;
  masterEmail: string;
  signupEnabled: boolean;
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  email: string;
  address: string;
  company: string;
  notes: string;
  status: 'active' | 'inactive';
  createdAt: string;
}

export type ProjectStatus =
  | 'planning'
  | 'active'
  | 'on_hold'
  | 'completed'
  | 'cancelled';

export interface Project {
  id: number;
  customerId: number;
  customerName?: string;
  customerPhone?: string;
  name: string;
  status: ProjectStatus;
  budget: number;
  startDate: string;
  deadlineDate: string;
  description: string;
  createdAt: string;
}

export type PaymentStatus = 'paid' | 'partial' | 'pending' | 'overdue';

export interface Payment {
  id: number;
  customerId: number;
  customerName?: string;
  customerPhone?: string;
  projectId?: number | null;
  projectTitle: string;
  contractAmount: number;
  paidAmount: number;
  dueDate: string;
  paidDate: string;
  method: string;
  creditedAccountId?: number | null;
  creditedAccountLabel?: string;
  reference: string;
  notes: string;
  status: PaymentStatus;
  createdAt: string;
}

export interface DomainRecord {
  id: number;
  customerId: number;
  customerName?: string;
  customerPhone?: string;
  projectId?: number | null;
  domainName: string;
  registrar: string;
  registrationDate: string;
  expiryDate: string;
  renewalFee: number;
  autoRenew: boolean;
  notes: string;
  createdAt: string;
}

export type SmsCategory =
  | 'expiry_reminder'
  | 'payment_reminder'
  | 'payment_confirmation'
  | 'project_update'
  | 'update_inform'
  | 'welcome_greeting';

export interface SmsLog {
  id: number;
  customerId: number | null;
  recipientName: string;
  phone: string;
  category: SmsCategory;
  message: string;
  status: 'sent' | 'logged' | 'failed';
  providerInfo: string;
  sentByName: string;
  createdAt: string;
}

export type ExpenseCategory = 'cogs' | 'drawings';

export interface Expense {
  id: number;
  category: ExpenseCategory;
  title: string;
  amount: number;
  expenseDate: string;
  vendorOrRecipient: string;
  projectId?: number | null;
  projectRef: string;
  notes: string;
  createdAt: string;
}

export type DocumentType = 'quote' | 'invoice';

export type DocumentStatus =
  | 'draft'
  | 'sent'
  | 'accepted'
  | 'declined'
  | 'partial'
  | 'paid'
  | 'overdue';

export interface DocumentLineItem {
  id?: number;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface BillingDocument {
  id: number;
  docType: DocumentType;
  docNumber: string;
  customerId: number;
  customerName?: string;
  customerPhone?: string;
  customerEmail?: string;
  customerAddress?: string;
  customerCompany?: string;
  projectId?: number | null;
  title: string;
  issueDate: string;
  dueOrValidDate: string;
  status: DocumentStatus;
  baseStatus: 'draft' | 'sent' | 'accepted' | 'declined' | 'paid';
  discountAmount: number;
  taxRate: number;
  paidAmount: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  notes: string;
  items: DocumentLineItem[];
  publicToken?: string;
  respondedAt?: string;
  createdAt: string;
}

export interface PublicBillingDocument {
  docType: DocumentType;
  docNumber: string;
  title: string;
  issueDate: string;
  dueOrValidDate: string;
  status: DocumentStatus;
  baseStatus: 'draft' | 'sent' | 'accepted' | 'declined' | 'paid';
  discountAmount: number;
  taxRate: number;
  paidAmount: number;
  subtotal: number;
  taxAmount: number;
  totalAmount: number;
  notes: string;
  respondedAt: string;
  customerName: string;
  customerCompany: string;
  customerPhone: string;
  customerEmail: string;
  customerAddress: string;
  items: DocumentLineItem[];
}

export type BankAccountType = 'bank' | 'mobile_money' | 'cash';

export interface BankBalance {
  id: number;
  accountName: string;
  bankName: string;
  accountNumber: string;
  accountHolder?: string;
  branchName?: string;
  swiftOrShortcode?: string;
  accountType: BankAccountType;
  balance: number;
  asOfDate: string;
  status?: 'active' | 'inactive';
  notes: string;
  createdAt: string;
  updatedAt?: string;
}

export interface AgencySnapshot {
  customers: Customer[];
  projects: Project[];
  payments: Payment[];
  domains: DomainRecord[];
  expenses: Expense[];
  smsLogs: SmsLog[];
  documents: BillingDocument[];
  bankBalances: BankBalance[];
}

