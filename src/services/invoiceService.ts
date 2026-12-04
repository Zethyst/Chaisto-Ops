import { Linking, Share } from 'react-native';
import { createApiClient } from './apiClient';
import {
  AnalyticsSummary, BillDiscount, Invoice, InvoiceDraftLine, InvoicePaymentSplit,
  LedgerCustomer, PaymentMode,
} from '../types';

const api = createApiClient();

export interface CreateInvoiceInput {
  shopId: string;
  date?: string;
  items: InvoiceDraftLine[];
  customer?: { name?: string; phone?: string; address?: string; gstin?: string };
  paymentMode: PaymentMode;
  payment: Partial<InvoicePaymentSplit>;
  /** A discount on the whole bill. The server spreads it over the lines. */
  billDiscount?: BillDiscount;
  /**
   * Books whatever is unpaid as udhaar. Without it the server refuses a bill
   * that is short, so a mistyped figure can never become a debt by itself.
   */
  onUdhaar?: boolean;
  /**
   * Set on a bill the phone raised with no connection. `clientRef` lets the
   * server recognise a retry instead of saving the bill twice, and `invoiceNo`
   * is the number already printed on the customer's copy, which the server
   * honours and moves its own series past.
   */
  clientRef?: string;
  invoiceNo?: string;
  notes?: string;
}

export interface InvoiceSummary {
  invoiceCount: number;
  invoicedTotal: number;
  taxableTotal: number;
  gstTotal: number;
  discountTotal: number;
  payments: { cash: number; upi: number; card: number; credit: number };
  topProducts: { sku: string; name: string; qty: number; revenue: number }[];
}

export interface InvoiceQuery {
  shopId?: string;
  date?: string;
  month?: string;
  from?: string;
  to?: string;
  status?: Invoice['status'];
  /** Matches invoice number, customer name or customer phone. */
  q?: string;
  limit?: number;
}

