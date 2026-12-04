/**
 * The shop's sign-in account. There is one of these and everyone who opens
 * the till uses it, so there are no roles and nothing to authorise beyond
 * being signed in.
 */
export interface User {
  id: string;
  name: string;
  phone: string;
  shopId?: string;
  shopName?: string;
  isActive: boolean;
  createdAt: string;
  lastLogin?: string;
  profilePhoto?: string;
}

export interface AuthState {
  user: User | null;
  token: string | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  error: string | null;
}

/**
 * Someone who works at the shop. Deliberately not a `User`: working here and
 * having a login are different things, and nobody but the shop has a login.
 */
export interface Employee {
  id: string;
  _id?: string;
  name: string;
  phone?: string;
  shopId?: string;
  shopName?: string;
  /** ₹ per month, before any attendance deduction. */
  monthlySalary: number;
  /** Free text — "Counter", "Delivery". Not a permission. */
  role?: string;
  joinedOn?: string;
  notes?: string;
  isActive: boolean;
  createdAt?: string;
}

export interface Shop {
  id: string;
  name: string;
  location: {
    latitude: number;
    longitude: number;
    address: string;
  };
  isActive: boolean;
  createdAt: string;
  /** Printed on the shop's invoices; falls back to BRAND when unset. */
  gstin?: string;
  phone?: string;
}

// ---------------------------------------------------------------- catalogue

/**
 * How a product is sold. Hardware moves in very different measures — screws by
 * the piece or the box, wire and pipe by the metre, cement by the bag — and the
 * unit is printed on the invoice line, so it is part of the product, not a
 * display choice.
 */
export type ProductUnit =
  | 'piece' | 'pair' | 'set' | 'box' | 'packet' | 'bag'
  | 'metre' | 'foot' | 'kg' | 'litre' | 'bundle' | 'roll';

export const PRODUCT_UNIT_LABEL: Record<ProductUnit, string> = {
  piece: 'pc', pair: 'pair', set: 'set', box: 'box', packet: 'pkt', bag: 'bag',
  metre: 'm', foot: 'ft', kg: 'kg', litre: 'L', bundle: 'bdl', roll: 'roll',
};

export type ProductCategory =
  | 'tools' | 'fasteners' | 'plumbing' | 'electrical' | 'paint'
  | 'sanitary' | 'adhesives' | 'safety' | 'building' | 'other';

/**
 * A size or grade a product is sold in — 1/2" vs 3/4" pipe, 6A vs 16A switch.
 * `stockFactor` is how much of the product's stock unit one of these consumes,
 * so variant sales still reconcile against a single stock count.
 */
export interface ProductVariant {
  key: string;
  name: string;
  price: number;
  stockFactor: number;
  sku?: string;
}

export interface Product {
  key: string;
  /** Shop SKU, printed on the invoice line. */
  sku: string;
  name: string;
  /** HSN code — required on a GST invoice above the turnover threshold. */
  hsn?: string;
  unit: ProductUnit;
  category: ProductCategory;
  /** Selling rate for one unit, in ₹. Tax-inclusive unless the shop says otherwise. */
  price: number;
  /** What the shop pays for one unit — drives margin and the below-cost check. */
  costPrice?: number;
  /** GST slab, as a percentage. Most hardware is 18%. */
  gstRate: number;
  active: boolean;
  sortOrder: number;
  isDefault?: boolean;
  notes?: string;
  /**
   * Hosted photo of the product, so staff recognise it on the shelf rather
   * than parsing a name like "MS Hex Bolt M10x50". Empty until one is taken.
   */
  imageUrl?: string;
  /** When present, the product sells per variant and `price` is the base rate. */
  variants?: ProductVariant[];
  /**
   * Explicitly `false` when an admin chose a single rate for a product that
   * would otherwise default to variants. Distinguishes that choice from config
   * saved before variants existed, which is backfilled with defaults.
   */
  varianted?: boolean;
}

export interface InventoryItem {
  id: string;
  name: string;
  unit: string;
  currentStock: number;
  minThreshold: number;
  lastUpdated: string;
  shopId: string;
  sku?: string;
}

// ----------------------------------------------------------------- invoices

export type PaymentMode = 'cash' | 'upi' | 'card' | 'credit' | 'split';

/** A discount taken off the whole bill rather than one line. */
export interface BillDiscount {
  type: 'amount' | 'percent';
  value: number;
}

export interface InvoiceCustomer {
  name: string;
  phone?: string;
  address?: string;
  /** Customer's GSTIN, for a B2B bill. Its first two digits set the place of supply. */
  gstin?: string;
}

export interface InvoiceLine {
  sku: string;
  productKey?: string;
  name: string;
  hsn?: string;
  unit: ProductUnit;
  qty: number;
  /** Rate per unit as entered — tax-inclusive when the invoice says so. */
  rate: number;
  discountPct: number;
  gstRate: number;
  /** Server-computed, all in ₹. */
  taxableValue: number;
  gstAmount: number;
  lineTotal: number;
}

export interface InvoicePaymentSplit {
  cash: number;
  upi: number;
  card: number;
  /** What went out on udhaar. Always equal to `balanceDue`. */
  credit: number;
}

export interface Invoice {
  id: string;
  _id?: string;
  invoiceNo: string;
  shopId: string;
  shopName?: string;
  date: string;          // YYYY-MM-DD
  createdAt: string;

