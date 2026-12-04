import { createApiClient } from './apiClient';
import { PaymentMode, Purchase, PurchaseLine, Supplier, SupplierPayable } from '../types';

const api = createApiClient();

export interface CreatePurchaseInput {
  shopId: string;
  billNo?: string;
  date?: string;
  supplier: Supplier;
  items: PurchaseLine[];
  /** Wholesale bills usually quote ex-GST; the counter's rates include it. */
  costsIncludeTax?: boolean;
  paymentMode: PaymentMode;
  payment: Partial<{ cash: number; upi: number; card: number }>;
  /**
   * Whatever is unpaid is owed to the supplier. Buying stock on credit is the
   * normal way a shop is stocked, so unlike a counter sale this needs no tick —
   * pass `false` only to insist the bill is covered.
   */
  onCredit?: boolean;
  notes?: string;
}

export const purchaseService = {
  async create(input: CreatePurchaseInput): Promise<Purchase> {
    const { data } = await api.post('/purchases', input);
    return data;
  },

  async list(params: { shopId?: string; date?: string; month?: string; owing?: boolean; limit?: number } = {}): Promise<Purchase[]> {
    const { data } = await api.get('/purchases', {
      params: { ...params, owing: params.owing ? 'true' : undefined },
    });
    return data ?? [];
  },

  async getById(id: string): Promise<Purchase> {
    const { data } = await api.get(`/purchases/${id}`);
    return data;
  },

  /** What the shop owes, grouped by supplier — the mirror of the udhaar list. */
  async payables(shopId?: string): Promise<{ suppliers: SupplierPayable[]; totalOwed: number }> {
    const { data } = await api.get('/purchases/payables', { params: { shopId } });
    return data ?? { suppliers: [], totalOwed: 0 };
  },

  async settle(purchaseId: string, amount: number, mode: 'cash' | 'upi' | 'card'): Promise<Purchase> {
    const { data } = await api.post(`/purchases/${purchaseId}/settle`, { amount, mode });
    return data;
  },

  /** Unwinds the stock it brought in and the GST it claimed, on the record. */
  async cancel(purchaseId: string, reason: string): Promise<Purchase> {
    const { data } = await api.post(`/purchases/${purchaseId}/cancel`, { reason });
    return data;
  },
};