export const invoiceService = {
  /**
   * Raises a bill. Every figure on the response is the server's — the rates
   * and quantities go up, the totals and the invoice number come back.
   */
  async create(input: CreateInvoiceInput): Promise<Invoice> {
    const { data } = await api.post('/invoices', input);
    return data;
  },

  async list(query: InvoiceQuery = {}): Promise<Invoice[]> {
    const { data } = await api.get('/invoices', { params: query });
    return data;
  },

  /** What the day or month took, billed. Feeds the day-close and the dashboard. */
  async summary(query: { shopId?: string; date?: string; month?: string } = {}): Promise<InvoiceSummary> {
    const { data } = await api.get('/invoices/summary', { params: query });
    return data;
  },

  /** How the shop is doing: a rolling window of days, or a calendar month. */
  async analytics(query: { shopId?: string; days?: number; month?: string } = {}): Promise<AnalyticsSummary> {
    const { data } = await api.get('/invoices/analytics', { params: query });
    return data;
  },

  async getById(invoiceId: string): Promise<Invoice> {
    const { data } = await api.get(`/invoices/${invoiceId}`);
    return data;
  },

  /** Records a payment against a bill that went out on udhaar. */
  async settle(invoiceId: string, amount: number, mode: 'cash' | 'upi' | 'card'): Promise<Invoice> {
    const { data } = await api.post(`/invoices/${invoiceId}/settle`, { amount, mode });
    return data;
  },

  /** A bill is never deleted — GST wants the series gapless — only cancelled. */
  async cancel(invoiceId: string, reason: string): Promise<Invoice> {
    const { data } = await api.post(`/invoices/${invoiceId}/cancel`, { reason });
    return data;
  },

  /**
   * Opens the printable bill in the phone's browser, where the Print option
   * reaches any printer the phone can see and also offers Save as PDF.
   *
   * Printing goes through the browser rather than a native print module on
   * purpose: the same URL is what gets sent to the customer, so there is one
   * rendering of a bill rather than two that can disagree.
   */
  async print(invoice: Invoice): Promise<boolean> {
    const url = invoice.printUrl;
    if (!url) return false;
    try {
      // Deliberately not gated on canOpenURL: on Android 11+ that reports
      // false for any app the manifest has not declared in <queries>, and it
      // has no way to report "a browser exists but I cannot see it". Asking
      // the system to open the page and handling the refusal is the honest
      // test of whether it can be opened.
      await Linking.openURL(url);
      return true;
    } catch {
      return false;
    }
  },

  /**
   * Hands the bill to the phone's share sheet — WhatsApp, SMS, email. The
   * link carries its own token, so the customer opens it without an account.
   */
  async share(invoice: Invoice, shopName?: string): Promise<void> {
    const total = Math.round(invoice.grandTotal).toLocaleString('en-IN');
    await Share.share({
      title: `Invoice ${invoice.invoiceNo}`,
      message: [
        `${shopName || invoice.shopName || 'Invoice'} — bill ${invoice.invoiceNo}`,
        `Amount: ₹${total}`,
        invoice.printUrl,
      ].filter(Boolean).join('\n'),
      // Deliberately no `url`. iOS shares `message` and `url` as two items and
      // WhatsApp pastes both, so the customer got the same long link twice.
      // The link in the message is enough for a preview card either way.
    });
  },

  /**
   * Sends the bill on WhatsApp, straight to the customer's own number.
   *
   * The share sheet means picking the app, then hunting for the contact, every
   * time — while a bill already carries the number it should go to. A `wa.me`
   * link skips both. The number is normalised to an Indian mobile because that
   * is what the counter types: ten digits, or the same with 0, +91 or 91 in
   * front, all of which WhatsApp needs as `91XXXXXXXXXX`.
   *
   * Falls back to the share sheet when WhatsApp is not installed or the number
   * is not usable, so the bill still goes out.
   */
  async sendOnWhatsApp(invoice: Invoice, shopName?: string): Promise<'whatsapp' | 'shared'> {
    const total = Math.round(invoice.grandTotal).toLocaleString('en-IN');
    const due = invoice.balanceDue > 0
      ? `Still due: ₹${Math.round(invoice.balanceDue).toLocaleString('en-IN')}`
      : '';
    const message = [
      `${shopName || invoice.shopName || 'Bill'} — bill ${invoice.invoiceNo}`,
      `Amount: ₹${total}`,
      due,
      invoice.printUrl,
    ].filter(Boolean).join('\n');

    const to = whatsappNumber(invoice.customer?.phone);
    if (to) {
      const url = `whatsapp://send?phone=${to}&text=${encodeURIComponent(message)}`;
      try {
        await Linking.openURL(url);
        return 'whatsapp';
      } catch {
        // not installed, or the number is not on WhatsApp — fall through
      }
    }
    await Share.share({ title: `Invoice ${invoice.invoiceNo}`, message });
    return 'shared';
  },

  /** A reminder about what is owed, for the customer ledger. */
  async remindOnWhatsApp(
    { name, phone, outstanding }: { name: string; phone: string; outstanding: number },
    shopName?: string,
  ): Promise<'whatsapp' | 'shared'> {
    const amount = Math.round(outstanding).toLocaleString('en-IN');
    const message = [
      `Namaste ${name},`,
      `₹${amount} is outstanding on your account at ${shopName || 'our shop'}.`,
      'Please settle it at your convenience. Thank you.',
    ].join('\n');

    const to = whatsappNumber(phone);
    if (to) {
      try {
        await Linking.openURL(`whatsapp://send?phone=${to}&text=${encodeURIComponent(message)}`);
        return 'whatsapp';
      } catch { /* fall through to the share sheet */ }
    }
    await Share.share({ message });
    return 'shared';
  },

  /** Every customer the shop has billed, with what each still owes. */
  async customers(params: { shopId?: string; owing?: boolean } = {}): Promise<{
    customers: LedgerCustomer[]; totalOutstanding: number; owingCount: number;
  }> {
    const { data } = await api.get('/invoices/customers', {
      params: { shopId: params.shopId, owing: params.owing ? 'true' : undefined },
    });
    return data ?? { customers: [], totalOutstanding: 0, owingCount: 0 };
  },

  /** One customer's bills, newest first. `key` comes from the list. */
  async customer(key: string, shopId?: string): Promise<{
    key: string; name: string; phone: string;
    bills: number; billed: number; outstanding: number; invoices: Invoice[];
  }> {
    const { data } = await api.get(`/invoices/customers/${encodeURIComponent(key)}`, {
      params: { shopId },
    });
    return data;
  },
};

/**
 * An Indian mobile number as WhatsApp wants it, or null if it cannot be one.
 *
 * Numbers reach the counter as ten digits, or with 0, 91 or +91 in front, and
 * sometimes with spaces or dashes through the middle. Anything that is not a
 * plausible mobile is rejected rather than guessed at — opening a chat with
 * the wrong person is worse than falling back to the share sheet.
 */
export function whatsappNumber(phone?: string): string | null {
  const digits = (phone || '').replace(/\D/g, '');
  if (!digits) return null;
  if (digits.length === 10) return /^[6-9]/.test(digits) ? `91${digits}` : null;
  if (digits.length === 11 && digits.startsWith('0')) {
    return /^[6-9]/.test(digits.slice(1)) ? `91${digits.slice(1)}` : null;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return /^[6-9]/.test(digits.slice(2)) ? digits : null;
  }
  return null;
}