  customer: InvoiceCustomer;
  items: InvoiceLine[];

  /** Rates on this invoice already include GST — the usual counter-sale case. */
  pricesIncludeTax: boolean;
  /** Customer is in another state, so one IGST line replaces CGST + SGST. */
  interState: boolean;

  subtotal: number;
  /** A discount on the whole bill, as entered. Already spread across the lines. */
  billDiscount?: BillDiscount;
  billDiscountTotal?: number;
  discountTotal: number;
  taxableTotal: number;
  cgst: number;
  sgst: number;
  igst: number;
  roundOff: number;
  grandTotal: number;

  paymentMode: PaymentMode;
  payment: InvoicePaymentSplit;
  amountPaid: number;
  /** Still owed. Non-zero only on a bill the counter put on udhaar. */
  balanceDue: number;

  /** `credit` when nothing was collected, `partial` when something was. */
  status: 'paid' | 'partial' | 'credit' | 'cancelled';
  notes?: string;

  /** Opens the printable copy without a login, so it can be sent to the customer. */
  shareToken: string;
  /** Absolute URL of the print view — built by the server. */
  printUrl?: string;

  cancelledAt?: string;
  cancelReason?: string;
}

export interface InvoiceDraftLine {
  productKey: string;
  variantKey?: string;
  sku: string;
  name: string;
  unit: ProductUnit;
  qty: number;
  rate: number;
  discountPct: number;
  gstRate: number;
  hsn?: string;
}

export interface AnalyticsSummary {
  summary: {
    invoiceCount: number;
    totalRevenue: number;
    taxableTotal: number;
    gstCollected: number;
    discountTotal: number;
    totalCash: number;
    totalUPI: number;
    totalCard: number;
    /** Credit extended inside the window — a flow. */
    creditGiven: number;
    /** Everything still owed, whenever it was billed — a balance, not a flow. */
    creditOutstanding: number;
    /** How many bills that balance is spread across. */
    billsOwing: number;
    avgInvoiceValue: number;
    /** Days that actually saw a bill — the divisor for a daily average. */
    tradingDays: number;
  };
  daily: { _id: string; invoices: number; revenue: number }[];
  topProducts: { sku: string; name: string; qty: number; revenue: number }[];
}

export interface Notification {
  id: string;
  type: 'low_stock' | 'reminder';
  title: string;
  message: string;
  userId: string;
  shopId?: string;
  read: boolean;
  createdAt: string;
}

export interface Expense {
  id: string;
  shopId: string;
  loggedBy: string;
  loggedByName: string;
  category: 'transport' | 'supplies' | 'maintenance' | 'equipment'
    | 'packaging' | 'electricity' | 'labour' | 'hospitality' | 'other';
  amount: number;
  description?: string;
  date: string;
  createdAt: string;
}

export interface WastageItem {
  /** Free-text SKU or product name — hardware breakage is not a fixed list. */
  item: string;
  quantity: number;
  unit: string;
  reason: 'damaged' | 'broken' | 'rusted' | 'expired' | 'returned' | 'theft' | 'other';
}

export interface WastageLog {
  id: string;
  shopId: string;
  loggedBy: string;
  loggedByName: string;
  date: string;
  items: WastageItem[];
  totalEstimatedLoss: number;
  notes?: string;
  createdAt: string;
}

export interface AttendanceRecord {
  id: string;
  _id?: string;
  employeeId: string;
  employeeName: string;
  shopId: string;
  date: string;
  status: 'present' | 'absent' | 'halfday' | 'leave';
  leaveType?: 'sick' | 'casual' | 'unpaid' | null;
  notes?: string;
}

export interface AttendanceSummaryRow {
  _id: string;
  employeeName: string;
  present: number;
  absent: number;
  halfday: number;
  leave: number;
  total: number;
}

/**
 * A month's pay for one employee: the salary, less what the attendance
 * register takes off it. There is no sales incentive — the shop bills from a
 * single shared account, so no bill belongs to any one person.
 */
export interface PayrollSummary {
  employeeId: string;
  employeeName: string;
  role?: string;
  shopName?: string;
  month: string;
  baseSalary: number;
  presentDays: number;
  halfdayDays: number;
  leaveDays: number;
  unpaidLeaveDays: number;
  absentDays: number;
  daysRecorded: number;
  dayRate: number;
  deductedDays: number;
  deduction: number;
  totalPay: number;
}

export interface ShopConfig {
  shopId: string;

  // Invoice settings
  /** Counter rates already include GST — the usual retail case. */
  pricesIncludeTax: boolean;
  /** Printed on the invoice; falls back to BRAND when blank. */
  gstin?: string;
  invoicePrefix?: string;
  invoiceFooter?: string;
  /** Two-digit GST state code the shop supplies from. */
  stateCode?: string;

  products?: Product[];
  updatedAt?: string;
}

export type RootStackParamList = {
  Login: undefined;
  Dashboard: undefined;
  CounterSale: undefined;
  InvoiceList: undefined;
  InvoiceDetail: { invoiceId: string };
  ProductCatalog: undefined;
  Analytics: undefined;
  PnLReport: undefined;
  InventoryManagement: undefined;
  ExpenseTracker: undefined;
  WastageLog: undefined;
  Employees: undefined;
  Attendance: undefined;
  Payroll: undefined;
  ShopManagement: undefined;
  Notifications: undefined;
  Settings: undefined;
};
