import { createApiClient } from './apiClient';
import { InventoryItem, ReorderItem } from '../types';

const api = createApiClient();

export interface InventoryTransaction {
  _id: string;
  type: 'supply' | 'usage' | 'adjustment';
  quantity: number;
  notes?: string;
  createdAt: string;
  itemId: { name: string; unit: string };
  createdBy: { name: string };
}

export const inventoryService = {
  async getItems(shopId: string): Promise<InventoryItem[]> {
    const response = await api.get(`/inventory/${shopId}`);
    return response.data;
  },

  async createItem(data: {
    shopId: string;
    name: string;
    unit: string;
    minThreshold: number;
    currentStock?: number;
  }): Promise<InventoryItem> {
    const response = await api.post('/inventory', data);
    return response.data;
  },

  async addSupply(itemId: string, quantity: number, notes?: string): Promise<InventoryItem> {
    const response = await api.post(`/inventory/${itemId}/supply`, { quantity, notes });
    return response.data;
  },

  async recordUsage(itemId: string, quantity: number, reportId?: string): Promise<InventoryItem> {
    const response = await api.post(`/inventory/${itemId}/usage`, { quantity, reportId });
    return response.data;
  },

  async getTransactions(shopId: string): Promise<InventoryTransaction[]> {
    const response = await api.get(`/inventory/${shopId}/transactions`);
    return response.data;
  },

  /**
   * The reorder level, and a counted correction.
   *
   * Set from the product itself, now that the catalogue and the racks are one
   * list. A corrected count is logged as an adjustment rather than applied
   * silently — stock that changes with no record is how a shop stops trusting
   * the figure.
   */
  async updateStock(itemId: string, data: {
    minThreshold?: number; currentStock?: number; notes?: string;
  }): Promise<InventoryItem> {
    const response = await api.patch(`/inventory/${itemId}`, data);
    return response.data;
  },

  /**
   * What needs buying, with who last supplied it and what they charged — a
   * list that can be read down the phone to a supplier.
   */
  async getReorderList(shopId: string): Promise<{
    items: ReorderItem[]; outOfStock: number; totalEstimate: number;
  }> {
    const response = await api.get(`/inventory/${shopId}/reorder`);
    return response.data ?? { items: [], outOfStock: 0, totalEstimate: 0 };
  },
};
